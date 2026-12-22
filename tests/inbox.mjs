// The Inbox at 320, 360, 412, 600, 820, 1024 and 1440px: one list for franchise inquiries, RFQs, quotes, consults and
// deal rooms (with an offer), unread counts on the list and on the Inbox tab, filters (bottom sheet on phones, side
// panel from 1024px), list and conversation side by side from 600px, a conversation on its own screen on phones with one
// sticky action, mark read, mark all read, and "Your next step" pointing to new messages. Server answers are faked here
// (the database rules are covered by supabase/tests/inbox_rls.sql). `--screens` saves screenshots to docs/screenshots/inbox/.
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { isolate, launchBrowser, startSite } from "./helpers/server.mjs";

const WIDTHS = [320, 360, 412, 600, 820, 1024, 1440];
const screens = process.argv.includes("--screens");
const shotDir = "docs/screenshots/inbox";
if (screens) mkdirSync(shotDir, { recursive: true });
const member = { name: "Example Member", email: "member@example.com", badge: null };
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };

const id = (n) => `${n}${n}${n}${n}${n}${n}${n}${n}-${n}${n}${n}${n}-4${n}${n}${n}-8${n}${n}${n}-${n.repeat(12)}`;
const REQ = id("9");
const at = (h) => new Date(Date.now() - h * 3600000).toISOString();
const THREADS = [
  { thread_kind: "deal_room", thread_id: id("1"), listing_id: id("a"), requirement_id: null, title: "Example cafe for sale in Iloilo", side: "selling", last_event: "offer", last_by_me: false, last_at: at(1), unread: 2, has_offer: true, events: 4 },
  { thread_kind: "requirement_quote", thread_id: id("2"), listing_id: id("b"), requirement_id: REQ, title: "Bulk coffee beans, 200 kg", side: "buying", last_event: "quote", last_by_me: false, last_at: at(3), unread: 1, has_offer: false, events: 1 },
  { thread_kind: "supplier_request", thread_id: id("3"), listing_id: id("c"), requirement_id: null, title: "Example Coffee Roasters", side: "buying", last_event: "rfq", last_by_me: true, last_at: at(30), unread: 0, has_offer: false, events: 1 },
  { thread_kind: "franchise_lead", thread_id: id("4"), listing_id: id("d"), requirement_id: null, title: "Example Tea Kiosk franchise", side: "selling", last_event: "reply", last_by_me: true, last_at: at(50), unread: 0, has_offer: false, events: 2 },
  { thread_kind: "service_consult", thread_id: id("5"), listing_id: id("e"), requirement_id: null, title: "Example CPA: records ready for a buyer", side: "buying", last_event: "consult_message", last_by_me: false, last_at: at(80), unread: 0, has_offer: false, events: 3 },
];
const EVENTS = [
  { id: 4, event: "offer", by_me: false, created_at: at(1) }, { id: 3, event: "deal_question", by_me: false, created_at: at(2) },
  { id: 2, event: "deal_approved", by_me: true, created_at: at(20) }, { id: 1, event: "deal_request", by_me: false, created_at: at(24) },
];

const site = await startSite(Number(process.env.INBOX_TEST_PORT || 3273));
const browser = await launchBrowser();

