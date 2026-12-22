// Me, FLAME PH points, invite friends and the phone menu at 320, 360, 412, 600, 820, 1024 and 1440px.
//  - The Me tab always opens #/me on NegosyoDepot. It never jumps to flameph.org (it used to send signed-out visitors
//    straight to FLAME PH's login, which flashed flameph.org's screen). Signing in is a clear button on the page.
//  - Signed in: the FLAME PH balance and level (read through /api/points), Redeem on FLAME PH, the member's invite link.
//  - "Invite friends for rewards points": Copy Link copies the link; tips explain the points. Also on #/install.
//  - "+20 FLAME PH points" message after an action that earned points.
//  - The phone menu is laid out like flameph.org's, with an icon on every link and one section open at a time.
// Server answers are faked (the database rules are covered by supabase/tests/points_rls.sql).
// `--screens` saves screenshots to docs/screenshots/me/.
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { isolate, launchBrowser, startSite } from "./helpers/server.mjs";

const WIDTHS = [320, 360, 412, 600, 820, 1024, 1440];
const screens = process.argv.includes("--screens");
const shotDir = "docs/screenshots/me";
if (screens) mkdirSync(shotDir, { recursive: true });
const member = { name: "Example Member", email: "member@example.com", badge: null };
const POINTS = { balance: 245, earned: 265, fromSite: 75, level: { name: "Gold", step: 2, of: 5, next: "Platinum", toNext: 35, progress: 83 },
  code: "FP-000123", invite: "https://www.negosyodepot.com/?ref=FP-000123", redeem: "https://www.flameph.org/account/rewards" };
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };

const site = await startSite(Number(process.env.ME_TEST_PORT || 3284));
const browser = await launchBrowser();

