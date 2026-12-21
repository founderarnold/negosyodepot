// Checks the franchise rules the server applies before the database (lib/franchise.ts), without a network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const js = stripTypeScriptTypes(readFileSync(new URL("../lib/franchise.ts", import.meta.url), "utf8"));
const f = await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);

assert.equal(f.centavos("25,000"), 2500000, "pesos with commas become centavos");
assert.equal(f.centavos("₱1,500.50"), 150050);
assert.equal(f.centavos(""), null);
assert.equal(f.centavos("-5"), null, "no negative amounts");

const empty = f.normalizeDraft({});
assert.ok(empty.errors.some((e) => /title/.test(e)) && empty.errors.some((e) => /brand/.test(e)), "title and brand are needed to save");
assert.equal(empty.missing.length, 13, "an empty card misses all 13 disclosure items");

const full = {
  title: "Example Tea franchise", brandName: "Example Tea", category: "coffee-and-tea", areaName: "Iloilo",
  investmentMin: "150,000", investmentMax: "1,200,000", workingCapitalMin: "30000", workingCapitalMax: "100000",
  franchiseFee: "50000", royaltyPercent: "5", marketingNote: "₱2,000 a month", termYears: "5", renewal: "5 more years",
  territory: "1 km radius", suppliers: "Tea base from us", training: "5 days", outletsOpen: "12", outletsClosed: "0",
  tiers: [
    { format: "cart", name: "Cart", investmentMin: "150000", investmentMax: "200000" },
    { format: "master", name: "Master, Iloilo", investmentMin: "1000000", investmentMax: "1200000", territoryLevel: "province", territoryName: "Iloilo" },
  ],
  business: { id: "biz-1", name: "Example Tea Corp" },
};
const ok = f.normalizeDraft(full);
assert.deepEqual(ok.errors, []);
assert.deepEqual(ok.missing, [], "a full card is complete");
assert.equal(ok.detail.outlets_closed, 0, "zero closed outlets counts as answered");
assert.equal(ok.detail.package_tiers[1].territory_level, "province");
assert.equal(ok.detail.package_tiers[0].territory_level, null, "only a master franchise carries a territory");
assert.equal(ok.listing.organization_name, "Example Tea Corp", "the FLAME PH business is linked, not copied");
assert.equal(ok.listing.psgc_code, null);

const badTier = f.normalizeDraft({ ...full, tiers: [{ format: "master", name: "Master", investmentMin: "1", investmentMax: "2" }] });
assert.ok(badTier.errors.some((e) => /province or region/.test(e)), "a master tier needs its area");
const backwards = f.normalizeDraft({ ...full, investmentMin: "900", investmentMax: "100" });
assert.ok(backwards.errors.some((e) => /Total investment/.test(e)));
assert.equal(f.normalizeDraft({ ...full, nationwide: true }).listing.area_level, "national");

const lead = f.normalizeLead({ listingId: "0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b", kind: "discovery_call", message: "Can we talk on Saturday?", budget: "250000", timeline: "3_months", tier: "cart", area: "Iloilo City" });
assert.deepEqual(lead.errors, []);
assert.equal(lead.row.budget_max_centavos, 25000000);
assert.ok(f.normalizeLead({ listingId: "x", kind: "spam", message: "hi" }).errors.length === 3, "bad leads are refused with three reasons");
assert.equal(f.normalizeLead({ listingId: "0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b", kind: "question", message: "Long enough message", timeline: "tomorrow" }).row.timeline, null);

const upd = f.normalizeLeadUpdate({ id: "0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b", stage: "site_check", note: "Visit Tuesday", buyer_subject: "someone" });
assert.deepEqual(upd.patch, { stage: "site_check", owner_note: "Visit Tuesday" }, "only stage, reply, note and lost reason pass");
assert.deepEqual(f.normalizeLeadUpdate({ id: "0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b", stage: "won" }).errors, ["Nothing to change."]);

assert.match(f.friendlyDbError("Finish the disclosure card first: territory"), /^Finish the disclosure card first: territory\.$/);
assert.match(f.friendlyDbError('duplicate key value violates unique constraint "franchise_leads_one_open"'), /already sent/);
// Payback (20261226000001): optional, only sent when filled in, so older databases keep saving.
assert.equal("payback_months_min" in ok.detail, false);
const pb = f.normalizeDraft({ ...full, paybackMin: "12", paybackMax: "24", paybackNote: " At 80 cups a day " });
assert.equal(pb.detail.payback_months_min, 12);
assert.equal(pb.detail.payback_months_max, 24);
assert.equal(pb.detail.payback_note, "At 80 cups a day");
assert.ok(f.normalizeDraft({ ...full, paybackMin: "30", paybackMax: "12" }).errors.some((e) => e.startsWith("Payback")));
assert.equal(f.normalizeDraft({ ...full, paybackClear: true }).detail.payback_months_min, null);
console.log("franchise-lib: ok");
