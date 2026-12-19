// Checks the service package, consult and message rules the server applies before the database (lib/services.ts), without a network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const js = stripTypeScriptTypes(readFileSync(new URL("../lib/services.ts", import.meta.url), "utf8"));
const s = await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
const PKG = "44444444-4444-4444-8444-444444444444";

// ---- Package ----
const empty = s.normalizePackage({});
assert.equal(empty.errors.length, 3, "name, what you do and scope are needed to save");

const full = s.normalizePackage({
  title: "  Bookkeeping   clean-up before a sale ", serviceKind: "Bookkeeper", category: "accounting_tax", summary: "For sellers.",
  scope: "Sort 12 months of records into a simple ledger.", deliverables: "Monthly ledger\nProfit and loss summary\nMonthly ledger\nx",
  exclusions: "Tax filing is not included.", priceMin: "₱15,000", priceMax: "25000", timelineMin: "7", timelineMax: "14",
  clientProvides: "Receipts\nBank statements", needs: ["prepare_records", "nope", "prepare_records"], mode: "on_site",
  areas: [{ code: "0603000000", name: "Iloilo" }, { code: "06", name: "bad" }], freeConsult: true, business: { id: "biz-1", name: "Example Books" },
});
assert.deepEqual(full.errors, []);
assert.deepEqual(full.missing, []);
assert.equal(full.listing.title, "Bookkeeping clean-up before a sale");
assert.equal(full.listing.listing_type, "service_package");
assert.equal(full.listing.category, "services");
assert.equal(full.listing.area_name, "Iloilo");
assert.equal(full.listing.organization_ref, "biz-1");
assert.deepEqual(full.detail.deliverables, ["Monthly ledger", "Profit and loss summary"], "repeats and one-letter lines are dropped");
assert.deepEqual(full.detail.needs, ["prepare_records"], "only known journey steps, once each");
assert.equal(full.detail.price_min_centavos, 1500000);
assert.equal(full.detail.price_max_centavos, 2500000);
assert.deepEqual(full.detail.areas_psgc, ["0603000000"]);
assert.equal(full.detail.free_consult, true);

const online = s.normalizePackage({ title: "Online setup", serviceKind: "IT", scope: "Set up your online store.", mode: "online", areas: [{ code: "0603000000" }] });
assert.deepEqual(online.detail.areas_psgc, [], "online work keeps no areas");
assert.equal(online.listing.area_level, "national");
assert.ok(!online.missing.includes("where you work"), "online work needs no area");

const bad = s.normalizePackage({ title: "Example", serviceKind: "CPA", scope: "Some scope here.", priceMin: "30000", priceMax: "10000", timelineMin: "20", timelineMax: "5" });
assert.ok(bad.errors.some((e) => /lowest price is higher/.test(e)));
assert.ok(bad.errors.some((e) => /shortest time is longer/.test(e)));
const fixed = s.normalizePackage({ title: "Fixed price", serviceKind: "CPA", scope: "Some scope here.", priceMax: "9000", timelineMin: "5" });
assert.equal(fixed.detail.price_min_centavos, 900000, "one price fills the lowest too");
assert.equal(fixed.detail.timeline_max_days, 5, "one timeline fills the longest too");

const missingOnSite = s.normalizePackage({ title: "Kitchen visit", serviceKind: "Consultant", scope: "One visit to your kitchen.", mode: "on_site" });
assert.ok(missingOnSite.missing.includes("where you work"));
assert.equal(missingOnSite.missing.length, 8, "all eight basics are listed");

// No promises of approvals or "100% satisfaction" (same rule as the database).
for (const t of ["We guarantee FDA approval", "Guaranteed LTO approval in 2 weeks", "100% satisfaction", "Satisfaction guaranteed", "money back guarantee", "siguradong approved"]) assert.ok(s.overpromise(t), t);
for (const t of ["We prepare your FDA LTO papers", "One revision round included", "The FDA decides on the license"]) assert.ok(!s.overpromise(t), t);
const promise = s.normalizePackage({ ...{ title: "Guaranteed BIR approval", serviceKind: "CPA", scope: "Some scope here." } });
assert.ok(promise.missing.includes("no promise of an approval or 100% satisfaction"));

