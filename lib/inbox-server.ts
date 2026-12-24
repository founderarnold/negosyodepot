import "server-only";
import { dbCall, type DbConfig } from "@/lib/listings-db";
import { hubCall } from "@/lib/sso";
import { addChatRows, alertFor, alertOutcome, ownChatRows } from "@/lib/inbox";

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
    // One inbox: the conversations these alerts are about move to the top of each member's FLAME PH Messages.
    const delivered = rows.filter((r) => sent.includes(r.id));
    if (delivered.length) await sendChatRows(addChatRows(delivered));
    // This member just did something (a reply, a quote, an offer): that counts as reading the conversation
    // (20261227000001), so send their own exact counts too and their FLAME PH "All chats" number goes down at once
    // (owner, 23 Dec 2026: "users have replied already but the unread messages are still up").
    await syncOwnChats(cfg, sub);
  } catch {
    // The rows stay 'sending' and are picked up again after 5 minutes.
  }
}

type Own = { thread_kind: string; thread_id: string; side?: string; title?: string | null; unread?: number; last_at: string };

/**
 * One inbox (FLAME PH Chat, Phase 2): sends this member's own newest conversations, with their exact unread counts, to
 * flameph.org/messages. Runs after the Inbox answer has gone back. Only titles, links and counts; never the messages.
 * `threads`: the list just read for the member, if any (saves a second read). Never throws.
 */
export async function syncOwnChats(cfg: DbConfig, sub: string | undefined, threads?: Own[]): Promise<void> {
  if (!sub) return;
  try {
    let list = threads;
    if (!list) {
      const r = await dbCall<Own[]>(cfg, "/my_inbox?select=thread_kind,thread_id,side,title,unread,last_at&order=last_at.desc&limit=20", { subject: sub });
      list = r.ok && Array.isArray(r.data) ? r.data : [];
    }
    const rows = ownChatRows(list, sub);
    if (rows.length) await sendChatRows(rows);
  } catch {
    /* FLAME PH is a nice-to-have here */
  }
}

/**
 * Sends chat rows to FLAME PH's one inbox and writes one server log line when any of them did not arrive (owner, 24 Dec
 * 2026: "write down every chat report that fails, and why"). The line has only the chat ids and FLAME PH's answer:
 * never names, titles or message text. Never throws.
 */
export async function sendChatRows(rows: { ref: string }[]): Promise<void> {
  const res = await hubCall<{ results?: { ref?: string; result?: string }[] }>("/api/ecosystem/chat-threads", "chat-thread", { threads: rows }, 6000);
  const problem = chatReportProblem(rows.map((r) => r.ref), res);
  if (problem) console.error(problem);
}

/** The log line for a chat report that did not fully arrive, or null when every chat was saved (or already up to date). */
export function chatReportProblem(refs: string[], res: { results?: { ref?: string; result?: string }[] } | null): string | null {
  if (!res) return `FLAME PH chat report failed: no answer (key missing, FLAME PH unreachable or refused) for ${refs.length} chat(s): ${refs.slice(0, 5).join(" ")}`;
  const bad = (res.results ?? []).filter((x) => x.result !== "saved" && x.result !== "unchanged");
  return bad.length ? `FLAME PH chat report not saved: ${bad.slice(0, 5).map((x) => `${x.ref}=${x.result}`).join(" ")}` : null;
}
