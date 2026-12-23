// FLAME PH Chat, Phase 6: the "Translate" button on one message (business chats only).
// The same file is in flameph-web2, marketplaceph, managerspizza and negosyodepot. Keep the copies the same.
//
// What it promises, and how:
// - The original stays on screen; the translation shows under it, labelled as Google's.
// - Amounts, phone numbers, reference numbers, dates, times, links, email addresses and @names never change and never
//   leave the site: each one is swapped for a numbered marker ([[1]], [[2]]...) inside <span translate="no"> before the
//   text goes to Google, and put back afterwards from the copy kept here. If any marker comes back missing, twice, or
//   new, the translation is thrown away and the member is told to read the original (`unsafe`).
// - Nothing is sent unless the member said yes on this device (`consent: true` in the request); the server routes
//   refuse anything else. Only the one message's text is sent, never the chat, names or ids.
//
// No imports, no TypeScript-only syntax: tests load this file straight from Node.

/** Chat languages on the four sites. "fil" is Filipino written the way most members chat (Taglish). */
export const CHAT_LANGS = ["en", "fil", "ceb"] as const;
export type ChatLang = (typeof CHAT_LANGS)[number];
export const isChatLang = (v: unknown): v is ChatLang => v === "en" || v === "fil" || v === "ceb";

/** The cookie that keeps a member's chat language on this device (all four sites use the same name). */
export const CHAT_LANG_COOKIE = "chat_lang";

/** Google's language codes for our chat languages. */
export const GOOGLE_CODE: Record<ChatLang, string> = { en: "en", fil: "tl", ceb: "ceb" };

/** The longest message the button translates (the chats allow 2,000 characters; this leaves room for markers). */
export const TRANSLATE_MAX = 2000;

/** How many translations one member may ask for, per server, in TRANSLATE_WINDOW_MS (keeps the monthly bill small). */
export const TRANSLATE_PER_WINDOW = 40;
export const TRANSLATE_WINDOW_MS = 10 * 60 * 1000;

// Pieces that must never change. Order matters: emails and links first (they contain dots and digits), then
// money with a peso sign or word, then anything else with a digit in it (phone numbers, references, quantities,
// dates, times, order numbers), joined with the spaces or dashes inside them ("0917 123 4567", "ORD-2026-0042").
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"']+|\b[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|ph|org|net|gov|edu|io|app|shop|store|biz|info|me|co)(?:\.[a-z]{2})?(?:\/[^\s<>"']*)?/gi;
const EMAIL_RE = /\b[\w.+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+\b/gi;
const MENTION_RE = new RegExp(String.raw`(?<![\w@])@[\p{L}\p{N}_.]{2,40}`, "gu");
const MONEY_RE = /(?:₱|PHP|Php|php|P)\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:k|K|M))?|\d[\d,]*(?:\.\d+)?\s?(?:pesos?|piso|php|PHP)\b/g;
// A "word" with a digit in it, plus the run of such words joined by one space, dash, slash or dot.
const DIGIT_WORD = String.raw`[#+]?(?:[\p{L}\p{N}]+[-_/#.])*[\p{L}\p{N}]*\p{N}[\p{L}\p{N}#:/.,_-]*`;
const DIGITS_RE = new RegExp(`${DIGIT_WORD}(?:[ \\-/](?=[#+]?[\\p{L}\\p{N}]*\\p{N})${DIGIT_WORD})*`, "gu");

// Built with new RegExp so TypeScript targets older than ES2018 accept them.
const TRAILING = new RegExp(String.raw`[.,:;!?)\]}'"]+$`, "u");
const ANY_DIGIT = new RegExp(String.raw`\p{N}`, "u");
const ANY_LETTER = new RegExp(String.raw`\p{L}`, "u");

export type Kept = { text: string; pieces: string[] };

