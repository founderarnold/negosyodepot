// Starts `next dev` for browser tests (or uses ROUTE_TEST_URL), and launches Chrome through Playwright.
import { spawn } from "node:child_process";
import { chromium } from "@playwright/test";

export async function startSite(port) {
  const supplied = process.env.ROUTE_TEST_URL?.replace(/\/$/, "");
  if (supplied) return { origin: supplied, stop: () => {} };
  const origin = `http://127.0.0.1:${port}`;
  const bin = import.meta.resolve("next/dist/bin/next").replace(/^file:\/\//, "").replace(/^\/(.:\/)/, "$1");
  const env = { ...process.env, NEXT_TELEMETRY_DISABLED: "1" };
  delete env.SSO_SECRET; // sign-in stays off; tests fake /api/me when they need a member
  const server = spawn(process.execPath, [bin, "dev", "--hostname", "127.0.0.1", "--port", String(port)], { cwd: process.cwd(), env, stdio: "ignore" });
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    try { if ((await fetch(`${origin}/index.html`)).status < 500) break; } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  return { origin, stop: () => server.kill() };
}

export function launchBrowser() {
  return chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ["--no-sandbox"] });
}

// Keeps tests offline and fast: no flameph.org sign-in check, no ads server, no remote fonts or photos.
export async function isolate(page, { member = null } = {}) {
  await page.route("**/api/me", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(member ? { enabled: true, signedIn: true, member, check: false } : { enabled: false, signedIn: false, member: null, check: false }) }));
  await page.route("**/auth/flame/start**", (route) => route.fulfill({ status: 204, body: "" }));
  await page.route(/^https:\/\/(www\.)?flameph\.org\//, (route) => route.abort());
  await page.route(/^https:\/\/api\.ads\.flameph\.org\//, (route) => route.abort());
  await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.abort());
  await page.route(/^https:\/\/images\.unsplash\.com\//, (route) => route.fulfill({ status: 200, contentType: "image/gif", body: Buffer.from("R0lGODlhAQABAAAAACw=", "base64") }));
}

export function assert(condition, message) {
  if (!condition) throw new Error(message);
}
