/**
 * Franchise listings and leads: the plain rules the server applies before anything reaches the database.
 * No imports, so tests can load it without a build. The database checks the same rules again
 * (supabase/migrations/20261219000001_franchise.sql); this file only gives friendlier messages first.
 * Money arrives in pesos from the form and is stored in centavos.
 */

export const CATEGORIES = [
  "food-and-beverage", "coffee-and-tea", "retail", "services", "health-and-beauty", "education",
  "laundry", "water-refilling", "automotive", "agriculture", "logistics", "other",
] as const;
export const FORMATS = ["cart", "kiosk", "inline", "master"] as const;
export const STAGES = ["inquiry", "call", "site_check", "offer", "signed", "lost"] as const;
export const TIMELINES = ["now", "3_months", "6_months", "12_months", "exploring"] as const;
export const LEAD_KINDS = ["question", "discovery_call"] as const;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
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
/** Pesos (a number or "25,000") to whole centavos; null when empty or not a sensible amount. */
export const centavos = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/[₱,\s]/g, "")) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= 10_000_000_000 ? Math.round(n * 100) : null;
};
const percent = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/[%\s]/g, "")) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100) / 100 : null;
};
const whole = (v: unknown, min: number, max: number): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null => (list as readonly unknown[]).includes(v) ? (v as T) : null;

export type Tier = {
  format: (typeof FORMATS)[number]; name: string; investment_min_centavos: number; investment_max_centavos: number;
  franchise_fee_centavos: number | null; territory_level: "province" | "region" | null; territory_name: string | null;
};

export function normalizeTiers(v: unknown): { tiers: Tier[]; errors: string[] } {
  const errors: string[] = [];
  const tiers: Tier[] = [];
  (Array.isArray(v) ? v.slice(0, 10) : []).forEach((raw, i) => {
    if (!isObj(raw)) return;
    const n = i + 1;
    const format = oneOf(FORMATS, raw.format);
    const name = str(raw.name, 80);
    const min = centavos(raw.investmentMin);
    const max = centavos(raw.investmentMax);
    const level = raw.format === "master" ? oneOf(["province", "region"] as const, raw.territoryLevel) : null;
    const where = str(raw.territoryName, 120);
    if (!format) errors.push(`Package ${n}: choose cart, kiosk, inline or master franchise.`);
    if (!name || name.length < 2) errors.push(`Package ${n}: give it a name.`);
    if (min === null || max === null) errors.push(`Package ${n}: add the lowest and highest total investment.`);
    else if (min > max) errors.push(`Package ${n}: the lowest investment is more than the highest.`);
    if (format === "master" && (!level || !where || where.length < 2)) errors.push(`Package ${n}: a master franchise needs its province or region.`);
    if (format && name && min !== null && max !== null && min <= max && (format !== "master" || (level && where))) {
      tiers.push({ format, name, investment_min_centavos: min, investment_max_centavos: max, franchise_fee_centavos: centavos(raw.fee), territory_level: level, territory_name: format === "master" ? where : null });
    }
  });
  return { tiers, errors };
}

export type Detail = {
  brand_name: string; total_investment_min_centavos: number | null; total_investment_max_centavos: number | null;
  working_capital_min_centavos: number | null; working_capital_max_centavos: number | null; franchise_fee_centavos: number | null;
  royalty_percent: number | null; royalty_note: string | null; marketing_fee_percent: number | null; marketing_fee_note: string | null;
  contract_term_years: number | null; renewal_note: string | null; territory_note: string | null; required_suppliers: string | null;
  training_note: string | null; support_included: string[]; year_started: number | null; outlets_operating: number | null;
  outlets_closed: number | null; requirements: string | null; package_tiers: Tier[];
  // Optional (20261226000001_franchise_payback.sql). Only sent when the franchisor fills them in, so saving still
  // works on a database where that migration is not applied yet.
  payback_months_min?: number | null; payback_months_max?: number | null; payback_note?: string | null;
};

/** The form's draft -> rows for `listings` and `listing_franchise`, plus messages for anything that can't be saved. */
export function normalizeDraft(input: unknown) {
  const d = isObj(input) ? input : {};
  const errors: string[] = [];
  const title = str(d.title, 120);
  if (!title || title.length < 5) errors.push("Give your listing a title of at least 5 letters.");
  const brand = str(d.brandName, 120);
  if (!brand || brand.length < 2) errors.push("Add your brand name.");
  const category = oneOf(CATEGORIES, d.category) ?? "other";
  const nationwide = d.nationwide === true;
  const areaName = nationwide ? "Nationwide" : str(d.areaName, 120);
  const { tiers, errors: tierErrors } = normalizeTiers(d.tiers);
  errors.push(...tierErrors);
  const pair = (a: number | null, b: number | null, label: string) => { if (a !== null && b !== null && a > b) errors.push(`${label}: the lowest amount is more than the highest.`); };
  const detail: Detail = {
    brand_name: brand ?? "",
    total_investment_min_centavos: centavos(d.investmentMin),
    total_investment_max_centavos: centavos(d.investmentMax),
    working_capital_min_centavos: centavos(d.workingCapitalMin),
    working_capital_max_centavos: centavos(d.workingCapitalMax),
    franchise_fee_centavos: centavos(d.franchiseFee),
    royalty_percent: percent(d.royaltyPercent),
    royalty_note: str(d.royaltyNote, 200),
    marketing_fee_percent: percent(d.marketingPercent),
    marketing_fee_note: str(d.marketingNote, 200),
    contract_term_years: whole(d.termYears, 1, 50),
    renewal_note: longText(d.renewal, 500),
    territory_note: longText(d.territory, 1000),
    required_suppliers: longText(d.suppliers, 1000),
    training_note: longText(d.training, 1000),
    support_included: Array.isArray(d.support) ? d.support.map((x) => str(x, 80)).filter((x): x is string => !!x).slice(0, 20) : [],
    year_started: whole(d.yearStarted, 1900, 2100),
    outlets_operating: whole(d.outletsOpen, 0, 100000),
    outlets_closed: whole(d.outletsClosed, 0, 100000),
    requirements: longText(d.requirements, 2000),
    package_tiers: tiers,
  };
  const payback = { payback_months_min: whole(d.paybackMin, 1, 240), payback_months_max: whole(d.paybackMax, 1, 240), payback_note: longText(d.paybackNote, 500) };
  if (payback.payback_months_min !== null || payback.payback_months_max !== null || payback.payback_note !== null || d.paybackClear === true) Object.assign(detail, payback);
  if (payback.payback_months_min !== null && payback.payback_months_max !== null && payback.payback_months_min > payback.payback_months_max) errors.push("Payback: the shortest time is longer than the longest.");
  pair(detail.total_investment_min_centavos, detail.total_investment_max_centavos, "Total investment");
  pair(detail.working_capital_min_centavos, detail.working_capital_max_centavos, "Working capital");
  const org = isObj(d.business) ? d.business : null;
  const listing = {
    listing_type: "franchise" as const,
    title: title ?? "",
    summary: longText(d.summary, 600),
    category,
    area_name: areaName && areaName.length >= 2 ? areaName : null,
    area_level: nationwide ? "national" : null,
    psgc_code: null,
    visibility: "public" as const,
    organization_ref: org ? str(org.id, 200) : null,
    organization_name: org ? str(org.name, 160) : null,
  };
  return { listing, detail, errors, missing: disclosureMissing(detail) };
}

