/**
 * Supplier capability profiles and quote/sample requests: the plain rules the server applies before anything reaches
 * the database. No imports, so tests can load it without a build. The database checks the same rules again
 * (supabase/migrations/20261221000001_supplier_profile.sql); this file only gives friendlier messages first.
 * Money arrives in pesos from the form and is stored in centavos.
 */

export const CATEGORIES = [
  "food-and-beverage", "coffee-and-tea", "retail", "services", "health-and-beauty", "education",
  "laundry", "water-refilling", "automotive", "agriculture", "logistics", "other",
] as const;
export const CAPABILITY_KINDS = ["manufacturer", "toll_manufacturer", "oem", "wholesaler", "distributor", "importer", "other"] as const;
export const CAPACITY_BANDS = ["under_1k", "1k_10k", "10k_100k", "over_100k"] as const;
export const SAMPLE_POLICIES = ["free", "paid", "paid_credited", "none"] as const;
export const CERT_KINDS = ["fda_lto", "fda_cpr", "halal", "gmp", "haccp", "iso", "bmbe", "dti_ps", "other"] as const;
export const REQUEST_KINDS = ["quote", "sample"] as const;
export const REQUEST_STATUSES = ["open", "answered", "declined", "closed"] as const;

/** flameph.org group order form. Since flameph-web2's pre-fill change it reads these from the link. */
export const GROUP_ORDER_URL = "https://www.flameph.org/group-order/new";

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
const numberOf = (v: unknown): number => (typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/[₱,\s]/g, "")) : NaN);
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
const PSGC = /^[0-9]{10}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const date = (v: unknown): string | null => (typeof v === "string" && ISO_DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? v : null);
const list = (v: unknown, max: number, each: number): string[] => {
  const raw = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[\n,]/) : [];
  return [...new Set(raw.map((x) => str(x, each)).filter((x): x is string => !!x && x.length >= 2))].slice(0, max);
};
/** Only https links to MarketplacePH (retail SKUs stay there; NegosyoDepot only links). */
export const marketplaceUrl = (v: unknown): string | null => {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" || !["marketplaceph.com", "www.marketplaceph.com"].includes(u.hostname) || u.username || u.password || u.port) return null;
    const out = `https://${u.hostname}${u.pathname}${u.search}`;
    return out.length <= 230 && !/[\s<>"']/.test(out) ? out : null;
  } catch {
    return null;
  }
};

export type PriceTier = { min_qty: number; unit: string | null; unit_price_centavos: number };
export type Certification = { kind: (typeof CERT_KINDS)[number]; ref: string | null; label: string | null };

/** Price tiers by quantity: sorted by quantity, each quantity higher than the one before. */
export function normalizeTiers(v: unknown, fallbackUnit: string | null): { tiers: PriceTier[]; errors: string[] } {
  const errors: string[] = [];
  const tiers: PriceTier[] = [];
  (Array.isArray(v) ? v.slice(0, 10) : []).forEach((raw, i) => {
    if (!isObj(raw)) return;
    const blank = [raw.minQty, raw.price].every((x) => x === undefined || x === null || (typeof x === "string" && !x.trim()));
    if (blank) return;
    const n = i + 1;
    const min = whole(raw.minQty, 1, 100_000_000);
    const price = centavos(raw.price);
    if (min === null) errors.push(`Price tier ${n}: write the smallest quantity for this price, 1 or more.`);
    if (price === null) errors.push(`Price tier ${n}: write the price for each unit in pesos.`);
    if (min !== null && price !== null) tiers.push({ min_qty: min, unit: str(raw.unit, 30) ?? fallbackUnit, unit_price_centavos: price });
  });
  tiers.sort((a, b) => a.min_qty - b.min_qty);
  for (let i = 1; i < tiers.length; i++) {
    if (tiers[i].min_qty === tiers[i - 1].min_qty) { errors.push(`Two price tiers start at ${tiers[i].min_qty}. Give each tier its own quantity.`); break; }
  }
  return { tiers, errors };
}

export function normalizeCertifications(v: unknown): { certifications: Certification[]; errors: string[] } {
  const errors: string[] = [];
  const certifications: Certification[] = [];
  (Array.isArray(v) ? v.slice(0, 20) : []).forEach((raw, i) => {
    if (!isObj(raw)) return;
    const kind = oneOf(CERT_KINDS, raw.kind);
    if (!kind) return;
    const label = str(raw.label, 80);
    if (kind === "other" && (!label || label.length < 2)) { errors.push(`Certificate ${i + 1}: write its name.`); return; }
    // Never a status: everything typed here shows as "Submitted, not yet reviewed".
    certifications.push({ kind, ref: str(raw.ref, 80), label: kind === "other" ? label : null });
  });
  return { certifications, errors };
}

