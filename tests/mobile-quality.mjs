// Navigation quality at 320, 360, 412, 600, 820, 1024 and 1440px: the right navigation for each width, no sideways
// scrolling, 44px touch targets, no serious accessibility problems in the navigation, working Create sheet and menu,
// and the list/detail panes on Explore. `--screens` also saves screenshots to docs/screenshots/nav-shell/.
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { assert, isolate, launchBrowser, startSite } from "./helpers/server.mjs";

const WIDTHS = [320, 360, 412, 600, 820, 1024, 1440];
const screens = process.argv.includes("--screens");
const shotDir = "docs/screenshots/nav-shell";
if (screens) mkdirSync(shotDir, { recursive: true });
const member = { name: "Example Member", email: "member@example.com", badge: null };
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };

const site = await startSite(Number(process.env.QUALITY_TEST_PORT || 3240));
const browser = await launchBrowser();

async function open(width, hash, opts = {}) {
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 780 : width < 1024 ? 900 : 900 }, serviceWorkers: "block", hasTouch: width < 1024, isMobile: width < 600 });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await isolate(page, opts);
  await page.goto(`${site.origin}/#${hash}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#main h1");
  if (opts.member) await page.waitForSelector(".nd-avatar");
  return { page, context, errors };
}

const visibleBox = (page, selector) => page.$$eval(selector, (els) => els.filter((el) => el.offsetParent !== null || getComputedStyle(el).position === "fixed").map((el) => {
  const r = el.getBoundingClientRect();
  return { w: r.width, h: r.height, label: (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 40) };
}).filter((r) => r.w > 0 && r.h > 0));

try {
  for (const width of WIDTHS) {
    const where = `${width}px`;
    const { page, context, errors } = await open(width, "/");

    // No sideways scrolling.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(overflow <= 1, `${where}: page scrolls sideways by ${overflow}px`);

    // The right navigation for the width.
    const shown = async (sel) => page.locator(sel).first().isVisible();
    if (width < 600) {
      check(await shown(".nd-tabbar"), `${where}: tab bar hidden`);
      const labels = await page.$$eval(".nd-tabbar .nd-tab span", (s) => s.map((x) => x.textContent.trim()));
      check(labels.join(",") === "Home,Explore,Create,Inbox,Me", `${where}: tab order is ${labels.join(",")}`);
      check(!(await shown(".nd-rail")) && !(await shown(".nd-side")), `${where}: rail or side menu showing on a phone`);
      const bar = await page.locator(".nd-tabbar").boundingBox();
      check(Math.abs(bar.y + bar.height - (await page.evaluate(() => innerHeight))) <= 1, `${where}: tab bar is not at the bottom`);
    } else if (width < 1024) {
      check(await shown(".nd-rail") && !(await shown(".nd-tabbar")) && !(await shown(".nd-side")), `${where}: expected the side rail only`);
    } else {
      check(await shown(".nd-side") && !(await shown(".nd-rail")) && !(await shown(".nd-tabbar")), `${where}: expected the side menu only`);
      const groups = await page.$$eval(".nd-side .nd-menu-group h2", (h) => h.map((x) => x.textContent.trim()));
      check(groups.join(",") === "Buy or start,Sell or supply,Fulfillment,Funding,Resources", `${where}: menu groups are ${groups.join(",")}`);
      const b2b = await page.$$eval(".nd-side .nd-menu-group", (gs) => gs.find((g) => g.querySelector("h2").textContent === "Sell or supply")?.textContent.includes("B2B Network"));
      check(b2b, `${where}: B2B Network is not in "Sell or supply"`);
    }
    // Top bar: logo, search, app switcher, sign in.
    check(await shown(".nd-logo"), `${where}: logo hidden`);
    check(await shown(width >= 1024 ? ".nd-search" : ".nd-search-btn"), `${where}: search hidden`);
    check(await shown(".nd-switcher"), `${where}: app switcher hidden`);
    check(await shown(".nd-signin"), `${where}: sign-in button hidden`);
    const clipped = await page.$$eval(".nd-topbar-row > *", (els) => els.filter((el) => el.offsetParent !== null).filter((el) => { const r = el.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth + 0.5; }).map((el) => el.className));
    check(!clipped.length, `${where}: top bar items cut off: ${clipped.join(", ")}`);
    const topbar = await page.locator(".nd-topbar").boundingBox();
    check(topbar.height <= 72, `${where}: top bar wraps (${topbar.height}px tall)`);

    // Touch targets of at least 44 x 44px in the navigation.
    const small = (await visibleBox(page, ".nd-topbar a, .nd-topbar button, .nd-topbar summary, .nd-tabbar a, .nd-tabbar button, .nd-rail a, .nd-rail button, .nd-side a, .nd-side button, .nd-side summary")).filter((r) => r.h < 44 || r.w < 44);
    check(!small.length, `${where}: small touch targets: ${JSON.stringify(small.slice(0, 4))}`);

    // Accessibility of the navigation (WCAG 2.2 A and AA rules).
    const axe = await new AxeBuilder({ page }).include(".nd-topbar").include(".nd-shell > nav").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    const serious = axe.violations.filter((v) => ["serious", "critical"].includes(v.impact));
    check(!serious.length, `${where}: accessibility: ${serious.map((v) => `${v.id} (${v.nodes.length})`).join(", ")}`);

    if (screens) await page.screenshot({ path: `${shotDir}/home-${width}.jpg`, type: "jpeg", quality: 70 });

    // Create: a sheet with the four actions; Escape closes it and focus goes back.
    const createButton = page.locator(width < 600 ? ".nd-tabbar [data-nd-open-create]" : width < 1024 ? ".nd-rail [data-nd-open-create]" : ".nd-side [data-nd-open-create]");
    await createButton.click();
    await page.waitForSelector("dialog.nd-sheet[open]");
    const actions = await page.$$eval("dialog.nd-sheet[open] .nd-create-list strong", (s) => s.map((x) => x.textContent));
    check(actions.join("|") === "Post a listing|Post a buying requirement|Offer a service|Sell my business", `${where}: Create sheet shows ${actions.join("|")}`);
    if (screens && (width === 360 || width === 820)) await page.screenshot({ path: `${shotDir}/create-${width}.jpg`, type: "jpeg", quality: 70 });
    await page.keyboard.press("Escape");
    await page.waitForSelector("dialog.nd-sheet[open]", { state: "detached" }).catch(() => {});
    check(!(await page.locator("dialog.nd-sheet[open]").count()), `${where}: Escape does not close the Create sheet`);
    check(await createButton.evaluate((b) => b === document.activeElement), `${where}: focus does not return to Create`);
    await page.locator("[data-nd-open-create]:visible").first().click();
    await page.locator("dialog.nd-sheet[open] a", { hasText: "Sell my business" }).click();
    await page.waitForFunction(() => location.hash === "#/sell-business");
    check(!(await page.locator("dialog.nd-sheet[open]").count()), `${where}: sheet stays open after choosing an action`);

    // Menu drawer below 1024px, with every group and B2B Network.
    if (width < 1024) {
      await page.locator("[data-nd-open-menu]:visible").first().click();
      await page.waitForSelector("dialog.nd-drawer[open]");
      const drawer = await page.locator("dialog.nd-drawer[open]").evaluate((d) => d.textContent);
      check(/Buy or start/.test(drawer) && /Sell or supply/.test(drawer) && /B2B Network/.test(drawer) && /Fulfillment/.test(drawer) && /Funding/.test(drawer) && /Resources/.test(drawer), `${where}: menu drawer is missing groups`);
      if (screens && (width === 360 || width === 820)) await page.screenshot({ path: `${shotDir}/menu-${width}.jpg`, type: "jpeg", quality: 70 });
      await page.keyboard.press("Escape");
    }
    if (errors.length) failures.push(`${where}: ${errors.join(" | ")}`);
    await context.close();

    // Explore: example listings are labelled; from 600px a card opens in the detail pane, the full page still works.
    const ex = await open(width, "/explore");
    const cards = await ex.page.locator("#listingGrid .listing-card").count();
    const flagged = await ex.page.locator("#listingGrid .listing-card [data-example-listing]").count();
    check(cards > 0 && flagged === cards, `${where}: ${cards - flagged} listing cards are not labelled as examples`);
    check(!(await ex.page.getByText("Seller details reviewed").count()), `${where}: made-up "Seller details reviewed" still shown`);
    await ex.page.locator("#listingGrid .listing-card a.btn-primary").first().click();
    if (width >= 600) {
      await ex.page.waitForSelector(".nd-detail-pane h2");
      check(ex.page.url().endsWith("#/explore"), `${where}: list/detail changed the route`);
      check(await ex.page.locator(".nd-detail-pane .nd-example-flag").isVisible(), `${where}: detail pane does not say it is an example`);
      const panes = await ex.page.evaluate(() => { const l = document.querySelector(".nd-list-pane").getBoundingClientRect(), d = document.querySelector(".nd-detail-pane").getBoundingClientRect(); return d.left >= l.right - 1; });
      check(panes, `${where}: list and detail are not side by side`);
      const stuck = await ex.page.evaluate(() => { scrollTo(0, 1500); const t = document.querySelector(".nd-topbar").getBoundingClientRect().top; const nav = document.querySelector(innerWidth >= 1024 ? ".nd-side" : ".nd-rail").getBoundingClientRect(); return Math.abs(t) < 1 && nav.top < innerHeight && nav.bottom > 0; });
      check(stuck, `${where}: top bar or side navigation scrolls away`);
      const ov = await ex.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(ov <= 1, `${where}: Explore scrolls sideways by ${ov}px`);
      if (screens) await ex.page.screenshot({ path: `${shotDir}/explore-${width}.jpg`, type: "jpeg", quality: 70 });
    } else {
      await ex.page.waitForFunction(() => location.hash.startsWith("#/opportunity/"));
      check(await ex.page.locator("[data-example-listing]").first().isVisible(), `${where}: opportunity page does not say it is an example`);
      if (screens) await ex.page.screenshot({ path: `${shotDir}/opportunity-${width}.jpg`, type: "jpeg", quality: 70 });
    }
    await ex.context.close();

    // Signed in: avatar instead of sign-in, Inbox goes to FLAME PH, and "Your next step" shows one action.
    const signed = await open(width, "/dashboard", { member });
    check(await signed.page.locator(".nd-avatar").isVisible(), `${where}: avatar missing when signed in`);
    const next = signed.page.locator(".nd-next:visible");
    check((await next.count()) === 1 && (await next.locator("a").count()) === 1, `${where}: "Your next step" should show once with one action`);
    if (width < 1024) {
      const inbox = await signed.page.locator(`${width < 600 ? ".nd-tabbar" : ".nd-rail"} a:has-text("Inbox")`).getAttribute("href");
      check(inbox === "https://www.flameph.org/workspace/inbox", `${where}: Inbox goes to ${inbox}`);
    }
    if (screens) await signed.page.screenshot({ path: `${shotDir}/signed-in-${width}.jpg`, type: "jpeg", quality: 70 });
    await signed.context.close();
  }

} finally {
  await browser.close();
  site.stop();
}
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`Navigation checks passed at ${WIDTHS.join(", ")}px (320px is the 200% zoom reflow width).`);
