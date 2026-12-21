// Home question "What do you want to do?", the saved journey, and "Your next step" (journey, stage, one action).
// Part 1 checks the rules in public/journey.js without a browser. Part 2 checks the pages at 320-1440px.
// `--screens` saves screenshots to docs/screenshots/journey/.
import { mkdirSync, readFileSync } from "node:fs";
import vm from "node:vm";
import AxeBuilder from "@axe-core/playwright";
import { isolate, launchBrowser, startSite } from "./helpers/server.mjs";

const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };

// ---- Part 1: rules ----
{
  const store = new Map();
  const sandbox = { localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) }, window: {} };
  vm.runInNewContext(readFileSync("public/journey.js", "utf8"), sandbox);
  const J = sandbox.window.NDJourney;
  const ctx = (over = {}) => ({ saved: 0, compare: 0, requests: 0, pitch: false, hasName: false, hasOffering: false, frSaved: 0, frCompare: 0, frAsked: 0, ...over });

  check(J.JOURNEYS.filter((j) => j.side === "buy").map((j) => j.label).join("|") === "Start my first business|Buy a franchise or package|Buy an existing business|Buy in bulk / find suppliers|Find an investor or funder|Invest in or fund a business", "rules: Buy or start choices");
  check(J.JOURNEYS.filter((j) => j.side === "sell").map((j) => j.label).join("|") === "List my franchise|Sell or pasalo my business|Supply or manufacture|Offer professional services|Join Fulfillment by MSMEs", "rules: Sell or supply choices");

  const cases = [
    ["start", ctx(), "Discover", "#/budget"],
    ["start", ctx({ budgetDone: true, readyCount: 2 }), "Qualify", "#/ready"],
    ["start", ctx({ budgetDone: true, readyCount: 5 }), "Discover", "#/budget/results"],
    ["start", ctx({ budgetDone: true, launchOpen: true }), "Grow", "#/launch"],
    ["franchise", ctx({ frAsked: 1, launchOpen: true }), "Grow", "#/launch"],
    ["start", ctx({ saved: 1 }), "Qualify", "#/find"],
    ["start", ctx({ compare: 2 }), "Qualify", "#/compare"],
    ["franchise", ctx(), "Discover", "#/franchise"],
    ["franchise", ctx({ frSaved: 1 }), "Qualify", "#/franchise"],
    ["franchise", ctx({ frCompare: 2 }), "Qualify", "#/franchise/compare"],
    ["franchise", ctx({ frCompare: 2, frAsked: 1 }), "Connect", "#/franchise/inquiries"],
    ["existing", ctx(), "Discover", "#/buy-business"],
    ["existing", ctx({ saleSaved: 1 }), "Qualify", "#/buy-business"],
    ["existing", ctx({ saleSaved: 1, dealRequested: 1 }), "Connect", "#/deal-rooms"],
    ["existing", ctx({ dealRequested: 1, dealBuyerOpen: 1 }), "Deal", "#/deal-rooms"],
    ["bulk", ctx(), "Discover", "#/requirements/new"],
    ["bulk", ctx({ requests: 1 }), "Connect", "#/suppliers"],
    ["bulk", ctx({ reqOpen: 1 }), "Connect", "#/suppliers"],
    ["bulk", ctx({ reqOpen: 1, reqQuotes: 3 }), "Deal", "#/requirements"],
    ["bulk", ctx({ reqAwarded: 1 }), "Grow", "#/requirements"],
    ["funding", ctx(), "Discover", "#/funder-finder"],
    ["funding", ctx({ pitch: true }), "Connect", "#/investor-funder"],
    ["franchise", ctx({ max: 50000 }), "Discover", "#/franchise?max=50000"],
    ["invest", ctx(), "Discover", "#/investor-funder"],
    ["invest", ctx({ funderDraft: true }), "Qualify", "#/investor-funder"],
    ["franchisor", ctx(), "Discover", "#/profile"],
    ["franchisor", ctx({ hasName: true }), "Qualify", "#/franchisor"],
    ["franchisor", ctx({ hasName: true, franchiseReady: true }), "Qualify", "#/franchisor/listing"],
    ["seller", ctx(), "Qualify", "#/sell"],
    ["seller", ctx({ salePrep: 7 }), "Qualify", "#/sell/teaser"],
    ["seller", ctx({ teaserDraft: true, teaserSent: true }), "Connect", "#/deal-rooms"],
    ["seller", ctx({ teaserSent: true, dealSellerWaiting: 2 }), "Connect", "#/deal-rooms"],
    ["seller", ctx({ teaserSent: true, dealSellerOpen: 1 }), "Deal", "#/deal-rooms"],
    ["supplier", ctx(), "Discover", "#/supplier"],
    ["supplier", ctx({ supDraft: true }), "Qualify", "#/supplier"],
    ["supplier", ctx({ supDraft: true, supStatus: "in_review" }), "Qualify", "#/supplier"],
    ["supplier", ctx({ supStatus: "published" }), "Grow", "#/supplier"],
    ["supplier", ctx({ supStatus: "published", supRequestsOpen: 2 }), "Connect", "#/supplier/requests"],
    ["supplier", ctx({ supStatus: "published", reqWaiting: 2 }), "Connect", "#/supplier/requirements"],
    ["services", ctx(), "Discover", "#/pro/package"],
    ["services", ctx({ svDraft: true }), "Qualify", "#/pro/package"],
    ["services", ctx({ svStatus: "in_review" }), "Qualify", "#/pro"],
    ["services", ctx({ svInboxOpen: 2 }), "Connect", "#/consults"],
    ["services", ctx({ svPublished: 1 }), "Grow", "#/pro"],
    ["fulfillment", ctx(), "Discover", "#/fulfillment/start"],
  ];
  for (const [id, c, stage, href] of cases) {
    const s = J.decide(id, c);
    check(s.stage === stage && s.href === href && s.stageNumber === J.STAGES.indexOf(stage) + 1 && s.action, `rules: ${id} ${JSON.stringify(c)} gave ${s.stage} ${s.href}`);
  }
  check(J.decide(null, ctx()).href === "#/welcome" && J.decide("nope", ctx()).journey === null, "rules: no journey asks the welcome questions");
  // Every journey, in every context, ends with exactly one action on an existing route.
  for (const j of J.JOURNEYS) for (const c of [ctx(), ctx({ saved: 3, compare: 3, requests: 2, pitch: true, hasName: true, hasOffering: true })]) {
    const s = J.decide(j.id, c);
    check(/^#\//.test(s.href) && J.STAGES.includes(s.stage), `rules: ${j.id} has no valid action`);
  }

  // Saving keeps the rest of the profile.
  store.set("nd_member_profile_v1", JSON.stringify({ displayName: "Ana" }));
  check(J.set("supplier") && J.get().id === "supplier" && JSON.parse(store.get("nd_member_profile_v1")).displayName === "Ana", "rules: saving the journey dropped profile fields");
  check(!J.set("made-up"), "rules: an unknown journey was saved");

  // Suggestions: FLAME PH member type first (signed in only), then the profile's own "I am here as".
  sandbox.window.NegosyoDepotAuth = { signedIn: true, member: { memberType: "professional_expert" } };
  check(J.suggestion().journey === "services" && J.suggestion().source === "flame", "rules: professional_expert should suggest services");
  sandbox.window.NegosyoDepotAuth = { signedIn: false, member: null };
  store.set("nd_member_profile_v1", JSON.stringify({ memberType: "Aspiring entrepreneur" }));
  check(J.suggestion().journey === "start" && J.suggestion().source === "profile", "rules: profile member type should suggest start");
  check(J.SUGGEST.investor_funder.journey === "invest" && !J.SUGGEST.business.journey && J.SUGGEST.business.side === "sell", "rules: investors get the invest choice; business owners pick for themselves");
}

