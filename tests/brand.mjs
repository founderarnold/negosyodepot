// New NegosyoDepot logo (owner, 20 Dec 2026): blue N, red D and a yellow cart. Checks that every place the site shows
// its logo or icon uses the new files, under new names (/assets/* is cached for a year, so old names would keep the
// old picture on returning phones). The old files keep their names and now hold the new picture too.
import { readFileSync, existsSync, statSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };

const assets = ["nd2026-negosyodepot-logo.png", "nd2026-negosyodepot-logo-wide.webp", "nd2026-negosyodepot-logo-wide.png", "nd2026-negosyodepot-mark.png",
  "nd2026-negosyodepot-mark-small.webp", "nd2026-app-icon-192.png", "nd2026-app-icon-512.png", "nd2026-apple-touch-icon.png", "nd2026-favicon-32.png", "nd2026-favicon-48.png"];
for (const a of assets) {
  const p = new URL(`../public/assets/${a}`, import.meta.url);
  check(existsSync(p), `missing public/assets/${a}`);
  if (existsSync(p)) check(statSync(p).size < 400_000, `public/assets/${a} is over 400 KB (low data)`);
}
check(existsSync(new URL("../public/favicon.ico", import.meta.url)), "missing public/favicon.ico");

const html = read("public/index.html");
check(html.includes('href="/favicon.ico"'), "index.html: favicon.ico link");
check(html.includes("/assets/nd2026-favicon-32.png") && html.includes("/assets/nd2026-apple-touch-icon.png"), "index.html: new favicon and home-screen icon");
check(!html.includes("negosyodepot-mark.png"), "index.html still points at the old favicon");

const manifest = JSON.parse(read("public/manifest.webmanifest"));
check(manifest.icons.every((i) => i.src.startsWith("/assets/nd2026-app-icon-")), "manifest: app icons (also the phone's opening screen) are the new ones");
check(manifest.background_color === "#ffffff", "manifest: white opening screen behind the new icon");

const nav = read("public/nav-shell.js");
check(nav.includes("/assets/nd2026-negosyodepot-logo-wide.webp") && nav.includes('alt="NegosyoDepot.com"'), "top bar and menu use the new logo with alt text");
check(!nav.includes('<span class="nd-wordmark">'), "top bar still shows the old text logo");
for (const f of ["public/app-fulfillment.js", "public/redesign.js"]) check(!/\/assets\/negosyodepot-logo\.png/.test(read(f)), `${f} still uses the old logo file`);

const sw = read("public/service-worker.js");
check(/negosyodepot-shell-v(\d+)/.test(sw) && Number(sw.match(/negosyodepot-shell-v(\d+)/)[1]) >= 9, "service worker cache name bumped so phones fetch the new logo");

if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log("Brand checks passed: new logo, favicon, app icons and opening screen.");
