import "server-only";
import { dbCall, type DbConfig } from "@/lib/listings-db";
import { hubCall } from "@/lib/sso";
import { alertFor, alertOutcome } from "@/lib/inbox";

type Taken = { id: number; recipient: string; event: string; thread_kind: string; thread_id: string; title: string | null };

/**
 * Sends the FLAME PH alerts for things this member just did (a quote, an offer, a message) to the other member's
 * FLAME PH Inbox, through flameph.org's signed /api/ecosystem/site-alerts. Runs on this server after the answer has
 * gone back to the browser (next/server `after`), so pages never wait for it. Only the other member's private code,
 * what happened, the listing title and a link to the Inbox leave; the message itself never does.
 * Failures are kept and tried again the next time this member does something or opens the Inbox (up to 5 times,
 * within 3 days). Never throws.
 */
export async function sendInboxAlerts(cfg: DbConfig, sub: string | undefined): Promise<void> {
  if (!sub) return;
  try {
    const took = await dbCall<Taken[]>(cfg, "/rpc/take_inbox_alerts", { subject: sub, method: "POST", body: { p_limit: 10 } });
    const rows = took.ok && Array.isArray(took.data) ? took.data : [];
    if (!rows.length) return;
    const alerts = rows.map((r) => alertFor(r, sub));
    const res = await hubCall<{ results?: { ref?: string; result?: string }[] }>("/api/ecosystem/site-alerts", "site-alert", { alerts }, 6000);
    const byRef = new Map((res?.results ?? []).map((x) => [x.ref, x.result]));
    const sent: number[] = [], failed: number[] = [], skipped: number[] = [];
    rows.forEach((r, i) => {
      const outcome = res ? alertOutcome(byRef.get(alerts[i].ref)) : "failed";
      (outcome === "sent" ? sent : outcome === "skipped" ? skipped : failed).push(r.id);
    });
    await dbCall(cfg, "/rpc/finish_inbox_alerts", { subject: sub, method: "POST", body: { p_sent: sent, p_failed: failed, p_skipped: skipped } });
  } catch {
    // The rows stay 'sending' and are picked up again after 5 minutes.
  }
}