// ---- Part 2: pages ----
const WIDTHS = [320, 360, 412, 600, 820, 1024, 1440];
const screens = process.argv.includes("--screens");
const shotDir = "docs/screenshots/journey";
if (screens) mkdirSync(shotDir, { recursive: true });
const site = await startSite(Number(process.env.JOURNEY_TEST_PORT || 3250));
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
const visibleChoices = (page) => page.$$eval(".nd-journey-choice", (els) => els.filter((el) => el.offsetParent !== null).map((el) => el.dataset.ndJourney));

try {
  for (const width of WIDTHS) {
    const where = `${width}px`;
    const phone = width < 600;

    // Visitor: the question, two sides, 44px targets, no sideways scroll, no serious accessibility problems.
    const v = await open(width, "/");
    check((await v.page.locator("#main h1").first().textContent()).trim() === "What do you want to do?", `${where}: Home does not ask the question first`);
    check(!(await v.page.locator(".nd-next:visible").count()), `${where}: visitor sees "Your next step"`);
    const shown = await visibleChoices(v.page);
    check(phone ? shown.length === 6 && shown[0] === "start" : shown.length === 11, `${where}: ${shown.length} choices visible`);
    if (phone) {
      await v.page.locator('[data-nd-side="sell"]').click();
      const sell = await visibleChoices(v.page);
      check(sell[0] === "franchisor" && sell.length === 5, `${where}: "Sell or supply" switch shows ${sell.join(",")}`);
      check(await v.page.locator('[data-nd-side="sell"]').getAttribute("aria-pressed") === "true", `${where}: switch state not announced`);
    } else {
      const side = await v.page.evaluate(() => { const [a, b] = [...document.querySelectorAll(".nd-journey-side")].map((s) => s.getBoundingClientRect()); return b.left >= a.right - 1; });
      check(side, `${where}: the two sides are not next to each other`);
    }
    const small = await v.page.$$eval(".nd-journey a, .nd-journey button", (els) => els.filter((el) => el.offsetParent !== null).map((el) => el.getBoundingClientRect()).filter((r) => r.height < 44 || r.width < 44).length);
    check(!small, `${where}: ${small} journey targets under 44px`);
    const ov = await v.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(ov <= 1, `${where}: Home scrolls sideways by ${ov}px`);
    const axe = await new AxeBuilder({ page: v.page }).include(".nd-journey").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    const serious = axe.violations.filter((x) => ["serious", "critical"].includes(x.impact));
    check(!serious.length, `${where}: accessibility: ${serious.map((x) => `${x.id} (${x.nodes.length})`).join(", ")}`);
    if (screens) await v.page.screenshot({ path: `${shotDir}/home-visitor-${width}.jpg`, type: "jpeg", quality: 70 });

    // Choosing saves the goal in the profile and opens its first step.
    if (phone) await v.page.locator('[data-nd-side="buy"]').click();
    await v.page.locator('[data-nd-journey="franchise"]').click();
    await v.page.waitForFunction(() => location.hash === "#/franchise");
    const saved = await v.page.evaluate(() => JSON.parse(localStorage.getItem("nd_member_profile_v1") || "{}").journey);
    check(saved === "franchise", `${where}: choice saved as ${saved}`);
    if (v.errors.length) failures.push(`${where}: ${v.errors.join(" | ")}`);
    await v.context.close();

    // Signed in with a FLAME PH member type (welcome questions skipped): the matching choice is suggested and its side is open.
    const m = await open(width, "/", { storage: { nd_member_profile_v1: JSON.stringify({ survey: { skippedAt: "2026-12-18T00:00:00Z" } }) }, member: { name: "Example Member", email: "member@example.com", memberType: "manufacturer_supplier", badge: null } });
    await m.page.waitForSelector(".nd-journey-choice.is-suggested");
    check(await m.page.locator(".nd-journey-choice.is-suggested").getAttribute("data-nd-journey") === "supplier", `${where}: manufacturer_supplier does not suggest "Supply or manufacture"`);
    check(await m.page.locator(".nd-journey-choice.is-suggested").isVisible(), `${where}: suggested choice is hidden`);
    check(!(await m.page.locator(".nd-next:visible").count()), `${where}: next-step card shows on Home before a goal is chosen`);
    if (screens) await m.page.screenshot({ path: `${shotDir}/home-suggested-${width}.jpg`, type: "jpeg", quality: 70 });
    await m.context.close();

    // Signed in with a goal: "Your next step" on Home (under the question) and in My Workspace.
    const storage = { nd_member_profile_v1: JSON.stringify({ displayName: "Ana", journey: "start" }), nd_compare: JSON.stringify(["a", "b"]) };
    const member = { name: "Ana", email: "ana@example.com", badge: null };
    for (const hash of ["/", "/dashboard"]) {
      const s = await open(width, hash, { member, storage });
      const card = s.page.locator(".nd-next:visible");
      check((await card.count()) === 1, `${where} ${hash}: "Your next step" shows ${await card.count()} times`);
      const text = await card.first().textContent();
      check(/Start my first business/.test(text) && /Stage 2 of 5: Qualify/.test(text), `${where} ${hash}: card does not show journey and stage: ${text}`);
      check((await card.locator("a").count()) === 1 && (await card.locator("a").getAttribute("href")) === "#/compare", `${where} ${hash}: card should have one action to compare`);
      if (hash === "/") {
        check(await s.page.locator(".nd-journey-choice.is-chosen").getAttribute("data-nd-journey") === "start", `${where}: chosen goal not marked`);
        const first = await s.page.evaluate(() => document.querySelector("#main h1, #main h2")?.tagName);
        check(first === "H1", `${where}: Home does not start with its heading`);
      }
      const o = await s.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(o <= 1, `${where} ${hash}: scrolls sideways by ${o}px`);
      if (screens) await s.page.screenshot({ path: `${shotDir}/next-step-${hash === "/" ? "home" : "workspace"}-${width}.jpg`, type: "jpeg", quality: 70 });
      if (s.errors.length) failures.push(`${where} ${hash}: ${s.errors.join(" | ")}`);
      await s.context.close();
    }
  }

  // Saving the profile form keeps the chosen goal.
  const p = await open(412, "/profile", { storage: { nd_member_profile_v1: JSON.stringify({ journey: "seller" }) } });
  await p.page.fill("#profileName", "Ana");
  await p.page.check("#profileConsent");
  await p.page.locator("#memberProfileForm button[type=submit], #memberProfileForm .btn-primary").first().click();
  const kept = await p.page.evaluate(() => JSON.parse(localStorage.getItem("nd_member_profile_v1") || "{}"));
  check(kept.journey === "seller" && kept.displayName === "Ana", `profile save dropped the goal: ${JSON.stringify(kept)}`);
  await p.context.close();
} finally {
  await browser.close();
  site.stop();
}
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`Journey checks passed: rules, and pages at ${WIDTHS.join(", ")}px.`);
