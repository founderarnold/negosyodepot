// Step 13 at 320, 360, 412, 600, 820, 1024 and 1440px:
//  - #/budget: 5 short screens (capital, city or province, hours, interests, risk), each skippable, saved on the device.
//  - #/budget/results: franchises whose packages fit, with total investment and the franchisor's own payback
//    ("Not given" when the listing has none), the FLAME PH calculators link and independent-advice note.
//  - #/ready and #/launch: ticks are kept, links go to FLAME PH workshops, Ka-FLAME AI, Funder Finder, POS, MarketplacePH.
//  - A franchise lead marked "Signed" offers the launch checklist.
// Listings are the clearly marked examples (?examples=1) or faked server answers. `--screens` saves screenshots.
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { isolate, launchBrowser, startSite } from "./helpers/server.mjs";

const WIDTHS = [320, 360, 412, 600, 820, 1024, 1440];
const screens = process.argv.includes("--screens");
const shotDir = "docs/screenshots/budget";
if (screens) mkdirSync(shotDir, { recursive: true });
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };

const site = await startSite(Number(process.env.BUDGET_TEST_PORT || 3291));
const browser = await launchBrowser();

async function open(width, hash, { member = null, routes = {} } = {}) {
  const phone = width < 600;
  const context = await browser.newContext({ viewport: { width, height: phone ? 780 : 900 }, serviceWorkers: "block", hasTouch: width < 1024, isMobile: phone });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await isolate(page, { member });
  for (const [pattern, body] of Object.entries(routes)) await page.route(pattern, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) }));
  await page.goto(`${site.origin}/#${hash}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#main h1");
  await page.waitForTimeout(150);
  return { page, context, errors };
}
const quality = async (page, where) => {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(overflow <= 0, `${where}: page scrolls sideways by ${overflow}px`);
  const cut = await page.$$eval("#main a, #main button, #main input, #main label", (els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > window.innerWidth + 1; }).length);
  check(cut === 0, `${where}: ${cut} controls cut off on the right`);
  const small = await page.$$eval("#main .nd-survey-option, #main .nd-survey-next, #main .nd-survey-link, #main .nd-budget-links a, #main .nd-fr-btn", (els) => els.map((e) => e.getBoundingClientRect()).filter((r) => r.width && (r.height < 44 || r.width < 44)).length);
  check(small === 0, `${where}: ${small} touch targets under 44px`);
  const axe = await new AxeBuilder({ page }).include("#main").withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  const bad = axe.violations.filter((v) => ["serious", "critical"].includes(v.impact));
  check(!bad.length, `${where}: axe ${bad.map((v) => `${v.id} (${v.nodes[0]?.target})`).join(", ")}`);
};
const answer = async (page, text) => { await page.locator(".nd-survey-option", { hasText: text }).first().click(); await page.locator(".nd-survey-next").click(); };

try {
  for (const width of WIDTHS) {
    const where = `${width}px`;
    const v = await open(width, "/budget");
    const { page } = v;
    check((await page.locator("#main h1").innerText()).trim() === "How much capital can you put in?", `${where}: wizard starts with capital`);
    check((await page.locator(".nd-survey-count").innerText()).includes("Step 1 of 5"), `${where}: step counter`);
    await quality(page, `${where} capital`);
    if (screens && [360, 820, 1440].includes(width)) await page.screenshot({ path: `${shotDir}/wizard-${width}.png`, fullPage: false });
    await answer(page, "₱100,000 to ₱250,000");
    check((await page.locator("#main h1").innerText()).includes("Where will your business be"), `${where}: step 2 is place`);
    await page.fill("#ndBudgetPlace", "Iloilo");
    await page.locator(".nd-survey-next").click();
    await answer(page, "10 to 20 hours");
    await quality(page, `${where} hours`);
    // Interests: skip to see all.
    check((await page.locator(".nd-survey-option").count()) >= 12, `${where}: interests list every category`);
    await page.locator("[data-nd-budget-skip]").click();
    await page.locator(".nd-survey-option", { hasText: "Low" }).first().click();
    if (screens && width === 360) await page.screenshot({ path: `${shotDir}/wizard-risk-360.png` });
    await page.locator(".nd-survey-next").click();
    await page.waitForFunction(() => location.hash.startsWith("#/budget/results"));
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("nd_member_profile_v1")).budget);
    check(saved?.answers?.capital === "250000" && saved.answers.place === "Iloilo" && saved.answers.hours === "20" && saved.answers.risk === "low" && saved.doneAt, `${where}: answers saved ${JSON.stringify(saved)}`);

    // Results with the made-up examples: ₱250,000 in Iloilo fits the tea cart (Western Visayas, Iloilo master tier is over budget) and the nationwide fries cart.
    await page.goto(`${site.origin}/#/budget/results?examples=1`);
    await page.waitForSelector(".nd-budget-card");
    const titles = await page.$$eval(".nd-budget-card h3", (h) => h.map((x) => x.textContent.trim()));
    check(titles.includes("Example milk tea franchise") && titles.includes("Example fries cart franchise") && !titles.includes("Example laundry franchise"), `${where}: matches ${titles.join(", ")}`);
    const tea = page.locator(".nd-budget-card", { hasText: "Example milk tea franchise" });
    const teaText = await tea.innerText();
    check(/18 months to 30 months|18 to 30 months/.test(teaText), `${where}: tea payback shown as the franchisor gave it`);
    check(teaText.includes("Example, not a real offer"), `${where}: examples are marked`);
    check(teaText.includes("Cart") && !teaText.includes("Master franchise, Iloilo"), `${where}: only packages within budget are listed`);
    check(teaText.includes("2 of 14 outlets have closed"), `${where}: closures shown from the listing's own numbers`);
    const calc = page.locator('a[href="https://www.flameph.org/business-calculators"]');
    check(await calc.count() > 0, `${where}: FLAME PH business calculators link`);
    check((await page.locator(".nd-budget-aside").innerText()).includes("independent legal and financial advice"), `${where}: independent advice note`);
    check(await page.locator('[data-nd-sv-slot="review_contract"]').count() === 1, `${where}: professional packages for contract review`);
    await quality(page, `${where} results`);
    if (screens && [320, 360, 412, 600, 820, 1024, 1440].includes(width)) await page.screenshot({ path: `${shotDir}/results-${width}.png`, fullPage: width >= 1024 });
    // A listing with no payback says so plainly.
    await page.evaluate(() => { const p = JSON.parse(localStorage.getItem("nd_member_profile_v1")); p.budget.answers = { capital: "1000000", online: true, interests: ["services"] }; localStorage.setItem("nd_member_profile_v1", JSON.stringify(p)); });
    await page.goto(`${site.origin}/#/budget/results?examples=1&r=2`);
    await page.waitForSelector(".nd-budget-card");
    check((await page.locator(".nd-budget-card", { hasText: "Example print shop franchise" }).innerText()).includes("Not given. Ask how long"), `${where}: missing payback is "Not given"`);
    if (v.errors.length) failures.push(`${where}: ${v.errors.join(" | ")}`);
    await v.context.close();

    // Readiness checklist.
    const r = await open(width, "/ready");
    check((await r.page.locator(".nd-budget-check > li").count()) === 5, `${where}: 5 readiness items`);
    for (const href of ["https://www.flameph.org/workshops", "https://www.flameph.org/bizconsult-ai", "#/funder-finder"]) check(await r.page.locator(`#main a[href="${href}"]`).count() > 0, `${where}: readiness links to ${href}`);
    await r.page.locator(".nd-budget-check .nd-survey-option", { hasText: "Business registration" }).click();
    check((await r.page.locator("[data-nd-budget-count]").innerText()).startsWith("1 of 5"), `${where}: tick counted`);
    check((await r.page.evaluate(() => JSON.parse(localStorage.getItem("nd_member_profile_v1")).readiness?.registration)) === true, `${where}: tick saved`);
    await quality(r.page, `${where} ready`);
    if (screens) await r.page.screenshot({ path: `${shotDir}/ready-${width}.png` });
    await r.context.close();

    // Launch checklist: not started yet, then started by the member.
    const l = await open(width, "/launch");
    check(await l.page.locator("[data-nd-launch-start]").count() === 1, `${where}: launch waits for a finished deal`);
    await l.page.locator("[data-nd-launch-start]").click();
    await l.page.waitForSelector(".nd-budget-check");
    for (const href of ["https://www.flameph.org/pos", "https://www.marketplaceph.com/sell"]) check(await l.page.locator(`#main a[href="${href}"]`).count() > 0, `${where}: launch links to ${href}`);
    check((await l.page.locator(".nd-budget-check > li strong").allInnerTexts()).join("|") === "Permits in place|Supplier set-up|FLAME PH free POS|MarketplacePH store|First 30 days", `${where}: launch items`);
    await quality(l.page, `${where} launch`);
    if (screens) await l.page.screenshot({ path: `${shotDir}/launch-${width}.png` });
    if (l.errors.length) failures.push(`${where} launch: ${l.errors.join(" | ")}`);
    await l.context.close();
  }

  // A signed lead offers the launch checklist, and the link starts it with the franchise's name.
  const member = { name: "Example Member", email: "member@example.com", badge: null };
  const s = await open(412, "/franchise/inquiries", { member, routes: { "**/api/franchise/leads**": { configured: true, leads: [{ id: "l1", listing_id: "x1", title: "Example Tea franchise", kind: "question", stage: "signed", message: "When can I open?", reply: "Welcome aboard.", created_at: "2026-12-20T00:00:00Z" }] } } });
  await s.page.waitForSelector("text=Start my launch checklist", { timeout: 10000 }).catch(() => {});
  const startLink = s.page.locator("a", { hasText: "Start my launch checklist" });
  check(await startLink.count() === 1, "signed franchise lead offers the launch checklist");
  if (await startLink.count()) {
    await startLink.click();
    await s.page.waitForSelector(".nd-budget-check");
    check((await s.page.locator(".nd-fr-hero p").first().innerText()).includes("Example Tea franchise"), "launch checklist names the franchise");
  }
  await s.context.close();
} finally {
  await browser.close();
  await site.stop?.();
}

if (failures.length) {
  console.error(`Budget checks failed:\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log(`Budget plan, matches, readiness and launch checks passed at ${WIDTHS.join(", ")}px.`);
