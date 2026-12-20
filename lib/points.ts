// FLAME PH reward points on NegosyoDepot (Step 11). FLAME PH keeps the only balance; NegosyoDepot reports events and
// shows the member their own balance, level and invite link. Pure functions, no imports, so tests can run them.

/** What each event is called in the "+20 points" message. The points themselves come from FLAME PH's answer. */
export const POINT_EVENT_LABELS: Record<string, string> = {
  first_listing_approved: "your first listing was approved",
  quote_answered_fast: "you answered a quote request within 48 hours",
  deal_confirmed: "a deal was confirmed by both sides",
};

/** FLAME PH's rules, shown on the Me page (must match FLAME PH's SITE_POINTS). */
export const POINT_TIPS = [
  { points: 30, text: "Your first listing gets approved" },
  { points: 20, text: "A deal is confirmed by both sides (accepted quote, accepted offer or agreed consult)" },
  { points: 5, text: "You answer a quote request within 48 hours (up to 10 a month)" },
  { points: 50, text: "A friend you invited gets their first listing approved" },
];

export type OutboxRow = { id: number; event_type: string; source_id: string; idem_key: string; action: "earn" | "void"; voids: string | null };
export type PointEvent = { key: string; sub: string; type: string; source: string } | { key: string; sub: string; void: true };

/** The event as FLAME PH expects it. A void names the key of the event it takes back. */
export function toPointEvent(row: OutboxRow, sub: string): PointEvent {
  return row.action === "void" && row.voids ? { key: row.voids, sub, void: true } : { key: row.idem_key, sub, type: row.event_type, source: row.source_id };
}

const FINAL = ["added", "duplicate", "capped", "voided", "already", "missing", "invalid", "off", "unknown_member", "skipped"];
/** FLAME PH's answer for one event, as kept in the outbox: anything unexpected is "failed" and is tried again. */
export function pointOutcome(result: unknown, points: unknown): { result: string; points: number } {
  const r = typeof result === "string" && FINAL.includes(result) ? result : "failed";
  return { result: r, points: r === "added" ? Math.max(0, Math.min(1000, Math.floor(Number(points) || 0))) : 0 };
}

const CODE = /^FP-\d{1,10}$/;
export const SITE = "https://www.negosyodepot.com";
export const REDEEM = "https://www.flameph.org/account/rewards";

/** The member's invite link: NegosyoDepot's home page with their FLAME PH member code. Joining from there counts. */
export const inviteLink = (code: unknown) => (typeof code === "string" && CODE.test(code) ? `${SITE}/?ref=${code}` : null);
export const validRef = (v: unknown): v is string => typeof v === "string" && CODE.test(v.toUpperCase());

type Level = { name?: unknown; step?: unknown; of?: unknown; next?: unknown; toNext?: unknown; min?: unknown; nextMin?: unknown };
/** Only these fields of FLAME PH's answer reach the browser. */
export function cleanPoints(a: { found?: unknown; balance?: unknown; earned?: unknown; level?: Level; fromSite?: unknown; code?: unknown } | null) {
  if (!a || a.found !== true) return null;
  const n = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));
  const s = (v: unknown, max = 40) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const code = typeof a.code === "string" && CODE.test(a.code) ? a.code : null;
  const earned = n(a.earned), min = n(a.level?.min), nextMin = n(a.level?.nextMin);
  // How far along to the next level, 0-100 (100 at the top level).
  const progress = nextMin > min ? Math.min(100, Math.round(((earned - min) / (nextMin - min)) * 100)) : 100;
  return {
    balance: n(a.balance), earned, fromSite: n(a.fromSite),
    level: { name: s(a.level?.name) ?? "Ka-FLAME Starter", step: n(a.level?.step) || 1, of: n(a.level?.of) || 5, next: s(a.level?.next), toNext: n(a.level?.toNext), progress: Math.max(0, progress) },
    code, invite: inviteLink(code), redeem: REDEEM,
  };
}
