import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, SITE_ORIGINS, hubCall, readSession } from "@/lib/sso";

/**
 * A heart or a reply on a FLAME PH story, from NegosyoDepot.com (owner, 23 Dec 2026: interacting with stories here kept
 * opening flameph.org). This server signs the call with NegosyoDepot's own key and sends it to flameph.org's server,
 * which saves it as the member's own FLAME PH reaction or chat message, with every FLAME PH rule (blocks, limits,
 * blocked words). Only for the member signed in here (the signed nd_session cookie says who they are on FLAME PH) and
 * only from this site's own pages.
 *   POST { action: "react", post, kind } | { action: "unreact", post } | { action: "reply", post, text }
 *   -> { result: "ok" | "signin" | "failed" | "blocked" | "slow_down" | "words" | "not_found" | "off" }
 * Never sends or returns message text other than the reply the member typed.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODES: Record<string, string> = {
  blocked: "blocked", message_rate_limit: "slow_down", new_conversation_limit: "slow_down", rate_limited: "slow_down",
  blocked_words: "words", not_found: "not_found", off: "off", unknown_member: "signin",
};
const answer = (result: string, status = 200) => NextResponse.json({ result }, { status, headers: { "Cache-Control": "no-store" } });

type Call = { action: "react"; post: string; kind: string } | { action: "unreact"; post: string } | { action: "reply"; post: string; text: string };
function clean(raw: unknown): Call | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const post = typeof r.post === "string" ? r.post.split(":")[0] : "";
  if (!UUID.test(post)) return null;
  if (r.action === "react") return r.kind === "like" || r.kind === "love" || r.kind === "helpful" ? { action: "react", post, kind: r.kind } : null;
  if (r.action === "unreact") return { action: "unreact", post };
  if (r.action === "reply") {
    const text = typeof r.text === "string" ? r.text.trim() : "";
    return text && text.length <= 500 ? { action: "reply", post, text } : null;
  }
  return null;
}

export async function POST(req: NextRequest) {
  // Only this site's own pages (a form on another site can't make a member react or reply).
  const origin = req.headers.get("origin");
  const site = req.headers.get("sec-fetch-site");
  if ((origin && !SITE_ORIGINS.includes(origin)) || (site && site !== "same-origin")) return answer("failed", 403);
  const session = readSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return answer("signin", 401);
  const call = clean(await req.json().catch(() => null));
  if (!call) return answer("failed", 400);
  const res = await hubCall<{ ok?: boolean; error?: string }>("/api/ecosystem/story-actions", "story-action", { sub: session.sub, ...call }, 8000);
  if (res?.ok === true) return answer("ok");
  return answer(CODES[res?.error ?? ""] ?? "failed");
}
