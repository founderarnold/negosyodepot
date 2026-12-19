// Welcome survey (#/welcome): one question per screen, skippable, saved to the NegosyoDepot profile, and not asking
// what FLAME PH already told us. Part 1 checks the question flow without a browser; part 2 checks pages at 320-1440px.
// `--screens` saves screenshots to docs/screenshots/survey/.
import { mkdirSync, readFileSync } from "node:fs";
import vm from "node:vm";
import AxeBuilder from "@axe-core/playwright";
import { isolate, launchBrowser, startSite } from "./helpers/server.mjs";

const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };

// ---- Part 1: question flow ----
{
  const store = new Map();
  const sandbox = { localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) }, window: { addEventListener() {} }, document: { addEventListener() {} }, infoPage: () => "" };
  sandbox.window.window = sandbox.window;
  vm.runInNewContext(readFileSync("public/journey.js", "utf8"), sandbox);
  vm.runInNewContext(readFileSync("public/survey.js", "utf8"), sandbox);
  const S = sandbox.window.NDSurvey;
  check(S, "flow: survey did not load");
  const ids = (a, k = {}) => S.asked(a, k).map((q) => q.id).join(",");
  check(ids({}) === "role,journey,funding,industry,region,timeline", `flow: first screen set is ${ids({})}`);
  check(ids({ role: "owner", journey: "bulk" }) === "role,journey,funding,size,industry,region,timeline", `flow: owner asks size: ${ids({ role: "owner", journey: "bulk" })}`);
  check(ids({ role: "start", journey: "franchise" }) === "role,journey,funding,industry,budget,region,timeline", "flow: buyer asks budget, not size");
  check(ids({ role: "investor", journey: "invest" }) === "role,journey,industry,budget,region,timeline", "flow: investor is not asked if they need funding");
  check(ids({ role: "supplier" }, { role: "supplier" }).startsWith("journey,"), "flow: a FLAME PH member type skips the role question");
  // FLAME PH welcome answers: industry and province are not asked again.
  const k = S.knownFrom({ memberType: "business", flame: { industries: ["Space travel", "Tourism"], province: "Cebu", stage: "grow" } });
  check(k.role === "owner" && k.industry === "Tourism" && k.region === "Visayas" && k.province === "Cebu", `flow: known from FLAME PH ${JSON.stringify(k)}`);
  check(ids({ role: "owner", journey: "bulk" }, k) === "journey,funding,size,timeline", `flow: FLAME PH answers not skipped: ${ids({ role: "owner", journey: "bulk" }, k)}`);
  check(S.regionOf("Metro Manila") === "NCR" && S.regionOf("Davao del Sur") === "Mindanao" && S.regionOf("Pampanga") === "Luzon" && S.regionOf("") === null, "flow: province to island group");
  check(S.toProfile({}, {}, "x", { province: "Cebu" }).location === "Cebu" && S.toProfile({ location: "Mandaue" }, {}, "x", { province: "Cebu" }).location === "Mandaue", "flow: province fills an empty location only");
  check(S.FROM_FLAME.investor_funder === "investor" && S.FROM_FLAME.business === "owner" && !S.FROM_FLAME.community_leader, "flow: FLAME PH member types map to roles");
  const ownerGoals = S.QUESTIONS.find((q) => q.id === "journey").options({ role: "owner" }).map((o) => o[0]);
  check(["supplier", "bulk", "seller"].every((g) => ownerGoals.includes(g)), "flow: business owners are asked whether they sell, supply or buy in bulk");
  check(S.QUESTIONS.find((q) => q.id === "journey").options({ role: "owner" }, true).length === 11, "flow: 'See all' shows all 11 goals");
  check(S.QUESTIONS.find((q) => q.id === "journey").options({ role: "investor" })[0][0] === "invest", "flow: investors see 'Invest in or fund a business' first");

  // Saving answers: goal, budget and empty profile fields filled; what the member typed is kept.
  const p = S.toProfile({ displayName: "Ana", industry: "Coffee" }, { role: "start", journey: "franchise", industry: "Food & beverage", budget: "50000" }, "2026-12-18T00:00:00Z");
  check(p.journey === "franchise" && p.survey.budgetMax === 50000 && p.survey.doneAt && p.industry === "Coffee" && p.memberType === "Aspiring entrepreneur" && p.displayName === "Ana", `flow: profile after survey ${JSON.stringify(p)}`);
  check(S.toProfile({}, { budget: "unsure" }, "x").survey.budgetMax === 0 && !S.toProfile({}, {}, "x").journey, "flow: unsure budget and skipped goal save nothing extra");
}

