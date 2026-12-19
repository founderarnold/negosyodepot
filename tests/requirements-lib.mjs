// Checks the buying requirement, quote and message rules the server applies before the database (lib/requirements.ts), without a network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const js = stripTypeScriptTypes(readFileSync(new URL("../lib/requirements.ts", import.meta.url), "utf8"));
const r = await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
const TODAY = "2026-12-20";
const SUP = "44444444-4444-4444-8444-444444444444";

// ---- Requirement ----
const empty = r.normalizeRequirement({}, TODAY);
assert.equal(empty.errors.length, 5, "product, category, quantity, area and date are needed");

const full = r.normalizeRequirement({
  product: "  Dried   mango ", category: "food-and-beverage", specs: "100 g pouch\nown label", quantity: "1,500", unit: "packs",
  targetPrice: "₱42.50", deliveryCode: "0603000000", deliveryArea: "Iloilo", neededBy: "2027-01-31", sampleNeeded: "yes",
  visibility: "open", invited: [SUP], reorderOf: "nope",
}, TODAY);
assert.deepEqual(full.errors, []);
assert.equal(full.row.product, "Dried mango", "spaces are tidied");
assert.equal(full.row.quantity, 1500);
assert.equal(full.row.target_unit_price_centavos, 4250, "target price is stored in centavos");
assert.equal(full.row.sample_needed, true);
assert.deepEqual(full.row.invited_listing_ids, [], "open requirements invite nobody");
assert.equal(full.row.reorder_of, null, "a bad reorder id is dropped");
assert.equal(full.row.specs, "100 g pouch\nown label", "specs keep their line breaks");

const noTarget = r.normalizeRequirement({ ...full.row, product: "Kraft boxes", quantity: 10, deliveryCode: "1300000000", neededBy: "2027-01-01", targetPrice: "" }, TODAY);
assert.equal(noTarget.row.target_unit_price_centavos, null, "the target price is optional");
assert.equal(noTarget.row.delivery_area, null, "no area name without the matching code");

assert.ok(r.normalizeRequirement({ ...full.row, product: "x", quantity: 1, deliveryCode: "0603000000", neededBy: "2026-12-01" }, TODAY).errors.some((e) => /already passed/.test(e)), "past dates are refused");
assert.ok(r.normalizeRequirement({ product: "Boxes", category: "retail", quantity: 1, deliveryCode: "0603000000", neededBy: TODAY, visibility: "invited" }, TODAY).errors.some((e) => /Invite at least one/.test(e)), "invited-only needs a supplier");
const inv = r.normalizeRequirement({ product: "Boxes", category: "retail", quantity: 1, deliveryCode: "0603000000", neededBy: TODAY, visibility: "invited", invited: [SUP, SUP, "bad"] }, TODAY);
assert.deepEqual(inv.row.invited_listing_ids, [SUP], "invited suppliers are kept once, bad ids dropped");
assert.ok(r.normalizeRequirement({ product: "Boxes", category: "made-up", quantity: 1, deliveryCode: "0603000000", neededBy: TODAY }, TODAY).errors.some((e) => /category/.test(e)), "unknown categories are refused");
assert.ok(r.normalizeRequirement({ product: "Boxes", category: "retail", quantity: 1, deliveryCode: "0603000000", neededBy: TODAY, targetPrice: "cheap" }, TODAY).errors.some((e) => /target price/.test(e)), "a target price must be a number");

// ---- Quote ----
const quote = r.normalizeQuote({
  requirementId: SUP, listingId: SUP, unit: "packs",
  tiers: [{ minQty: "500", price: "40" }, { minQty: "100", price: "45.50" }, { minQty: "", price: "" }],
  minOrderQty: "", leadTimeDays: "7", deliveryTerms: "Delivered to Iloilo City", validUntil: "2027-01-15", note: "Own label +₱2",
}, TODAY);
assert.deepEqual(quote.errors, []);
assert.deepEqual(quote.row.tiers.map((t) => [t.min_qty, t.unit_price_centavos, t.unit]), [[100, 4550, "packs"], [500, 4000, "packs"]], "tiers sorted, in centavos");
assert.equal(quote.row.min_order_qty, 100, "the minimum order defaults to the first tier");
const badQuote = r.normalizeQuote({ tiers: [{ minQty: "100", price: "40" }, { minQty: "100", price: "39" }], validUntil: "2026-12-01" }, TODAY);
assert.ok(badQuote.errors.some((e) => /same quantity/.test(e)), "duplicate tiers are refused");
assert.ok(badQuote.errors.some((e) => /lead time/.test(e)));
assert.ok(badQuote.errors.some((e) => /delivery terms/.test(e)));
assert.ok(badQuote.errors.some((e) => /today or later/.test(e)), "expired quotes are refused");
assert.ok(r.normalizeQuote({}, TODAY).errors.some((e) => /at least one price/.test(e)), "a quote needs a price");

// ---- Tier for a quantity ----
const tiers = quote.row.tiers;
assert.equal(r.tierFor(tiers, 50).unit_price_centavos, 4550, "below the first tier, the first tier shows");
assert.equal(r.tierFor(tiers, 300).unit_price_centavos, 4550);
assert.equal(r.tierFor(tiers, 500).unit_price_centavos, 4000, "the highest tier reached applies");
assert.equal(r.tierFor([], 5), null);

// ---- Messages ----
assert.deepEqual(r.normalizeMessage({ quoteId: SUP, body: " Can you print our logo? " }).row, { quote_id: SUP, body: "Can you print our logo?" });
assert.equal(r.normalizeMessage({ quoteId: "x", body: "" }).errors.length, 2);

// ---- Database refusals in plain words ----
assert.equal(r.friendlyDbError("This quote has expired. Ask the supplier for a new one"), "This quote has expired. Ask the supplier for a new one.");
assert.match(r.friendlyDbError('duplicate key value violates unique constraint "requirement_quotes_requirement_id_listing_id_key"'), /already sent a quote/);
assert.match(r.friendlyDbError("unreachable"), /not available/);
assert.equal(r.phToday(new Date("2026-12-19T17:00:00Z")), "2026-12-20", "today is counted in Philippine time");

console.log("requirements-lib: all checks passed");
