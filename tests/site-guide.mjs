// "Which site is for you" on Home (owner, 21 Dec 2026), at 320, 360, 412, 600, 820, 1024 and 1440px:
//  - right after "What do you want to do?", Home says NegosyoDepot is for buying and selling between businesses and
//    lists the flagship B2B programs, each linking to a page that exists;
//  - a note says active B2B members can be considered to pre-qualify as FLAME PH chapter builders, meetup venues or
//    community leaders, with links to the FLAME PH forms, and never says they are approved;
//  - a retail panel sends shoppers to MarketplacePH;
//  - members with B2B activity on this device see "You have already started B2B work here".
// `--screens` saves screenshots to docs/screenshots/site-guide/.
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { isolate, launchBrowser, startSite } from "./helpers/server.mjs";

const WIDTHS = [320, 360, 412, 600, 820, 1024, 1440];
const screens = process.argv.includes("--screens");
const shotDir = "docs/screenshots/site-guide";
if (screens) mkdirSync(shotDir, { recursive: true });
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };
const site = await startSite(Number(process.env.SITE_GUIDE_TEST_PORT || 3293));
const browser = await launchBrowser();

async function open(width, { storage = {} } = {}) {
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 780 : 900 }, serviceWorkers: "block", hasTouch: width < 1024, isMobile: width < 600 });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await isolate(page);
  await page.addInitScript((items) => { for (const [k, v] of Object.entries(items)) localStorage.setItem(k, JSON.stringify(v)); }, storage);
  await page.goto(`${site.origin}/#/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#main h1");
  await page.waitForSelector(".nd-guide");
  return { page, context, errors };
}

try {
  for (const width of WIDTHS) {
    const where = `${width}px`;
    const { page, context, errors } = await open(width);
    check((await page.locator("#main h1").count()) === 1 && /What do you want to do\?/.test(await page.locator("#main h1").innerText()), `${where}: Home h1 changed`);
    // Order: the journey question first, then the guide, then the rest of Home.
    const order = await page.evaluate(() => {
      const j = document.querySelector(".nd-journey"), g = document.querySelector(".nd-guide");
      return !!j && !!g && !!(j.compareDocumentPosition(g) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    check(order, `${where}: guide comes after "What do you want to do?"`);
    check(/between businesses/.test(await page.locator("#ndGuideTitle").innerText()), `${where}: B2B heading`);
    const hrefs = await page.$$eval(".nd-guide-program", (as) => as.map((a) => a.getAttribute("href")));
    check(hrefs.length === 8, `${where}: 8 flagship programs (got ${hrefs.length})`);
    for (const h of ["#/requirements/new", "#/suppliers", "#/supplier", "#/franchise", "#/buy-business", "#/services", "#/fulfillment", "https://www.flameph.org/group-order"]) check(hrefs.includes(h), `${where}: program link ${h}`);
    const lead = await page.locator(".nd-guide-lead-panel").innerText();
    check(/pre-qualify/.test(lead) && /chapter builder/.test(lead) && /meetup venue/.test(lead) && /community leader/.test(lead), `${where}: pre-qualify note names the three roles`);
    check(/not an approval/.test(lead), `${where}: pre-qualify note says it is not an approval`);
    const leadLinks = await page.$$eval(".nd-guide-links a", (as) => as.map((a) => a.getAttribute("href")));
    check(leadLinks.join(" ") === "https://www.flameph.org/get-involved/chapter-builder https://www.flameph.org/get-involved/chapter-builder#venue https://www.flameph.org/get-involved/chapter-leader", `${where}: FLAME PH chapter links`);
    check((await page.locator(".nd-guide-retail .nd-guide-btn").getAttribute("href")) === "https://www.marketplaceph.com/", `${where}: MarketplacePH link`);
    check((await page.locator(".nd-guide-yours").count()) === 0, `${where}: no "already started" note without activity`);
    const small = await page.$$eval(".nd-guide a", (els) => els.map((el) => el.getBoundingClientRect()).filter((r) => r.height < 44).length);
    check(small === 0, `${where}: touch targets under 44px`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(overflow <= 1, `${where}: page scrolls sideways by ${overflow}px`);
    const cut = await page.$$eval(".nd-guide *", (els) => els.filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1).length);
    check(cut === 0, `${where}: ${cut} guide parts cut off at the right edge`);
    const axe = await new AxeBuilder({ page }).include(".nd-guide").withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    const bad = axe.violations.filter((v) => ["serious", "critical"].includes(v.impact));
    check(!bad.length, `${where}: accessibility: ${bad.map((v) => `${v.id} (${v.nodes[0].target.join(" ")})`).join(", ")}`);
    if (screens) {
      await page.locator(".nd-guide").screenshot({ path: `${shotDir}/home-guide-${width}.png` });
    }
    check(!errors.length, `${where}: page errors: ${errors.join(" | ")}`);
    await context.close();
  }

  // A member who posted a buying requirement on this device sees the "already started" note.
  const { page, context, errors } = await open(360, { storage: { nd_requirements_v1: { open: 1, quotes: 0, awarded: 0 } } });
  check((await page.locator(".nd-guide-yours").count()) === 1, "active: already-started note shown");
  check(!errors.length, `active: page errors: ${errors.join(" | ")}`);
  await context.close();

  // The rule itself.
  const p2 = await (await browser.newContext()).newPage();
  await isolate(p2);
  await p2.goto(`${site.origin}/#/`, { waitUntil: "domcontentloaded" });
  await p2.waitForFunction(() => !!window.NDSiteGuide);
  const counts = await p2.evaluate(() => [
    window.NDSiteGuide.b2bActivity({}),
    window.NDSiteGuide.b2bActivity({ reqOpen: 2 }),
    window.NDSiteGuide.b2bActivity({ supStatus: "published", svDraft: true, frAsked: 1, teaserSent: true }),
    window.NDSiteGuide.b2bActivity({ saved: 5, compare: 2 }),
  ]);
  check(JSON.stringify(counts) === "[0,1,4,0]", `b2bActivity rule: ${JSON.stringify(counts)}`);
} finally {
  await browser.close();
  site.stop();
}
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log("Site guide checks passed: B2B programs, pre-qualify note, MarketplacePH panel at 320, 360, 412, 600, 820, 1024, 1440px.");