// ---- Part 2: pages ----
const WIDTHS = [320, 360, 412, 600, 820, 1024, 1440];
const screens = process.argv.includes("--screens");
const shotDir = "docs/screenshots/survey";
if (screens) mkdirSync(shotDir, { recursive: true });
const site = await startSite(Number(process.env.SURVEY_TEST_PORT || 3260));
const browser = await launchBrowser();

async function open(width, hash, { member = null, storage = {} } = {}) {
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 780 : 900 }, serviceWorkers: "block", hasTouch: width < 1024, isMobile: width < 600 });
  await context.addInitScript((items) => { if (!sessionStorage.getItem("seeded")) { Object.entries(items).forEach(([k, v]) => localStorage.setItem(k, v)); sessionStorage.setItem("seeded", "1"); } }, storage);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await isolate(page, { member });
  await page.goto(`${site.origin}/#${hash}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#main h1");
  if (member) await page.waitForSelector(".nd-avatar");
  return { page, context, errors };
}
const heading = (page) => page.locator(".nd-survey h1").textContent().then((t) => t.trim());
const answer = async (page, text) => { await page.locator(".nd-survey-option", { hasText: text }).first().click(); await page.locator(".nd-survey-next").click(); };
const profileOf = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("nd_member_profile_v1") || "{}"));

try {
  for (const width of WIDTHS) {
    const where = `${width}px`;

    // Visitor, business owner: one question per screen, the "sell, supply or buy" question, skip, back, finish.
    const v = await open(width, "/welcome");
    check(await heading(v.page) === "Which best describes you?", `${where}: first question is ${await heading(v.page)}`);
    check((await v.page.locator(".nd-survey form").count()) === 1 && (await v.page.locator(".nd-survey-next:visible").count()) === 1, `${where}: not one question with one main action`);
    check(!(await v.page.locator(".nd-next:visible").count()), `${where}: next-step card shows on the survey`);
    const small = await v.page.$$eval(".nd-survey button, .nd-survey label, .nd-survey a", (els) => els.filter((el) => el.offsetParent !== null).map((el) => el.getBoundingClientRect()).filter((r) => r.height < 44 || r.width < 44).length);
    check(!small, `${where}: ${small} survey targets under 44px`);
    const axe = await new AxeBuilder({ page: v.page }).include(".nd-survey").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    const serious = axe.violations.filter((x) => ["serious", "critical"].includes(x.impact));
    check(!serious.length, `${where}: accessibility: ${serious.map((x) => `${x.id} (${x.nodes.length})`).join(", ")}`);
    if (screens) await v.page.screenshot({ path: `${shotDir}/question-1-${width}.jpg`, type: "jpeg", quality: 70 });

    await v.page.locator(".nd-survey-next").click(); // nothing chosen
    check(/Choose an answer/.test(await v.page.locator("[data-nd-survey-error]").textContent()), `${where}: no message when Next is pressed without an answer`);
    await answer(v.page, "I own a business");
    check(await heading(v.page) === "What do you want to do first: sell, supply or buy?", `${where}: owner question is ${await heading(v.page)}`);
    check(await v.page.evaluate(() => document.activeElement?.tagName) === "H1", `${where}: focus does not move to the new question`);
    if (screens) await v.page.screenshot({ path: `${shotDir}/question-owner-goal-${width}.jpg`, type: "jpeg", quality: 70 });
    await v.page.locator("[data-nd-survey-all]").click();
    check((await v.page.locator(".nd-survey-option").count()) === 11, `${where}: "See all" does not show 11 goals`);
    await answer(v.page, "Buy in bulk / find suppliers");
    await v.page.locator("[data-nd-survey-skip]").click(); // funding
    check(await heading(v.page) === "How many people work in your business, including you?", `${where}: skip did not move on`);
    await v.page.locator("[data-nd-survey-back]").click();
    check(await heading(v.page) === "Will you need funding for this?", `${where}: back did not go back`);
    await v.page.locator("[data-nd-survey-skip]").click();
    await answer(v.page, "2 to 9 people");
    await answer(v.page, "Food & beverage");
    await answer(v.page, "Visayas");
    check(await v.page.locator(".nd-survey-next").textContent() === "Finish", `${where}: last question does not say Finish`);
    await answer(v.page, "In 1 to 3 months");
    check(await heading(v.page) === "Thanks! Here is where to start.", `${where}: no thank-you screen`);
    const result = v.page.locator(".nd-survey-result");
    check((await result.locator("a").getAttribute("href")) === "#/requirements/new", `${where}: result action is ${await result.locator("a").getAttribute("href")}`);
    const p = await profileOf(v.page);
    check(p.journey === "bulk" && p.survey?.doneAt && p.survey.answers.size === "2-9" && !p.survey.answers.funding && p.industry === "Food & beverage" && p.memberType === "MSME owner", `${where}: saved profile ${JSON.stringify(p)}`);
    const ov = await v.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(ov <= 1, `${where}: survey scrolls sideways by ${ov}px`);
    if (screens) await v.page.screenshot({ path: `${shotDir}/done-${width}.jpg`, type: "jpeg", quality: 70 });
    if (v.errors.length) failures.push(`${where}: ${v.errors.join(" | ")}`);
    await v.context.close();

    // Signed-in member with a FLAME PH member type, nothing answered yet: Home sends them to the survey once,
    // the role question is skipped, and "Skip for now" goes back to Home without asking again.
    const member = { name: "Example Member", email: "member@example.com", memberType: "investor_funder", flame: { industries: ["Tourism"], province: "Cebu", stage: "grow" }, badge: null };
    const m = await open(width, "/", { member });
    await m.page.waitForFunction(() => location.hash === "#/welcome");
    await m.page.waitForSelector(".nd-survey h1");
    check(await heading(m.page) === "What do you want to do first?", `${where}: FLAME PH member asked ${await heading(m.page)}`);
    check(/From your FLAME PH profile: I invest in or fund businesses · Tourism · Cebu/.test(await m.page.locator(".nd-survey-note").textContent()), `${where}: FLAME PH answers not shown`);
    check((await m.page.locator(".nd-survey-count").textContent()) === "Question 1 of 2", `${where}: FLAME PH member asked ${await m.page.locator(".nd-survey-count").textContent()}`);
    check((await m.page.locator(".nd-survey-option strong").first().textContent()) === "Invest in or fund a business", `${where}: investor does not see the invest goal first`);
    if (screens) await m.page.screenshot({ path: `${shotDir}/member-first-${width}.jpg`, type: "jpeg", quality: 70 });
    await m.page.locator("[data-nd-survey-later]").click();
    await m.page.waitForFunction(() => location.hash === "#/");
    await m.page.waitForSelector(".nd-journey");
    check(!!(await profileOf(m.page)).survey?.skippedAt, `${where}: "Skip for now" not saved`);
    check(await m.page.locator(".nd-journey-choice.is-suggested").getAttribute("data-nd-journey") === "invest", `${where}: investor not suggested "Invest in or fund a business"`);
    await m.page.evaluate(() => { location.hash = "/explore"; });
    await m.page.waitForFunction(() => location.hash === "#/explore");
    await m.page.evaluate(() => { location.hash = "/"; });
    await m.page.waitForTimeout(150);
    check(m.page.url().endsWith("#/"), `${where}: survey asked again after "Skip for now"`);
    if (m.errors.length) failures.push(`${where}: ${m.errors.join(" | ")}`);
    await m.context.close();
  }
} finally {
  await browser.close();
  site.stop();
}
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`Survey checks passed: question flow, and pages at ${WIDTHS.join(", ")}px.`);
