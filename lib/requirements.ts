/**
 * Buying requirements and structured quotes: the plain rules the server applies before anything reaches the
 * database. No imports, so tests can load it without a build. The database checks the same rules again
 * (supabase/migrations/20261222000001_buying_requirements.sql); this file only gives friendlier messages first.
 * Money arrives in pesos from the form and is stored in centavos.
 */

export const CATEGORIES = [
  "food-and-beverage", "coffee-and-tea", "retail", "services", "health-and-beauty", "education",
  "laundry", "water-refilling", "automotive", "agriculture", "logistics", "other",
] as const;
export const VISIBILITY = ["open", "invited"] as const;
export const MAX_INVITED = 10;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PSGC = /^[0-9]{10}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const str = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim().replace(/\s+/g, " ");
  return t ? t.slice(0, max) : null;
};
const longText = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
};
const numberOf = (v: unknown): number => (typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/[₱,\s]/g, "")) : NaN);
const blank = (v: unknown) => v === undefined || v === null || (typeof v === "string" && !v.trim());
/** Pesos (a number or "25,000") to whole centavos; null when empty or not a sensible amount. */
export const centavos = (v: unknown): number | null => {
  const n = numberOf(v);
  return Number.isFinite(n) && n >= 0 && n <= 10_000_000_000 ? Math.round(n * 100) : null;
};
const whole = (v: unknown, min: number, max: number): number | null => {
  const n = numberOf(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};
const quantity = (v: unknown): number | null => {
  const n = numberOf(v);
  return Number.isFinite(n) && n > 0 && n <= 1_000_000_000 ? Math.round(n * 100) / 100 : null;
};
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null => ((list as readonly unknown[]).includes(v) ? (v as T) : null);
const date = (v: unknown): string | null => (typeof v === "string" && ISO_DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? v : null);
/** Today in the Philippines (UTC+8), as YYYY-MM-DD. */
export const phToday = (now = new Date()) => new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10);

/** A buyer's requirement from the form: { product, category, specs, quantity, unit, targetPrice, deliveryCode, deliveryArea, neededBy, sampleNeeded, visibility, invited[], reorderOf }. */
export function normalizeRequirement(input: unknown, today = phToday()) {
  const d = isObj(input) ? input : {};
  const errors: string[] = [];
  const product = str(d.product, 200);
  const category = oneOf(CATEGORIES, d.category);
  const qty = quantity(d.quantity);
  const needed = date(d.neededBy);
  const code = typeof d.deliveryCode === "string" && PSGC.test(d.deliveryCode) ? d.deliveryCode : null;
  const visibility = oneOf(VISIBILITY, d.visibility) ?? "open";
  const invited = [...new Set((Array.isArray(d.invited) ? d.invited : []).filter(isId))];
  const target = blank(d.targetPrice) ? null : centavos(d.targetPrice);
  if (!product || product.length < 2) errors.push("Write the product you need.");
  if (!category) errors.push("Choose a category so the right suppliers see it.");
  if (qty === null) errors.push("Write how many you need.");
  if (!code) errors.push("Choose where it should be delivered.");
  if (!needed) errors.push("Choose the date you need it by.");
  else if (needed < today) errors.push("The date you need it by has already passed.");
  if (!blank(d.targetPrice) && target === null) errors.push("Write the target price per unit in pesos, or leave it empty.");
  if (visibility === "invited" && !invited.length) errors.push("Invite at least one supplier, or make it open to all matching suppliers.");
  if (invited.length > MAX_INVITED) errors.push(`Invite up to ${MAX_INVITED} suppliers.`);
  return {
    row: {
      product, category, specs: longText(d.specs, 2000), quantity: qty, unit: str(d.unit, 30),
      target_unit_price_centavos: target, delivery_psgc: code, delivery_area: code ? str(d.deliveryArea, 120) : null,
      needed_by: needed, sample_needed: d.sampleNeeded === true || d.sampleNeeded === "yes",
      visibility, invited_listing_ids: visibility === "invited" ? invited.slice(0, MAX_INVITED) : [],
      reorder_of: isId(d.reorderOf) ? d.reorderOf : null,
    },
    errors,
  };
}

export type QuoteTier = { min_qty: number; unit: string | null; unit_price_centavos: number };