async function open(width, hash, { signedIn = false, live = true, toasts = [], shareEarn = null } = {}) {
  const phone = width < 600;
  const context = await browser.newContext({ viewport: { width, height: phone ? 780 : 900 }, serviceWorkers: "block", hasTouch: width < 1024, isMobile: phone });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: site.origin });
  const page = await context.newPage();
  const errors = [], hub = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await isolate(page, { member: signedIn ? member : null });
  // Sign-in is on (like negosyodepot.com) but this visitor is not signed in: the Me tab must still stay here.
  if (!signedIn && live) await page.route("**/api/me", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ enabled: true, signedIn: false, member: null, check: false }) }));
  page.on("request", (r) => { if (/\/auth\/flame\/start|flameph\.org/.test(r.url()) && r.isNavigationRequest()) hub.push(r.url()); });
  let toastCalls = 0;
  await page.route("**/api/points**", (r) => {
    const only = r.request().url().includes("toasts=1");
    if (only) toastCalls += 1;
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(only ? { toasts: toastCalls > 1 ? toasts : [] } : { points: POINTS, toasts: [] }) });
  });
  if (shareEarn) await page.route("https://www.flameph.org/api/ecosystem/share-earn?site=negosyodepot", (r) => r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": site.origin }, body: JSON.stringify(shareEarn) }));
  await page.route("**/api/requirements**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"configured":true,"ok":true}' }));
  await page.goto(`${site.origin}/#${hash}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#main h1");
  if (signedIn) await page.waitForSelector(".nd-avatar");
  await page.waitForTimeout(200);
  return { page, context, errors, hub };
}

try {
  for (const width of WIDTHS) {
    const where = `${width}px`;

    // ---- Signed out, sign-in switched on: Me stays on NegosyoDepot ----
    const out = await open(width, "/");
    if (width < 1024) {
      const me = out.page.locator(`${width < 600 ? ".nd-tabbar" : ".nd-rail"} a.nd-tab`).filter({ has: out.page.locator("span", { hasText: /^Me$/ }) });
      check((await me.getAttribute("href")) === "#/me", `${where}: Me tab goes to ${await me.getAttribute("href")}`);
      await me.click();
      await out.page.waitForFunction(() => location.hash === "#/me").catch(() => {});
      await out.page.waitForTimeout(400);
      check(out.page.url().startsWith(site.origin) && out.page.url().endsWith("#/me"), `${where}: Me tab left the site (${out.page.url()})`);
      check(!out.hub.length, `${where}: Me tab went to flameph.org: ${out.hub.join(", ")}`);
    } else {
      await out.page.goto(`${site.origin}/#/me`);
      await out.page.waitForSelector(".nd-me");
    }
    check(await out.page.locator(".nd-me .nd-me-actions [data-nd-join]").isVisible() && await out.page.locator(".nd-me .nd-me-actions [data-nd-signin]").isVisible(), `${where}: Me page has no Join free / Log in`);
    check(await out.page.getByText("You sign in on flameph.org, then come right back here.").isVisible(), `${where}: Me page does not say where sign-in happens`);
    check(await out.page.locator(".nd-me [data-nd-invite]").isVisible(), `${where}: invite section missing for visitors`);
    check((await out.page.locator(".nd-me [data-nd-invite-link]").inputValue()) === "https://www.negosyodepot.com/", `${where}: visitors should get the plain link`);
    const ov = await out.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(ov <= 1, `${where}: Me page scrolls sideways by ${ov}px`);
    const axe = await new AxeBuilder({ page: out.page }).include("#main").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    const serious = axe.violations.filter((v) => ["serious", "critical"].includes(v.impact));
    check(!serious.length, `${where}: Me page accessibility: ${serious.map((v) => `${v.id} (${v.nodes.length})`).join(", ")}`);
    if (screens) await out.page.screenshot({ path: `${shotDir}/me-signed-out-${width}.jpg`, type: "jpeg", quality: 70, fullPage: true });
    // Log in is a clear choice: only then does the browser go to flameph.org.
    await out.page.locator(".nd-me .nd-me-actions [data-nd-signin]").click();
    await out.page.waitForTimeout(400);
    check(out.hub.some((u) => u.includes("/auth/flame/start?mode=login")), `${where}: Log in does not start FLAME PH sign-in`);
    if (out.errors.length) failures.push(`${where}: ${out.errors.join(" | ")}`);
    await out.context.close();

    // ---- Signed in: points, level, Redeem, invite link, copy ----
    const signed = await open(width, "/me", { signedIn: true });
    await signed.page.waitForSelector(".nd-points-balance");
    check((await signed.page.locator(".nd-points-balance strong").textContent()) === "245", `${where}: balance not shown`);
    check(await signed.page.getByText("Level: Gold").isVisible(), `${where}: level not shown`);
    check(await signed.page.getByText("35 more points to Platinum").isVisible(), `${where}: next level not shown`);
    check((await signed.page.locator(".nd-points-card a", { hasText: "Redeem on FLAME PH" }).getAttribute("href")) === POINTS.redeem, `${where}: Redeem link wrong`);
    check((await signed.page.locator(".nd-me [data-nd-invite-link]").inputValue()) === POINTS.invite, `${where}: invite link has no member code`);
    await signed.page.locator(".nd-me [data-nd-copy-link]").click();
    const copied = await signed.page.evaluate(() => navigator.clipboard.readText()).catch(() => "");
    check(copied === POINTS.invite, `${where}: Copy Link copied "${copied}"`);
    check(await signed.page.locator(".nd-me [data-nd-share-invite]", { hasText: "Invite Friends for Rewards Points" }).isVisible(), `${where}: invite button missing`);
    check((await signed.page.locator(".nd-tips li").count()) >= 4, `${where}: points tips missing`);
    // One points system on all four sites, with the gem and metal level names.
    const eco = (await signed.page.locator(".nd-me [data-nd-eco-points]").textContent()) || "";
    check(/FLAME PH.*NegosyoDepot.*MarketplacePH.*Manager's Pizza/.test(eco) && /anywhere in the ecosystem/.test(eco), `${where}: ecosystem points note missing`);
    check(/Share and earn \(coming soon\)/.test(eco), `${where}: share and earn note missing`);
    check(/Bronze \(start\), Silver \(50\), Gold \(100\), Platinum \(300\), Diamond \(750\) and Black Diamond \(1,500\)/.test(eco), `${where}: gem level names missing`);
    check(!/Spark|Kindle|Blaze|Torch|Beacon/.test((await signed.page.locator("#main").textContent()) || ""), `${where}: old level names still shown`);
    const axe2 = await new AxeBuilder({ page: signed.page }).include("#main").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    const serious2 = axe2.violations.filter((v) => ["serious", "critical"].includes(v.impact));
    check(!serious2.length, `${where}: signed-in Me accessibility: ${serious2.map((v) => `${v.id} (${v.nodes.length})`).join(", ")}`);
    if (screens) await signed.page.screenshot({ path: `${shotDir}/me-signed-in-${width}.jpg`, type: "jpeg", quality: 70, fullPage: true });
    if (signed.errors.length) failures.push(`${where}: ${signed.errors.join(" | ")}`);
    await signed.context.close();

    // ---- Share and earn switched on at FLAME PH: live offers (visits only), safe links, no sideways scroll ----
    const offer = (i, extra = {}) => ({ id: `o${i}`, title: `Franchise starter package number ${i} with a long name`, business: "Example Franchise Hub Incorporated", visitPoints: 3, salePoints: 0, poolLeft: 999999, url: `https://www.flameph.org/account/rewards/share/o${i}`, ...extra });
    const se = await open(width, "/me", { signedIn: true, shareEarn: { on: true, url: "https://www.flameph.org/account/rewards/share", offers: [offer(1), offer(2, { url: "javascript:alert(1)" }), offer(3, { title: "<img src=x onerror=alert(1)>" }), offer(4)] } });
    await se.page.waitForSelector(".nd-me [data-nd-share-earn='live']", { timeout: 5000 }).catch(() => {});
    const live = se.page.locator(".nd-me [data-nd-share-earn='live']");
    check(await live.isVisible(), `${where}: live share and earn offers not shown`);
    check((await live.locator(".nd-share-offers li").count()) === 3, `${where}: expected 3 safe offers`);
    check(!(await live.locator("img").count()), `${where}: offer title was not escaped`);
    check(!(await live.locator("a[href^='javascript']").count()), `${where}: unsafe offer link shown`);
    check(/Points lang ito, hindi pera/.test((await live.textContent()) || "") && !/₱|peso/i.test((await live.textContent()) || ""), `${where}: share and earn must say points only`);
    for (const a of await live.locator("a").all()) { const b = await a.boundingBox(); check(b && b.height >= 44, `${where}: share link under 44px tall`); }
    const ov2 = await se.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(ov2 <= 1, `${where}: live offers scroll sideways by ${ov2}px`);
    const cut = await se.page.evaluate(() => [...document.querySelectorAll(".nd-share-offers li")].some((li) => li.getBoundingClientRect().right > document.documentElement.clientWidth + 1));
    check(!cut, `${where}: an offer card is cut off at the right`);
    const axe3 = await new AxeBuilder({ page: se.page }).include(".nd-share-earn").withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    const serious3 = axe3.violations.filter((v) => ["serious", "critical"].includes(v.impact));
    check(!serious3.length, `${where}: share and earn accessibility: ${serious3.map((v) => `${v.id} (${v.nodes.length})`).join(", ")}`);
    if (screens) await se.page.screenshot({ path: `${shotDir}/me-share-earn-${width}.jpg`, type: "jpeg", quality: 70, fullPage: true });
    if (se.errors.length) failures.push(`${where}: ${se.errors.join(" | ")}`);
    await se.context.close();

    // ---- "+20 points" after an action ----
    const act = await open(width, "/requirements", { signedIn: true, toasts: [{ event_type: "deal_confirmed", points: 20 }] });
    await act.page.waitForTimeout(1800); // the first look after sign-in finds nothing
    await act.page.evaluate(() => fetch("/api/requirements", { method: "POST", body: "{}" }));
    await act.page.waitForFunction(() => /\+20 FLAME PH points/.test(document.getElementById("toast")?.textContent || ""), null, { timeout: 5000 }).catch(() => {});
    check(/\+20 FLAME PH points: a deal was confirmed by both sides/.test(await act.page.locator("#toast").textContent()), `${where}: no "+20 points" message`);
    await act.context.close();

    // ---- Add to Home Screen page: invite section right under it ----
    const inst = await open(width, "/install", { signedIn: true });
    await inst.page.waitForSelector(".nd-install-invite [data-nd-invite]");
    const order = await inst.page.evaluate(() => { const hero = document.querySelector("#main > .page-hero"); return hero?.nextElementSibling?.classList.contains("nd-install-invite"); });
    check(order, `${where}: invite section is not right under Add to Home Screen`);
    await inst.context.close();

    // ---- Phone and tablet menu ----
    if (width < 1024) {
      const m = await open(width, "/");
      await m.page.locator("[data-nd-open-menu]:visible").first().click();
      await m.page.waitForSelector("dialog.nd-drawer[open]");
      const d = m.page.locator("dialog.nd-drawer[open]");
      check(await d.locator(".nd-drawer-auth [data-nd-join]").isVisible() && await d.locator(".nd-drawer-auth [data-nd-signin]").isVisible(), `${where}: menu has no Join / Log in`);
      check(await d.locator(".nd-close-btn").isVisible(), `${where}: menu has no Close button`);
      const noIcon = await d.locator(".nd-drawer-nav a").evaluateAll((as) => as.filter((a) => !a.querySelector("svg")).map((a) => a.textContent.trim()));
      check(!noIcon.length, `${where}: menu links without an icon: ${noIcon.slice(0, 5).join(", ")}`);
      const groups = await d.locator(".nd-menu-acc > summary span").allTextContents();
      check(["Buy or start", "Sell or supply", "Fulfillment", "Funding", "Resources", "All pages"].every((g) => groups.includes(g)), `${where}: menu groups are ${groups.join(",")}`);
      await d.locator(".nd-menu-acc > summary", { hasText: "Buy or start" }).click();
      await d.locator(".nd-menu-acc > summary", { hasText: "Sell or supply" }).click();
      check((await d.locator(".nd-menu-acc[open]").count()) === 1, `${where}: more than one menu section open`);
      await d.locator('[data-nd-acc="invite"] > summary').click();
      check(await d.locator('[data-nd-acc="invite"] [data-nd-copy-link]').isVisible(), `${where}: invite panel in the menu has no Copy Link`);
      const small = await d.locator("a:visible, button:visible, summary:visible").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { h: r.height, w: r.width, t: (e.getAttribute("aria-label") || e.textContent).trim().slice(0, 30) }; }).filter((r) => r.h > 0 && (r.h < 44 || r.w < 44)));
      check(!small.length, `${where}: small menu targets: ${JSON.stringify(small.slice(0, 3))}`);
      const axe3 = await new AxeBuilder({ page: m.page }).include("dialog.nd-drawer").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      const serious3 = axe3.violations.filter((v) => ["serious", "critical"].includes(v.impact));
      check(!serious3.length, `${where}: menu accessibility: ${serious3.map((v) => `${v.id} (${v.nodes.length})`).join(", ")}`);
      if (screens) await m.page.screenshot({ path: `${shotDir}/menu-${width}.jpg`, type: "jpeg", quality: 70 });
      await m.page.keyboard.press("Escape");
      if (m.errors.length) failures.push(`${where}: ${m.errors.join(" | ")}`);
      await m.context.close();
    }
  }
} finally {
  await browser.close();
  site.stop();
}
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`Me, points, invite and menu checks passed at ${WIDTHS.join(", ")}px.`);
