import { after, type NextRequest } from "next/server";
import { dbCall } from "@/lib/listings-db";
import { friendlyDbError, isId, normalizeQuote } from "@/lib/requirements";
import { context, isAnswer, json } from "@/lib/franchise-server";
import { sendInboxAlerts } from "@/lib/inbox-server";
import { sendPointEvents } from "@/lib/points-server";
import { badgesFor } from "@/lib/supplier-server";

/**
 * Quotes on a buying requirement. GET ?requirement=<id>: the quotes the member may see (the buyer sees all of them;
 * a supplier sees their own), each with the supplier's FLAME PH trust badge. POST: a supplier sends a quote.
 * PATCH { id, action: "accept" }: the buyer accepts one quote. PATCH { id, action: "withdraw" } or { id, ...quote }:
 * the supplier withdraws or revises their open quote. Member codes never leave the server.
 */
export async function GET(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  const id = req.nextUrl.searchParams.get("requirement");
  if (!isId(id)) return json({ configured: true, error: "This requirement could not be found.", quotes: [] }, 404);
  const r = await dbCall<({ listing_id: string } & Record<string, unknown>)[]>(ctx.cfg, `/requirement_quote_board?requirement_id=eq.${id}&select=*&order=created_at.asc&limit=50`, { subject: ctx.sub });
  if (!r.ok) return json({ configured: true, error: friendlyDbError(r.error), quotes: [] }, 503);
  const rows = r.data ?? [];
  // Trust labels come only from FLAME PH, for the owners of published supplier profiles.
  const ids = [...new Set(rows.map((q) => q.listing_id).filter(isId))];
  const owners = ids.length
    ? await dbCall<{ id: string; owner_subject: string }[]>(ctx.cfg, `/listings?id=in.(${ids.join(",")})&select=id,owner_subject&status=eq.published`, { subject: ctx.sub })
    : { ok: true, data: [] as { id: string; owner_subject: string }[] };
  const ownerOf = new Map((owners.ok ? owners.data ?? [] : []).map((l) => [l.id, l.owner_subject]));
  const badges = await badgesFor([...ownerOf.values()]);
  const quotes = rows.map((q) => { const o = ownerOf.get(q.listing_id); return { ...q, badge: (o && badges.get(o)) ?? null }; });
  return json({ configured: true, quotes });
}

export async function POST(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  // Tells the other member on FLAME PH (short alert, no message text), after this answer has gone back.
  after(() => Promise.all([sendInboxAlerts(ctx.cfg, ctx.sub), sendPointEvents(ctx.cfg, ctx.sub)]));
  const { row, errors } = normalizeQuote(await req.json().catch(() => null));
  if (!row.requirement_id || !row.listing_id) errors.unshift("This requirement could not be found.");
  if (errors.length) return json({ configured: true, errors }, 400);
  const r = await dbCall<{ id: string; status: string }[]>(ctx.cfg, "/requirement_quotes?select=id,status", { subject: ctx.sub, method: "POST", body: row, returnRows: true });
  if (!r.ok || !r.data?.[0]) return json({ configured: true, error: friendlyDbError(r.error) }, r.status === 409 ? 409 : 400);
  return json({ configured: true, quote: r.data[0] }, 201);
}

export async function PATCH(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  // Tells the other member on FLAME PH (short alert, no message text), after this answer has gone back.
  after(() => Promise.all([sendInboxAlerts(ctx.cfg, ctx.sub), sendPointEvents(ctx.cfg, ctx.sub)]));
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const id = body?.id;
  if (!isId(id)) return json({ configured: true, errors: ["This quote could not be found."] }, 400);
  if (body?.action === "accept") {
    const r = await dbCall(ctx.cfg, "/rpc/accept_requirement_quote", { subject: ctx.sub, method: "POST", body: { p_quote: id } });
    if (!r.ok) return json({ configured: true, error: friendlyDbError(r.error) }, 400);
    return json({ configured: true, quote: { id, status: "accepted" } });
  }
  let patch: Record<string, unknown>;
  if (body?.action === "withdraw") patch = { status: "withdrawn" };
  else {
    const { fields, errors } = normalizeQuote(body);
    if (errors.length) return json({ configured: true, errors }, 400);
    patch = fields;
  }
  const r = await dbCall<unknown[]>(ctx.cfg, `/requirement_quotes?id=eq.${id}&select=id,status`, { subject: ctx.sub, method: "PATCH", body: patch, returnRows: true });
  if (!r.ok) return json({ configured: true, error: friendlyDbError(r.error) }, 400);
  if (!r.data?.length) return json({ configured: true, error: "This quote could not be found." }, 404);
  return json({ configured: true, quote: r.data[0] });
}

export const dynamic = "force-dynamic";
