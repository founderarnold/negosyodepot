import type { NextRequest } from "next/server";
import { dbCall } from "@/lib/listings-db";
import { context, isAnswer, json } from "@/lib/franchise-server";
import { isId } from "@/lib/services";
import { isChatLang, makeLimiter, translateText } from "@/lib/chat-translate";

// "Translate" on one message (FLAME PH Chat, Phase 6). Every NegosyoDepot conversation is a business one: a consult
// with a professional, questions on a supplier's quote, or a deal room. POST { kind, id, target, consent: true }.
// - The message is read as the signed-in member (their member token; row level security), so a member can only
//   translate a message they can already read. The server key is never used. Without a member, nothing is read.
// - The member must have said yes on their phone (consent: true). Nothing is saved: not the text, not the result.
// - Amounts, numbers, references, links and emails stay here (lib/chat-translate.ts).

const TABLES: Record<string, string> = {
  consult: "service_consult_messages",
  quote: "requirement_messages",
  deal: "deal_messages",
};
const limit = makeLimiter();

export async function POST(req: NextRequest) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  if (!ctx.sub) return json({ ok: false, code: "signed_out" }, 401);
  const b = (await req.json().catch(() => null)) as { kind?: unknown; id?: unknown; target?: unknown; consent?: unknown } | null;
  const table = typeof b?.kind === "string" ? TABLES[b.kind] : undefined;
  if (!b || !table || !isId(b.id) || !isChatLang(b.target) || b.consent !== true) return json({ ok: false, code: "bad_request" }, 400);
  const key = process.env.GOOGLE_TRANSLATE_API_KEY;
  if (!key) return json({ ok: false, code: "off" }, 503);

  const r = await dbCall<{ body: string | null }[]>(ctx.cfg, `/${table}?id=eq.${b.id}&select=body&limit=1`, { subject: ctx.sub });
  const body = r.ok ? r.data?.[0]?.body : null;
  if (!body) return json({ ok: false, code: "not_found" }, 404);
  if (!limit(ctx.sub)) return json({ ok: false, code: "limit" }, 429);

  const t = await translateText(body, b.target, key, { endpoint: process.env.NODE_ENV === "production" ? undefined : process.env.TRANSLATE_TEST_ENDPOINT });
  if (!t.ok) return json(t, t.code === "too_long" ? 413 : t.code === "unsafe" ? 422 : 502);
  return json(t);
}

export const dynamic = "force-dynamic";
