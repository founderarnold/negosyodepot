import { after, type NextRequest } from "next/server";
import { dbCall } from "@/lib/listings-db";
import { friendlyDbError, normalizeConsult, normalizeConsultUpdate } from "@/lib/services";
import { context, isAnswer, json } from "@/lib/franchise-server";
import { sendInboxAlerts } from "@/lib/inbox-server";
import { sendPointEvents } from "@/lib/points-server";

/**
 * Consult requests. GET ?view=inbox: consults about the member's own packages (professional).
 * GET ?view=sent (default): the member's own consults (client).
 * POST: a member asks for a consult. PATCH { id, status }: the professional declines or marks agreed; either side closes.
 * The database decides who sees and changes what (row level security); this only shapes the request.
 */
export async function GET(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  const inbox = req.nextUrl.searchParams.get("view") === "inbox";
  const path = inbox ? "/service_consult_inbox?select=*&order=updated_at.desc&limit=200" : "/my_service_consults?select=*&order=updated_at.desc&limit=100";
  const r = await dbCall<unknown[]>(ctx.cfg, path, { subject: ctx.sub });
  if (!r.ok) return json({ configured: true, error: friendlyDbError(r.error), consults: [] }, 503);
  return json({ configured: true, consults: r.data ?? [] });
}

export async function POST(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  // Tells the other member on FLAME PH (short alert, no message text), after this answer has gone back.
  after(() => Promise.all([sendInboxAlerts(ctx.cfg, ctx.sub), sendPointEvents(ctx.cfg, ctx.sub)]));
  const { row, errors } = normalizeConsult(await req.json().catch(() => null));
  if (errors.length) return json({ configured: true, errors }, 400);
  const r = await dbCall<{ id: string; status: string }[]>(ctx.cfg, "/service_consults?select=id,status", { subject: ctx.sub, method: "POST", body: row, returnRows: true });
  if (!r.ok || !r.data?.[0]) return json({ configured: true, error: friendlyDbError(r.error) }, r.status === 409 ? 409 : 400);
  return json({ configured: true, consult: r.data[0] }, 201);
}

export async function PATCH(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  // Tells the other member on FLAME PH (short alert, no message text), after this answer has gone back.
  after(() => Promise.all([sendInboxAlerts(ctx.cfg, ctx.sub), sendPointEvents(ctx.cfg, ctx.sub)]));
  const { id, status, errors } = normalizeConsultUpdate(await req.json().catch(() => null));
  if (errors.length || !id) return json({ configured: true, errors }, 400);
  const r = await dbCall<unknown[]>(ctx.cfg, `/service_consults?id=eq.${id}&select=id,status,closed_by`, { subject: ctx.sub, method: "PATCH", body: { status }, returnRows: true });
  if (!r.ok) return json({ configured: true, error: friendlyDbError(r.error) }, 400);
  if (!r.data?.length) return json({ configured: true, error: "This consult could not be found." }, 404);
  return json({ configured: true, consult: r.data[0] });
}

export const dynamic = "force-dynamic";
