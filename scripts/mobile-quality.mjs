import { spawn } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
const record = process.argv.includes("--record"),
  port = 3240,
  origin = `http://127.0.0.1:${port}`,
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  assert = (c, m) => {
    if (!c) throw new Error(m);
  },
  bin = import.meta
    .resolve("next/dist/bin/next")
    .replace(/^file:\/\//, "")
    .replace(/^\/(.:\/)/, "$1"),
  server = spawn(
    process.execPath,
    [bin, "start", "--hostname", "127.0.0.1", "--port", String(port)],
    {
      cwd: process.cwd(),
      env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
      stdio: "ignore",
    },
  );
for (let i = 0; i < 100; i++) {
  try {
    if ((await fetch(origin)).status < 500) break;
  } catch {}
  await wait(300);
}
const sizes = (ext) =>
    readdirSync("public")
      .filter((x) => ext.includes(x.split(".").pop()))
      .reduce((n, x) => n + statSync(join("public", x)).size, 0),
  assetSizes = {
    javascript: sizes(["js"]),
    css: sizes(["css"]),
    images: readdirSync("public/assets")
      .filter(
        (x) =>
          ![
            "hero-msme-owner.png",
            "negosyodepot-logo.png",
            "negosyodepot-mark.png",
          ].includes(x),
      )
      .reduce((n, x) => n + statSync(join("public/assets", x)).size, 0),
  },
  budgets = {
    javascript: 500 * 1024,
    css: 190 * 1024,
    images: 2200 * 1024,
    lcp: 5000,
    cls: 0.1,
    interaction: 300,
  };
const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH ||
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    headless: true,
  }),
  issues = [],
  measurements = [];
