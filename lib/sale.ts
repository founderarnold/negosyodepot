/**
 * Business sale, NDA requests and the deal room: the plain rules the server applies before anything reaches the
 * database. No imports, so tests can load it without a build. The database checks the same rules again
 * (supabase/migrations/20261220000001_business_sale.sql and 20261220000002_deal_room.sql); this file only gives
 * friendlier messages first. Money arrives in pesos and is stored in centavos. No money moves through NegosyoDepot.
 */

export const CATEGORIES = [
  "food-and-beverage", "coffee-and-tea", "retail", "services", "health-and-beauty", "education",
  "laundry", "water-refilling", "automotive", "agriculture", "logistics", "other",
] as const;
export const SALES_BANDS = ["under_50k", "50k_200k", "200k_500k", "500k_1m", "1m_3m", "over_3m", "not_shared"] as const;
export const EMPLOYEE_BANDS = ["none", "1-4", "5-9", "10-49", "50-99", "100+"] as const;
export const REASONS = ["retiring", "relocating", "new_venture", "health_or_family", "partner_exit", "not_enough_time", "other"] as const;
export const BUDGET_BANDS = ["under_500k", "500k_1m", "1m_3m", "3m_10m", "over_10m", "not_shared"] as const;
export const TIMELINES = ["now", "3_months", "6_months", "12_months", "exploring"] as const;
export const DECISIONS = ["approved", "declined", "closed", "withdrawn"] as const;
export const CHECK_STAGES = ["records", "visit", "terms", "agreement", "handover"] as const;
export const DOC_CATEGORIES = ["permits", "sales_records", "expenses", "tax", "lease", "equipment", "staff", "contracts", "debts", "photos", "other"] as const;
export const DOC_TYPES = [
  "application/pdf", "image/jpeg", "image/png", "image/webp", "text/csv",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
] as const;
export const DOC_MAX_BYTES = 4 * 1024 * 1024;
export const NDA_VERSION = "nd-nda-2026-12-v1";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isId = (v: unknown): v is string => typeof v === "string" && ID.test(v);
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
export const centavos = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/[₱,\s]/g, "")) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= 1_000_000_000 ? Math.round(n * 100) : null;
};
const whole = (v: unknown, min: number, max: number): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null => (list as readonly unknown[]).includes(v) ? (v as T) : null;

/**
 * Words in a public teaser that would let people find the seller: a phone number, an email, a web or social link,
 * or a street address. The reviewer checks names; these the server refuses outright.
 */
