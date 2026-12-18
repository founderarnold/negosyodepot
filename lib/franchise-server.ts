import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, readSession } from "@/lib/sso";
import { dbConfig, type DbConfig } from "@/lib/listings-db";

/** Shared answers for the franchise routes. Never cached: every answer depends on who is asking. */
export const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** The database settings and the signed-in member, or the answer to send instead. */
export function context(req: NextRequest, { member }: { member: boolean }): { cfg: DbConfig; sub: string | undefined } | NextResponse {
  const cfg = dbConfig();
  const session = readSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (member && !session) return json({ configured: !!cfg, error: "sign_in", message: "Sign in with your FLAME PH account first." }, 401);
  if (!cfg) return json({ configured: false });
  if (member && !cfg.tokenSecret) return json({ configured: false });
  return { cfg, sub: session?.sub };
}

export const isAnswer = (v: unknown): v is NextResponse => v instanceof NextResponse;
