// Checks the supplier profile and request rules the server applies before the database (lib/supplier.ts), without a network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const js = stripTypeScriptTypes(readFileSync(new URL("../lib/supplier.ts", import.meta.url), "utf8"));
const s = await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);

// ---- Profile ----
const empty = s.normalizeProfile({});
assert.ok(empty.errors.some((e) => /business name/.test(e)), "a name is needed to save");
assert.equal(empty.missing.length, 7, "an empty profile misses all 7 basics");
assert.equal(empty.listing.listing_type, "supplier_capability");

const full = {
  businessName: "Example Foods", products: "Dried mango, Banana chips\nDried mango", kind: "toll_manufacturer", category: "food-and-beverage",
  unit: "packs", minOrderQty: "100", leadTimeDays: "7", capacity: "1k_10k",
  tiers: [{ minQty: "500", price: "40" }, { minQty: "100", price: "45.50" }, { minQty: "", price: "" }],
  deliveryAreas: [{ code: "0600000000", name: "Western Visayas" }, { code: "0603000000", name: "Iloilo" }, { code: "bad", name: "Nowhere" }],
  certifications: [{ kind: "fda_lto", ref: "LTO-3000000123456", status: "reviewed" }, { kind: "other", label: "Barangay clearance" }, { kind: "made_up" }],
  samplePolicy: "paid_credited", sampleNote: "Paid, deducted from your first order",
  marketplaceUrl: "https://www.marketplaceph.com/store/example-foods",
  business: { id: "biz-1", name: "Example Foods Inc." },
};
const ok = s.normalizeProfile(full);
assert.deepEqual(ok.errors, []);
assert.deepEqual(ok.missing, [], "a complete profile can go to review");
assert.equal(ok.listing.title, "Example Foods: Dried mango, Banana chips", "the title is made from the name and products");
assert.deepEqual(ok.detail.product_lines, ["Dried mango", "Banana chips"], "products are split and de-duplicated");
assert.deepEqual(ok.detail.moq_price_tiers.map((t) => [t.min_qty, t.unit_price_centavos, t.unit]), [[100, 4550, "packs"], [500, 4000, "packs"]], "tiers sorted, in centavos, blank rows ignored");
assert.deepEqual(ok.detail.delivery_psgc, ["0600000000", "0603000000"], "only 10-digit PSGC codes are kept");
assert.equal(ok.listing.area_name, "Western Visayas, Iloilo");
assert.deepEqual(ok.detail.certifications, [{ kind: "fda_lto", ref: "LTO-3000000123456", label: null }, { kind: "other", ref: null, label: "Barangay clearance" }],
  "a certificate never carries a status from the form; unknown kinds are dropped");
assert.equal(ok.listing.organization_ref, "biz-1", "the FLAME PH business is linked, not copied");
assert.equal(ok.detail.capability_kind, "toll_manufacturer");

const nation = s.normalizeProfile({ ...full, nationwide: true });
assert.deepEqual(nation.detail.delivery_psgc, []);
assert.equal(nation.detail.delivery_nationwide, true);
assert.equal(nation.listing.area_level, "national");

assert.ok(s.normalizeProfile({ ...full, tiers: [{ minQty: "100", price: "45" }, { minQty: "100", price: "40" }] }).errors.some((e) => /own quantity/.test(e)), "two tiers cannot start at the same quantity");
assert.ok(s.normalizeProfile({ ...full, tiers: [{ minQty: "0", price: "45" }] }).errors.some((e) => /1 or more/.test(e)), "a tier needs a quantity of 1 or more");
assert.ok(s.normalizeProfile({ ...full, minOrderQty: "200" }).errors.some((e) => /below your minimum order/.test(e)), "the first tier cannot start below the minimum order");
assert.ok(s.normalizeProfile({ ...full, certifications: [{ kind: "other" }] }).errors.some((e) => /its name/.test(e)), "an other certificate needs a name");
assert.ok(s.normalizeProfile({ ...full, marketplaceUrl: "https://evil.example/marketplaceph.com" }).errors.some((e) => /MarketplacePH/.test(e)), "only MarketplacePH store links");
assert.equal(s.marketplaceUrl("http://marketplaceph.com/store/x"), null, "only https");
assert.equal(s.marketplaceUrl("https://user@marketplaceph.com/x"), null, "no user names in the link");
assert.equal(s.marketplaceUrl("https://marketplaceph.com/store/x?ref=nd"), "https://marketplaceph.com/store/x?ref=nd");
assert.deepEqual(s.profileMissing({ ...ok.detail, delivery_psgc: [], delivery_nationwide: false }), ["delivery areas"]);

// ---- Requests ----
const id = "22222222-2222-4222-8222-222222222222";
const q = s.normalizeRequest({ listingId: id, kind: "quote", product: "Dried mango", quantity: "300", unit: "packs", neededBy: "2027-01-31", deliveryCode: "0603000000", deliveryArea: "Iloilo", contact: "Messenger: bob" }, "2026-12-19");
assert.deepEqual(q.errors, []);
assert.equal(q.row.quantity, 300);
assert.equal(q.row.delivery_psgc, "0603000000");
assert.ok(s.normalizeRequest({ listingId: id, kind: "quote", product: "Dried mango" }).errors.some((e) => /how many/.test(e)), "a quote needs a quantity");
assert.deepEqual(s.normalizeRequest({ listingId: id, kind: "sample", product: "Dried mango" }).errors, [], "a sample needs no quantity");
assert.ok(s.normalizeRequest({ listingId: id, kind: "quote", product: "Mango", quantity: 5, neededBy: "2026-01-01" }, "2026-12-19").errors.some((e) => /already passed/.test(e)));
assert.ok(s.normalizeRequest({ listingId: "nope", kind: "bribe", product: "" }).errors.length >= 3);
assert.equal(s.normalizeRequest({ listingId: id, kind: "sample", product: "Mango", deliveryCode: "12", deliveryArea: "Somewhere" }).row.delivery_area, null, "no area name without a real code");

const u = s.normalizeRequestUpdate({ id, status: "answered", reply: "₱44 a pack", price: "44", validUntil: "2027-01-15" });
assert.deepEqual(u.patch, { status: "answered", reply: "₱44 a pack", quoted_unit_price_centavos: 4400, quote_valid_until: "2027-01-15" });
assert.ok(s.normalizeRequestUpdate({ id, status: "paid" }).errors.length, "unknown statuses change nothing");
assert.ok(s.normalizeRequestUpdate({ status: "closed" }).errors.length, "needs an id");

// ---- Group order link ----
const g = new URL(s.groupOrderUrl({ product: "Dried mango", quantity: 300, unit: "packs", minQty: 100, unitPriceCentavos: 4550 }));
assert.equal(g.origin + g.pathname, "https://www.flameph.org/group-order/new");
assert.equal(g.searchParams.get("title"), "Dried mango");
assert.equal(g.searchParams.get("quantity"), "300");
assert.equal(g.searchParams.get("min_quantity"), "100");
assert.equal(g.searchParams.get("price"), "45.5");
assert.equal(g.searchParams.get("unit"), "packs");

// ---- Messages ----
assert.match(s.friendlyDbError("Finish your supplier profile first: price tiers"), /^Finish your supplier profile first: price tiers\.$/);
assert.match(s.friendlyDbError('duplicate key value violates unique constraint "supplier_requests_one_open"'), /already have an open request/);
assert.match(s.friendlyDbError("This supplier does not send samples"), /Ask for a quote/);
assert.match(s.friendlyDbError("unreachable"), /not available/);

console.log("supplier-lib: all checks passed");