// ---- Consult ----
assert.equal(s.normalizeConsult({}).errors.length, 2);
const c = s.normalizeConsult({ listingId: PKG, need: "prepare_records", about: "  I want to sell my carinderia.  ", mode: "online", areaCode: "0603000000", areaName: "Iloilo", contact: "Messenger: bob" });
assert.deepEqual(c.errors, []);
assert.equal(c.row.about, "I want to sell my carinderia.");
assert.equal(c.row.need, "prepare_records");
assert.equal(c.row.area_name, "Iloilo");
assert.equal(s.normalizeConsult({ listingId: PKG, about: "Ten letters at least.", need: "x", mode: "x", areaName: "No code" }).row.need, null);
assert.equal(s.normalizeConsult({ listingId: PKG, about: "Ten letters at least.", areaName: "No code" }).row.area_name, null, "an area name needs a code");
assert.equal(s.normalizeConsult({ listingId: PKG, about: "Ten letters at least.", mode: "teleport" }).row.preferred_mode, "either");

assert.deepEqual(s.normalizeConsultUpdate({ id: PKG, status: "agreed" }), { id: PKG, status: "agreed", errors: [] });
assert.ok(s.normalizeConsultUpdate({ id: PKG, status: "open" }).errors.length, "status can't be set back to open");
assert.ok(s.normalizeConsultUpdate({ status: "closed" }).errors.length);
assert.deepEqual(s.normalizeMessage({ consultId: PKG, body: " Hi " }).row, { consult_id: PKG, body: "Hi" });
assert.equal(s.normalizeMessage({ consultId: PKG, body: "   " }).errors.length, 1);

// ---- FLAME PH service offers -> draft ----
const offers = s.cleanFlameOffers({ offers: [
  { id: "o1", title: "Bookkeeping for MSMEs", category: "accounting_tax", profession: "CPA", serviceMode: "remote", freeTrial: "free_consultation", secret: "x",
    packages: [
      { id: "p1", name: "Monthly books", scope: "Monthly bookkeeping and BIR forms.", exclusions: "Audits.", rateBasis: "month", normalRate: 6000, memberRate: 5000, minUnits: 3, durationDays: 30, milestones: [{ title: "Ledger set up", day: 5 }], acceptanceCriteria: "Books balance." },
      { id: "p2", name: "", scope: "No name, dropped" },
    ] },
  { id: "o2", title: "No packages", packages: [] },
  "junk",
] });
assert.equal(offers.length, 1);
assert.equal(offers[0].packages.length, 1);
assert.ok(!("secret" in offers[0]), "only known fields pass");
const d = s.draftFromFlame(offers[0], offers[0].packages[0]);
assert.equal(d.title, "Monthly books");
assert.equal(d.serviceKind, "CPA");
assert.equal(d.category, "accounting_tax");
assert.equal(d.priceMin, "15000", "monthly rate times the minimum months");
assert.equal(d.priceMax, "18000");
assert.equal(d.timelineMax, "30");
assert.equal(d.mode, "online");
assert.equal(d.freeConsult, true);
assert.equal(d.deliverables, "Ledger set up");
assert.deepEqual(s.cleanFlameOffers(null), []);

// ---- Plain refusals ----
assert.match(s.friendlyDbError("Finish your service package first: timeline"), /^Finish your service package first: timeline\.$/);
assert.match(s.friendlyDbError('duplicate key value violates unique constraint "service_consults_one_open"'), /already asked/);
assert.match(s.friendlyDbError("This consult cannot move from closed to open"), /can't change/);
assert.match(s.friendlyDbError("unreachable"), /not available/);

console.log("services-lib: all checks passed");
