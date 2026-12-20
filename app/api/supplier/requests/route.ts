import { after, type NextRequest } from "next/server";
import { dbCall } from "@/lib/listings-db";
import { friendlyDbError, normalizeRequest, normalizeRequestUpdate } from "@/lib/supplier";
import { context, isAnswer, json } from "@/lib/franchise-server";
import { sendInboxAlerts } from "@/lib/inbox-server";
import { sendPointEvents } from "@/lib/points-server";

/**
 * Quote and sample requests. GET ?view=inbox: requests to the member's own supplier profiles (supplier).
 * GET ?view=sent (default): the member's own requests, with the suppliers' answers (buyer).
 * POST: a buyer asks for a quote or a sample. PATCH: the supplier answers, declines or closes a request.
 * The database decides who sees and changes what (row level security); this only shapes the request.
 */
export async function GET(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  const inbox = req.nextUrl.searchParams.get("view") === "inbox";
  const path = inbox ? "/supplier_request_inbox?select=*&order=created_at.desc&limit=200" : "/my_supplier_requests?select=*&order=created_at.desc&limit=100";
  const r = await dbCall<unknown[]>(ctx.cfg, path, { subject: ctx.sub });
  if (!r.ok) return json({ configured: true, error: friendlyDbError(r.error), requests: [] }, 503);
  return json({ configured: true, requests: r.data ?? [] });
}

export async function POST(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  // Tells the other member on FLAME PH (short alert, no message text), after this answer has gone back.
  after(() => Promise.all([sendInboxAlerts(ctx.cfg, ctx.sub), sendPointEvents(ctx.cfg, ctx.sub)]));
  const { row, errors } = normalizeRequest(await req.json().catch(() => null));
  if (errors.length) return json({ configured: true, errors }, 400);
  const r = await dbCall<{ id: string; status: string }[]>(ctx.cfg, "/supplier_requests?select=id,status", { subject: ctx.sub, method: "POST", body: row, returnRows: true });
  if (!r.ok || !r.data?.[0]) return json({ configured: true, error: friendlyDbError(r.error) }, r.status === 409 ? 409 : 400);
  return json({ configured: true, request: r.data[0] }, 201);
}

export async function PATCH(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  // Tells the other member on FLAME PH (short alert, no message text), after this answer has gone back.
  after(() => Promise.all([sendInboxAlerts(ctx.cfg, ctx.sub), sendPointEvents(ctx.cfg, ctx.sub)]));
  const { id, patch, errors } = normalizeRequestUpdate(await req.json().catch(() => null));
  if (errors.length || !id) return json({ configured: true, errors }, 400);
  const r = await dbCall<unknown[]>(ctx.cfg, `/supplier_requests?id=eq.${id}&select=id,status,reply,quoted_unit_price_centavos,quote_valid_until,replied_at`, { subject: ctx.sub, method: "PATCH", body: patch, returnRows: true });
  if (!r.ok) return json({ configured: true, error: friendlyDbError(r.error) }, 400);
  if (!r.data?.length) return json({ configured: true, error: "This request could not be found." }, 404);
  return json({ configured: true, request: r.data[0] });
}

export const dynamic = "force-dynamic";
