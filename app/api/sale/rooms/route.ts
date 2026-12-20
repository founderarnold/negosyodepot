import { after, type NextRequest } from "next/server";
import { dbCall } from "@/lib/listings-db";
import { friendlySaleError, normalizeDecision, normalizeRoomRequest } from "@/lib/sale";
import { context, isAnswer, json } from "@/lib/franchise-server";
import { sendInboxAlerts } from "@/lib/inbox-server";
import { sendPointEvents } from "@/lib/points-server";

/**
 * Deal room requests and rooms. GET: the member's rooms on both sides (as seller: requests to approve; as buyer:
 * the status of each request). POST: a buyer accepts the NDA and asks. PATCH: the seller approves, declines or
 * closes; the buyer withdraws. The database decides who may do what.
 */
export async function GET(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  const r = await dbCall<unknown[]>(ctx.cfg, "/my_deal_rooms?select=*&order=created_at.desc&limit=200", { subject: ctx.sub });
  if (!r.ok) return json({ configured: true, error: friendlySaleError(r.error), rooms: [] }, 503);
  return json({ configured: true, rooms: r.data ?? [] });
}

export async function POST(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  // Tells the other member on FLAME PH (short alert, no message text), after this answer has gone back.
  after(() => Promise.all([sendInboxAlerts(ctx.cfg, ctx.sub), sendPointEvents(ctx.cfg, ctx.sub)]));
  const { args, errors } = normalizeRoomRequest(await req.json().catch(() => null));
  if (errors.length) return json({ configured: true, errors }, 400);
  const r = await dbCall<string>(ctx.cfg, "/rpc/request_deal_room", { subject: ctx.sub, method: "POST", body: args });
  if (!r.ok || typeof r.data !== "string") return json({ configured: true, error: friendlySaleError(r.error) }, r.status === 409 ? 409 : 400);
  return json({ configured: true, room: { id: r.data, status: "requested" } }, 201);
}

export async function PATCH(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  // Tells the other member on FLAME PH (short alert, no message text), after this answer has gone back.
  after(() => Promise.all([sendInboxAlerts(ctx.cfg, ctx.sub), sendPointEvents(ctx.cfg, ctx.sub)]));
  const { id, args, errors } = normalizeDecision(await req.json().catch(() => null));
  if (errors.length || !id) return json({ configured: true, errors }, 400);
  const r = await dbCall<string>(ctx.cfg, "/rpc/decide_deal_room", { subject: ctx.sub, method: "POST", body: args });
  if (!r.ok) return json({ configured: true, error: friendlySaleError(r.error) }, 400);
  return json({ configured: true, room: { id, status: r.data } });
}

export const dynamic = "force-dynamic";
