import { flameLinkSwitch } from "@/lib/flame-chat-links";
import { HUB_URL } from "@/lib/sso";
import { after, type NextRequest } from "next/server";
import { dbCall } from "@/lib/listings-db";
import { context, isAnswer, json } from "@/lib/franchise-server";
import { isId, isThreadKind } from "@/lib/inbox";
import { sendInboxAlerts, syncOwnChats } from "@/lib/inbox-server";
import { sendPointEvents } from "@/lib/points-server";

type Row = { unread?: number };

/**
 * The member's one Inbox: every inquiry, RFQ, quote, consult, offer and deal-room conversation they are part of, tied
 * to its listing or requirement, newest first, with unread counts. The database decides who sees what (row level
 * security on inbox_items and inbox_reads); this only shapes the request.
 *   GET                      { threads, unread }
 *   GET ?count=1             { unread } (for the tab bar badge)
 *   GET ?kind=<k>&id=<id>    { events }: what happened in one conversation (never the messages themselves)
 *   POST { kind, id }        marks one conversation read; POST { all: true } marks every one read.
 * Each call also sends any FLAME PH alerts still waiting for things this member did, after the answer has gone back.
 */
export async function GET(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  after(() => Promise.all([sendInboxAlerts(ctx.cfg, ctx.sub), sendPointEvents(ctx.cfg, ctx.sub)]));
  const q = req.nextUrl.searchParams;
  const kind = q.get("kind"), id = q.get("id");
  if (kind || id) {
    if (!isThreadKind(kind) || !isId(id)) return json({ configured: true, events: [] }, 404);
    const r = await dbCall<unknown[]>(ctx.cfg, `/inbox_items?thread_kind=eq.${kind}&thread_id=eq.${id}&select=id,event,by_me,side,title,listing_id,requirement_id,created_at&order=created_at.desc,id.desc&limit=100`, { subject: ctx.sub });
    if (!r.ok) return json({ configured: true, error: "The Inbox could not be loaded. Please try again.", events: [] }, 503);
    return json({ configured: true, events: r.data ?? [] });
  }
  if (q.get("count") === "1") {
    const r = await dbCall<Row[]>(ctx.cfg, "/my_inbox?select=unread&unread=gt.0&limit=500", { subject: ctx.sub, waitMs: 3000 });
    return json({ configured: true, unread: r.ok ? (r.data ?? []).reduce((n, x) => n + (Number(x.unread) || 0), 0) : 0 });
  }
  const r = await dbCall<Row[]>(ctx.cfg, "/my_inbox?select=*&order=last_at.desc&limit=200", { subject: ctx.sub });
  if (!r.ok) return json({ configured: true, error: "The Inbox could not be loaded. Please try again.", threads: [], unread: 0 }, 503);
  const threads = r.data ?? [];
  const flame = await flameLinkSwitch(HUB_URL); // FLAME PH Message/Call links (Phase 7 Step 10); off when unknown
  after(() => syncOwnChats(ctx.cfg, ctx.sub, threads as Parameters<typeof syncOwnChats>[2])); // one inbox on FLAME PH
  return json({ configured: true, threads, unread: threads.reduce((n, x) => n + (Number(x.unread) || 0), 0), flame: { hub: HUB_URL, ...flame } });
}

export async function POST(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  const body = (await req.json().catch(() => null)) as { kind?: unknown; id?: unknown; all?: unknown } | null;
  if (body?.all === true) {
    const r = await dbCall(ctx.cfg, "/rpc/mark_all_inbox_read", { subject: ctx.sub, method: "POST", body: {} });
    if (r.ok) after(() => syncOwnChats(ctx.cfg, ctx.sub));
    return r.ok ? json({ configured: true, ok: true }) : json({ configured: true, error: "Could not mark them read. Please try again." }, 400);
  }
  if (!isThreadKind(body?.kind) || !isId(body?.id)) return json({ configured: true, error: "Choose a conversation." }, 400);
  const r = await dbCall(ctx.cfg, "/rpc/mark_inbox_read", { subject: ctx.sub, method: "POST", body: { p_kind: body.kind, p_thread: body.id } });
  if (r.ok) after(() => syncOwnChats(ctx.cfg, ctx.sub)); // read here: the unread count on FLAME PH goes down too
  return r.ok ? json({ configured: true, ok: true }) : json({ configured: true, error: "Could not mark it read. Please try again." }, 400);
}

export const dynamic = "force-dynamic";
