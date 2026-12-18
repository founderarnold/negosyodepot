// Every hash route keeps working after the navigation change: same main heading as on main
// (tests/route-headings.json), no script errors, and the new navigation is on the page.
import { readFileSync } from "node:fs";
import { routeInventory } from "./route-inventory.mjs";
import { assert, isolate, launchBrowser, startSite } from "./helpers/server.mjs";

const expected = JSON.parse(readFileSync("tests/route-headings.json", "utf8"));
const routes = routeInventory();
const missing = routes.filter((path) => !(path in expected));
assert(!missing.length, `Routes without a recorded heading: ${missing.join(", ")}`);
const dropped = Object.keys(expected).filter((path) => !routes.includes(path));
assert(!dropped.length, `Routes that no longer exist: ${dropped.join(", ")}`);

const site = await startSite(Number(process.env.ROUTE_TEST_PORT || 3217));
const browser = await launchBrowser();
const failures = [];
try {
  // Old file URLs still answer, so cached pages and bookmarks keep working.
  for (const file of ["/styles-fulfillment.css", "/design-system.css", "/app-fulfillment.js", "/redesign.js", "/auth.js", "/bundles/site.js", "/bundles/site.css"]) {
    const res = await fetch(`${site.origin}${file}`);
    if (res.status !== 200) failures.push(`${file} answered ${res.status}`);
  }
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (msg) => { if (msg.type() === "error" && /Content Security Policy|Refused to/.test(msg.text())) errors.push(msg.text()); });
  await isolate(page);
  for (const path of routes) {
    errors.length = 0;
    await page.goto(`${site.origin}/#${path}`, { waitUntil: "domcontentloaded" });
    try {
      await page.waitForSelector("#main h1", { timeout: 15000 });
      const heading = (await page.locator("#main h1").first().innerText()).trim();
      if (heading !== expected[path]) failures.push(`${path}: heading "${heading}", expected "${expected[path]}"`);
      if (!(await page.locator(".nd-topbar").count())) failures.push(`${path}: new top bar missing`);
      if (!(await page.locator(".nd-side").count())) failures.push(`${path}: side menu missing`);
      if (await page.locator(".site-header:visible, .mobile-dock:visible").count()) failures.push(`${path}: old header or dock still visible`);
    } catch (error) {
      failures.push(`${path}: ${error.message.split("\n")[0]}`);
    }
    if (errors.length) failures.push(`${path}: ${errors.join(" | ")}`);
  }
  // Hash links in the new navigation all lead to declared routes.
  await page.goto(`${site.origin}/#/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".nd-side");
  const navLinks = await page.$$eval(".nd-topbar a[href^='#'], .nd-side a[href^='#'], .nd-tabbar a[href^='#'], .nd-rail a[href^='#'], dialog a[href^='#']", (as) => as.map((a) => a.getAttribute("href").slice(1).split("?")[0]));
  const known = new Set(routes);
  for (const link of new Set(navLinks)) if (!known.has(link)) failures.push(`Navigation links to an undeclared route: #${link}`);
} finally {
  await browser.close();
  site.stop();
}
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`All ${routes.length} hash routes render the same heading as main, with the new navigation and no errors.`);