async function mock(page) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await page.route("**/api/me", (r) =>
    r.fulfill({
      status: 200,
      contentType: "application/json",
      body: '{"enabled":true,"signedIn":true}',
    }),
  );
  await page.route("**/api/fulfillment/transactions", (r) =>
    r.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        designGate: { approved: false, missing: ["legal"] },
        applications: [],
        preferences: null,
        dashboard: {
          transactions: [],
          serviceRequests: [],
          matches: [],
          parties: [],
          acceptances: [],
          products: [],
          reservations: [],
          allocations: [],
          allocationZones: [],
          ledger: [],
          receipts: [],
          thresholds: [],
          fees: [],
          shipments: [],
          shipmentLegs: [],
          handoffs: [],
          payments: [],
          paymentConfirmations: [],
          paymentAllocations: [],
          paymentHistory: [],
          documents: [],
          documentPayloads: [],
          documentAcknowledgements: [],
          messages: [],
          disputes: [],
          reconciliations: [],
          notifications: [],
          conductReports: [],
        },
        marketplaceHandoff: { baseUrl: "https://www.marketplaceph.com/" },
        activityRule: "Material activity stays in platform.",
      }),
    }),
  );
}
try {
  for (const [width, height] of [
    [320, 720],
    [360, 780],
    [375, 812],
    [390, 844],
    [412, 915],
    [480, 900],
    [768, 1024],
    [1024, 768],
    [1280, 800],
    [1600, 900],
    [720, 540],
    [1350, 720],
  ]) {
    const context = await browser.newContext({
        viewport: { width, height },
        screen: { width, height },
        isMobile: width < 769,
        hasTouch: width < 769,
        serviceWorkers: "block",
      }),
      page = await context.newPage();
    await mock(page);
    await page.goto(`${origin}/#/`, { waitUntil: "domcontentloaded" });
    const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
      targets = await page
        .locator(
          "a:visible,button:visible,input:visible,select:visible,textarea:visible,summary:visible",
        )
        .evaluateAll(
          (es, mobile) =>
            es
              .map((e) => {
                const r = e.getBoundingClientRect();
                return {
                  tag: e.tagName,
                  label: (e.getAttribute("aria-label") || e.textContent || "")
                    .trim()
                    .slice(0, 50),
                  w: r.width,
                  h: r.height,
                };
              })
              .filter((x) => {
                const minimum = mobile && x.tag !== "A" ? 44 : 24;
                return x.w && x.h && (x.w < minimum || x.h < minimum);
              }),
          width < 821,
        ),
      axe = [320, 390, 768, 1280].includes(width)
        ? (await new AxeBuilder({ page }).analyze()).violations.filter((v) =>
            ["serious", "critical"].includes(v.impact),
          )
        : [];
    if (overflow > 1) issues.push(`${width}x${height}: overflow ${overflow}`);
    if (targets.length)
      issues.push(`${width}x${height}: ${targets.length} undersized targets`);
    if (axe.length)
      issues.push(`${width}x${height}: axe ${axe.map((x) => x.id)}`);
    measurements.push({
      width,
      height,
      overflow,
      undersizedTargets: targets.length,
      targetDetails: targets.slice(0, 10),
      axe: axe.length,
    });
    await context.close();
  }
  const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      serviceWorkers: "block",
    }),
    page = await context.newPage();
  await mock(page);
  await page.addInitScript(() => {
    window.__quality = { lcp: 0, cls: 0 };
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) window.__quality.lcp = e.startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((l) => {
      for (const e of l.getEntries())
        if (!e.hadRecentInput) window.__quality.cls += e.value;
    }).observe({ type: "layout-shift", buffered: true });
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 100,
    downloadThroughput: (4 * 1024 * 1024) / 8,
    uploadThroughput: (1.5 * 1024 * 1024) / 8,
  });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 2 });
  await page.goto(`${origin}/#/`, { waitUntil: "networkidle" });
  await wait(1000);
  const webVitals = await page.evaluate(() => window.__quality);
  const interaction = await page.evaluate(async () => {
    const button = document.querySelector("#menuToggle");
    const start = performance.now();
    button.click();
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
    return performance.now() - start;
  });
  await page.goto(`${origin}/#/`, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => (document.documentElement.style.zoom = "2"));
  const zoomOverflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  if (zoomOverflow > 1) issues.push(`200% zoom overflow ${zoomOverflow}`);
  measurements.push({
    mobileVitals: { ...webVitals, interaction },
    zoomOverflow,
  });
  await context.close();
  const keyboardContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      serviceWorkers: "block",
    }),
    keyboardPage = await keyboardContext.newPage();
  await mock(keyboardPage);
  await keyboardPage.goto(`${origin}/#/`, { waitUntil: "domcontentloaded" });
  assert(
    (await keyboardPage.locator("main").count()) === 1 &&
      (await keyboardPage.locator("nav").count()) >= 1,
    "screen-reader landmarks missing",
  );
  await keyboardPage.locator("[data-open-signup]:visible").first().click();
  const dialog = keyboardPage.getByRole("dialog");
  await dialog.waitFor();
  assert(
    await dialog.locator(":focus").count(),
    "dialog did not receive focus",
  );
  await keyboardPage.keyboard.press("Escape");
  assert(!(await dialog.isVisible()), "Escape did not close dialog");
  measurements.push({ keyboardDialogPath: "passed", landmarks: "passed" });
  await keyboardContext.close();
  const report = {
    mode: record ? "before" : "after",
    assetKB: Object.fromEntries(
      Object.entries(assetSizes).map(([k, v]) => [k, Math.round(v / 1024)]),
    ),
    budgetsKB: { javascript: 500, css: 190, images: 2200 },
    measurements,
    issues,
  };
  console.log(JSON.stringify(report, null, 2));
  if (!record) {
    for (const [k, v] of Object.entries(assetSizes))
      assert(v <= budgets[k], `${k} budget exceeded: ${v}`);
    const vitals = measurements.find((x) => x.mobileVitals)?.mobileVitals;
    assert(vitals, "mobile vitals were not captured");
    assert(vitals.lcp <= budgets.lcp, `LCP budget exceeded: ${vitals.lcp}`);
    assert(vitals.cls <= budgets.cls, `CLS budget exceeded: ${vitals.cls}`);
    assert(
      vitals.interaction <= budgets.interaction,
      `interaction budget exceeded: ${vitals.interaction}`,
    );
    assert(!issues.length, issues.join("\n"));
  }
} finally {
  await browser.close();
  server.kill("SIGTERM");
}