export type Detail = {
  capability_kind: (typeof CAPABILITY_KINDS)[number]; product_lines: string[]; moq_price_tiers: PriceTier[];
  min_order_qty: number | null; min_order_unit: string | null; lead_time_days: number | null;
  capacity_band: (typeof CAPACITY_BANDS)[number] | null; capacity_unit: string | null; monthly_capacity_note: string | null;
  delivery_psgc: string[]; delivery_areas: string[]; delivery_nationwide: boolean; certifications: Certification[];
  sample_policy: (typeof SAMPLE_POLICIES)[number] | null; sample_note: string | null; marketplaceph_url: string | null;
};

/** The form's draft -> rows for `listings` and `listing_supplier_capability`, plus messages for anything that can't be saved. */
export function normalizeProfile(input: unknown) {
  const d = isObj(input) ? input : {};
  const errors: string[] = [];
  const name = str(d.businessName, 120);
  const products = list(d.products, 30, 80);
  const title = str(d.title, 120) ?? (name && products.length ? `${name}: ${products.slice(0, 3).join(", ")}`.slice(0, 120) : name);
  if (!title || title.length < 5) errors.push("Add your business name and what you supply (at least 5 letters).");
  const unit = str(d.unit, 30);
  const { tiers, errors: tierErrors } = normalizeTiers(d.tiers, unit);
  const { certifications, errors: certErrors } = normalizeCertifications(d.certifications);
  errors.push(...tierErrors, ...certErrors);
  const store = marketplaceUrl(d.marketplaceUrl);
  if (typeof d.marketplaceUrl === "string" && d.marketplaceUrl.trim() && !store) errors.push("The store link must be your MarketplacePH store address, starting with https://www.marketplaceph.com/.");
  const areas = Array.isArray(d.deliveryAreas) ? d.deliveryAreas.filter(isObj) : [];
  const psgc = [...new Set(areas.map((a) => a.code).filter((c): c is string => typeof c === "string" && PSGC.test(c)))].slice(0, 100);
  const areaNames = areas.filter((a) => typeof a.code === "string" && psgc.includes(a.code)).map((a) => str(a.name, 80)).filter((x): x is string => !!x).slice(0, 50);
  const nationwide = d.nationwide === true;
  const minOrder = whole(d.minOrderQty, 1, 100_000_000);
  if (tiers.length && minOrder !== null && tiers[0].min_qty < minOrder) errors.push("Your first price tier starts below your minimum order. Start it at your minimum order or higher.");
  const detail: Detail = {
    capability_kind: oneOf(CAPABILITY_KINDS, d.kind) ?? "other",
    product_lines: products,
    moq_price_tiers: tiers,
    min_order_qty: minOrder ?? (tiers[0]?.min_qty ?? null),
    min_order_unit: unit,
    lead_time_days: whole(d.leadTimeDays, 0, 365),
    capacity_band: oneOf(CAPACITY_BANDS, d.capacity),
    capacity_unit: str(d.capacityUnit, 30) ?? unit,
    monthly_capacity_note: longText(d.capacityNote, 300),
    delivery_psgc: nationwide ? [] : psgc,
    delivery_areas: nationwide ? [] : areaNames,
    delivery_nationwide: nationwide,
    certifications,
    sample_policy: oneOf(SAMPLE_POLICIES, d.samplePolicy),
    sample_note: longText(d.sampleNote, 300),
    marketplaceph_url: store,
  };
  const org = isObj(d.business) ? d.business : null;
  const listing = {
    listing_type: "supplier_capability" as const,
    title: title ?? "",
    summary: longText(d.summary, 600),
    category: oneOf(CATEGORIES, d.category) ?? "other",
    area_name: nationwide ? "Nationwide" : areaNames.length ? areaNames.slice(0, 3).join(", ").slice(0, 120) : null,
    area_level: nationwide ? "national" : null,
    psgc_code: null,
    visibility: "public" as const,
    organization_ref: org ? str(org.id, 200) : null,
    organization_name: org ? str(org.name, 160) : name,
  };
  return { listing, detail, errors, missing: profileMissing(detail) };
}

