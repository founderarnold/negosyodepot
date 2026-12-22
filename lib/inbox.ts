// The Inbox's rules: which conversations exist, what each thing that happened is called, the filters, and the short
// alert FLAME PH gets. Pure functions with no imports, so tests run them directly (tests/inbox-lib.mjs).
// The labels here and in public/inbox.js say the same thing in the same words.

export const THREAD_KINDS = ["franchise_lead", "deal_room", "supplier_request", "requirement_quote", "service_consult"] as const;
export type ThreadKind = (typeof THREAD_KINDS)[number];
export const isThreadKind = (v: unknown): v is ThreadKind => typeof v === "string" && (THREAD_KINDS as readonly string[]).includes(v);
export const isId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** What happened, in plain words: [label in the Inbox, title of the FLAME PH alert]. */
export const EVENTS: Record<string, [string, string]> = {
  inquiry: ["Franchise inquiry", "New franchise inquiry"],
  call_request: ["Discovery call request", "New discovery call request"],
  reply: ["Reply from the franchisor", "Reply to your franchise inquiry"],
  deal_request: ["Deal room request", "New deal room request"],
  deal_approved: ["Deal room approved", "Your deal room request was approved"],
  deal_declined: ["Deal room declined", "Your deal room request was declined"],
  deal_withdrawn: ["Request withdrawn", "A deal room request was withdrawn"],
  deal_closed: ["Deal room closed", "A deal room was closed"],
  deal_question: ["Question in the deal room", "New question in a deal room"],
  deal_answer: ["Answer in the deal room", "New answer in a deal room"],
  offer: ["Offer", "New offer in a deal room"],
  offer_accepted: ["Offer accepted", "Your offer was accepted"],
  offer_declined: ["Offer declined", "Your offer was declined"],
  offer_withdrawn: ["Offer withdrawn", "An offer was withdrawn"],
  rfq: ["Request for quotation", "New request for quotation"],
  sample_request: ["Sample request", "New sample request"],
  rfq_answered: ["Supplier answered", "Your RFQ was answered"],
  rfq_declined: ["Supplier declined", "Your RFQ was declined"],
  rfq_closed: ["Request closed", "An RFQ was closed"],
  quote: ["Quote", "New quote on your buying requirement"],
  quote_updated: ["Quote updated", "A quote on your requirement was updated"],
  quote_accepted: ["Quote accepted", "Your quote was accepted"],
  quote_not_chosen: ["Quote not chosen", "Your quote was not chosen"],
  quote_withdrawn: ["Quote withdrawn", "A quote was withdrawn"],
  quote_message: ["Message about the quote", "New message about a quote"],
  consult: ["Consult request", "New consult request"],
  consult_agreed: ["Agreed to go ahead", "Your consult: agreed to go ahead"],
  consult_declined: ["Consult declined", "Your consult request was declined"],
  consult_closed: ["Consult closed", "A consult was closed"],
  consult_message: ["Message about the consult", "New message about a consult"],
};
/** Franchise stage changes are stage_<stage>. */
const STAGES: Record<string, string> = { inquiry: "Inquiry", call: "Discovery call", site_check: "Site check", offer: "Offer", signed: "Signed", lost: "Closed" };

export function eventLabel(event: string): string {
  if (event.startsWith("stage_")) return `Moved to: ${STAGES[event.slice(6)] ?? "a new stage"}`;
  return EVENTS[event]?.[0] ?? "Update";
}
export function alertTitle(event: string): string {
  if (event.startsWith("stage_")) return "Update on your franchise inquiry";
  return EVENTS[event]?.[1] ?? "New update on NegosyoDepot";
}

/** Filters: everything, unread, or one kind of conversation; and buying or selling. */
export const FILTERS = ["all", "unread", "inquiries", "rfqs", "quotes", "offers", "deals"] as const;
export type Filter = (typeof FILTERS)[number];
export type Thread = { thread_kind: string; thread_id: string; side: string; unread: number; has_offer: boolean; last_at: string };
export function matches(t: Thread, f: Filter, side: string): boolean {
  if (side && side !== "all" && t.side !== side) return false;
  switch (f) {
    case "unread": return t.unread > 0;
    case "inquiries": return t.thread_kind === "franchise_lead" || t.thread_kind === "service_consult";
    case "rfqs": return t.thread_kind === "supplier_request";
    case "quotes": return t.thread_kind === "requirement_quote";
    case "offers": return t.has_offer;
    case "deals": return t.thread_kind === "deal_room";
    default: return true;
  }
}

