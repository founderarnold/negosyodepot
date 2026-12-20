import "server-only";
import { dbCall, type DbConfig } from "@/lib/listings-db";
import { hubCall } from "@/lib/sso";
import { cleanPoints, pointOutcome, toPointEvent, type OutboxRow } from "@/lib/points";

/**
 * Sends this member's waiting point events (a first listing approved, a quick quote, a confirmed deal) to flameph.org's
 * signed /api/ecosystem/point-events, and keeps FLAME PH's answer. Runs on this server only, usually after the answer
 * has gone back to the browser (next/server `after`). Each event has a key that never changes, so sending twice can't
 * count twice. Failures stay in the outbox and are tried again later (up to 8 times, within 30 days). Never throws.
 */
export async function sendPointEvents(cfg: DbConfig, sub: string | undefined): Promise<void> {
  if (!sub) return;
  try {
    const took = await dbCall<OutboxRow[]>(cfg, "/rpc/take_point_events", { subject: sub, method: "POST", body: { p_limit: 10 } });
    const rows = took.ok && Array.isArray(took.data) ? took.data : [];
    if (!rows.length) return;
    const res = await hubCall<{ results?: { result?: string; points?: number }[] }>("/api/ecosystem/point-events", "point-event", { events: rows.map((r) => toPointEvent(r, sub)) }, 6000);
    const results = rows.map((r, i) => ({ id: r.id, ...pointOutcome(res?.results?.[i]?.result, res?.results?.[i]?.points) }));
    await dbCall(cfg, "/rpc/finish_point_events", { subject: sub, method: "POST", body: { p_results: results } });
  } catch {
    // The rows stay 'sending' and are picked up again after 5 minutes.
  }
}

/** Newly accepted points for the "+20 points" message, each given once. */
export async function takePointToasts(cfg: DbConfig, sub: string): Promise<{ event_type: string; points: number }[]> {
  const r = await dbCall<{ event_type: string; points: number }[]>(cfg, "/rpc/take_point_toasts", { subject: sub, method: "POST", body: {}, waitMs: 3000 });
  return r.ok && Array.isArray(r.data) ? r.data.filter((x) => Number(x.points) > 0).slice(0, 10) : [];
}

/** The member's own FLAME PH balance, level and member code (for their invite link), read through a signed call. */
export async function readPoints(sub: string) {
  return cleanPoints(await hubCall("/api/ecosystem/points", "points", { sub }, 4000));
}
