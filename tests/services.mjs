// Service package pages at 320, 360, 412, 600, 820, 1024 and 1440px: publishing a package (FLAME PH pre-fill from an
// accredited service offer, scope, exclusions, price range, timeline, what the client provides, journey steps), finding a
// professional (bottom sheet filters on phones, list and detail from 600px), requesting a consult, the packages shown
// inside other journeys, and the private consult thread. Server answers are faked here (the real ones are covered by
// tests/services-lib.mjs and the database tests). `--screens` saves screenshots to docs/screenshots/services/.
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { isolate, launchBrowser, startSite } from "./helpers/server.mjs";

const WIDTHS = [320, 360, 412, 600, 820, 1024, 1440];
const screens = process.argv.includes("--screens");
const shotDir = "docs/screenshots/services";
if (screens) mkdirSync(shotDir, { recursive: true });
const member = { name: "Example Member", email: "member@example.com", badge: null };
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };

const PKG_ID = "44444444-4444-4444-8444-444444444444";
const CONSULT_ID = "55555555-5555-4555-8555-555555555555";
const LISTING = {
  id: PKG_ID, title: "Example Real Books: records ready for a buyer", summary: "For owners getting ready to sell.", category: "services", area_name: "Online, anywhere", area_level: "national",
  organization_name: "Example Real Books", published_at: "2026-12-18T00:00:00Z", mine: false,
  badge: { level: "Silver", verified: true, counted: 4, memberSince: "2025-03", accredited: true, partnerRoles: ["service_provider"] },
  listing_service_package: [{ service_kind: "Accountant (CPA)", service_category: "accounting_tax", needs: ["prepare_records"], scope_summary: "Sort 12 months of records into a ledger and a one-page summary.",
    deliverables: ["Monthly ledger for 12 months", "One-page profit and loss summary"], exclusions: "Tax filing and audits are not included.", price_min_centavos: 1500000, price_max_centavos: 2500000,
    timeline_min_days: 7, timeline_max_days: 14, client_provides: ["Sales receipts or POS reports", "Bank statements"], delivery_mode: "online", nationwide: false, areas_psgc: [], free_consult: true }],
};
const FLAME = { available: true, offers: [{ id: "o1", title: "Bookkeeping for MSMEs", category: "accounting_tax", profession: "Accountant (CPA)", serviceMode: "remote", freeTrial: "free_consultation",
  packages: [{ id: "p1", name: "Records clean-up before a sale", description: null, scope: "Clean up 12 months of records and prepare a simple summary.", exclusions: "Audits and tax filing.", rateBasis: "package", unitLabel: null, normalRate: 25000, memberRate: 18000, minUnits: 1, durationDays: 14, milestones: ["Ledger", "Summary"], acceptanceCriteria: "Books balance." }] }] };
const INBOX = [{ id: CONSULT_ID, listing_id: PKG_ID, listing_title: "Example Real Books: records ready for a buyer", need: "prepare_records", about: "I want to sell my carinderia next year.", preferred_mode: "online", area_psgc: "0603000000", area_name: "Iloilo", contact_note: "Messenger: example.member", status: "open", closed_by: null, created_at: "2026-12-19T00:00:00Z", updated_at: "2026-12-19T00:00:00Z", message_count: 1 }];
const MESSAGES = [{ id: "m1", consult_id: CONSULT_ID, author_side: "client", body: "I can send photos of the notebooks.", created_at: "2026-12-19T01:00:00Z" }];

const site = await startSite(Number(process.env.SERVICES_TEST_PORT || 3263));
const browser = await launchBrowser();

