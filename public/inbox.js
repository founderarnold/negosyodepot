/*
 * One Inbox for every conversation (uses window.NDFranchise from franchise.js for the shared helpers).
 *   #/inbox                      Franchise inquiries, RFQs and sample requests, quotes on buying requirements, consults
 *                                with professionals, deal-room requests, messages and offers, newest first. Each one is
 *                                tied to its listing or requirement and shows what happened last and how many are new.
 *                                ?f=all|unread|inquiries|rfqs|quotes|offers|deals|archived  ?side=all|buying|selling
 *                                ?q=words  searches the listing names and what happened last.
 * Pin, mute and archive (Phase 3, 22 Dec 2026) are kept on this device (localStorage nd_inbox_prefs_v1): pinned
 * conversations stay on top, muted ones make no sound, archived ones leave the list until something new happens.
 * The messages themselves are never changed here: NegosyoDepot keeps deal, quote and consult messages as a record.
 *   #/inbox/<kind>/<id>          One conversation: what happened, in order, and "Open the conversation" on its own page
 *                                (the deal room, the quote, the consult...). Opening it marks it read.
 * Phones: the list, with filters in a bottom sheet; a conversation opens on its own screen. From 600px: list and
 * conversation side by side. From 1024px: filters, list and conversation.
 * The Inbox tab in the tab bar shows how many are new. FLAME PH also gets a short alert for each new thing (sent by
 * NegosyoDepot's server, see lib/inbox-server.ts), so members who check flameph.org's Inbox see it there too. The
 * message itself stays on NegosyoDepot.
 */
