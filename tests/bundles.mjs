// The committed bundles must match their source files, and index.html / the service worker must point at them.
import { readFileSync } from "node:fs";
import { buildAll, withVersions } from "../scripts/build-bundles.mjs";
import { assert } from "./helpers/server.mjs";

const bundles = buildAll();
for (const [path, { body, hash }] of Object.entries(bundles)) {
  assert(readFileSync(`public/${path}`, "utf8") === body, `public/${path} is out of date. Run: npm run build:bundles`);
  for (const file of ["public/index.html", "public/service-worker.js"]) {
    const text = readFileSync(file, "utf8");
    assert(text.includes(`${path}?v=${hash}`), `${file} does not load ${path}?v=${hash}. Run: npm run build:bundles`);
    assert(withVersions(text, bundles) === text, `${file} has a stale bundle version`);
  }
}
const html = readFileSync("public/index.html", "utf8");
assert((html.match(/<script /g) || []).length === 1, "index.html should load exactly one script bundle");
assert((html.match(/rel="stylesheet"/g) || []).length === 2, "index.html should load the fonts and one CSS bundle");
console.log(`Bundles up to date: ${Object.keys(bundles).join(", ")}`);
