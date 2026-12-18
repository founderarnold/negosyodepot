export const acquisitionTypes = new Set([
  "operating_business_sale",
  "asset_sale",
  "share_sale",
  "pasalo_business_assumption",
]);
export const authorityTypes = new Set([
  "owner",
  "authorized_representative",
  "court_or_estate_representative",
  "other_documented_authority",
]);
export const locationLevels = new Set([
  "city_municipality",
  "province",
  "region",
  "multiple_regions",
  "national",
]);
export const reasonTypes = new Set([
  "retirement",
  "relocation",
  "health_or_family",
  "career_change",
  "partnership_change",
  "capital_constraint",
  "strategic_exit",
  "lease_or_site_change",
  "other_private_reason",
]);
export const askingTypes = new Set([
  "fixed_asking",
  "negotiable_asking",
  "range",
  "assumption_plus_cash",
  "request_for_offer",
]);
export const diligenceTypes = new Set([
  "not_started",
  "seller_records_organized",
  "selected_records_reviewed",
  "buyer_review_in_progress",
  "independent_review_completed",
]);
export const reportTypes = new Set([
  "suspected_fraud",
  "false_or_misleading_information",
  "authority_concern",
  "privacy_or_sensitive_data",
  "duplicate_or_unavailable",
  "prohibited_content",
  "other",
]);
export const clean = (value: unknown, max = 1200) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";
export const list = (value: unknown, max = 20) =>
  Array.isArray(value)
    ? [...new Set(value.map((x) => clean(x, 100)).filter(Boolean))].slice(
        0,
        max,
      )
    : [];
export const minor = (value: unknown) => {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
};
const sensitivePatterns = [
  /\b(?:password|passcode|pin|otp|account credentials?)\b/i,
  /\b(?:financial statements?|bank statements?|tax returns?|payroll records?|employee (?:names?|records?|personal data)|landlord documents?)\b/i,
  /\b(?:contact me|call me|text me|personal contact details?)\b/i,
  /\b\d{3}-\d{3}-\d{3}\b/,
  /\b(?:tin|sss|gsis|passport|driver.?s license|government id)\b/i,
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i,
  /\b(?:\+?63|0)9\d{9}\b/,
];
export const containsSensitive = (...values: unknown[]) =>
  sensitivePatterns.some((p) =>
    p.test(
      values
        .map((v) => (Array.isArray(v) ? v.join(" ") : String(v ?? "")))
        .join(" "),
    ),
  );
export function acquisitionDraft(body: Record<string, unknown>) {
  return {
    listing_type:
      typeof body.listingType === "string" &&
      acquisitionTypes.has(body.listingType)
        ? body.listingType
        : null,
    title: clean(body.title, 160),
    summary: clean(body.summary),
    industry: clean(body.industry, 120),
    seller_authority_category:
      typeof body.sellerAuthority === "string" &&
      authorityTypes.has(body.sellerAuthority)
        ? body.sellerAuthority
        : null,
    location_level:
      typeof body.locationLevel === "string" &&
      locationLevels.has(body.locationLevel)
        ? body.locationLevel
        : null,
    location_name: clean(body.locationName, 120),
    reason_category:
      typeof body.reasonCategory === "string" &&
      reasonTypes.has(body.reasonCategory)
        ? body.reasonCategory
        : null,
    assets_inclusions: list(body.assetsInclusions),
    exclusions_summary: clean(body.exclusionsSummary, 800) || null,
    obligations_summary: clean(body.obligationsSummary, 800) || null,
    asking_structure:
      typeof body.askingStructure === "string" &&
      askingTypes.has(body.askingStructure)
        ? body.askingStructure
        : null,
    asking_min_minor: minor(body.askingMinMinor),
    asking_max_minor: minor(body.askingMaxMinor),
    transition_support: clean(body.transitionSupport, 800) || null,
    due_diligence_status:
      typeof body.dueDiligenceStatus === "string" &&
      diligenceTypes.has(body.dueDiligenceStatus)
        ? body.dueDiligenceStatus
        : "not_started",
  };
}
export const completeAcquisition = (x: any) =>
  Boolean(
    x?.listing_type &&
    x?.title?.length >= 8 &&
    x?.summary?.length >= 20 &&
    x?.industry &&
    x?.seller_authority_category &&
    x?.location_level &&
    x?.location_name &&
    x?.reason_category &&
    x?.assets_inclusions?.length &&
    x?.asking_structure &&
    x?.due_diligence_status,
  );