async function open(width, hash, { signedIn = true, sent = [], listings = [LISTING] } = {}) {
  const phone = width < 600;
  const context = await browser.newContext({ viewport: { width, height: phone ? 780 : 900 }, serviceWorkers: "block", hasTouch: width < 1024, isMobile: phone });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await isolate(page, { member: signedIn ? member : null });
  const reply = (r, body, status = 200) => r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  const body = (r) => JSON.parse(r.request().postData() || "{}");
  await page.route("**/api/services/flame-offers", (r) => reply(r, FLAME));
  await page.route("**/api/services/packages", (r) => {
    if (r.request().method() === "POST") { const b = body(r); sent.push({ path: "packages", ...b }); return reply(r, { configured: true, id: "66666666-6666-4666-8666-666666666666", status: b.action === "submit" ? "in_review" : "draft", missing: [] }); }
    return reply(r, { configured: true, listings: [] });
  });
  await page.route("**/api/services/browse**", (r) => {
    const need = new URL(r.request().url()).searchParams.get("need");
    return reply(r, { configured: true, listings: listings.filter((l) => !need || l.listing_service_package[0].needs.includes(need)) });
  });
  await page.route("**/api/services/consults**", (r) => {
    const m = r.request().method();
    if (m === "POST") { sent.push({ path: "consults", method: m, ...body(r) }); return reply(r, { configured: true, consult: { id: CONSULT_ID, status: "open" } }, 201); }
    if (m === "PATCH") { const b = body(r); sent.push({ path: "consults", method: m, ...b }); return reply(r, { configured: true, consult: { id: b.id, status: b.status } }); }
    return reply(r, { configured: true, consults: INBOX });
  });
  await page.route("**/api/services/messages**", (r) => {
    if (r.request().method() === "POST") { sent.push({ path: "messages", ...body(r) }); return reply(r, { configured: true, message: { id: "m2" } }, 201); }
    return reply(r, { configured: true, messages: MESSAGES });
  });
  // Other pages a slot can sit on.
  await page.route("**/api/franchise/my-businesses", (r) => reply(r, { available: true, businesses: [] }));
  await page.route("**/api/sale/**", (r) => reply(r, { configured: true, listings: [], rooms: [] }));
  await page.goto(`${site.origin}/#${hash}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#main h1");
  if (signedIn) await page.waitForSelector(".nd-avatar");
  return { page, context, errors };
}

async function quality(page, where) {
  // Measure from the top of the page: after Playwright scrolls a control into view it can sit under the sticky top
  // bar, and axe then reports the bar as covering it (depends on page height, not on the page itself).
  if (!(await page.locator("dialog[open]").count())) await page.evaluate(() => window.scrollTo(0, 0));
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(overflow <= 1, `${where}: page scrolls sideways by ${overflow}px`);
  const cut = await page.$$eval("#main *, dialog[open] *", (els) => els.filter((el) => el.offsetParent !== null && el.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map((el) => el.className || el.tagName).slice(0, 3));
  check(!cut.length, `${where}: cut off at the right edge: ${cut.join(", ")}`);
  const small = await page.$$eval("#main button, #main a.nd-fr-btn, #main a.nd-fr-link, #main a.nd-sp-tab, #main .nd-fr-field input, #main .nd-fr-field select, #main .nd-fr-check, dialog[open] button, dialog[open] input:not([type=checkbox]), dialog[open] select, dialog[open] .nd-fr-check", (els) => els
    .filter((el) => el.offsetParent !== null && !el.closest(".nd-topbar, .nd-side, .nd-tabbar, .nd-next")).map((el) => { const r = el.getBoundingClientRect(); return { h: r.height, w: r.width, t: (el.textContent || el.name || el.className || "").trim().slice(0, 30) }; })
    .filter((r) => r.h < 44 || r.w < 44));
  check(!small.length, `${where}: touch targets under 44px: ${JSON.stringify(small.slice(0, 4))}`);
  const axe = await new AxeBuilder({ page }).include(await page.locator("dialog[open]").count() ? "dialog[open]" : "#main").withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  const bad = axe.violations.filter((v) => ["serious", "critical"].includes(v.impact));
  check(!bad.length, `${where}: accessibility: ${bad.map((v) => `${v.id} (${v.nodes.length}: ${v.nodes[0].target.join(" ")})`).join(", ")}`);
  const text = await page.locator("#main").innerText();
  check(!/\bverified\b/i.test(text), `${where}: says "Verified" instead of plain words`);
}
const shoot = async (page, name) => { if (screens) await page.screenshot({ path: `${shotDir}/${name}.png`, fullPage: false }); };

try {
  for (const width of WIDTHS) {
    const where = `${width}px`;
    const phone = width < 600;

    // 1. A professional publishes a package, filled in from an accredited FLAME PH service offer.
    {
      const sent = [];
      const { page, context, errors } = await open(width, "/pro/package?new=1", { sent });
      check((await page.locator("#main h1").first().innerText()).trim() === "Publish a service package", `${where}: package heading`);
      await page.waitForSelector("[data-nd-sv-flame-pick]");
      await quality(page, `${where} package form`);
      await shoot(page, `package-${width}`);
      await page.locator("[data-nd-sv-flame-pick]").first().click();
      check(await page.locator("#sv-title").inputValue() === "Records clean-up before a sale", `${where}: FLAME PH offer did not fill in the name`);
      check(await page.locator("#sv-priceMin").inputValue() === "18000" && await page.locator("#sv-priceMax").inputValue() === "25000", `${where}: FLAME PH rates did not become the price range`);
      check(await page.locator("#sv-mode").inputValue() === "online", `${where}: remote work did not become online`);
      await page.locator("#sv-timelineMin").fill("7");
      await page.locator("#sv-clientProvides").fill("Sales receipts or POS reports\nBank statements");
      await page.locator('input[name=needs][value=prepare_records]').check();
      await page.waitForTimeout(400);
      check(/All 8 basics are done/.test(await page.locator("[data-nd-sv-check]").innerText()), `${where}: checklist not complete: ${await page.locator("[data-nd-sv-check]").innerText()}`);
      // A promise of an approval blocks review.
      await page.locator("#sv-scope").fill("We guarantee BIR approval of your books.");
      await page.waitForTimeout(400);
      check(/no promise of an approval/.test(await page.locator("[data-nd-sv-check]").innerText()), `${where}: an approval promise was not flagged`);
      await page.locator("#sv-scope").fill("Clean up 12 months of records and prepare a simple summary.");
      check(await page.locator(".nd-fr-actions button", { hasText: "Send for review" }).isVisible(), `${where}: no sticky "Send for review"`);
      await page.locator(".nd-sp-preview summary").click();
      check(/Not included/.test(await page.locator(".nd-sp-preview").innerText()), `${where}: preview has no "Not included"`);
      await page.evaluate(() => window.scrollTo(0, 0)); // keep the sticky bar out from under the top bar while axe measures
      await quality(page, `${where} package filled`);
      if ([360, 820, 1440].includes(width)) await shoot(page, `package-filled-${width}`);
      await page.locator("[data-nd-sv-submit]").click();
      await page.waitForSelector("[data-nd-sv-server] .nd-fr-note-ok");
      const post = sent.find((s) => s.path === "packages" && s.action === "submit");
      check(post && post.draft.title === "Records clean-up before a sale" && post.draft.needs.join() === "prepare_records" && post.draft.priceMin === "18000" && /Bank statements/.test(post.draft.clientProvides), `${where}: submit sent ${JSON.stringify(post?.draft)}`);
      check(/In review/.test(await page.locator("[data-nd-sv-root]").innerText()), `${where}: status did not change to In review`);
      check(!errors.length, `${where}: script errors on package form: ${errors.join(" | ")}`);
      await context.close();
    }

    // 2. Find a professional: real package plus examples, filters, list and detail, trust labels, request a consult.
    {
      const sent = [];
      const { page, context, errors } = await open(width, "/services?examples=1", { sent });
      await page.waitForSelector(".nd-fb-card");
      check(await page.locator(".nd-fb-card").count() === 4, `${where}: expected 4 packages (1 real, 3 examples)`);
      check(await page.locator(".nd-fb-card .nd-example-flag").count() === 3, `${where}: examples are not all marked`);
      await quality(page, `${where} find a professional`);
      await shoot(page, `find-${width}`);
      const filters = width >= 1024 ? ".nd-fb-side" : "dialog[data-nd-sv-sheet]";
      if (width < 1024) {
        await page.locator("[data-nd-sv-open-filters]").click();
        await page.waitForSelector("dialog[data-nd-sv-sheet][open]");
        if (phone) {
          const box = await page.locator("dialog[data-nd-sv-sheet]").boundingBox();
          check(Math.abs(box.y + box.height - 780) <= 2, `${where}: filters are not a bottom sheet`);
        }
        await quality(page, `${where} filter sheet`);
        if (width === 360) await shoot(page, `filters-${width}`);
      }
      await page.locator(`${filters} select[name=need]`).selectOption("prepare_records");
      await page.locator(`${filters} button[type=submit]`).click();
      await page.waitForFunction(() => location.hash.includes("need=prepare_records") && document.querySelectorAll(".nd-fb-card").length === 2).catch(() => {});
      const names = await page.$$eval(".nd-fb-card-title", (els) => els.map((e) => e.textContent.trim()));
      check(names.join("|") === "Example Real Books: records ready for a buyer|Example: bookkeeping clean-up before a sale", `${where}: "Prepare your records" shows ${names.join("|")}`);

      await page.goto(`${site.origin}/#/services?examples=1`);
      await page.waitForSelector(".nd-fb-card");
      await page.locator(".nd-fb-card-title a").first().click();
      if (phone) {
        await page.waitForFunction((id) => location.hash.startsWith(`#/services/${id}`), PKG_ID);
        await page.waitForSelector(".nd-sv-card");
        check(await page.locator(".nd-fr-actions button", { hasText: "Request a consult" }).isVisible(), `${where}: no sticky "Request a consult"`);
      } else {
        await page.waitForSelector(".nd-fb-detail .nd-sv-card");
        check(page.url().includes("#/services?examples=1"), `${where}: list/detail changed the address`);
      }
      const detail = await page.locator(phone ? "[data-nd-sv-page]" : ".nd-fb-detail").innerText();
      for (const t of ["FLAME PH member since Mar 2025", "Business documents reviewed by FLAME PH", "FLAME PH accredited partner", "₱15,000 to ₱25,000", "7 to 14 days", "Tax filing and audits are not included.", "Bank statements", "get independent advice"]) check(detail.includes(t), `${where}: detail is missing "${t}"`);
      await quality(page, `${where} package detail`);
      await shoot(page, `detail-${width}`);

      await page.locator("button[data-nd-sv-ask]:visible").first().click();
      await page.waitForSelector("dialog[data-nd-sv-dialog][open] form");
      await quality(page, `${where} consult form`);
      if ([360, 1024].includes(width)) await shoot(page, `consult-${width}`);
      check(/sell/.test(await page.locator("#svAskAbout").inputValue()), `${where}: consult text not started from the journey step`);
      await page.locator("#svAskArea").selectOption("0603000000");
      await page.locator("#svAskContact").fill("Messenger: example.member");
      await page.locator("[data-nd-sv-ask-form] button[type=submit]").click();
      await page.waitForSelector("dialog[data-nd-sv-dialog] .nd-fr-note-ok");
      const q = sent.find((s) => s.path === "consults" && s.method === "POST");
      check(q && q.listingId === PKG_ID && q.need === "prepare_records" && q.areaCode === "0603000000" && q.areaName === "Iloilo" && q.mode === "online", `${where}: consult sent as ${JSON.stringify(q)}`);
      check(await page.locator(`dialog[data-nd-sv-dialog] a[href="#/consults/${CONSULT_ID}?view=sent"]`).count() === 1, `${where}: no link to the conversation`);
      await page.keyboard.press("Escape");
      check(!errors.length, `${where}: script errors on find a professional: ${errors.join(" | ")}`);
      await context.close();
    }

    // 3. Packages inside other journeys: selling shows "Prepare your records"; nothing fake when none exist.
    {
      const { page, context, errors } = await open(width, "/sell");
      await page.waitForSelector("[data-nd-sv-slot=prepare_records] .nd-fb-card");
      const slot = await page.locator(".nd-sv-slot").innerText();
      check(/Prepare your records/.test(slot) && /Example Real Books/.test(slot), `${where}: selling does not show the records package`);
      check(/No professional has published a package for this yet/.test(await page.locator("[data-nd-sv-slot=review_contract]").innerText()), `${where}: an empty step does not say so plainly`);
      check(!/Example, not a real/.test(slot), `${where}: examples leaked into a journey step`);
      check(await page.locator(`.nd-sv-slot a[href="#/services/${PKG_ID}?need=prepare_records"]`).count() === 1, `${where}: slot card does not carry the journey step`);
      await quality(page, `${where} sell with packages`);
      await page.locator(".nd-sv-slot").scrollIntoViewIfNeeded();
      if ([360, 820, 1440].includes(width)) await shoot(page, `slot-sell-${width}`);
      check(!errors.length, `${where}: script errors on sell: ${errors.join(" | ")}`);
      await context.close();
    }

    // 4. The private consult thread: the professional reads, writes back, and marks that both agreed.
    {
      const sent = [];
      const { page, context, errors } = await open(width, `/consults/${CONSULT_ID}?view=inbox`, { sent });
      await page.waitForSelector("[data-nd-sv-msg-form]");
      const t = await page.locator("[data-nd-sv-thread]").innerText();
      check(/Messenger: example\.member/.test(t) && /carinderia/.test(t) && /photos of the notebooks/.test(t), `${where}: thread is missing the request or messages`);
      await quality(page, `${where} consult thread`);
      await shoot(page, `thread-${width}`);
      await page.locator("#svMsg").fill("Yes, photos are fine. Can we talk on Monday?");
      await page.locator("[data-nd-sv-msg-form] button[type=submit]").click();
      await page.waitForTimeout(300);
      check(sent.some((s) => s.path === "messages" && s.consultId === CONSULT_ID && /Monday/.test(s.body)), `${where}: message not sent`);
      await page.waitForSelector("[data-nd-sv-status=agreed]");
      await page.locator("[data-nd-sv-status=agreed]").click();
      await page.waitForTimeout(300);
      check(sent.some((s) => s.path === "consults" && s.method === "PATCH" && s.status === "agreed"), `${where}: "agreed" not sent`);
      check(!errors.length, `${where}: script errors on thread: ${errors.join(" | ")}`);
      await context.close();
    }

    // 5. Lists: my packages and consult requests.
    if ([360, 1024].includes(width)) {
      const { page, context, errors } = await open(width, "/consults");
      await page.waitForSelector(".nd-fr-lead-detail");
      check(await page.evaluate(() => JSON.parse(localStorage.getItem("nd_service_consults_v1")).inboxOpen) === 1, `${where}: open consult count not kept for the next step`);
      await quality(page, `${where} consults list`);
      await page.goto(`${site.origin}/#/pro`);
      await page.waitForSelector("[data-nd-sv-mine] .nd-fr-note");
      check(/1 member is waiting/.test(await page.locator("[data-nd-sv-mine]").innerText()), `${where}: my packages does not show waiting consults`);
      await quality(page, `${where} my packages`);
      check(!errors.length, `${where}: script errors on lists: ${errors.join(" | ")}`);
      await context.close();
    }

    // 6. An example cannot receive consults; signed-out visitors are asked to sign in.
    if ([360, 1024].includes(width)) {
      const { page, context } = await open(width, "/services/example-lto", { signedIn: false });
      await page.waitForSelector(".nd-sv-card");
      check(!/FLAME PH member/.test(await page.locator("[data-nd-sv-page]").innerText()), `${where}: an example shows FLAME PH trust labels`);
      await page.locator("button[data-nd-sv-ask]:visible").first().click();
      check(/example, not a real professional/i.test(await page.locator("dialog[data-nd-sv-dialog]").innerText()), `${where}: an example offered a real consult form`);
      await context.close();
    }
  }

  // The next step for a professional with waiting consults points to them.
  {
    const { page, context } = await open(360, "/", { sent: [] });
    await page.evaluate(() => {
      localStorage.setItem("nd_member_profile_v1", JSON.stringify({ journey: "services", survey: { skippedAt: "2026-12-18T00:00:00Z" } }));
      localStorage.setItem("nd_service_consults_v1", JSON.stringify({ inboxOpen: 2, published: 1 }));
    });
    const s = await page.evaluate(() => window.NDJourney.nextStep());
    check(s.href === "#/consults" && s.stage === "Connect", `next step for a professional with waiting consults is ${s.href}`);
    await context.close();
  }
} finally {
  await browser.close();
  site.stop();
}

if (failures.length) {
  console.error(`services: ${failures.length} problem(s)\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log("services: all checks passed at 320, 360, 412, 600, 820, 1024 and 1440px");