/** A supplier's quote: { requirementId, listingId, tiers: [{ minQty, price }], minOrderQty, unit, leadTimeDays, deliveryTerms, validUntil, note }. */
export function normalizeQuote(input: unknown, today = phToday()) {
  const d = isObj(input) ? input : {};
  const errors: string[] = [];
  const unit = str(d.unit, 30);
  const tiers: QuoteTier[] = [];
  (Array.isArray(d.tiers) ? d.tiers.slice(0, 10) : []).forEach((raw, i) => {
    if (!isObj(raw) || (blank(raw.minQty) && blank(raw.price))) return;
    const min = whole(raw.minQty, 1, 100_000_000);
    const price = centavos(raw.price);
    if (min === null) errors.push(`Price tier ${i + 1}: write the smallest quantity for this price, 1 or more.`);
    if (price === null) errors.push(`Price tier ${i + 1}: write the price for each unit in pesos.`);
    if (min !== null && price !== null) tiers.push({ min_qty: min, unit, unit_price_centavos: price });
  });
  tiers.sort((a, b) => a.min_qty - b.min_qty);
  if (tiers.some((t, i) => i > 0 && t.min_qty === tiers[i - 1].min_qty)) errors.push("Two price tiers start at the same quantity. Give each tier its own quantity.");
  if (!tiers.length && !errors.length) errors.push("Add at least one price per unit.");
  const moq = quantity(d.minOrderQty) ?? tiers[0]?.min_qty ?? null;
  const lead = whole(d.leadTimeDays, 0, 365);
  const terms = longText(d.deliveryTerms, 500);
  const valid = date(d.validUntil);
  if (moq === null) errors.push("Write your minimum order.");
  if (lead === null) errors.push("Write the lead time in days (0 for ready stock).");
  if (!terms || terms.length < 2) errors.push("Write the delivery terms, for example who pays the courier.");
  if (!valid) errors.push("Choose the date this quote is good until.");
  else if (valid < today) errors.push("The quote must be good until today or later.");
  const fields = { tiers, min_order_qty: moq, unit, lead_time_days: lead, delivery_terms: terms, valid_until: valid, note: longText(d.note, 1000) };
  return {
    row: { requirement_id: isId(d.requirementId) ? d.requirementId : null, listing_id: isId(d.listingId) ? d.listingId : null, ...fields },
    fields,
    errors,
  };
}

/** The tier that applies to a quantity: the highest tier the quantity reaches, or the first tier. */
export function tierFor(tiers: QuoteTier[] | unknown, qty: number | null | undefined): QuoteTier | null {
  const list = (Array.isArray(tiers) ? tiers : []).filter((t): t is QuoteTier => isObj(t) && Number.isFinite(Number(t.min_qty)) && Number.isFinite(Number(t.unit_price_centavos)))
    .slice().sort((a, b) => a.min_qty - b.min_qty);
  if (!list.length) return null;
  const n = Number(qty);
  return [...list].reverse().find((t) => Number.isFinite(n) && n >= t.min_qty) ?? list[0];
}

export function normalizeMessage(input: unknown) {
  const d = isObj(input) ? input : {};
  const body = longText(d.body, 1000);
  const quoteId = isId(d.quoteId) ? d.quoteId : null;
  return { row: { quote_id: quoteId, body }, errors: [!quoteId && "This quote could not be found.", !body && "Write your question or answer first."].filter((x): x is string => !!x) };
}

/** The database's refusal, in words a member understands. */
export function friendlyDbError(message: string | null): string {
  const m = message ?? "";
  const known = [
    "The date you need it by has already passed", "You have 20 open requirements. Close one before you post another",
    "You can only invite published suppliers", "You can only reorder from your own accepted quote",
    "This requirement is no longer taking quotes", "This requirement is not open to your supplier profile",
    "The quote must be good until today or later", "This quote can no longer be changed", "This quote can no longer be accepted",
    "This quote has expired. Ask the supplier for a new one", "This requirement is already decided", "This quote was withdrawn",
    "This conversation is full. Continue it directly with the other member", "This is your own requirement",
  ].find((k) => m.includes(k));
  if (known) return `${known}.`;
  if (/requirement_quotes_requirement_id_listing_id_key|duplicate key/.test(m)) return "You already sent a quote for this requirement. Change that quote instead.";
  if (/Quote from your published supplier profile|own supplier profile/.test(m)) return "Quote from your own published supplier profile.";
  if (m === "not_configured" || m === "unreachable") return "NegosyoDepot's database is not available right now. Please try again later.";
  return "Something went wrong. Please try again.";
}
