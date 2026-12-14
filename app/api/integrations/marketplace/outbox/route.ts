import { type NextRequest } from "next/server";
import { fulfillmentAdmin } from "@/lib/fulfillment/admin";
import { fulfillmentError, fulfillmentJson } from "@/lib/fulfillment/responses";
import { marketplaceSignature } from "@/lib/integrations/marketplace";

export async function POST(req: NextRequest) {
  const workerSecret = process.env.INTEGRATION_WORKER_SECRET;
  if (!workerSecret || workerSecret.length < 32 || req.headers.get("authorization") !== `Bearer ${workerSecret}`)
    return fulfillmentError("worker_unauthorized", 401);
  const destination = process.env.MARKETPLACE_FULFILLMENT_EVENTS_URL;
  if (!destination) return fulfillmentError("marketplace_destination_not_configured", 503);
  const admin = fulfillmentAdmin(), now = new Date().toISOString();
  const due = await admin.rpc("queue_due_marketplace_reservation_releases", { maximum_rows: 50 });
  if (due.error) return fulfillmentError("reservation_expiry_queue_unavailable", 503);
  const selected = await admin.from("integration_outbox").select("*").in("status", ["pending", "failed"]).lte("next_attempt_at", now).order("created_at").limit(25);
  if (selected.error) return fulfillmentError("outbox_unavailable", 503);
  let succeeded = 0, failed = 0;
  for (const event of selected.data ?? []) {
    const claimed = await admin.from("integration_outbox").update({ status: "processing", attempt_count: event.attempt_count + 1 }).eq("id", event.id).in("status", ["pending", "failed"]).select("id").maybeSingle();
    if (!claimed.data) continue;
    const body = JSON.stringify({ type: event.event_type, aggregateId: event.aggregate_id, aggregateVersion: event.aggregate_version, data: event.payload });
    const timestamp = String(Math.floor(Date.now() / 1000));
    try {
      const response = await fetch(destination, { method: "POST", headers: {
        "content-type": "application/json", "x-event-id": event.idempotency_key,
        "x-event-timestamp": timestamp, "x-event-signature": marketplaceSignature(timestamp, event.idempotency_key, body),
      }, body, signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error(`http_${response.status}`);
      await admin.from("integration_outbox").update({ status: "succeeded", processed_at: new Date().toISOString(), last_error_code: null }).eq("id", event.id);
      succeeded++;
    } catch (error) {
      const attempts = event.attempt_count + 1, dead = attempts >= 8;
      await admin.from("integration_outbox").update({ status: dead ? "dead_letter" : "failed", last_error_code: error instanceof Error ? error.message.slice(0, 120) : "dispatch_failed", next_attempt_at: new Date(Date.now() + Math.min(3600, 2 ** attempts * 15) * 1000).toISOString() }).eq("id", event.id);
      failed++;
    }
  }
  return fulfillmentJson({ ok: true, confirmed: true, expiredQueued: due.data ?? 0, processed: succeeded + failed, succeeded, failed });
}

export const dynamic = "force-dynamic";
