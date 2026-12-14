import { createHash } from "node:crypto";
import { type NextRequest } from "next/server";
import { fulfillmentAdmin } from "@/lib/fulfillment/admin";
import { fulfillmentError, fulfillmentJson } from "@/lib/fulfillment/responses";
import { verifyMarketplaceSignature } from "@/lib/integrations/marketplace";

type EventBody = { type?: string; aggregateId?: string; aggregateVersion?: number; data?: Record<string, unknown> };
const publicationStates = new Set(["draft", "published", "paused", "unpublished", "archived"]);
const safeText = (value: unknown, maximum: number) => typeof value === "string" ? value.trim().slice(0, maximum) : "";
const positiveVersion = (value: unknown) => Number.isSafeInteger(value) && Number(value) > 0 ? Number(value) : null;

export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (Buffer.byteLength(raw) > 256 * 1024) return fulfillmentError("request_too_large", 413);
  const eventId = req.headers.get("x-event-id") ?? "";
  const timestamp = req.headers.get("x-event-timestamp") ?? "";
  const signature = req.headers.get("x-event-signature") ?? "";
  try {
    if (!verifyMarketplaceSignature(timestamp, eventId, raw, signature)) return fulfillmentError("invalid_event_signature", 401);
  } catch { return fulfillmentError("integration_not_configured", 503); }

  let event: EventBody;
  try { event = JSON.parse(raw) as EventBody; } catch { return fulfillmentError("invalid_json", 400); }
  const aggregateId = safeText(event.aggregateId, 200);
  const aggregateVersion = positiveVersion(event.aggregateVersion);
  if (!aggregateId || !aggregateVersion || !event.type || !event.data) return fulfillmentError("invalid_event", 400);
  const admin = fulfillmentAdmin();
  const payloadHash = createHash("sha256").update(raw).digest("hex");
  const inserted = await admin.from("integration_inbox").insert({
    source_system: "marketplaceph", source_event_id: eventId, event_type: event.type,
    aggregate_type: event.type.startsWith("marketplace.catalog") ? "catalog_listing" : "inventory_reservation",
    aggregate_id: aggregateId, aggregate_version: aggregateVersion, payload_sha256: payloadHash, status: "processing",
  }).select("id").single();
  let inboxId: string;
  if (inserted.error) {
    if (inserted.error.code === "23505") {
      const existing = await admin.from("integration_inbox").select("id,status,payload_sha256")
        .eq("source_system", "marketplaceph").eq("source_event_id", eventId).maybeSingle();
      if (existing.error || !existing.data) return fulfillmentError("inbox_unavailable", 503);
      if (existing.data.payload_sha256 !== payloadHash) return fulfillmentError("event_id_payload_conflict", 409);
      if (existing.data.status === "succeeded") return fulfillmentJson({ ok: true, confirmed: true, duplicate: true });
      if (existing.data.status !== "failed") return fulfillmentError("event_processing", 503);
      const claimed = await admin.from("integration_inbox").update({ status: "processing", last_error_code: null })
        .eq("id", existing.data.id).eq("status", "failed").select("id").maybeSingle();
      if (claimed.error || !claimed.data) return fulfillmentError("event_processing", 503);
      inboxId = claimed.data.id;
    } else {
    return fulfillmentError("inbox_unavailable", 503);
    }
  } else if (inserted.data) inboxId = inserted.data.id;
  else return fulfillmentError("inbox_unavailable", 503);

  try {
    if (event.type === "marketplace.reservation.accepted" || event.type === "marketplace.reservation.rejected") {
      const version = positiveVersion(event.data.inventoryVersion);
      if (!version) throw new Error("invalid_inventory_version");
      const { data, error } = await admin.rpc("apply_marketplace_reservation_decision", {
        target_reservation: aggregateId, source_event_id: eventId,
        decision: event.type.endsWith("accepted") ? "accepted" : "rejected",
        source_inventory_version: version, response_code: safeText(event.data.responseCode, 80) || null,
      });
      if (error) throw new Error(error.message);
      await admin.from("integration_inbox").update({ status: "succeeded", processed_at: new Date().toISOString() }).eq("id", inboxId);
      return fulfillmentJson({ ok: true, confirmed: true, reservation: data?.[0] });
    }

    if (event.type === "marketplace.reservation.released" || event.type === "marketplace.reservation.expired") {
      const version = positiveVersion(event.data.inventoryVersion);
      if (!version) throw new Error("invalid_inventory_version");
      const { data, error } = await admin.rpc("apply_marketplace_reservation_release", {
        target_reservation: aggregateId, source_event_id: eventId,
        release_reason: event.type.endsWith("expired") ? "expired" : "released",
        source_inventory_version: version,
      });
      if (error) throw new Error(error.message);
      await admin.from("integration_inbox").update({ status: "succeeded", processed_at: new Date().toISOString() }).eq("id", inboxId);
      return fulfillmentJson({ ok: true, confirmed: true, reservation: data?.[0] });
    }

    if (event.type === "marketplace.catalog.upserted") {
      const d = event.data;
      const title = safeText(d.title, 200), storeId = safeText(d.storeId, 200), state = safeText(d.publicationState, 20);
      if (title.length < 2 || !storeId || !publicationStates.has(state) || !Array.isArray(d.skus)) throw new Error("invalid_catalog_payload");
      const current = await admin.from("marketplace_catalog_projections").select("id,catalog_version").eq("source_listing_id", aggregateId).maybeSingle();
      if (current.data && Number(current.data.catalog_version) >= aggregateVersion) throw new Error("stale_catalog_version");
      const now = new Date().toISOString(), freshUntil = new Date(Date.now() + 15 * 60_000).toISOString();
      const projection = await admin.from("marketplace_catalog_projections").upsert({
        source_listing_id: aggregateId, title, description: safeText(d.description, 5000),
        image_urls: Array.isArray(d.imageUrls) ? d.imageUrls.filter(x => typeof x === "string").slice(0, 12) : [],
        publication_state: state, commercial_price_minor: Number.isSafeInteger(d.priceMinor) ? d.priceMinor : null,
        currency: "PHP", catalog_version: aggregateVersion, price_version: positiveVersion(d.priceVersion),
        approved_public: d.approvedPublic === true, source_updated_at: safeText(d.sourceUpdatedAt, 40) || now,
        projected_at: now, fresh_until: freshUntil, unpublished_at: state === "published" ? null : now,
      }, { onConflict: "source_listing_id" }).select("id").single();
      if (projection.error) throw new Error(projection.error.message);
      for (const item of d.skus as Record<string, unknown>[]) {
        const sourceSkuId = safeText(item.sourceSkuId, 200), skuState = safeText(item.publicationState, 20);
        if (!sourceSkuId || !publicationStates.has(skuState)) throw new Error("invalid_sku_payload");
        const sku = await admin.from("marketplace_sku_links").upsert({
          projection_id: projection.data.id, source_sku_id: sourceSkuId, merchant_sku: safeText(item.merchantSku, 120) || null,
          option_summary: item.optionSummary && typeof item.optionSummary === "object" ? item.optionSummary : {},
          publication_state: skuState, commercial_price_minor: Number.isSafeInteger(item.priceMinor) ? item.priceMinor : null,
          currency: "PHP", catalog_version: aggregateVersion, price_version: positiveVersion(item.priceVersion),
          inventory_version: positiveVersion(item.inventoryVersion), approved_public: item.approvedPublic === true,
          source_updated_at: safeText(item.sourceUpdatedAt, 40) || now, projected_at: now,
        }, { onConflict: "source_sku_id" });
        if (sku.error) throw new Error(sku.error.message);
      }
      await admin.from("marketplace_catalog_private").upsert({ projection_id: projection.data.id, source_payload_sha256: payloadHash, source_store_id: storeId, last_event_id: eventId, updated_at: now });
      await admin.from("integration_inbox").update({ status: "succeeded", processed_at: now }).eq("id", inboxId);
      return fulfillmentJson({ ok: true, confirmed: true, projectionId: projection.data.id });
    }
    throw new Error("unsupported_event_type");
  } catch (error) {
    const code = error instanceof Error ? error.message.slice(0, 120) : "event_processing_failed";
    await admin.from("integration_inbox").update({ status: "failed", last_error_code: code }).eq("id", inboxId);
    return fulfillmentError(code, code.includes("stale") || code.includes("conflict") ? 409 : 422);
  }
}

export const dynamic = "force-dynamic";
