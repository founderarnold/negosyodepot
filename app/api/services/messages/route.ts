import { after, type NextRequest } from "next/server";
import { dbCall } from "@/lib/listings-db";
import { friendlyDbError, isId, normalizeMessage } from "@/lib/services";
import { context, isAnswer, json } from "@/lib/franchise-server";
import { sendInboxAlerts } from "@/lib/inbox-server";
import { sendPointEvents } from "@/lib/points-server";

/** The private thread of one consult, between the client and the professional only. GET ?consult=<id>; POST { consultId, body }. */
export async function GET(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  const id = req.nextUrl.searchParams.get("consult");
  if (!isId(id)) return json({ configured: true, messages: [] }, 404);
  const r = await dbCall<unknown[]>(ctx.cfg, `/service_consult_messages?consult_id=eq.${id}&select=id,consult_id,author_side,body,created_at&order=created_at.asc&limit=200`, { subject: ctx.sub });
  if (!r.ok) return json({ configured: true, error: friendlyDbError(r.error), messages: [] }, 503);
  return json({ configured: true, messages: r.data ?? [] });
}

export async function POST(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  // Tells the other member on FLAME PH (short alert, no message text), after this answer has gone back.
  after(() => Promise.all([sendInboxAlerts(ctx.cfg, ctx.sub), sendPointEvents(ctx.cfg, ctx.sub)]));
  const { row, errors } = normalizeMessage(await req.json().catch(() => null));
  if (errors.length) return json({ configured: true, errors }, 400);
  const r = await dbCall<unknown[]>(ctx.cfg, "/service_consult_messages?select=id,consult_id,author_side,body,created_at", { subject: ctx.sub, method: "POST", body: row, returnRows: true });
  if (!r.ok || !r.data?.[0]) return json({ configured: true, error: friendlyDbError(r.error) }, 400);
  return json({ configured: true, message: r.data[0] }, 201);
}

export const dynamic = "force-dynamic";
