import { after, type NextRequest } from "next/server";
import { dbCall } from "@/lib/listings-db";
import { friendlyDbError, normalizeLead, normalizeLeadUpdate } from "@/lib/franchise";
import { context, isAnswer, json } from "@/lib/franchise-server";
import { sendInboxAlerts } from "@/lib/inbox-server";
import { sendPointEvents } from "@/lib/points-server";

/**
 * Franchise leads. GET ?view=pipeline: leads on the member's own listings (franchisor).
 * GET ?view=sent: the member's own questions and call requests, with replies (buyer).
 * POST: a buyer asks a question or requests a discovery call. PATCH: the franchisor moves a lead or replies.
 * The database decides who sees and changes what (row level security); this only shapes the request.
 */
export async function GET(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  const sent = req.nextUrl.searchParams.get("view") === "sent";
  const path = sent ? "/my_franchise_inquiries?select=*&order=created_at.desc&limit=100" : "/franchise_pipeline?select=*&order=created_at.desc&limit=200";
  const r = await dbCall<unknown[]>(ctx.cfg, path, { subject: ctx.sub });
  if (!r.ok) return json({ configured: true, error: friendlyDbError(r.error), leads: [] }, 503);
  return json({ configured: true, leads: r.data ?? [] });
}

export async function POST(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  // Tells the other member on FLAME PH (short alert, no message text), after this answer has gone back.
  after(() => Promise.all([sendInboxAlerts(ctx.cfg, ctx.sub), sendPointEvents(ctx.cfg, ctx.sub)]));
  const { row, errors } = normalizeLead(await req.json().catch(() => null));
  if (errors.length) return json({ configured: true, errors }, 400);
  const r = await dbCall<{ id: string; stage: string }[]>(ctx.cfg, "/franchise_leads?select=id,stage", { subject: ctx.sub, method: "POST", body: row, returnRows: true });
  if (!r.ok || !r.data?.[0]) return json({ configured: true, error: friendlyDbError(r.error) }, r.status === 409 ? 409 : 400);
  return json({ configured: true, lead: r.data[0] }, 201);
}

export async function PATCH(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  // Tells the other member on FLAME PH (short alert, no message text), after this answer has gone back.
  after(() => Promise.all([sendInboxAlerts(ctx.cfg, ctx.sub), sendPointEvents(ctx.cfg, ctx.sub)]));
  const { id, patch, errors } = normalizeLeadUpdate(await req.json().catch(() => null));
  if (errors.length || !id) return json({ configured: true, errors }, 400);
  const r = await dbCall<unknown[]>(ctx.cfg, `/franchise_leads?id=eq.${id}&select=id,stage,reply,replied_at,lost_reason,stage_changed_at`, { subject: ctx.sub, method: "PATCH", body: patch, returnRows: true });
  if (!r.ok) return json({ configured: true, error: friendlyDbError(r.error) }, 400);
  if (!r.data?.length) return json({ configured: true, error: "This lead could not be found." }, 404);
  return json({ configured: true, lead: r.data[0] });
}

export const dynamic = "force-dynamic";