/** Same list as the database's nd_private.supplier_profile_missing(). Empty when the profile can go to review. */
export function profileMissing(s: Partial<Detail>): string[] {
  const out: string[] = [];
  if (!s.product_lines?.length) out.push("products or capabilities");
  if (s.min_order_qty == null) out.push("minimum order");
  if (!s.moq_price_tiers?.length) out.push("price tiers");
  if (!s.capacity_band) out.push("monthly capacity");
  if (s.lead_time_days == null) out.push("lead time");
  if (!s.delivery_nationwide && !s.delivery_psgc?.length) out.push("delivery areas");
  if (!s.sample_policy) out.push("sample policy");
  return out;
}

/** A buyer's "Request a quote" or "Request a sample". */
export function normalizeRequest(input: unknown, today = new Date().toISOString().slice(0, 10)) {
  const d = isObj(input) ? input : {};
  const errors: string[] = [];
  const listing = typeof d.listingId === "string" && /^[0-9a-f-]{36}$/i.test(d.listingId) ? d.listingId : null;
  const kind = oneOf(REQUEST_KINDS, d.kind);
  const product = str(d.product, 200);
  const qty = quantity(d.quantity);
  const needed = date(d.neededBy);
  if (!listing) errors.push("This supplier could not be found.");
  if (!kind) errors.push("Choose a quote or a sample.");
  if (!product || product.length < 2) errors.push("Write the product you need.");
  if (kind === "quote" && qty === null) errors.push("Write how many you need.");
  if (needed && needed < today) errors.push("The date you need it by has already passed.");
  const psgc = typeof d.deliveryCode === "string" && PSGC.test(d.deliveryCode) ? d.deliveryCode : null;
  return {
    row: {
      listing_id: listing, kind, product, quantity: qty, unit: str(d.unit, 30), needed_by: needed,
      delivery_psgc: psgc, delivery_area: psgc ? str(d.deliveryArea, 120) : null,
      message: longText(d.message, 1000), contact_note: str(d.contact, 200),
    },
    errors,
  };
}

/** The supplier's answer: status, reply to the buyer, quoted price per unit, how long the quote is good for. */
export function normalizeRequestUpdate(input: unknown) {
  const d = isObj(input) ? input : {};
  const id = typeof d.id === "string" && /^[0-9a-f-]{36}$/i.test(d.id) ? d.id : null;
  const patch: Record<string, unknown> = {};
  if (d.status !== undefined) { const s = oneOf(REQUEST_STATUSES, d.status); if (s) patch.status = s; }
  if (d.reply !== undefined) patch.reply = longText(d.reply, 2000);
  if (d.price !== undefined) patch.quoted_unit_price_centavos = centavos(d.price);
  if (d.validUntil !== undefined) patch.quote_valid_until = date(d.validUntil);
  return { id, patch, errors: !id ? ["This request could not be found."] : Object.keys(patch).length ? [] : ["Nothing to change."] };
}

/**
 * The flameph.org group order form, pre-filled with the product and quantity. Members join there, and each member
 * pays the supplier directly; NegosyoDepot never handles the money.
 */
export function groupOrderUrl(p: { product?: string | null; quantity?: number | null; unit?: string | null; minQty?: number | null; unitPriceCentavos?: number | null }): string {
  const q = new URLSearchParams();
  const product = str(p.product, 80);
  if (product) q.set("title", product);
  if (p.quantity && Number.isInteger(p.quantity) && p.quantity > 0) q.set("quantity", String(Math.min(p.quantity, 10000)));
  const unit = str(p.unit, 30);
  if (unit) q.set("unit", unit);
  if (p.minQty && Number.isInteger(p.minQty) && p.minQty > 0) q.set("min_quantity", String(Math.min(p.minQty, 100000)));
  if (p.unitPriceCentavos != null && p.unitPriceCentavos >= 0) q.set("price", String(p.unitPriceCentavos / 100));
  q.set("from", "negosyodepot");
  return `${GROUP_ORDER_URL}?${q}`;
}

/** The database's refusal, in words a member understands. */
export function friendlyDbError(message: string | null): string {
  const m = message ?? "";
  if (/Finish your supplier profile first/.test(m)) return m.replace(/^.*?(Finish your supplier profile first)/, "$1") + ".";
  if (/supplier_requests_one_open|duplicate key/.test(m)) return "You already have an open request with this supplier. Wait for their answer in your requests.";
  if (/own listing/.test(m)) return "This is your own profile.";
  if (/does not send samples/.test(m)) return "This supplier does not send samples. Ask for a quote instead.";
  if (/published supplier/.test(m)) return "This supplier is not taking requests right now.";
  if (/back to draft/.test(m)) return "This profile is in review or published. Move it back to draft before you edit it.";
  if (m === "not_configured" || m === "unreachable") return "NegosyoDepot's database is not available right now. Please try again later.";
  return "Something went wrong. Please try again.";
}