async function open(width, hash, { signedIn = true, sent = [], threads = THREADS } = {}) {
  const phone = width < 600;
  const context = await browser.newContext({ viewport: { width, height: phone ? 780 : 900 }, serviceWorkers: "block", hasTouch: width < 1024, isMobile: phone });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await isolate(page, { member: signedIn ? member : null });
  const rows = threads.map((t) => ({ ...t }));
  const reply = (r, body, status = 200) => r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/api/inbox**", (r) => {
    const u = new URL(r.request().url());
    if (r.request().method() === "POST") {
      const b = JSON.parse(r.request().postData() || "{}");
      sent.push(b);
      if (b.all) rows.forEach((t) => { t.unread = 0; });
      else rows.forEach((t) => { if (t.thread_kind === b.kind && t.thread_id === b.id) t.unread = 0; });
      return reply(r, { configured: true, ok: true });
    }
    const total = rows.reduce((n, t) => n + t.unread, 0);
    if (u.searchParams.get("count") === "1") return reply(r, { configured: true, unread: total });
    if (u.searchParams.get("kind")) return reply(r, { configured: true, events: u.searchParams.get("id") === id("1") ? EVENTS : [] });
    return reply(r, { configured: true, threads: rows, unread: total });
  });
  await page.goto(`${site.origin}/#${hash}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#main h1");
  if (signedIn) await page.waitForSelector(".nd-avatar");
  return { page, context, errors };
}

async function quality(page, where) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(overflow <= 1, `${where}: page scrolls sideways by ${overflow}px`);
  const cut = await page.$$eval("#main *, dialog[open] *", (els) => els.filter((el) => el.offsetParent !== null && el.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map((el) => el.className || el.tagName).slice(0, 3));
  check(!cut.length, `${where}: cut off at the right edge: ${cut.join(", ")}`);
  const small = await page.$$eval("#main button, #main a.nd-fr-btn, #main a.nd-fr-link, #main a.nd-ib-chip, #main a.nd-ib-card, dialog[open] button, dialog[open] a", (els) => els
    .filter((el) => el.offsetParent !== null && !el.closest(".nd-topbar, .nd-side, .nd-tabbar, .nd-next, .nd-fr-hint, .nd-fr-advice")).map((el) => { const r = el.getBoundingClientRect(); return { h: r.height, w: r.width, t: (el.textContent || el.className || "").trim().slice(0, 30) }; })
    .filter((r) => r.h < 44 || r.w < 44));
  check(!small.length, `${where}: touch targets under 44px: ${JSON.stringify(small.slice(0, 4))}`);
  const axe = await new AxeBuilder({ page }).include(await page.locator("dialog[open]").count() ? "dialog[open]" : "#main").withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  const bad = axe.violations.filter((v) => ["serious", "critical"].includes(v.impact));
  check(!bad.length, `${where}: accessibility: ${bad.map((v) => `${v.id} (${v.nodes.length}: ${v.nodes[0].target.join(" ")})`).join(", ")}`);
  check(!/\bverified\b/i.test(await page.locator("#main").innerText()), `${where}: says "Verified" instead of plain words`);
}
const shoot = async (page, name) => { if (screens) await page.screenshot({ path: `${shotDir}/${name}.png`, fullPage: false }); };

try {
  for (const width of WIDTHS) {
    const where = `${width}px`;
    const phone = width < 600;

    // 1. One list, newest first, unread counts, the Inbox tab badge.
    {
      const sent = [];
      const { page, context, errors } = await open(width, "/inbox", { sent });
      check((await page.locator("#main h1").first().innerText()).trim() === "Inbox", `${where}: heading`);
      await page.waitForSelector(".nd-ib-card");
      check(await page.locator(".nd-ib-card").count() === 5, `${where}: expected 5 conversations`);
      check(/5 conversations · 3 new/.test(await page.locator(".nd-fb-count").innerText()), `${where}: count line is ${await page.locator(".nd-fb-count").innerText()}`);
      check(await page.locator(".nd-ib-card.is-unread").count() === 2, `${where}: unread conversations not marked`);
      const first = await page.locator(".nd-ib-card").first().innerText();
      check(/Deal room/i.test(first) && /Example cafe for sale/.test(first) && /Offer/.test(first) && /2 new/.test(first), `${where}: first card is ${first}`);
      check(/You: Request for quotation/.test(await page.locator(".nd-ib-card").nth(2).innerText()), `${where}: own last action not shown as "You:"`);
      const badgeSel = width < 600 ? ".nd-tabbar [data-nd-inbox-badge]" : width < 1024 ? ".nd-rail [data-nd-inbox-badge]" : ".nd-side [data-nd-inbox-badge]";
      await page.waitForFunction((s) => document.querySelector(s)?.textContent === "3" && !document.querySelector(s).hidden, badgeSel, { timeout: 5000 }).catch(() => {});
      check(await page.locator(badgeSel).innerText().catch(() => "") === "3", `${where}: Inbox tab badge does not say 3`);
      const tabSel = width < 600 ? ".nd-tabbar [data-nd-inbox-tab]" : width < 1024 ? ".nd-rail [data-nd-inbox-tab]" : ".nd-side [data-nd-inbox-tab]";
      check(await page.locator(tabSel).getAttribute("aria-label") === "Inbox, 3 new", `${where}: Inbox tab label is ${await page.locator(tabSel).getAttribute("aria-label")}`);
      check(await page.locator(tabSel).getAttribute("aria-current") === "page", `${where}: Inbox tab not marked current`);
      check(await page.locator(".nd-ib-side").isVisible() === width >= 1024, `${where}: filter panel visibility`);
      check(await page.locator(".nd-ib-detail").isVisible() === !phone, `${where}: conversation pane visibility`);
      await quality(page, `${where} inbox`);
      await shoot(page, `inbox-${width}`);

      // 2. Open a conversation.
      await page.locator(".nd-ib-card").first().click();
      await page.waitForSelector(".nd-ib-timeline li:nth-child(4)");
      check(page.url().includes(`#/inbox/deal_room/${id("1")}`), `${where}: address does not name the conversation: ${page.url()}`);
      const detail = await page.locator(".nd-ib-detail").innerText();
      check(/You are selling or supplying/i.test(detail) && /Question in the deal room/.test(detail) && /Deal room request/.test(detail), `${where}: conversation detail is ${detail.slice(0, 200)}`);
      check(await page.locator(".nd-ib-detail a.nd-fr-btn", { hasText: "Open the conversation" }).getAttribute("href") === `#/deal-room/${id("1")}`, `${where}: "Open the conversation" does not go to the deal room`);
      check(await page.locator(".nd-ib-detail a", { hasText: "See the listing" }).getAttribute("href") === `#/buy-business/${id("a")}`, `${where}: listing link`);
      await page.waitForFunction(() => document.querySelector("[data-nd-inbox-badge]")?.hidden === true || document.querySelector("[data-nd-inbox-badge]")?.textContent === "1", null, { timeout: 5000 }).catch(() => {});
      check(sent.some((b) => b.kind === "deal_room" && b.id === id("1")), `${where}: opening did not mark it read`);
      check(await page.locator(badgeSel).innerText().catch(() => "") === "1", `${where}: badge did not drop to 1`);
      if (phone) {
        check(!(await page.locator("[data-nd-ib-list]").isVisible()), `${where}: list still shows over the conversation on a phone`);
        check(await page.locator(".nd-ib-back a").isVisible(), `${where}: no way back to the list`);
        const sticky = await page.locator(".nd-ib-actions").evaluate((el) => getComputedStyle(el).position);
        check(sticky === "sticky", `${where}: main action is not sticky on a phone`);
      } else {
        check(await page.locator("[data-nd-ib-list]").isVisible(), `${where}: list hidden while reading`);
        check(await page.locator(".nd-ib-card[aria-current]").count() === 1, `${where}: open conversation not marked in the list`);
      }
      await quality(page, `${where} conversation`);
      await shoot(page, `conversation-${width}`);
      check(!errors.length, `${where}: script errors: ${errors.join(" | ")}`);
      await context.close();
    }

    // 3. Filters: bottom sheet on phones and tablets, side panel from 1024px; mark all read.
    {
      const sent = [];
      const { page, context, errors } = await open(width, "/inbox", { sent });
      await page.waitForSelector(".nd-ib-card");
      if (width < 1024) {
        await page.locator("[data-nd-ib-open-filters]").click();
        await page.waitForSelector("dialog[data-nd-ib-sheet][open]");
        await quality(page, `${where} filter sheet`);
        if (phone) await shoot(page, `filters-${width}`);
        await page.locator("dialog[data-nd-ib-sheet] a", { hasText: "Quotes" }).click();
      } else {
        await page.locator(".nd-ib-side a", { hasText: "Quotes" }).click();
      }
      await page.waitForFunction(() => location.hash.includes("f=quotes"));
      await page.waitForFunction(() => document.querySelectorAll(".nd-ib-card").length === 1, null, { timeout: 5000 }).catch(() => {});
      check(await page.locator(".nd-ib-card").count() === 1 && /Bulk coffee beans/.test(await page.locator(".nd-ib-card").innerText()), `${where}: Quotes filter`);
      await page.goto(`${site.origin}/#/inbox?side=selling`);
      await page.waitForFunction(() => document.querySelectorAll(".nd-ib-card").length === 2, null, { timeout: 5000 }).catch(() => {});
      check(await page.locator(".nd-ib-card").count() === 2, `${where}: Selling filter shows ${await page.locator(".nd-ib-card").count()}`);
      await page.goto(`${site.origin}/#/inbox?f=offers`);
      await page.waitForFunction(() => document.querySelectorAll(".nd-ib-card").length === 1, null, { timeout: 5000 }).catch(() => {});
      check(await page.locator(".nd-ib-card").count() === 1, `${where}: Offers filter`);
      await page.locator("[data-nd-ib-all-read]").click();
      await page.waitForFunction(() => !document.querySelector(".nd-ib-card.is-unread"));
      check(sent.some((b) => b.all === true), `${where}: mark all read not sent`);
      check(await page.locator(".nd-ib-new").count() === 0, `${where}: unread marks still shown`);
      check(!errors.length, `${where}: script errors on filters: ${errors.join(" | ")}`);
      await context.close();
    }
  }

  // 4. A phone opens a conversation straight from its address (a FLAME PH alert link), with each kind going to its page.
  {
    const { page, context } = await open(360, `/inbox/requirement_quote/${id("2")}`);
    await page.waitForSelector(".nd-ib-detail a.nd-fr-btn");
    check(await page.locator(".nd-ib-detail a.nd-fr-btn").getAttribute("href") === `#/requirements/${REQ}`, "a quote opens its buying requirement");
    check(await page.evaluate(() => document.activeElement?.classList.contains("nd-ib-detail-title")), "focus moves to the conversation title on a phone");
    await context.close();
  }
  {
    const { page, context } = await open(360, "/inbox");
    const hrefs = await page.evaluate(() => [
      ["franchise_lead", "selling"], ["franchise_lead", "buying"], ["supplier_request", "buying"], ["supplier_request", "selling"], ["service_consult", "buying"], ["service_consult", "selling"],
    ].map(([k, s]) => window.NDInbox.conversationHref({ thread_kind: k, thread_id: "x", side: s })));
    check(JSON.stringify(hrefs) === JSON.stringify(["#/franchisor/leads", "#/franchise/inquiries", "#/supplier/requests?view=sent", "#/supplier/requests", "#/consults/x?view=sent", "#/consults/x"]), `conversation pages: ${hrefs}`);
    await context.close();
  }

  // 4b. Phase 3: search, pin, mute and archive (kept on this device), at a phone and a desktop width.
  for (const width of [360, 1440]) {
    const where = `${width}px comforts`;
    const { page, context, errors } = await open(width, "/inbox");
    await page.waitForSelector(".nd-ib-card");
    await page.fill("#ndIbQ", "coffee");
    await page.locator("[data-nd-ib-search] button").click();
    await page.waitForFunction(() => location.hash.includes("q=coffee"));
    await page.waitForFunction(() => document.querySelectorAll(".nd-ib-card").length === 2, null, { timeout: 5000 }).catch(() => {});
    check(await page.locator(".nd-ib-card").count() === 2, `${where}: search for coffee shows ${await page.locator(".nd-ib-card").count()}`);
    await page.goto(`${site.origin}/#/inbox?q=nothing-like-this`);
    await page.waitForFunction(() => /Nothing matches/.test(document.querySelector("[data-nd-ib-list]")?.textContent || ""), null, { timeout: 5000 }).catch(() => {});
    check(/Nothing matches/.test(await page.locator("[data-nd-ib-list]").innerText()), `${where}: no-match message`);
    // Pin the fourth conversation; it moves to the top with a pin.
    await page.goto(`${site.origin}/#/inbox/franchise_lead/${id("4")}`);
    await page.waitForSelector("[data-nd-ib-pref=pin]");
    await page.locator("[data-nd-ib-pref=pin]").click();
    check(await page.locator("[data-nd-ib-pref=pin]").getAttribute("aria-pressed") === "true", `${where}: pin not pressed`);
    await page.locator("[data-nd-ib-pref=mute]").click();
    check(await page.evaluate(() => { const p = JSON.parse(localStorage.getItem("nd_inbox_prefs_v1") || "{}"); return Object.values(p).some((x) => x.pinned && x.muted); }), `${where}: pin and mute not saved`);
    await quality(page, `${where} conversation`);
    await page.goto(`${site.origin}/#/inbox`);
    await page.waitForSelector(".nd-ib-card");
    const top = await page.locator(".nd-ib-card").first().innerText();
    check(/Example Tea Kiosk/.test(top) && /Pinned/.test(top) && /Muted/.test(top), `${where}: pinned card not on top: ${top}`);
    // Archive it: it leaves All and shows under Archived.
    await page.goto(`${site.origin}/#/inbox/franchise_lead/${id("4")}`);
    await page.waitForSelector("[data-nd-ib-pref=archive]");
    await page.locator("[data-nd-ib-pref=archive]").click();
    await page.goto(`${site.origin}/#/inbox`);
    await page.waitForFunction(() => document.querySelectorAll(".nd-ib-card").length === 4, null, { timeout: 5000 }).catch(() => {});
    check(await page.locator(".nd-ib-card").count() === 4, `${where}: archived still in All (${await page.locator(".nd-ib-card").count()})`);
    await page.goto(`${site.origin}/#/inbox?f=archived`);
    await page.waitForFunction(() => document.querySelectorAll(".nd-ib-card").length === 1, null, { timeout: 5000 }).catch(() => {});
    check(await page.locator(".nd-ib-card").count() === 1, `${where}: Archived filter`);
    await quality(page, `${where} archived`);
    // Something new in an archived conversation brings it back.
    const back = await page.evaluate((t) => { const a = { ...t, last_at: new Date(Date.now() + 60000).toISOString() }; return window.NDInbox.isArchived(a); }, THREADS[3]);
    check(back === false, `${where}: new activity does not un-archive`);
    check(!errors.length, `${where}: script errors: ${errors.join(" | ")}`);
    await context.close();
  }

  // 5. Empty, signed out, and "Your next step".
  {
    const { page, context } = await open(412, "/inbox", { threads: [] });
    await page.waitForSelector("[data-nd-ib-list] .nd-fr-note");
    check(/No conversations yet/.test(await page.locator("[data-nd-ib-list]").innerText()), "empty Inbox explains itself");
    check(await page.locator(".nd-tabbar [data-nd-inbox-badge]").isHidden(), "no badge when nothing is new");
    await quality(page, "412px empty inbox");
    await context.close();
  }
  {
    const { page, context } = await open(360, "/inbox", { signedIn: false });
    check(/Sign in to see your Inbox/.test(await page.locator("#main").innerText()), "signed-out visitors are asked to sign in");
    check(await page.locator(".nd-tabbar a", { hasText: "Inbox" }).getAttribute("href") === "#/login", "signed-out Inbox tab goes to sign in");
    await context.close();
  }
  for (const width of [360, 1440]) {
    const { page, context } = await open(width, "/dashboard");
    await page.waitForFunction(() => /Answer your 3 new messages/.test(document.querySelector(".nd-next:not([hidden])")?.textContent || ""), null, { timeout: 8000 }).catch(() => {});
    const next = page.locator(".nd-next:visible");
    check(await next.count() === 1, `${width}px: "Your next step" should show once`);
    check(/Answer your 3 new messages/.test(await next.innerText()) && await next.locator("a").getAttribute("href") === "#/inbox", `${width}px: next step is ${await next.innerText()}`);
    await shoot(page, `next-step-${width}`);
    await context.close();
  }
} finally {
  await browser.close();
  site.stop();
}

if (failures.length) {
  console.error(`inbox: ${failures.length} problem(s)\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log("inbox: all checks passed at 320, 360, 412, 600, 820, 1024 and 1440px");
