import { after, type NextRequest } from "next/server";
import { dbCall } from "@/lib/listings-db";
import { friendlyDbError, isId, normalizeRequirement } from "@/lib/requirements";
import { context, isAnswer, json } from "@/lib/franchise-server";
import { sendInboxAlerts } from "@/lib/inbox-server";
import { sendPointEvents } from "@/lib/points-server";

/**
 * Buying requirements. GET ?view=mine (default): the buyer's own requirements with quote counts.
 * GET ?view=for-me: requirements the member's supplier profiles match or were invited to (the supplier's inbox).
 * GET ?id=<id>: one requirement the member may see (either side). POST: a buyer posts a requirement.
 * PATCH { id, action: "close" }: the buyer closes it. The database decides who sees what (row level security).
 */
export async function GET(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  const p = req.nextUrl.searchParams;
  const id = p.get("id");
  if (id !== null) {
    if (!isId(id)) return json({ configured: true, error: "This requirement could not be found." }, 404);
    const [mine, forMe] = await Promise.all([
      dbCall<unknown[]>(ctx.cfg, `/my_buying_requirements?id=eq.${id}&select=*`, { subject: ctx.sub }),
      dbCall<unknown[]>(ctx.cfg, `/requirements_for_me?id=eq.${id}&select=*`, { subject: ctx.sub }),
    ]);
    if (!mine.ok || !forMe.ok) return json({ configured: true, error: friendlyDbError(mine.error ?? forMe.error) }, 503);
    const own = mine.data?.[0];
    const theirs = forMe.data?.[0];
    if (!own && !theirs) return json({ configured: true, error: "This requirement could not be found." }, 404);
    return json({ configured: true, side: own ? "buyer" : "supplier", requirement: own ?? theirs });
  }
  const forMe = p.get("view") === "for-me";
  const path = forMe ? "/requirements_for_me?select=*&order=created_at.desc&limit=100" : "/my_buying_requirements?select=*&order=created_at.desc&limit=100";
  const r = await dbCall<unknown[]>(ctx.cfg, path, { subject: ctx.sub });
  if (!r.ok) return json({ configured: true, error: friendlyDbError(r.error), requirements: [] }, 503);
  return json({ configured: true, requirements: r.data ?? [] });
}

export async function POST(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  // Tells the other member on FLAME PH (short alert, no message text), after this answer has gone back.
  after(() => Promise.all([sendInboxAlerts(ctx.cfg, ctx.sub), sendPointEvents(ctx.cfg, ctx.sub)]));
  const { row, errors } = normalizeRequirement(await req.json().catch(() => null));
  if (errors.length) return json({ configured: true, errors }, 400);
  const r = await dbCall<{ id: string; status: string }[]>(ctx.cfg, "/buying_requirements?select=id,status", { subject: ctx.sub, method: "POST", body: row, returnRows: true });
  if (!r.ok || !r.data?.[0]) return json({ configured: true, error: friendlyDbError(r.error) }, 400);
  return json({ configured: true, requirement: r.data[0] }, 201);
}

export async function PATCH(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  // Tells the other member on FLAME PH (short alert, no message text), after this answer has gone back.
  after(() => Promise.all([sendInboxAlerts(ctx.cfg, ctx.sub), sendPointEvents(ctx.cfg, ctx.sub)]));
  const body = (await req.json().catch(() => null)) as { id?: unknown; action?: unknown } | null;
  if (!isId(body?.id) || body?.action !== "close") return json({ configured: true, errors: ["This requirement could not be found."] }, 400);
  const r = await dbCall(ctx.cfg, "/rpc/close_buying_requirement", { subject: ctx.sub, method: "POST", body: { p_requirement: body.id } });
  if (!r.ok) return json({ configured: true, error: friendlyDbError(r.error) }, 400);
  return json({ configured: true, id: body.id, status: "closed" });
}

export const dynamic = "force-dynamic";