/** Trailing sentence punctuation is not part of a number or link ("Call 0917 123 4567." keeps the full stop out). */
function trimEnd(s: string): string {
  return s.replace(TRAILING, "");
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function decodeHtml(s: string): string {
  return s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

/** Finds the protected pieces: [start, end) ranges in `text`, not overlapping, in order. */
export function protectedRanges(text: string): [number, number][] {
  const taken: [number, number][] = [];
  const free = (a: number, b: number) => taken.every(([x, y]) => b <= x || a >= y);
  for (const re of [EMAIL_RE, URL_RE, MENTION_RE, MONEY_RE, DIGITS_RE]) {
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const piece = trimEnd(m[0]);
      if (!piece) { if (m[0] === "") re.lastIndex++; continue; }
      const a = m.index, b = m.index + piece.length;
      if (free(a, b)) taken.push([a, b]);
    }
  }
  return taken.sort((p, q) => p[0] - q[0]);
}

/** The text to send: HTML, with each protected piece replaced by a marker Google is told not to translate. */
export function keepSafe(text: string): Kept {
  const pieces: string[] = [];
  let out = "";
  let at = 0;
  for (const [a, b] of protectedRanges(text)) {
    out += escapeHtml(text.slice(at, a));
    pieces.push(text.slice(a, b));
    out += `<span translate="no" class="notranslate">[[${pieces.length}]]</span>`;
    at = b;
  }
  out += escapeHtml(text.slice(at));
  return { text: out.replace(/\r?\n/g, "<br>"), pieces };
}

/**
 * Puts the kept pieces back into Google's answer. Returns null when the answer can't be trusted: a marker is missing,
 * repeated, or unknown, or a digit appears that isn't inside a kept piece (a number Google invented or changed).
 */
export function putBack(translatedHtml: string, pieces: string[]): string | null {
  // Markers come back inside their span, sometimes with spaces added around the brackets.
  const seen = new Map<number, number>();
  const plain = decodeHtml(translatedHtml.replace(/<span[^>]*>\s*(\[\[\s*\d+\s*\]\])\s*<\/span>/gi, "$1"));
  const withMarks = plain.replace(/\[\[\s*(\d+)\s*\]\]/g, (_, n) => {
    const i = Number(n);
    seen.set(i, (seen.get(i) ?? 0) + 1);
    return `\u0000${i}\u0000`;
  });
  if (seen.size !== pieces.length) return null;
  for (let i = 1; i <= pieces.length; i++) if (seen.get(i) !== 1) return null;
  // Outside the markers there must be no digits at all: every number in the original was kept.
  if (ANY_DIGIT.test(withMarks.replace(/\u0000\d+\u0000/g, ""))) return null;
  return withMarks.replace(/\u0000(\d+)\u0000/g, (_, n) => pieces[Number(n) - 1]).trim();
}

/** Final check before showing a translation: every kept piece is there exactly as written. */
export function keptIntact(original: string, translated: string): boolean {
  return protectedRanges(original).every(([a, b]) => translated.includes(original.slice(a, b)));
}

export type TranslateResult =
  | { ok: true; text: string; from: string | null; same: boolean }
  | { ok: false; code: "off" | "empty" | "too_long" | "failed" | "unsafe" };

/**
 * Asks Google Cloud Translation (Basic, v2) for one message. `key` is the server's GOOGLE_TRANSLATE_API_KEY and never
 * reaches the browser. `endpoint` exists only so tests can use a stand-in; production uses Google's address.
 */
export async function translateText(
  body: string, target: ChatLang, key: string | undefined,
  opts: { fetchImpl?: typeof fetch; endpoint?: string; timeoutMs?: number } = {},
): Promise<TranslateResult> {
  if (!key) return { ok: false, code: "off" };
  const text = (body ?? "").trim();
  if (!text) return { ok: false, code: "empty" };
  if (text.length > TRANSLATE_MAX) return { ok: false, code: "too_long" };
  const kept = keepSafe(text);
  // Nothing but numbers, links and the like: nothing to translate, and nothing is sent.
  if (!ANY_LETTER.test(kept.text.replace(/<span[^>]*>\[\[\d+\]\]<\/span>/g, "").replace(/&[a-z#0-9]+;|<br>/gi, ""))) {
    return { ok: true, text, from: null, same: true };
  }
  const f = opts.fetchImpl ?? fetch;
  const url = `${opts.endpoint ?? "https://translation.googleapis.com/language/translate/v2"}?key=${encodeURIComponent(key)}`;
  let res: Response;
  try {
    res = await f(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: kept.text, target: GOOGLE_CODE[target], format: "html" }),
      cache: "no-store",
      signal: AbortSignal.timeout(opts.timeoutMs ?? 8000),
    } as RequestInit);
  } catch {
    return { ok: false, code: "failed" };
  }
  if (!res.ok) return { ok: false, code: "failed" };
  const json = (await res.json().catch(() => null)) as { data?: { translations?: { translatedText?: string; detectedSourceLanguage?: string }[] } } | null;
  const t = json?.data?.translations?.[0];
  if (!t || typeof t.translatedText !== "string") return { ok: false, code: "failed" };
  const from = typeof t.detectedSourceLanguage === "string" ? t.detectedSourceLanguage.toLowerCase().slice(0, 8) : null;
  const same = from !== null && (from === GOOGLE_CODE[target] || (target === "fil" && from === "fil"));
  if (same) return { ok: true, text, from, same: true };
  const back = putBack(t.translatedText, kept.pieces);
  if (back === null || !back || !keptIntact(text, back)) return { ok: false, code: "unsafe" };
  return { ok: true, text: back, from, same: false };
}

/** Our name for a language Google detected (shown as "Translated from Bisaya"). */
export function languageName(code: string | null): string {
  if (!code) return "?";
  const c = code.toLowerCase();
  if (c === "en") return "English";
  if (c === "tl" || c === "fil") return "Filipino";
  if (c === "ceb") return "Bisaya";
  if (c === "hil") return "Hiligaynon";
  if (c === "ilo") return "Ilocano";
  if (c === "war") return "Waray";
  if (c.startsWith("zh")) return "Chinese";
  if (c === "ko") return "Korean";
  if (c === "ja") return "Japanese";
  if (c === "es") return "Spanish";
  return c.toUpperCase();
}

/**
 * A small per-server limit on how many translations one member asks for. Servers restart and scale, so this is a
 * brake on runaway costs, not a security boundary (the Google key's own quota is the hard cap; see the report).
 */
export function makeLimiter(max = TRANSLATE_PER_WINDOW, windowMs = TRANSLATE_WINDOW_MS) {
  const hits = new Map<string, number[]>();
  return (who: string, now = Date.now()): boolean => {
    const list = (hits.get(who) ?? []).filter((t) => now - t < windowMs);
    if (list.length >= max) { hits.set(who, list); return false; }
    list.push(now);
    hits.set(who, list);
    if (hits.size > 5000) for (const k of hits.keys()) { hits.delete(k); if (hits.size <= 4000) break; }
    return true;
  };
}

/** Reads the chat language from a Cookie header value (or the site language cookie, "lang", as a fallback). */
export function chatLangFromCookies(get: (name: string) => string | undefined): ChatLang {
  const c = get(CHAT_LANG_COOKIE);
  if (isChatLang(c)) return c;
  return get("lang") === "fil" ? "fil" : "en";
}