(() => {
  const F = window.NDFranchise;
  if (!F || typeof infoPage !== "function") return;
  const { esc, api, signInPrompt, pageHead } = F;
  const COUNT_KEY = "nd_inbox_unread_v1";
  const PREFS_KEY = "nd_inbox_prefs_v1";
  const signedIn = () => window.NegosyoDepotAuth?.signedIn === true;
  const say = (text) => { if (typeof toast === "function") toast(text); };
  const query = () => new URLSearchParams(location.hash.split("?").slice(1).join("?"));
  const isId = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ""));
  const wide = () => window.matchMedia("(min-width:600px)").matches;

  // ---- Labels (same words as lib/inbox.ts) ----
  const KINDS = {
    franchise_lead: "Franchise inquiry", deal_room: "Deal room", supplier_request: "RFQ or sample",
    requirement_quote: "Quote", service_consult: "Consult",
  };
  const EVENTS = {
    inquiry: "Franchise inquiry", call_request: "Discovery call request", reply: "Reply from the franchisor",
    deal_request: "Deal room request", deal_approved: "Deal room approved", deal_declined: "Deal room declined",
    deal_withdrawn: "Request withdrawn", deal_closed: "Deal room closed", deal_question: "Question in the deal room",
    deal_answer: "Answer in the deal room", offer: "Offer", offer_accepted: "Offer accepted", offer_declined: "Offer declined",
    offer_withdrawn: "Offer withdrawn", rfq: "Request for quotation", sample_request: "Sample request",
    rfq_answered: "Supplier answered", rfq_declined: "Supplier declined", rfq_closed: "Request closed", quote: "Quote",
    quote_updated: "Quote updated", quote_accepted: "Quote accepted", quote_not_chosen: "Quote not chosen",
    quote_withdrawn: "Quote withdrawn", quote_message: "Message about the quote", consult: "Consult request",
    consult_agreed: "Agreed to go ahead", consult_declined: "Consult declined", consult_closed: "Consult closed",
    consult_message: "Message about the consult",
  };
  const STAGES = { inquiry: "Inquiry", call: "Discovery call", site_check: "Site check", offer: "Offer", signed: "Signed", lost: "Closed" };
  const eventLabel = (e) => (String(e).startsWith("stage_") ? `Moved to: ${STAGES[e.slice(6)] || "a new stage"}` : EVENTS[e] || "Update");
  const FILTERS = [["all", "All"], ["unread", "Unread"], ["inquiries", "Inquiries"], ["rfqs", "RFQs"], ["quotes", "Quotes"], ["offers", "Offers"], ["deals", "Deal rooms"], ["archived", "Archived"]];

  // ---- Pin, mute, archive (this device) ----
  const keyOf = (t) => `${t.thread_kind}/${t.thread_id}`;
  const readPrefs = () => { try { const v = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; } };
  const prefOf = (t) => readPrefs()[keyOf(t)] || {};
  const setPref = (t, change) => {
    const all = readPrefs();
    const next = { ...(all[keyOf(t)] || {}), ...change };
    Object.keys(next).forEach((k) => { if (!next[k]) delete next[k]; });
    if (Object.keys(next).length) all[keyOf(t)] = next; else delete all[keyOf(t)];
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(all)); } catch { /* private mode */ }
  };
  const isPinned = (t) => !!prefOf(t).pinned;
  const isMuted = (t) => !!prefOf(t).muted;
  // Archived until something newer happens in it (then it comes back, like other chat apps).
  const isArchived = (t) => { const a = prefOf(t).archived; return !!a && !(t.last_at && Date.parse(t.last_at) > Date.parse(a)); };
  const searchText = (t) => `${t.title || ""} ${KINDS[t.thread_kind] || ""} ${eventLabel(t.last_event)} ${t.side === "selling" ? "selling" : "buying"}`.toLowerCase();
  const order = (rows) => rows.map((t, i) => [t, i]).sort((a, b) => (isPinned(b[0]) - isPinned(a[0])) || (a[1] - b[1])).map(([t]) => t);
  const SIDES = [["all", "Buying and selling"], ["buying", "Buying"], ["selling", "Selling"]];
  const matches = (t, f, side, q = "") => {
    if (side && side !== "all" && t.side !== side) return false;
    if (q && !q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => searchText(t).includes(w))) return false;
    if (f === "archived") return isArchived(t);
    if (isArchived(t) && !q) return false;
    if (f === "unread") return t.unread > 0;
    if (f === "inquiries") return t.thread_kind === "franchise_lead" || t.thread_kind === "service_consult";
    if (f === "rfqs") return t.thread_kind === "supplier_request";
    if (f === "quotes") return t.thread_kind === "requirement_quote";
    if (f === "offers") return !!t.has_offer;
    if (f === "deals") return t.thread_kind === "deal_room";
    return true;
  };
  const filtersFrom = (q) => {
    const f = q.get("f"), side = q.get("side");
    const words = String(q.get("q") || "").replace(/\s+/g, " ").trim().slice(0, 80);
    return { f: FILTERS.some(([k]) => k === f) ? f : "all", side: SIDES.some(([k]) => k === side) ? side : "all", q: words };
  };
  const toQuery = (x) => { const p = new URLSearchParams(); if (x.f !== "all") p.set("f", x.f); if (x.side !== "all") p.set("side", x.side); if (x.q) p.set("q", x.q); const s = p.toString(); return s ? `?${s}` : ""; };

  // Where each conversation lives (the pages that already hold its messages and actions).
  const conversationHref = (t) => {
    const buying = t.side === "buying";
    switch (t.thread_kind) {
      case "franchise_lead": return buying ? "#/franchise/inquiries" : "#/franchisor/leads";
      case "deal_room": return `#/deal-room/${encodeURIComponent(t.thread_id)}`;
      case "supplier_request": return buying ? "#/supplier/requests?view=sent" : "#/supplier/requests";
      case "requirement_quote": return t.requirement_id ? `#/requirements/${encodeURIComponent(t.requirement_id)}` : (buying ? "#/requirements" : "#/supplier/requirements");
      case "service_consult": return `#/consults/${encodeURIComponent(t.thread_id)}${buying ? "?view=sent" : ""}`;
      default: return "#/inbox";
    }
  };
  const listingHref = (t) => {
    if (!t.listing_id) return "";
    const id = encodeURIComponent(t.listing_id);
    if (t.thread_kind === "franchise_lead") return `#/franchise/listing/${id}`;
    if (t.thread_kind === "deal_room") return `#/buy-business/${id}`;
    if (t.thread_kind === "supplier_request" || (t.thread_kind === "requirement_quote" && t.side === "buying")) return `#/suppliers/${id}`;
    if (t.thread_kind === "service_consult") return `#/services/${id}`;
    return "";
  };
  const listingLabel = (t) => (t.thread_kind === "requirement_quote" ? (t.side === "buying" ? "See the supplier" : "") : t.thread_kind === "supplier_request" ? "See the supplier" : t.thread_kind === "service_consult" ? "See the package" : "See the listing");
  const when = (v) => {
    if (!v) return "";
    const d = new Date(v);
    const today = new Date();
    return d.toDateString() === today.toDateString()
      ? d.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" })
      : d.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
  };

  // ---- Unread count (tab bar badge and "Your next step") ----
  const cached = () => { try { return Math.max(0, Number(JSON.parse(localStorage.getItem(COUNT_KEY) || "{}").n) || 0); } catch { return 0; } };
  const paintBadges = (n) => {
    document.querySelectorAll("[data-nd-inbox-badge]").forEach((b) => { b.textContent = n > 99 ? "99+" : String(n); b.hidden = !n; });
    document.querySelectorAll("[data-nd-inbox-tab]").forEach((a) => a.setAttribute("aria-label", n ? `Inbox, ${n} new` : "Inbox"));
  };
  const setCount = (n) => {
    const v = Math.max(0, Number(n) || 0);
    const before = cached();
    try { localStorage.setItem(COUNT_KEY, JSON.stringify({ n: v, at: Date.now() })); } catch { /* private mode */ }
    paintBadges(v);
    // More unread than before: a new message arrived, so play the chat sound (chat-sound.js), unless it was in a muted one.
    if (v > before) newMessageSound();
    // The "Your next step" card mentions new messages, so redraw it when the number changes.
    if (before !== v && typeof window.NDNavShell?.refreshNextStep === "function") window.NDNavShell.refreshNextStep();
  };
  // With muted conversations, look at the list first: only new messages in conversations that are not muted make a sound.
  let loudUnread = null;
  const loudCount = (threads) => threads.reduce((n, t) => n + (isMuted(t) ? 0 : Number(t.unread) || 0), 0);
  const anyMuted = () => Object.values(readPrefs()).some((p) => p && p.muted);
  const newMessageSound = async () => {
    if (!anyMuted()) { window.NDChatSound?.play("message"); return; }
    const { status, body } = await api("/api/inbox");
    if (status !== 200 || !Array.isArray(body?.threads)) return;
    const loud = loudCount(body.threads);
    if (loudUnread === null || loud > loudUnread) { if (loud > 0) window.NDChatSound?.play("message"); }
    loudUnread = loud;
  };
  let lastAsk = 0;
  const refreshCount = async (force = false) => {
    if (!signedIn()) { paintBadges(0); return; }
    paintBadges(cached());
    if (!force && Date.now() - lastAsk < 60000) return;
    lastAsk = Date.now();
    const { status, body } = await api("/api/inbox?count=1");
    if (status === 200 && body?.configured !== false) setCount(body.unread);
  };

  // ---- Data ----
  let data = { configured: true, threads: [], loaded: false, error: "" };
  // FLAME PH Phase 7 Step 10: "Message on FLAME PH" / "Call on FLAME PH" (only when FLAME PH switched them on).
  let flame = null;
  const flameHref = (t, call) => `${flame.hub}/messages/link/negosyodepot/${encodeURIComponent(`${t.thread_kind}:${t.thread_id}`)}${call ? "?call=1" : ""}`;
  const flameLinks = (t) => (!flame || flame.links === "off" ? "" : `<div class="nd-ib-flame-links" data-nd-flame-links><p class="nd-ib-h3">Also on FLAME PH</p><div class="nd-fr-actions">`
    + `<a class="nd-fr-btn nd-fr-btn-soft" data-nd-flame-message href="${esc(flameHref(t, false))}" rel="noopener"><span aria-hidden="true">💬</span> Message on FLAME PH</a>`
    + (flame.calls !== "off" ? `<a class="nd-fr-btn" data-nd-flame-call href="${esc(flameHref(t, true))}" rel="noopener"><span aria-hidden="true">📞</span> Call on FLAME PH</a>` : "")
    + `</div><p class="nd-fr-hint">Opens your FLAME PH chat with the same person. Offers, quotes and deals stay here on NegosyoDepot.</p></div>`);
  const load = async () => {
    const { status, body } = await api("/api/inbox");
    flame = body?.flame && /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(String(body.flame.hub || "")) ? body.flame : null;
    data = { configured: body?.configured !== false, threads: Array.isArray(body?.threads) ? body.threads : [], loaded: true, error: status === 200 || body?.configured === false ? "" : body?.error || "The Inbox could not be loaded. Please try again." };
    if (status === 200) { loudUnread = loudCount(data.threads); setCount(body.unread); }
    return data;
  };
  const find = (kind, id) => data.threads.find((t) => t.thread_kind === kind && t.thread_id === id);

  // ---- Pieces ----
  const searchForm = (flt) => `<form class="nd-ib-search" role="search" data-nd-ib-search><label class="sr-only" for="ndIbQ">Search your Inbox</label>`
    + `<input id="ndIbQ" type="search" name="q" maxlength="80" value="${esc(flt.q)}" placeholder="Search your Inbox" autocomplete="off" enterkeyhint="search">`
    + `<button type="submit" class="nd-fr-btn nd-fr-btn-soft">Search</button>`
    + (flt.q ? `<a class="nd-fr-link nd-ib-clear" href="#/inbox${toQuery({ ...flt, q: "" })}">Clear</a>` : "") + `</form>`;
  const filterNav = (flt, id) => `<div class="nd-ib-filters"><p class="nd-ib-filter-title" id="${id}-show">Show</p><ul class="nd-ib-chips" aria-labelledby="${id}-show">`
    + FILTERS.map(([k, l]) => `<li><a class="nd-ib-chip" href="#/inbox${toQuery({ ...flt, f: k })}"${flt.f === k ? ' aria-current="true"' : ""} data-nd-ib-close>${esc(l)}</a></li>`).join("")
    + `</ul><p class="nd-ib-filter-title" id="${id}-side">Side</p><ul class="nd-ib-chips" aria-labelledby="${id}-side">`
    + SIDES.map(([k, l]) => `<li><a class="nd-ib-chip" href="#/inbox${toQuery({ ...flt, side: k })}"${flt.side === k ? ' aria-current="true"' : ""} data-nd-ib-close>${esc(l)}</a></li>`).join("")
    + `</ul></div>`;
  const active = (flt) => (flt.f !== "all" ? 1 : 0) + (flt.side !== "all" ? 1 : 0) + (flt.q ? 1 : 0);
  const card = (t, selected) => {
    const unread = Number(t.unread) || 0;
    const last = `${t.last_by_me ? "You: " : ""}${eventLabel(t.last_event)}`;
    return `<li><a class="nd-ib-card${unread ? " is-unread" : ""}" href="#/inbox/${esc(t.thread_kind)}/${esc(t.thread_id)}" data-nd-ib-open="${esc(t.thread_kind)}/${esc(t.thread_id)}"${selected ? ' aria-current="true"' : ""}>`
      + `<span class="nd-ib-card-top">${isPinned(t) ? `<span class="nd-ib-flag" title="Pinned"><span aria-hidden="true">📌</span><span class="sr-only">Pinned. </span></span>` : ""}${isMuted(t) ? `<span class="nd-ib-flag" title="Muted"><span aria-hidden="true">🔕</span><span class="sr-only">Muted. </span></span>` : ""}<span class="nd-ib-kind">${esc(KINDS[t.thread_kind] || "Conversation")}</span><span class="nd-ib-side-tag">${t.side === "selling" ? "Selling" : "Buying"}</span><span class="nd-ib-time">${esc(when(t.last_at))}</span></span>`
      + `<span class="nd-ib-title">${esc(t.title || "Untitled listing")}</span>`
      + `<span class="nd-ib-last">${esc(last)}${unread ? `<span class="nd-ib-new">${unread} new</span>` : ""}</span>`
      + (unread ? `<span class="sr-only">, ${unread} new</span>` : "")
      + `</a></li>`;
  };
  const emptyState = (flt) => (flt.f === "archived" && !flt.q && flt.side === "all"
    ? `<div class="nd-fr-empty"><p>No archived conversations. Archive one to tidy your list; it comes back when something new happens.</p><a class="nd-fr-link" href="#/inbox">Show all conversations</a></div>`
    : active(flt)
    ? `<div class="nd-fr-empty"><p>${flt.q ? `Nothing matches “${esc(flt.q)}”.` : "Nothing here with these filters."}</p><a class="nd-fr-link" href="#/inbox">Show all conversations</a></div>`
    : `<div class="nd-fr-note"><p><strong>No conversations yet.</strong> When you send or get an inquiry, an RFQ, a quote, a consult request, an offer or a deal-room message, it shows here, tied to its listing or requirement.</p>`
      + `<div class="nd-ib-starts"><a class="nd-fr-btn nd-fr-btn-soft" href="#/franchise">Ask about a franchise</a><a class="nd-fr-btn nd-fr-btn-soft" href="#/suppliers">Ask a supplier for a quote</a><a class="nd-fr-btn nd-fr-btn-soft" href="#/requirements/new">Post a buying requirement</a></div></div>`);
  const countLine = (shown) => {
    const total = data.threads.reduce((n, t) => n + (Number(t.unread) || 0), 0);
    return `<p class="nd-fb-count">${shown} ${shown === 1 ? "conversation" : "conversations"}${total ? ` · ${total} new` : ""}</p>`;
  };
  const listHtml = (flt, selected) => {
    if (!data.loaded) return `<p class="nd-fr-hint">Loading your Inbox…</p>`;
    if (!data.configured) return `<div class="nd-fr-note"><p><strong>Your Inbox opens when NegosyoDepot's database is switched on.</strong> Until then, inquiries and requests you make on this device are kept on the pages where you made them.</p></div>`;
    if (data.error) return `<div class="nd-fr-note nd-fr-note-warn" role="alert"><p>${esc(data.error)}</p><a class="nd-fr-link" href="#/inbox">Try again</a></div>`;
    const rows = order(data.threads.filter((t) => matches(t, flt.f, flt.side, flt.q)));
    return countLine(rows.length)
      + (rows.length ? `<ul class="nd-ib-list">${rows.map((t) => card(t, selected && t.thread_kind === selected.kind && t.thread_id === selected.id)).join("")}</ul>` : emptyState(flt));
  };
  const prefButtons = (t) => {
    const pinned = isPinned(t), muted = isMuted(t), archived = isArchived(t);
    const b = (act, on, label, icon) => `<button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-ib-pref="${act}" aria-pressed="${on}"><span aria-hidden="true">${icon}</span> ${label}</button>`;
    return `<div class="nd-ib-prefs" role="group" aria-label="Arrange this conversation">`
      + b("pin", pinned, pinned ? "Unpin" : "Pin to top", "📌") + b("mute", muted, muted ? "Unmute" : "Mute sounds", muted ? "🔔" : "🔕") + b("archive", archived, archived ? "Unarchive" : "Archive", "🗂️")
      + `</div><p class="nd-fr-hint">Pin, mute and archive are kept on this device.</p>`;
  };
  const detailHtml = (t, events) => {
    if (!t) return `<p class="nd-fr-empty">${data.loaded && data.threads.length ? "Choose a conversation to see what happened." : "Your conversations show here."}</p>`;
    const link = listingHref(t), lLabel = listingLabel(t);
    return `<p class="nd-ib-kind">${esc(KINDS[t.thread_kind] || "Conversation")} · ${t.side === "selling" ? "You are selling or supplying" : "You are buying or asking"}</p>`
      + `<h2 class="nd-fb-detail-title nd-ib-detail-title" tabindex="-1">${esc(t.title || "Untitled listing")}</h2>`
      + `<h3 class="nd-ib-h3">What happened</h3>`
      + (events === null ? `<p class="nd-fr-hint">Loading…</p>` : `<ol class="nd-ib-timeline">${(events.length ? events : [{ event: t.last_event, by_me: t.last_by_me, created_at: t.last_at }]).map((e) => `<li><span class="nd-ib-who">${e.by_me ? "You" : t.side === "selling" ? "The buyer" : "The other side"}</span><span>${esc(eventLabel(e.event))}</span><time datetime="${esc(e.created_at)}">${esc(when(e.created_at))}</time></li>`).join("")}</ol>`)
      + `<p class="nd-fr-hint">Messages, quotes and offers are read and answered on the conversation's own page.</p>`
      + `<div class="nd-fr-actions nd-ib-actions"><a class="nd-fr-btn" href="${conversationHref(t)}">Open the conversation</a>${link && lLabel ? `<a class="nd-fr-link" href="${link}">${lLabel}</a>` : ""}</div>`
      + flameLinks(t)
      + prefButtons(t)
      + (window.NDChat ? window.NDChat.picker() : "") // Chat language for conversations and Translate (Phase 6)
      + `<p class="nd-fr-advice">Payments happen directly between members. Get the price, scope and terms in writing, and get independent advice before you pay.</p>`;
  };

  // ---- Opening one conversation ----
  const openThread = async (kind, id, { focus = false } = {}) => {
    const t = find(kind, id);
    const pane = document.querySelector("[data-nd-ib-detail]");
    if (!pane) return;
    pane.innerHTML = detailHtml(t, t ? null : []);
    document.querySelectorAll(".nd-ib-card").forEach((c) => c.toggleAttribute("aria-current", c.dataset.ndIbOpen === `${kind}/${id}`));
    if (focus) pane.querySelector(".nd-ib-detail-title")?.focus({ preventScroll: wide() });
    if (!t) return;
    const [{ body }] = await Promise.all([
      api(`/api/inbox?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`),
      Number(t.unread) ? api("/api/inbox", { method: "POST", body: JSON.stringify({ kind, id }) }) : Promise.resolve(null),
    ]);
    const still = document.querySelector("[data-nd-ib-detail]");
    if (!still || still !== pane) return;
    const events = Array.isArray(body?.events) ? body.events : [];
    const hadFocus = pane.contains(document.activeElement);
    pane.innerHTML = detailHtml(t, events);
    if (hadFocus) pane.querySelector(".nd-ib-detail-title")?.focus({ preventScroll: true });
    if (Number(t.unread)) {
      t.unread = 0;
      setCount(data.threads.reduce((n, x) => n + (Number(x.unread) || 0), 0));
      const c = document.querySelector(`.nd-ib-card[data-nd-ib-open="${kind}/${id}"]`);
      if (c) { c.classList.remove("is-unread"); c.querySelector(".nd-ib-new")?.remove(); c.querySelector(".sr-only")?.remove(); }
      // The list stays as it is while reading (even under "Unread"); only the count line changes.
      const count = document.querySelector("[data-nd-ib-list] .nd-fb-count");
      if (count) count.outerHTML = countLine(data.threads.filter((x) => { const f = filtersFrom(query()); return matches(x, f.f === "unread" ? "all" : f.f, f.side, f.q); }).length);
    }
  };

  // ---- Page ----
  const inboxPage = (selected) => {
    const flt = filtersFrom(query());
    // A conversation on a phone starts close to the top: the heading stays, the introduction goes.
    const head = pageHead("Inbox", "Your conversations", "Inbox", selected && !wide() ? "" : "Inquiries, RFQs, quotes, consults, offers and deal-room messages in one place, each tied to its listing or requirement.");
    if (!signedIn()) return head + `<section class="section nd-fr-wrap"><div class="container">${signInPrompt("see your Inbox")}</div></section>`;
    setTimeout(async () => {
      await load();
      const box = document.querySelector("[data-nd-ib-list]");
      if (!box) return;
      box.innerHTML = listHtml(flt, selected);
      if (selected) openThread(selected.kind, selected.id, { focus: !wide() });
      else if (wide() && document.querySelector("[data-nd-ib-detail]")) document.querySelector("[data-nd-ib-detail]").innerHTML = detailHtml(null);
    }, 0);
    const n = active(flt);
    return head
      + `<section class="section nd-fr-wrap"><div class="container"><div class="nd-ib-layout${selected ? " has-thread" : ""}">`
      + `<aside class="nd-ib-side" aria-label="Inbox filters">${filterNav(flt, "ibw")}</aside>`
      + `<div class="nd-ib-main">`
      + (selected ? `<p class="nd-ib-back"><a class="nd-fr-link" href="#/inbox${toQuery(flt)}">← All conversations</a></p>` : "")
      + searchForm(flt)
      + `<div class="nd-ib-bar"><button type="button" class="nd-fr-btn nd-fr-btn-soft nd-ib-filter-btn" data-nd-ib-open-filters aria-haspopup="dialog">Filters${n ? ` (${n})` : ""}</button><button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-ib-all-read>Mark all read</button></div>`
      + `<div data-nd-ib-list aria-live="polite">${listHtml(flt, selected)}</div></div>`
      + `<section class="nd-ib-detail" data-nd-ib-detail aria-label="Conversation" aria-live="polite">${selected ? `<p class="nd-fr-hint">Loading…</p>` : ""}</section>`
      + `</div>`
      + `<p class="nd-ib-sound">${window.NDChatSound ? window.NDChatSound.toggleHtml() : ""}</p><p class="nd-fr-hint nd-ib-flame">You also get a short alert in your <a class="nd-fr-link" href="https://www.flameph.org/workspace/inbox" rel="noopener">FLAME PH Inbox</a>, so you can check one place. The message itself stays on NegosyoDepot.</p>`
      + `</div></section>`
      + `<dialog class="nd-sheet nd-fb-sheet" data-nd-ib-sheet aria-labelledby="ibSheetTitle"><div class="nd-sheet-handle" aria-hidden="true"></div><div class="nd-sheet-head"><h2 id="ibSheetTitle">Filters</h2><button class="nd-icon-btn" type="button" data-nd-ib-close aria-label="Close filters"><span aria-hidden="true">✕</span></button></div>${filterNav(flt, "ibs")}</dialog>`;
  };

  const previousInfoPage = infoPage;
  window.infoPage = function inboxOrInfoPage(path) {
    if (path === "/inbox") return inboxPage(null);
    if (path.startsWith("/inbox/")) {
      const [, , kind, id] = path.split("/");
      if (KINDS[kind] && isId(id)) return inboxPage({ kind, id: id.toLowerCase() });
      return inboxPage(null);
    }
    return previousInfoPage(path);
  };

  // ---- Events ----
  document.addEventListener("click", async (e) => {
    const t = e.target;
    const open = t.closest?.("[data-nd-ib-open]");
    if (open && wide() && document.querySelector("[data-nd-ib-detail]")) {
      // Side by side: open in the pane without reloading the page; the address still names the conversation.
      e.preventDefault();
      const [kind, id] = open.dataset.ndIbOpen.split("/");
      history.replaceState(null, "", `#/inbox/${kind}/${id}${toQuery(filtersFrom(query()))}`);
      openThread(kind, id, { focus: true });
      return;
    }
    if (t.closest?.("[data-nd-ib-open-filters]")) { const d = document.querySelector("[data-nd-ib-sheet]"); if (d) { d._opener = t.closest("button"); d.showModal(); d.querySelector("a")?.focus(); } return; }
    if (t.closest?.("[data-nd-ib-all-read]")) {
      const { status, body } = await api("/api/inbox", { method: "POST", body: JSON.stringify({ all: true }) });
      if (status === 200) {
        data.threads.forEach((x) => { x.unread = 0; });
        setCount(0);
        const box = document.querySelector("[data-nd-ib-list]");
        if (box) box.innerHTML = listHtml(filtersFrom(query()), null);
        say("All marked read");
      } else say(body?.error || "Could not mark them read. Please try again.");
      return;
    }
    const dlg = t.closest?.("dialog[data-nd-ib-sheet]");
    if (dlg && (t === dlg || t.closest("[data-nd-ib-close]"))) dlg.close();
  });
  document.addEventListener("submit", (e) => {
    const form = e.target.closest?.("[data-nd-ib-search]");
    if (!form) return;
    e.preventDefault();
    const q = String(new FormData(form).get("q") || "").replace(/\s+/g, " ").trim().slice(0, 80);
    location.hash = `#/inbox${toQuery({ ...filtersFrom(query()), q })}`;
  });
  document.addEventListener("click", (e) => {
    const btn = e.target.closest?.("[data-nd-ib-pref]");
    if (!btn) return;
    const m = location.hash.match(/^#\/inbox\/([a-z_]+)\/([0-9a-f-]{36})/i);
    const t = m && find(m[1], m[2].toLowerCase());
    if (!t) return;
    const act = btn.dataset.ndIbPref;
    if (act === "pin") { setPref(t, { pinned: !isPinned(t) }); say(isPinned(t) ? "Pinned to the top" : "Unpinned"); }
    if (act === "mute") { setPref(t, { muted: !isMuted(t) }); say(isMuted(t) ? "Muted: no sound for this conversation" : "Sounds back on for this conversation"); }
    if (act === "archive") { const was = isArchived(t); setPref(t, { archived: was ? "" : new Date().toISOString() }); say(was ? "Back in your Inbox" : "Archived. It comes back when something new happens"); }
    const flt = filtersFrom(query());
    const box = document.querySelector("[data-nd-ib-list]");
    if (box) box.innerHTML = listHtml(flt, { kind: t.thread_kind, id: t.thread_id });
    const group = document.querySelector(".nd-ib-prefs");
    if (group) { group.nextElementSibling?.remove(); group.outerHTML = prefButtons(t); }
    document.querySelector(`[data-nd-ib-pref="${act}"]`)?.focus();
  });
  document.addEventListener("close", (e) => {
    if (e.target.matches?.("dialog[data-nd-ib-sheet]") && e.target._opener && document.contains(e.target._opener)) e.target._opener.focus();
  }, true);
  // Keep the badge fresh: on every page change (at most once a minute) and when the member comes back to the tab.
  window.addEventListener("hashchange", () => refreshCount());
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refreshCount(); });
  setTimeout(() => refreshCount(true), 0);
  // Check for new messages about once a minute while the screen is on, so the chat sound plays without a page change.
  setInterval(() => { if (document.visibilityState === "visible") refreshCount(); }, 30000);

  window.NDInbox = { KINDS, EVENTS, FILTERS, SIDES, eventLabel, matches, filtersFrom, toQuery, isPinned, isMuted, isArchived, conversationHref, listingHref, count: cached, refreshCount, paintBadges };
})();
