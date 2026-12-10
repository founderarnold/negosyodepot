import { spawn } from "node:child_process";
import { chromium } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const port = Number(process.env.BRANDING_TEST_PORT || 3221);
const target = process.env.BRANDING_TEST_URL?.replace(/\/$/, "") || `http://127.0.0.1:${port}`;
const chromePath = process.env.CHROME_PATH || (process.platform === "win32" ? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" : undefined);
const routes = ["/", "/profile-sync", "/fulfillmentbymsmes", "/buy-franchise", "/transactions"];
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
let server;

async function waitForServer() {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    try { if ((await fetch(target)).status < 500) return; } catch {}
    await wait(400);
  }
  throw new Error(`Timed out waiting for ${target}`);
}

if (!process.env.BRANDING_TEST_URL) {
  const nextBin = import.meta.resolve("next/dist/bin/next").replace(/^file:\/\//, "").replace(/^\/(.:\/)/, "$1");
  server = spawn(process.execPath, [nextBin, "dev", "--hostname", "127.0.0.1", "--port", String(port)], { cwd: process.cwd(), env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" }, stdio: "ignore" });
  await waitForServer();
}

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  for (const width of [320, 390, 1280]) {
    const loginContext = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    const loginPage = await loginContext.newPage();
    // SSO-enabled anonymous users intentionally leave this app for FLAME PH. Disable
    // the provider here only to verify the local fallback screen's brand treatment.
    await loginPage.route("**/api/me", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ enabled: false, signedIn: false, check: false }) }));
    await loginPage.goto(`${target}/#/login`, { waitUntil: "domcontentloaded" });
    const loginContextMark = loginPage.locator('.flame-context-mark img[alt="FLAME PH"]');
    await loginContextMark.waitFor();
    await loginPage.waitForFunction(() => document.querySelector('.flame-context-mark img[alt="FLAME PH"]')?.naturalWidth > 0);
    assert(await loginContextMark.evaluate(image => image.naturalWidth > 0), `${width}px /login: FLAME PH identity logo did not load`);
    assert(await loginPage.locator('.site-header .nd-header-brand img[alt="NegosyoDepot.com"]').count() === 1, `${width}px /login: shared header logo missing`);
    if (width === 390) {
      const loginViolations = (await new AxeBuilder({ page: loginPage }).analyze()).violations.filter(item => ["serious", "critical"].includes(item.impact));
      assert(!loginViolations.length, `Sign-in branding accessibility: ${loginViolations.map(item => item.id).join(", ")}`);
    }
    await loginContext.close();

    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    const page = await context.newPage();
    await page.route("**/api/me", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ enabled: true, signedIn: true, check: true, member: { name: "Branding Test Member" } }) }));
    await page.route("**/api/profile-sync", route => route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ error: "sign_in_or_identity_link_required" }) }));

    for (const route of routes) {
      await page.goto(`${target}/#${route}`, { waitUntil: "domcontentloaded" });
      await page.locator(".site-header").waitFor();
      const headerLogo = page.locator('.site-header .nd-header-brand img[src="/assets/negosyodepot-logo-360.webp"]');
      assert(await headerLogo.count() === 1, `${width}px ${route}: official NegosyoDepot header logo missing`);
      assert(await headerLogo.getAttribute("alt") === "NegosyoDepot.com", `${width}px ${route}: header logo alt text is incorrect`);
      assert(await page.locator('.site-header[data-brand-assets-missing="true"]').count() === 0, `${width}px ${route}: shared brand verification failed`);

      const orientation = page.locator("#eco-strip");
      assert(await orientation.count() === 1, `${width}px ${route}: ecosystem orientation missing`);
      assert(await orientation.locator(".eco-app").count() === 3, `${width}px ${route}: ecosystem orientation must show three apps`);
      const current = orientation.locator('.eco-app[aria-current="page"]');
      assert(await current.count() === 1 && await current.getAttribute("href") === "#/", `${width}px ${route}: NegosyoDepot is not marked as the current app`);
      assert(await orientation.locator('a[href="https://www.flameph.org/"]').count() === 1, `${width}px ${route}: direct FLAME PH link missing`);
      assert(await orientation.locator('a[href="https://www.marketplaceph.com/"]').count() === 1, `${width}px ${route}: direct MarketplacePH link missing`);
      assert(await orientation.locator('img[alt="FLAME PH"][loading="lazy"]').count() === 1, `${width}px ${route}: official FLAME PH orientation logo missing`);
      assert(await orientation.locator('img[alt="NegosyoDepot.com"][loading="lazy"]').count() === 1, `${width}px ${route}: official NegosyoDepot orientation logo missing`);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert(overflow === 0, `${width}px ${route}: ${overflow}px horizontal overflow`);
    }

    for (const route of ["/profile-sync"]) {
      await page.goto(`${target}/#${route}`, { waitUntil: "domcontentloaded" });
      const contextMark = page.locator('.flame-context-mark img[alt="FLAME PH"]');
      await contextMark.waitFor();
      await page.waitForFunction(() => document.querySelector('.flame-context-mark img[alt="FLAME PH"]')?.naturalWidth > 0);
      assert(await contextMark.count() === 1, `${width}px ${route}: FLAME PH identity context missing`);
      assert(await contextMark.evaluate(image => image.naturalWidth > 0), `${width}px ${route}: FLAME PH identity logo did not load`);
      assert(await page.locator('.site-header .nd-header-brand img[alt="NegosyoDepot.com"]').count() === 1, `${width}px ${route}: shared header logo missing`);
      if (width === 390) {
        const contextViolations = (await new AxeBuilder({ page }).analyze()).violations.filter(item => ["serious", "critical"].includes(item.impact));
        assert(!contextViolations.length, `${route} branding accessibility: ${contextViolations.map(item => item.id).join(", ")}`);
      }
    }

    await page.goto(`${target}/#/fulfillmentbymsmes`, { waitUntil: "domcontentloaded" });
    assert(await page.locator('.fbm-program-attribution img[alt^="FLAME PH"]').count() === 1, `${width}px: fulfillment attribution logo missing`);
    if (width === 390) {
      const violations = (await new AxeBuilder({ page }).analyze()).violations.filter(item => ["serious", "critical"].includes(item.impact));
      assert(!violations.length, `Fulfillment branding accessibility: ${violations.map(item => item.id).join(", ")}`);
    }
    await context.close();
  }
  console.log("Branding orientation passed: shared official logos, current-app state, cross-app links, contexts, accessibility, and responsive overflow.");
} finally {
  await browser.close();
  server?.kill();
}
