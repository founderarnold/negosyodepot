/**
 * Professional service packages and consult requests: the plain rules the server applies before anything reaches the
 * database. No imports, so tests can load it without a build. The database checks the same rules again
 * (supabase/migrations/20261223000001_service_packages.sql); this file only gives friendlier messages first.
 * Money arrives in pesos from the form and is stored in centavos.
 */

/** Journey steps a package can be shown in. Same list as nd_private.valid_service_needs() and public/services.js. */
export const NEEDS = [
  "register_business", "prepare_records", "review_contract", "operations_manual",
  "fda_lto", "packaging_design", "marketing_launch", "it_setup",
] as const;
export type Need = (typeof NEEDS)[number];

/** FLAME PH's service categories (flameph-web2 0036), so a FLAME PH service offer fills the form as it is. */
export const SERVICE_CATEGORIES = [
  "accounting_tax", "legal_permits", "marketing_digital", "design_printing", "it_web", "logistics_delivery",
  "repairs_maintenance", "training_coaching", "photo_video", "business_consulting", "hr_staffing",
  "food_safety_testing", "construction_renovation", "cleaning_sanitation", "other",
] as const;
export const MODES = ["online", "on_site", "either"] as const;
export const CONSULT_STATUSES = ["open", "talking", "agreed", "declined", "closed"] as const;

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
  return Number.isFinite(n) && n >= 0 && n <= 100_000_000 ? Math.round(n * 100) : null;
};
const whole = (v: unknown, min: number, max: number): number | null => {
  const n = numberOf(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null => ((list as readonly unknown[]).includes(v) ? (v as T) : null);
const blank = (v: unknown) => v === undefined || v === null || (typeof v === "string" && !v.trim());
const PSGC = /^[0-9]{10}$/;
export const isId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
/** One item per line (or comma-separated), each 2 to `each` characters, no repeats. */
const list = (v: unknown, max: number, each: number): string[] => {
  const raw = Array.isArray(v) ? v : typeof v === "string" ? v.split(/\n/) : [];
  return [...new Set(raw.map((x) => str(x, each)).filter((x): x is string => !!x && x.length >= 2))].slice(0, max);
};

/** Same pattern as nd_private.service_overpromise(): no promise of a government approval or "100% satisfaction". */
export function overpromise(text: string | null | undefined): boolean {
  return /(guarantee[ds]?|assured|sure|siguradong)\s*(fda\s*|lto\s*|bir\s*|dti\s*|sec\s*|permit\s*|license\s*|licence\s*)*(approv|pass|release)|(100\s*(%|percent)|one hundred percent)\s*(customer\s*|client\s*)?(satisf|approv)|satisfaction\s*(is\s*)?(guarantee|assured)|money\s*back\s*guarantee/i.test(text ?? "");
}

export type Detail = {
  service_kind: string; service_category: (typeof SERVICE_CATEGORIES)[number] | null; scope_summary: string;
  deliverables: string[]; exclusions: string | null; needs: Need[];
  price_min_centavos: number | null; price_max_centavos: number | null;
  timeline_min_days: number | null; timeline_max_days: number | null; client_provides: string[];
  delivery_mode: (typeof MODES)[number]; areas_psgc: string[]; nationwide: boolean; free_consult: boolean;
};

/** The form's draft -> rows for `listings` and `listing_service_package`, plus messages for anything that can't be saved. */
export function normalizePackage(input: unknown) {
  const d = isObj(input) ? input : {};
  const errors: string[] = [];
  const title = str(d.title, 120);
  if (!title || title.length < 5) errors.push("Give your package a name of at least 5 letters, for example \"Bookkeeping clean-up before a sale\".");
  const kind = str(d.serviceKind, 80);
  if (!kind || kind.length < 2) errors.push("Write what you do, for example \"Accountant (CPA)\" or \"Food safety consultant\".");
  const scope = longText(d.scope, 1500);
  if (!scope || scope.length < 10) errors.push("Describe what the package covers in at least 10 letters.");
  const priceMin = centavos(d.priceMin);
  const priceMax = centavos(d.priceMax);
  if (!blank(d.priceMin) && priceMin === null) errors.push("Write the lowest price in pesos, for example 15000.");
  if (!blank(d.priceMax) && priceMax === null) errors.push("Write the highest price in pesos, for example 25000.");
  if (priceMin !== null && priceMax !== null && priceMin > priceMax) errors.push("The lowest price is higher than the highest price.");
  const tMin = whole(d.timelineMin, 1, 365);
  const tMax = whole(d.timelineMax, 1, 365);
  if (!blank(d.timelineMin) && tMin === null) errors.push("Write the shortest time in whole days, 1 to 365.");
  if (!blank(d.timelineMax) && tMax === null) errors.push("Write the longest time in whole days, 1 to 365.");
  if (tMin !== null && tMax !== null && tMin > tMax) errors.push("The shortest time is longer than the longest time.");
  const needs = [...new Set((Array.isArray(d.needs) ? d.needs : []).map((n) => oneOf(NEEDS, n)).filter((n): n is Need => !!n))];
  if (needs.length > 4) errors.push("Pick up to 4 journey steps.");
  const mode = oneOf(MODES, d.mode) ?? "either";
  const areas = Array.isArray(d.areas) ? d.areas.filter(isObj) : [];
  const psgc = [...new Set(areas.map((a) => a.code).filter((c): c is string => typeof c === "string" && PSGC.test(c)))].slice(0, 100);
  const areaNames = areas.filter((a) => typeof a.code === "string" && psgc.includes(a.code)).map((a) => str(a.name, 80)).filter((x): x is string => !!x);
  const nationwide = d.nationwide === true;
  const exclusions = longText(d.exclusions, 1500);
  const deliverables = list(d.deliverables, 20, 200);
  const detail: Detail = {
    service_kind: kind ?? "",
    service_category: oneOf(SERVICE_CATEGORIES, d.category),
    scope_summary: scope ?? "",
    deliverables,
    exclusions,
    needs: needs.slice(0, 4),
    price_min_centavos: priceMin ?? priceMax,
    price_max_centavos: priceMax,
    timeline_min_days: tMin,
    timeline_max_days: tMax ?? tMin,
    client_provides: list(d.clientProvides, 20, 200),
    delivery_mode: mode,
    areas_psgc: nationwide || mode === "online" ? [] : psgc,
    nationwide,
    free_consult: d.freeConsult === true,
  };
  const summary = longText(d.summary, 600);
  const org = isObj(d.business) ? d.business : null;
  const listing = {
    listing_type: "service_package" as const,
    title: title ?? "",
    summary,
    category: "services",
    area_name: mode === "online" ? "Online, anywhere" : nationwide ? "Nationwide" : areaNames.length ? areaNames.slice(0, 3).join(", ").slice(0, 120) : null,
    area_level: mode === "online" || nationwide ? "national" : null,
    psgc_code: null,
    visibility: "public" as const,
    organization_ref: org ? str(org.id, 200) : null,
    organization_name: org ? str(org.name, 160) : null,
  };
  return { listing, detail, errors, missing: packageMissing(detail, `${title ?? ""} ${summary ?? ""}`) };
}

/** Same list as the database's nd_private.service_package_missing(). Empty when the package can go to review. */
export function packageMissing(s: Partial<Detail>, extraText = ""): string[] {
  const out: string[] = [];
  if (!s.service_category) out.push("service category");
  if (!s.deliverables?.length) out.push("what you deliver");
  if (!s.exclusions?.trim()) out.push("what is not included");
  if (s.price_min_centavos == null) out.push("price range");
  if (s.timeline_max_days == null) out.push("timeline");
  if (!s.client_provides?.length) out.push("what the client must provide");
  if (!s.needs?.length) out.push("journey steps");
  if (s.delivery_mode !== "online" && !s.nationwide && !s.areas_psgc?.length) out.push("where you work");
  if (overpromise([extraText, s.scope_summary, s.exclusions, ...(s.deliverables ?? [])].join(" "))) out.push("no promise of an approval or 100% satisfaction");
  return out;
}

/** A member's "Request a consult". */
export function normalizeConsult(input: unknown) {
  const d = isObj(input) ? input : {};
  const errors: string[] = [];
  const listing = isId(d.listingId) ? d.listingId : null;
  const about = longText(d.about, 1000);
  if (!listing) errors.push("This package could not be found.");
  if (!about || about.length < 10) errors.push("Tell the professional what you need in a sentence or two.");
  const psgc = typeof d.areaCode === "string" && PSGC.test(d.areaCode) ? d.areaCode : null;
  return {
    row: {
      listing_id: listing, need: oneOf(NEEDS, d.need), about, preferred_mode: oneOf(MODES, d.mode) ?? "either",
      area_psgc: psgc, area_name: psgc ? str(d.areaName, 120) : null, contact_note: str(d.contact, 200),
    },
    errors,
  };
}

/** Status changes: the professional declines or marks agreed; either side closes. The database checks who may. */
export function normalizeConsultUpdate(input: unknown) {
  const d = isObj(input) ? input : {};
  const id = isId(d.id) ? d.id : null;
  const status = oneOf(["agreed", "declined", "closed"] as const, d.status);
  return { id, status, errors: !id ? ["This consult could not be found."] : !status ? ["Nothing to change."] : [] };
}

export function normalizeMessage(input: unknown) {
  const d = isObj(input) ? input : {};
  const consult = isId(d.consultId) ? d.consultId : null;
  const body = longText(d.body, 1000);
  const errors: string[] = [];
  if (!consult) errors.push("This consult could not be found.");
  if (!body) errors.push("Write a message first.");
  return { row: { consult_id: consult, body }, errors };
}

/** FLAME PH service offers (flameph.org /api/ecosystem/my-service-offers), trimmed to what the form can use. */
export type FlamePackage = {
  id: string; name: string; description: string | null; scope: string; exclusions: string | null; rateBasis: string;
  unitLabel: string | null; normalRate: number | null; memberRate: number; minUnits: number; durationDays: number | null;
  milestones: string[]; acceptanceCriteria: string | null;
};
export type FlameOffer = { id: string; title: string | null; category: string | null; profession: string | null; serviceMode: string | null; freeTrial: string | null; packages: FlamePackage[] };

const num = (v: unknown, min: number, max: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null);

export function cleanFlameOffers(raw: unknown): FlameOffer[] {
  const offers = isObj(raw) && Array.isArray(raw.offers) ? raw.offers : [];
  return offers.filter(isObj).slice(0, 20).map((o) => ({
    id: str(o.id, 60) ?? "",
    title: str(o.title, 150),
    category: oneOf(SERVICE_CATEGORIES, o.category),
    profession: str(o.profession, 150),
    serviceMode: oneOf(["onsite", "remote", "both"] as const, o.serviceMode),
    freeTrial: oneOf(["free_consultation", "free_trial", "both", "none"] as const, o.freeTrial),
    packages: (Array.isArray(o.packages) ? o.packages : []).filter(isObj).slice(0, 15).map((p) => ({
      id: str(p.id, 60) ?? "",
      name: str(p.name, 150) ?? "",
      description: longText(p.description, 1000),
      scope: longText(p.scope, 2000) ?? "",
      exclusions: longText(p.exclusions, 1000),
      rateBasis: oneOf(["package", "hour", "day", "month", "unit"] as const, p.rateBasis) ?? "package",
      unitLabel: str(p.unitLabel, 60),
      normalRate: num(p.normalRate, 0, 100_000_000),
      memberRate: num(p.memberRate, 0, 100_000_000) ?? 0,
      minUnits: num(p.minUnits, 1, 100_000) ?? 1,
      durationDays: num(p.durationDays, 0, 730),
      milestones: (Array.isArray(p.milestones) ? p.milestones : []).map((m) => str(isObj(m) ? m.title : m, 200)).filter((m): m is string => !!m).slice(0, 8),
      acceptanceCriteria: longText(p.acceptanceCriteria, 1500),
    })).filter((p) => p.id && p.name && p.scope),
  })).filter((o) => o.id && o.packages.length);
}

/** A FLAME PH service package -> the NegosyoDepot form's draft. Fixed-price packages only fill the price range as is. */
export function draftFromFlame(o: FlameOffer, p: FlamePackage) {
  const perPackage = p.rateBasis === "package";
  const low = perPackage ? p.memberRate : p.memberRate * p.minUnits;
  const high = p.normalRate != null ? (perPackage ? p.normalRate : p.normalRate * p.minUnits) : null;
  const days = p.durationDays && p.durationDays > 0 ? Math.min(p.durationDays, 365) : null;
  return {
    title: p.name.slice(0, 120),
    serviceKind: (o.profession ?? "").slice(0, 80),
    category: o.category,
    summary: p.description ?? "",
    scope: p.scope.slice(0, 1500),
    deliverables: (p.milestones.length ? p.milestones : p.acceptanceCriteria ? [p.acceptanceCriteria] : []).map((x) => x.slice(0, 200)).join("\n"),
    exclusions: p.exclusions ?? "",
    priceMin: low ? String(Math.round(low)) : "",
    priceMax: high && high > low ? String(Math.round(high)) : "",
    timelineMin: "",
    timelineMax: days ? String(days) : "",
    mode: o.serviceMode === "onsite" ? "on_site" : o.serviceMode === "remote" ? "online" : "either",
    freeConsult: o.freeTrial === "free_consultation" || o.freeTrial === "both",
    flamePackage: p.id,
  };
}

/** The database's refusal, in words a member understands. */
export function friendlyDbError(message: string | null): string {
  const m = message ?? "";
  if (/Finish your service package first/.test(m)) return m.replace(/^.*?(Finish your service package first)/, "$1") + ".";
  if (/service_consults_one_open|duplicate key/.test(m)) return "You already asked this professional about this package. Continue in your consults.";
  if (/own listing/.test(m)) return "This is your own package.";
  if (/published service package/.test(m)) return "This package is not taking consults right now.";
  if (/cannot move from/.test(m)) return "This consult can't change that way any more.";
  if (/consult is closed/.test(m)) return "This consult is closed. Ask again from the package if you still need help.";
  if (/conversation is full/.test(m)) return "This conversation is full. Continue it directly with the other member.";
  if (/back to draft/.test(m)) return "This package is in review or published. Move it back to draft before you edit it.";
  if (m === "not_configured" || m === "unreachable") return "NegosyoDepot's database is not available right now. Please try again later.";
  return "Something went wrong. Please try again.";
}
