// Checks the business sale and deal room rules the server applies before the database (lib/sale.ts), without a network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const js = stripTypeScriptTypes(readFileSync(new URL("../lib/sale.ts", import.meta.url), "utf8"));
const s = await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
const ROOM = "0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b";
const OTHER = "1c1c1c1c-1c1c-4c1c-8c1c-1c1c1c1c1c1c";

// Teasers stay anonymous.
assert.deepEqual(s.revealing("Call 0917 123 4567 for details"), ["a phone number"]);
assert.deepEqual(s.revealing("email me at seller@example.com"), ["an email address"]);
assert.deepEqual(s.revealing("See facebook.com/mybakery"), ["a website or social media link"]);
assert.deepEqual(s.revealing("Near 123 Rizal Street, corner market"), ["a street address"]);
assert.deepEqual(s.revealing("Blk 4 Lot 12 near the school"), ["a street address"]);
assert.deepEqual(s.revealing("Busy bakery near a school, 6 years, 3 staff, open 6am to 8pm"), [], "ordinary words pass");

const empty = s.normalizeTeaser({});
assert.ok(empty.errors.some((e) => /title/.test(e)) && empty.errors.some((e) => /kind of business/.test(e)));
assert.equal(empty.missing.length, 5, "an empty teaser misses all five items");

const full = {
  title: "Neighbourhood bakery for sale", industry: "Bakery", category: "food-and-beverage", areaName: "Iloilo City, Iloilo",
  summary: "Busy bakery near a school.", salesBand: "200k_500k", yearsOperating: "6", employeesBand: "5-9", reason: "retiring",
  included: ["Equipment and tools", "Recipes, methods or manuals"], includedOther: "Delivery motorbike", askingMin: "1,000,000", askingMax: "1,500,000",
  business: { id: "biz-1", name: "Sam's Bakery" }, organizationName: "Sam's Bakery",
};
const ok = s.normalizeTeaser(full);
assert.deepEqual(ok.errors, []);
assert.deepEqual(ok.missing, []);
assert.equal(ok.listing.organization_name, null, "a teaser never carries the business name");
assert.equal(ok.listing.organization_ref, null, "nor the FLAME PH business link");
assert.equal(ok.listing.listing_type, "business_for_sale");
assert.deepEqual(ok.detail.included_assets, ["Equipment and tools", "Recipes, methods or manuals", "Delivery motorbike"]);
assert.equal(ok.detail.asking_price_min_centavos, 100000000);
assert.equal(ok.detail.years_operating, 6);
assert.equal(s.normalizeTeaser({ ...full, yearsOperating: "0" }).detail.years_operating, 0, "under a year counts as answered");
assert.ok(s.normalizeTeaser({ ...full, summary: "Text me 09171234567" }).errors.some((e) => /phone number/.test(e) && /description/.test(e)));
assert.ok(s.normalizeTeaser({ ...full, askingMin: "9", askingMax: "1" }).errors.some((e) => /Asking price/.test(e)));
assert.equal(s.normalizeTeaser({ ...full, reason: "bored" }).detail.reason_category, null);
assert.deepEqual(s.teaserMissing({ monthly_sales_band: "not_shared", years_operating: 2, reason_category: "other", included_assets: ["x"] }, "Cebu"), [], "\"prefer not to say\" counts as answered");

// Deal room requests need the NDA and an introduction.
const req = s.normalizeRoomRequest({ listingId: ROOM, ndaAccepted: true, ndaVersion: s.NDA_VERSION, intro: "I run two bakeries and want a third one.", budget: "1m_3m", timeline: "3_months" });
assert.deepEqual(req.errors, []);
assert.equal(req.args.p_budget_band, "1m_3m");
assert.ok(s.normalizeRoomRequest({ listingId: ROOM, intro: "I run two bakeries and want a third one." }).errors.some((e) => /confidentiality/.test(e)), "no NDA, no request");
assert.ok(s.normalizeRoomRequest({ listingId: ROOM, ndaAccepted: true, ndaVersion: "nd-nda-1999-01-v1", intro: "I run two bakeries and want a third one." }).errors.length === 1, "an old NDA version is refused");
assert.equal(s.normalizeRoomRequest({ listingId: "x", ndaAccepted: true, ndaVersion: s.NDA_VERSION, intro: "short" }).errors.length, 2);

assert.deepEqual(s.normalizeDecision({ id: ROOM, decision: "approved", note: " Welcome " }).args, { p_room: ROOM, p_decision: "approved", p_note: "Welcome" });
assert.equal(s.normalizeDecision({ id: ROOM, decision: "published" }).errors.length, 1);

// Actions inside the room.
assert.deepEqual(s.normalizeRoomAction(ROOM, { action: "tick", item: OTHER, done: true }), { rpc: "tick_deal_item", args: { p_item: OTHER, p_done: true }, errors: [] });
assert.equal(s.normalizeRoomAction(ROOM, { action: "add_item", title: "Count stocks", stage: "nowhere" }).args.p_stage, "records");
assert.equal(s.normalizeRoomAction(ROOM, { action: "message", body: "How many customers a day?" }).args.p_reply_to, null);
assert.equal(s.normalizeRoomAction(ROOM, { action: "message", body: "About 120", replyTo: OTHER }).args.p_reply_to, OTHER);
const offer = s.normalizeRoomAction(ROOM, { action: "offer", amount: "1,200,000", terms: "Half on signing, half on handover.", validUntil: "2027-01-31" });
assert.equal(offer.rpc, "make_deal_offer");
assert.equal(offer.args.p_amount_centavos, 120000000);
assert.equal(s.normalizeRoomAction(ROOM, { action: "offer", amount: "0", terms: "short" }).errors.length, 2);
assert.equal(s.normalizeRoomAction(ROOM, { action: "respond", offer: OTHER, response: "accepted" }).rpc, "respond_deal_offer");
assert.equal(s.normalizeRoomAction(ROOM, { action: "respond", offer: OTHER, response: "paid" }).rpc, null, "there is no paid: no money moves here");
assert.equal(s.normalizeRoomAction("not-an-id", { action: "tick", item: OTHER }).rpc, null);
assert.equal(s.normalizeRoomAction(ROOM, { action: "delete_everything" }).rpc, null);

// Documents.
assert.deepEqual(s.checkDocument({ title: "Sales 2025", category: "sales_records", type: "application/pdf", size: 1000 }).errors, []);
assert.ok(s.checkDocument({ title: "Sales 2025", type: "application/pdf", size: 5 * 1024 * 1024 }).errors.some((e) => /4 MB/.test(e)));
assert.ok(s.checkDocument({ title: "Setup", type: "application/x-msdownload", size: 10 }).errors.some((e) => /PDF/.test(e)));
assert.equal(s.checkDocument({ title: "Sales", category: "secrets", type: "image/png", size: 10 }).row.category, "other");

assert.match(s.friendlySaleError("Finish the teaser first: revenue band"), /^Finish the teaser first: revenue band\.$/);
assert.match(s.friendlySaleError('duplicate key value violates unique constraint "deal_rooms_one_open"'), /already asked/);
assert.match(s.friendlySaleError("Only the seller and an approved buyer can change this deal room while it is open"), /closed or not approved/);
console.log("sale-lib: ok");