/** Same list as the database's nd_private.franchise_disclosure_missing(). Empty when the card is complete. */
export function disclosureMissing(f: Partial<Detail>): string[] {
  const has = (v: unknown) => v !== null && v !== undefined && !(typeof v === "string" && !v.trim());
  const out: string[] = [];
  if (!has(f.total_investment_min_centavos) || !has(f.total_investment_max_centavos)) out.push("total investment range");
  if (!has(f.working_capital_min_centavos) || !has(f.working_capital_max_centavos)) out.push("working capital");
  if (!has(f.franchise_fee_centavos)) out.push("franchise fee");
  if (!has(f.royalty_percent) && !has(f.royalty_note)) out.push("royalty fee");
  if (!has(f.marketing_fee_percent) && !has(f.marketing_fee_note)) out.push("marketing fee");
  if (!has(f.contract_term_years)) out.push("contract term");
  if (!has(f.renewal_note)) out.push("renewal terms");
  if (!has(f.territory_note)) out.push("territory");
  if (!has(f.required_suppliers)) out.push("required suppliers");
  if (!has(f.training_note)) out.push("training and support");
  if (!has(f.outlets_operating)) out.push("outlets open");
  if (!has(f.outlets_closed)) out.push("outlets closed");
  if (!f.package_tiers || !f.package_tiers.length) out.push("package tiers");
  return out;
}

/** A buyer's "Ask a question" or "Request a discovery call". */
export function normalizeLead(input: unknown) {
  const d = isObj(input) ? input : {};
  const errors: string[] = [];
  const listing = typeof d.listingId === "string" && /^[0-9a-f-]{36}$/i.test(d.listingId) ? d.listingId : null;
  const kind = oneOf(LEAD_KINDS, d.kind);
  const message = longText(d.message, 1000);
  if (!listing) errors.push("This listing could not be found.");
  if (!kind) errors.push("Choose a question or a discovery call.");
  if (!message || message.length < 10) errors.push("Write at least 10 letters so the franchisor knows what you need.");
  return {
    row: {
      listing_id: listing, kind, message,
      budget_max_centavos: centavos(d.budget), area_name: str(d.area, 120), timeline: oneOf(TIMELINES, d.timeline),
      preferred_tier: oneOf(FORMATS, d.tier), contact_note: str(d.contact, 200),
    },
    errors,
  };
}

/** The franchisor's change to a lead: stage, reply to the buyer, private note, reason when lost. */
export function normalizeLeadUpdate(input: unknown) {
  const d = isObj(input) ? input : {};
  const id = typeof d.id === "string" && /^[0-9a-f-]{36}$/i.test(d.id) ? d.id : null;
  const patch: Record<string, unknown> = {};
  if (d.stage !== undefined) { const s = oneOf(STAGES, d.stage); if (s) patch.stage = s; }
  if (d.reply !== undefined) patch.reply = longText(d.reply, 2000);
  if (d.note !== undefined) patch.owner_note = longText(d.note, 2000);
  if (d.lostReason !== undefined) patch.lost_reason = str(d.lostReason, 300);
  return { id, patch, errors: !id ? ["This lead could not be found."] : Object.keys(patch).length ? [] : ["Nothing to change."] };
}

/** The database's refusal, in words a member understands. */
export function friendlyDbError(message: string | null): string {
  const m = message ?? "";
  if (/Finish the disclosure card first/.test(m)) return m.replace(/^.*?(Finish the disclosure card first)/, "$1") + ".";
  if (/franchise_leads_one_open|duplicate key/.test(m)) return "You already sent this to the franchisor. Wait for their reply in your inquiries.";
  if (/own listing/.test(m)) return "This is your own listing.";
  if (/published franchise/.test(m)) return "This listing is not open for inquiries right now.";
  if (/back to draft/.test(m)) return "This listing is in review or published. Move it back to draft before you edit it.";
  if (m === "not_configured" || m === "unreachable") return "NegosyoDepot's database is not available right now. Please try again later.";
  return "Something went wrong. Please try again.";
}
