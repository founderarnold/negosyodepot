import { type NextRequest } from "next/server";
import { dbCall } from "@/lib/listings-db";
import { friendlyDbError, normalizeProfile } from "@/lib/supplier";
import { context, isAnswer, json } from "@/lib/franchise-server";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FIELDS = "id,title,summary,category,area_name,area_level,status,revision,organization_ref,organization_name,updated_at,published_at,listing_supplier_capability(*),listing_reviews(status,decision_note,created_at)";

/** The member's own supplier profiles (drafts, in review, published), with the latest review notes. */
export async function GET(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  const q = new URLSearchParams({ select: FIELDS, listing_type: "eq.supplier_capability", owner_subject: `eq.${ctx.sub}`, order: "updated_at.desc", limit: "20" });
  const r = await dbCall<unknown[]>(ctx.cfg, `/listings?${q}`, { subject: ctx.sub });
  if (!r.ok) return json({ configured: true, error: friendlyDbError(r.error), listings: [] }, 503);
  return json({ configured: true, listings: r.data ?? [] });
}

/**
 * Saves a supplier profile as a draft: { id?, draft, action?: "save" | "submit" | "edit" }.
 * "submit" sends it to the review queue (the database refuses a profile without the basics);
 * "edit" moves a listing in review or published back to draft so it can be changed.
 */
export async function POST(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  const body = (await req.json().catch(() => null)) as { id?: unknown; draft?: unknown; action?: unknown } | null;
  const action = body?.action === "submit" || body?.action === "edit" ? body.action : "save";
  let id = typeof body?.id === "string" && ID.test(body.id) ? body.id : null;
  const { cfg, sub } = ctx;

  if (action === "edit") {
    if (!id) return json({ configured: true, error: "This profile could not be found." }, 400);
    const r = await dbCall<unknown[]>(cfg, `/listings?id=eq.${id}&select=id,status`, { subject: sub, method: "PATCH", body: { status: "draft" }, returnRows: true });
    if (!r.ok || !r.data?.length) return json({ configured: true, error: friendlyDbError(r.error) }, r.ok ? 404 : 400);
    return json({ configured: true, id, status: "draft" });
  }

  const { listing, detail, errors, missing } = normalizeProfile(body?.draft);
  if (errors.length) return json({ configured: true, errors }, 400);
  if (action === "submit" && missing.length) return json({ configured: true, missing, error: `Finish your supplier profile first: ${missing.join(", ")}.` }, 400);

  if (!id) {
    const r = await dbCall<{ id: string }[]>(cfg, "/listings?select=id", { subject: sub, method: "POST", body: listing, returnRows: true });
    if (!r.ok || !r.data?.[0]?.id) return json({ configured: true, error: friendlyDbError(r.error) }, 400);
    id = r.data[0].id;
  } else {
    const r = await dbCall<unknown[]>(cfg, `/listings?id=eq.${id}&select=id`, { subject: sub, method: "PATCH", body: listing, returnRows: true });
    if (!r.ok) return json({ configured: true, id, error: friendlyDbError(r.error) }, 400);
    if (!r.data?.length) return json({ configured: true, error: "This profile could not be found." }, 404);
  }

  const upd = await dbCall<unknown[]>(cfg, `/listing_supplier_capability?listing_id=eq.${id}&select=listing_id`, { subject: sub, method: "PATCH", body: detail, returnRows: true });
  if (!upd.ok) return json({ configured: true, id, error: friendlyDbError(upd.error) }, 400);
  if (!upd.data?.length) {
    const ins = await dbCall(cfg, "/listing_supplier_capability", { subject: sub, method: "POST", body: { listing_id: id, ...detail } });
    if (!ins.ok) return json({ configured: true, id, error: friendlyDbError(ins.error) }, 400);
  }

  if (action === "submit") {
    const r = await dbCall(cfg, "/rpc/submit_listing_for_review", { subject: sub, method: "POST", body: { p_listing: id } });
    if (!r.ok) return json({ configured: true, id, status: "draft", error: friendlyDbError(r.error) }, 400);
    return json({ configured: true, id, status: "in_review", missing: [] });
  }
  return json({ configured: true, id, status: "draft", missing });
}

export const dynamic = "force-dynamic";
