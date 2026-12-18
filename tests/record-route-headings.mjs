// Records the h1 of every hash route on a given checkout (run it on main before a navigation change):
//   ROUTE_TEST_URL=http://127.0.0.1:3000 node tests/record-route-headings.mjs > tests/route-headings.json
import { routeInventory } from "./route-inventory.mjs";
import { isolate, launchBrowser } from "./helpers/server.mjs";

const origin = process.env.ROUTE_TEST_URL.replace(/\/$/, "");
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
await isolate(page);
const out = {};
for (const path of routeInventory(process.env.ROUTE_PUBLIC_DIR || "public")) {
  await page.goto(`${origin}/#${path}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#main h1", { timeout: 15000 });
  out[path] = (await page.locator("#main h1").first().innerText()).trim();
}
await browser.close();
console.log(JSON.stringify(out, null, 2));
