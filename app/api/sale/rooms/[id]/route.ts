import { after, type NextRequest } from "next/server";
import { dbCall } from "@/lib/listings-db";
import { friendlySaleError, isId, normalizeRoomAction } from "@/lib/sale";
import { context, isAnswer, json } from "@/lib/franchise-server";
import { sendInboxAlerts } from "@/lib/inbox-server";
import { sendPointEvents } from "@/lib/points-server";

type Params = { params: Promise<{ id: string }> };

/**
 * One deal room: the room, its timeline, documents, checklist, questions and answers, and offers. A buyer whose
 * request is waiting or declined gets the room's status and nothing inside it (row level security).
 */
export async function GET(req: NextRequest, { params }: Params) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  const { id } = await params;
  if (!isId(id)) return json({ configured: true, error: "This deal room could not be found." }, 404);
  const as = { subject: ctx.sub };
  const room = await dbCall<unknown[]>(ctx.cfg, `/my_deal_rooms?id=eq.${id}&select=*`, as);
  if (!room.ok) return json({ configured: true, error: friendlySaleError(room.error) }, 503);
  if (!room.data?.length) return json({ configured: true, error: "This deal room could not be found." }, 404);
  const [events, documents, items, messages, offers] = await Promise.all([
    dbCall<unknown[]>(ctx.cfg, `/deal_room_events?room_id=eq.${id}&select=id,kind,by_side,detail,at&order=at.desc,id.desc&limit=200`, as),
    dbCall<unknown[]>(ctx.cfg, `/deal_documents?room_id=eq.${id}&select=id,title,category,mime_type,size_bytes,shared_by,withdrawn_at,created_at&order=created_at.desc`, as),
    dbCall<unknown[]>(ctx.cfg, `/deal_checklist_items?room_id=eq.${id}&select=id,stage,title,sort_order,added_by,seller_done_at,buyer_done_at&order=sort_order,created_at`, as),
    dbCall<unknown[]>(ctx.cfg, `/deal_messages?room_id=eq.${id}&select=id,side,kind,reply_to,body,created_at&order=created_at`, as),
    dbCall<unknown[]>(ctx.cfg, `/deal_offers?room_id=eq.${id}&select=id,side,amount_centavos,terms,valid_until,status,response_note,responded_at,created_at&order=created_at.desc`, as),
  ]);
  return json({
    configured: true, room: room.data[0],
    events: events.data ?? [], documents: documents.data ?? [], items: items.data ?? [], messages: messages.data ?? [], offers: offers.data ?? [],
  });
}

/** One change: { action: "tick" | "add_item" | "message" | "offer" | "respond" | "withdraw_document", ... }. */
export async function POST(req: NextRequest, { params }: Params) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  // Tells the other member on FLAME PH (short alert, no message text), after this answer has gone back.
  after(() => Promise.all([sendInboxAlerts(ctx.cfg, ctx.sub), sendPointEvents(ctx.cfg, ctx.sub)]));
  const { id } = await params;
  const { rpc, args, errors } = normalizeRoomAction(id, await req.json().catch(() => null));
  if (errors.length || !rpc) return json({ configured: true, errors }, 400);
  const r = await dbCall<unknown>(ctx.cfg, `/rpc/${rpc}`, { subject: ctx.sub, method: "POST", body: args });
  if (!r.ok) return json({ configured: true, error: friendlySaleError(r.error) }, 400);
  return json({ configured: true, ok: true, result: r.data ?? null });
}

export const dynamic = "force-dynamic";