// Words that look like links are left out of alerts (FLAME PH refuses them, so nobody can be sent elsewhere).
const LINKY = /(https?:|www\.|\.(com|org|net|ph|io|co)\b|@|<|>)/i;

/** The alert FLAME PH gets for one thing that happened: title, one line, and the Inbox page to open. No message text. */
export function alertFor(row: { id: number | string; recipient: string; event: string; thread_kind: string; thread_id: string; title: string | null }, from: string) {
  const listing = String(row.title ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  const on = listing && !LINKY.test(listing) ? `On “${listing}”. ` : "";
  return {
    sub: row.recipient,
    from,
    ref: `nd-inbox-${row.id}`,
    title: alertTitle(row.event),
    text: `${on}Open NegosyoDepot to read it.`,
    path: isThreadKind(row.thread_kind) && isId(row.thread_id) ? `/#/inbox/${row.thread_kind}/${row.thread_id.toLowerCase()}` : "/#/inbox",
  };
}

/** What FLAME PH answered for one alert: sent (shown or already there), skipped (never try again) or failed (try later). */
export function alertOutcome(result: unknown): "sent" | "skipped" | "failed" {
  if (result === "added" || result === "duplicate") return "sent";
  if (result === "invalid" || result === "off" || result === "unknown_member" || result === "skipped" || result === "limited") return "skipped";
  return "failed";
}

// ---- One inbox (FLAME PH Chat, Phase 2): rows for flameph.org/messages. No message text, no names. ----
const KIND_TITLES: Record<string, string> = {
  franchise_lead: "Franchise inquiry", deal_room: "Deal room", supplier_request: "Supplier request",
  requirement_quote: "Quote", service_consult: "Consult",
};
const chatTitle = (title: unknown, kind: string) => {
  const t = String(title ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
  return t && !LINKY.test(t) ? t : KIND_TITLES[kind] ?? "NegosyoDepot";
};

/** The member's own conversations, with the exact unread counts this site knows (sent when they use their Inbox). */
export function ownChatRows(threads: { thread_kind: string; thread_id: string; side?: string; title?: string | null; unread?: number; last_at: string }[], sub: string) {
  return threads.filter((t) => isThreadKind(t.thread_kind) && isId(t.thread_id)).slice(0, 20).map((t) => ({
    sub,
    ref: `${t.thread_kind}:${t.thread_id}`,
    kind: t.thread_kind,
    title: chatTitle(t.title, t.thread_kind),
    path: `/#/inbox/${t.thread_kind}/${t.thread_id}`,
    business: t.side === "selling",
    unread: Math.max(0, Math.min(999, Math.floor(Number(t.unread) || 0))),
    last_at: new Date(t.last_at).toISOString(),
  }));
}

/**
 * "This many more" rows for the other members, one per conversation, from the alerts just sent. This site can't read
 * another member's unread count, so FLAME PH adds these to the count it has (the exact count is sent again the next
 * time that member uses their Inbox here).
 */
export function addChatRows(rows: { recipient: string; thread_kind: string; thread_id: string; title: string | null }[], now = new Date()) {
  const by = new Map<string, { sub: string; ref: string; kind: string; title: string; path: string; unread: number; add: true; last_at: string }>();
  for (const r of rows) {
    if (!isThreadKind(r.thread_kind) || !isId(r.thread_id) || !r.recipient) continue;
    const key = `${r.recipient}|${r.thread_kind}:${r.thread_id}`;
    const had = by.get(key);
    if (had) { had.unread = Math.min(20, had.unread + 1); continue; }
    by.set(key, { sub: r.recipient, ref: `${r.thread_kind}:${r.thread_id}`, kind: r.thread_kind, title: chatTitle(r.title, r.thread_kind),
      path: `/#/inbox/${r.thread_kind}/${r.thread_id}`, unread: 1, add: true, last_at: now.toISOString() });
  }
  return [...by.values()].slice(0, 20);
}