export function revealing(text: string | null | undefined): string[] {
  const t = text ?? "";
  const out: string[] = [];
  if (/(\+?63|\b0)9\d{2}[\s-]?\d{3}[\s-]?\d{4}\b/.test(t) || /\b\d{3}[\s-]\d{4}\b/.test(t)) out.push("a phone number");
  if (/[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(t)) out.push("an email address");
  if (/\bhttps?:\/\/|\bwww\.|\b(facebook|fb|instagram|tiktok|shopee|lazada)\.(com|me|ph)\b/i.test(t)) out.push("a website or social media link");
  if (/\b\d{1,5}\s+[A-Z][\w.]*(\s+[A-Z][\w.]*)*\s+(St|Street|Ave|Avenue|Road|Rd|Blvd|Boulevard|Drive|Dr)\b\.?/.test(t) || /\b(blk|block|lot|purok)\s*\d+/i.test(t)) out.push("a street address");
  return out;
}

export type SaleDetail = {
  industry: string; monthly_sales_band: (typeof SALES_BANDS)[number] | null; years_operating: number | null;
  employees_band: (typeof EMPLOYEE_BANDS)[number] | null; reason_category: (typeof REASONS)[number] | null;
  included_assets: string[]; asking_price_min_centavos: number | null; asking_price_max_centavos: number | null;
};

/** Same list as the database's nd_private.sale_teaser_missing(). Empty when the teaser is complete. */
export function teaserMissing(d: Partial<SaleDetail>, areaName: string | null | undefined): string[] {
  const out: string[] = [];
  if (!areaName || !String(areaName).trim()) out.push("city or province");
  if (!d.monthly_sales_band) out.push("revenue band");
  if (d.years_operating === null || d.years_operating === undefined) out.push("years operating");
  if (!d.reason_category) out.push("reason for selling");
  if (!d.included_assets || !d.included_assets.length) out.push("what is included");
  return out;
}

/** The teaser form's draft -> rows for `listings` and `listing_business_for_sale`. Never carries the business name. */
export function normalizeTeaser(input: unknown) {
  const d = isObj(input) ? input : {};
  const errors: string[] = [];
  const title = str(d.title, 120);
  if (!title || title.length < 5) errors.push("Give your teaser a title of at least 5 letters, without your business name.");
  const industry = str(d.industry, 80);
  if (!industry || industry.length < 2) errors.push("Say what kind of business it is, for example bakery or laundry shop.");
  const areaName = str(d.areaName, 120);
  const summary = longText(d.summary, 600);
  for (const [label, text] of [["title", title], ["description", summary], ["city or province", areaName]] as const) {
    const found = revealing(text);
    if (found.length) errors.push(`Remove ${found.join(" and ")} from the ${label}. Buyers get contact details in the deal room.`);
  }
  const included = (Array.isArray(d.included) ? d.included : []).map((x) => str(x, 80)).filter((x): x is string => !!x);
  const extra = str(d.includedOther, 80);
  if (extra) included.push(extra);
  const detail: SaleDetail = {
    industry: industry ?? "",
    monthly_sales_band: oneOf(SALES_BANDS, d.salesBand),
    years_operating: whole(d.yearsOperating, 0, 200),
    employees_band: oneOf(EMPLOYEE_BANDS, d.employeesBand),
    reason_category: oneOf(REASONS, d.reason),
    included_assets: [...new Set(included)].slice(0, 30),
    asking_price_min_centavos: centavos(d.askingMin),
    asking_price_max_centavos: centavos(d.askingMax),
  };
  if (detail.asking_price_min_centavos !== null && detail.asking_price_max_centavos !== null && detail.asking_price_min_centavos > detail.asking_price_max_centavos) {
    errors.push("Asking price: the lowest amount is more than the highest.");
  }
  const listing = {
    listing_type: "business_for_sale" as const,
    title: title ?? "",
    summary,
    category: oneOf(CATEGORIES, d.category) ?? "other",
    area_name: areaName && areaName.length >= 2 ? areaName : null,
    area_level: null,
    psgc_code: null,
    visibility: "public" as const,
    organization_ref: null,
    organization_name: null,
  };
  return { listing, detail, errors, missing: teaserMissing(detail, listing.area_name) };
}

/** A buyer's deal room request: they accepted the NDA in the app and introduced themselves. */
export function normalizeRoomRequest(input: unknown) {
  const d = isObj(input) ? input : {};
  const errors: string[] = [];
  const listing = isId(d.listingId) ? d.listingId : null;
  const intro = longText(d.intro, 1000);
  if (!listing) errors.push("This business could not be found.");
  if (d.ndaAccepted !== true || d.ndaVersion !== NDA_VERSION) errors.push("Read and accept the confidentiality promise first.");
  if (!intro || intro.length < 20) errors.push("Introduce yourself in at least 20 letters so the seller can decide.");
  return {
    args: { p_listing: listing, p_nda_version: NDA_VERSION, p_intro: intro, p_budget_band: oneOf(BUDGET_BANDS, d.budget), p_timeline: oneOf(TIMELINES, d.timeline) },
    errors,
  };
}

/** The seller approves, declines or closes; the buyer withdraws. The database decides who may do which. */
export function normalizeDecision(input: unknown) {
  const d = isObj(input) ? input : {};
  const id = isId(d.id) ? d.id : null;
  const decision = oneOf(DECISIONS, d.decision);
  const errors = [!id ? "This request could not be found." : "", !decision ? "Choose approve, decline, close or withdraw." : ""].filter(Boolean);
  return { id, args: { p_room: id, p_decision: decision, p_note: longText(d.note, 500) }, errors };
}

/** One change inside a deal room -> the database function to call and its arguments. */
export function normalizeRoomAction(roomId: string, input: unknown): { rpc: string | null; args: Record<string, unknown>; errors: string[] } {
  const d = isObj(input) ? input : {};
  const fail = (e: string) => ({ rpc: null, args: {}, errors: [e] });
  if (!isId(roomId)) return fail("This deal room could not be found.");
  switch (d.action) {
    case "tick":
      if (!isId(d.item)) return fail("This checklist item could not be found.");
      return { rpc: "tick_deal_item", args: { p_item: d.item, p_done: d.done === true }, errors: [] };
    case "add_item": {
      const title = str(d.title, 160);
      const stage = oneOf(CHECK_STAGES, d.stage);
      if (!title || title.length < 3) return fail("Write what needs to be done, in at least 3 letters.");
      return { rpc: "add_deal_item", args: { p_room: roomId, p_stage: stage ?? "records", p_title: title }, errors: [] };
    }
    case "message": {
      const body = longText(d.body, 2000);
      if (!body || body.length < 2) return fail("Write your question or answer first.");
      if (d.replyTo !== undefined && d.replyTo !== null && !isId(d.replyTo)) return fail("This question could not be found.");
      return { rpc: "post_deal_message", args: { p_room: roomId, p_body: body, p_reply_to: d.replyTo ?? null }, errors: [] };
    }
    case "offer": {
      const amount = centavos(d.amount);
      const terms = longText(d.terms, 2000);
      const until = typeof d.validUntil === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.validUntil) ? d.validUntil : null;
      const errors = [
        amount === null || amount <= 0 ? "Write the amount you offer, in pesos." : "",
        !terms || terms.length < 10 ? "Write the terms in at least 10 letters: how and when payment and handover happen." : "",
      ].filter(Boolean);
      return { rpc: errors.length ? null : "make_deal_offer", args: { p_room: roomId, p_amount_centavos: amount, p_terms: terms, p_valid_until: until }, errors };
    }
    case "respond": {
      const act = oneOf(["accepted", "declined", "withdrawn"] as const, d.response);
      if (!isId(d.offer) || !act) return fail("Choose accept, decline or withdraw.");
      return { rpc: "respond_deal_offer", args: { p_offer: d.offer, p_action: act, p_note: longText(d.note, 500) }, errors: [] };
    }
    case "withdraw_document":
      if (!isId(d.document)) return fail("This document could not be found.");
      return { rpc: "withdraw_deal_document", args: { p_document: d.document }, errors: [] };
    default:
      return fail("Nothing to change.");
  }
}

