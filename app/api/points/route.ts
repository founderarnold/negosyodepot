import type { NextRequest } from "next/server";
import { dbConfig } from "@/lib/listings-db";
import { json } from "@/lib/franchise-server";
import { readSession, SESSION_COOKIE } from "@/lib/sso";
import { readPoints, sendPointEvents, takePointToasts } from "@/lib/points-server";

/**
 * The signed-in member's FLAME PH reward points, for the Me page. FLAME PH keeps the only balance; this reads it with
 * a signed server-to-server call and passes on only the member's own balance, level, member code (for their invite
 * link) and the Redeem link.
 *   GET            { points, toasts }   points is null when FLAME PH can't answer (the page then hides the numbers)
 *   GET ?toasts=1  { toasts }           only newly accepted points, for the "+20 points" message
 * Each call first sends this member's waiting point events, so a message can follow right after an action.
 */
export async function GET(req: NextRequest) {
  const session = readSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return json({ error: "sign_in", points: null, toasts: [] }, 401);
  const cfg = dbConfig();
  const live = cfg && cfg.tokenSecret ? cfg : null;
  const onlyToasts = req.nextUrl.searchParams.get("toasts") === "1";
  const [, points] = await Promise.all([
    live ? sendPointEvents(live, session.sub) : Promise.resolve(),
    onlyToasts ? Promise.resolve(null) : readPoints(session.sub).catch(() => null),
  ]);
  const toasts = live ? await takePointToasts(live, session.sub).catch(() => []) : [];
  return json(onlyToasts ? { toasts } : { points, toasts });
}

export const dynamic = "force-dynamic";
