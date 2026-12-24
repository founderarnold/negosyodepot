// FLAME PH Phase 7 Step 10: "Message on FLAME PH" and "Call on FLAME PH" in a NegosyoDepot conversation, at 360, 768 and
// 1280px. Server answers are faked (FLAME PH's own page checks who may open the chat). `--screens` saves screenshots
// to docs/screenshots/flame-links/.
import { mkdirSync } from "node:fs";
import { cleanLinkSwitch } from "../lib/flame-chat-links.ts";
import { isolate, launchBrowser, startSite } from "./helpers/server.mjs";

const screens = process.argv.includes("--screens");
const shotDir = "docs/screenshots/flame-links";
if (screens) mkdirSync(shotDir, { recursive: true });
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };
const ID = "11111111-1111-4111-8111-111111111111";
const THREAD = { thread_kind: "deal_room", thread_id: ID, listing_id: null, requirement_id: null, title: "Example cafe for sale in Iloilo", side: "buying", last_event: "offer", last_by_me: false, last_at: new Date().toISOString(), unread: 0, has_offer: true, events: 1 };
const member = { name: "Example Member", email: "member@example.com", badge: null };

// The switch as read from FLAME PH: unknown or odd answers mean off.
check(cleanLinkSwitch(null).links === "off" && cleanLinkSwitch({ links: "yes" }).links === "off" && cleanLinkSwitch({ links: "pilot", calls: "everyone" }).calls === "everyone", "switch: unknown answers must read as off");

const site = await startSite(Number(process.env.FLAME_LINKS_TEST_PORT || 3281));
const browser = await launchBrowser();
async function open(width, flame) {
  const phone = width < 600;
  const context = await browser.newContext({ viewport: { width, height: phone ? 780 : 900 }, serviceWorkers: "block", hasTouch: width < 1024, isMobile: phone });
  const page = await context.newPage();
  await isolate(page, { member });
  await page.route("**/api/inbox**", (r) => {
    const u = new URL(r.request().url());
    const reply = (body) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (r.request().method() === "POST") return reply({ configured: true, ok: true });
    if (u.searchParams.get("count") === "1") return reply({ configured: true, unread: 0 });
    if (u.searchParams.get("kind")) return reply({ configured: true, events: [] });
    return reply({ configured: true, threads: [THREAD], unread: 0, ...(flame ? { flame } : {}) });
  });
  await page.goto(`${site.origin}/#/inbox/deal_room/${ID}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".nd-ib-detail-title");
  await page.waitForTimeout(500);
  return { page, context };
}
try {
  for (const width of [360, 768, 1280]) {
    const { page, context } = await open(width, { hub: "https://www.flameph.org", links: "everyone", calls: "everyone" });
    const msg = await page.getAttribute("[data-nd-flame-message]", "href").catch(() => null);
    const call = await page.getAttribute("[data-nd-flame-call]", "href").catch(() => null);
    check(msg === `https://www.flameph.org/messages/link/negosyodepot/deal_room%3A${ID}`, `${width}: Message link points to the same FLAME PH chat (${msg})`);
    check(call === `https://www.flameph.org/messages/link/negosyodepot/deal_room%3A${ID}?call=1`, `${width}: Call link (${call})`);
    const small = await page.$$eval("[data-nd-flame-links] a", (els) => els.map((e) => e.getBoundingClientRect()).filter((r) => r.height < 44 || r.width < 44).length);
    check(small === 0, `${width}: the FLAME PH buttons are thumb size`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(overflow <= 1, `${width}: page scrolls sideways by ${overflow}px`);
    if (screens) { await page.locator("[data-nd-flame-links]").scrollIntoViewIfNeeded(); await page.screenshot({ path: `${shotDir}/flame-links-${width}.png` }); }
    await context.close();
  }
  // Switched off on FLAME PH (or an odd address): no links.
  for (const flame of [{ hub: "https://www.flameph.org", links: "off", calls: "everyone" }, { hub: "javascript:alert(1)", links: "everyone", calls: "everyone" }, null]) {
    const { page, context } = await open(360, flame);
    check(!(await page.$("[data-nd-flame-links]")), `no links when ${JSON.stringify(flame)}`);
    await context.close();
  }
  // Calls switched off: Message only.
  const { page, context } = await open(360, { hub: "https://www.flameph.org", links: "everyone", calls: "off" });
  check(!!(await page.$("[data-nd-flame-message]")) && !(await page.$("[data-nd-flame-call]")), "calls off: Message only");
  await context.close();
} finally {
  await browser.close();
  await site.stop?.();
}
if (failures.length) { console.error(failures.map((f) => `FAIL ${f}`).join("\n")); process.exit(1); }
console.log("flame-links: all checks passed (360, 768, 1280; off; calls off)");