/** A file to share in the deal room. */
export function checkDocument(meta: { title?: unknown; category?: unknown; type?: unknown; size?: unknown }) {
  const errors: string[] = [];
  const title = str(meta.title, 120);
  const type = oneOf(DOC_TYPES, meta.type);
  const size = typeof meta.size === "number" ? meta.size : 0;
  if (!title || title.length < 3) errors.push("Give the document a name, for example Sales 2025 by month.");
  if (!type) errors.push("Share a PDF, a picture (JPG, PNG, WebP), a spreadsheet (XLSX, CSV) or a Word file (DOCX).");
  if (size <= 0) errors.push("Choose a file to share.");
  else if (size > DOC_MAX_BYTES) errors.push("This file is over 4 MB. Make it smaller, for example by saving the PDF in smaller pages.");
  return { row: { title: title ?? "", category: oneOf(DOC_CATEGORIES, meta.category) ?? "other", mime_type: type, size_bytes: size }, errors };
}

/** The database's refusal, in words a member understands. */
export function friendlySaleError(message: string | null): string {
  const m = message ?? "";
  if (/Finish the teaser first/.test(m)) return m.replace(/^.*?(Finish the teaser first)/, "$1") + ".";
  if (/stays anonymous/.test(m)) return "A business for sale stays anonymous. Remove the business name.";
  if (/deal_rooms_one_open|duplicate key/.test(m)) return "You already asked for this deal room. Check its status in your deal rooms.";
  if (/own listing/.test(m)) return "This is your own listing.";
  if (/not open for deal room requests/.test(m)) return "This business is not taking deal room requests right now.";
  if (/current NDA/.test(m)) return "Read and accept the confidentiality promise first.";
  if (/cannot go from/.test(m)) return "This request has already changed. Refresh the page to see where it is now.";
  if (/while it is open/.test(m)) return "This deal room is closed or not approved yet, so nothing in it can change.";
  if (/no longer open/.test(m)) return "This offer is no longer open. Refresh the page to see the latest offer.";
  if (/already accepted/.test(m)) return "An offer was already accepted in this deal room.";
  if (/expired/.test(m)) return "This offer has expired. Ask for a new one.";
  if (/today or later/.test(m)) return "Choose a date from today on.";
  if (/answer the other side/.test(m)) return "You can only answer the other side's question.";
  if (/checklist is full/.test(m)) return "This checklist is full.";
  if (/back to draft/.test(m)) return "This listing is in review or published. Move it back to draft before you edit it.";
  if (m === "not_configured" || m === "unreachable") return "NegosyoDepot's database is not available right now. Please try again later.";
  return "Something went wrong. Please try again.";
}
