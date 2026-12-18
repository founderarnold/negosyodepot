import { text } from "./brand-owner";

export const b2bProfileTypes = new Set([
  "supplier_wholesaler",
  "distributor_dealer",
  "toll_oem_manufacturer",
  "packaging_provider",
  "equipment_provider",
  "warehouse_fulfillment_provider",
  "logistics_provider",
  "business_service_provider",
  "professional_expert",
]);
export const b2bEngagementTypes = new Set([
  "wholesale",
  "distribution",
  "contract_manufacturing",
  "project",
  "retainer",
  "consultation",
  "rental",
  "service_contract",
]);
const list = (value: unknown, max = 12) =>
  Array.isArray(value)
    ? [...new Set(value.map((x) => text(x, 80)).filter(Boolean))].slice(0, max)
    : [];
export function b2bDraft(body: Record<string, unknown>) {
  const profileType =
    typeof body.profileType === "string" &&
    b2bProfileTypes.has(body.profileType)
      ? body.profileType
      : "";
  return {
    profile_type: profileType || null,
    capability_summary: text(body.capabilitySummary, 1200),
    capability_types: list(body.capabilityTypes),
    industries_served: list(body.industriesServed),
    engagement_types: list(body.engagementTypes).filter((x) =>
      b2bEngagementTypes.has(x),
    ),
    service_area_summary: text(body.serviceAreaSummary, 500),
    moq_capacity_bands: text(body.moqCapacityBand, 300),
    lead_time_bands: text(body.leadTimeBand, 300),
    certifications_summary: text(body.certificationsSummary, 800),
    confidential_commercial_terms: text(body.confidentialCommercialTerms, 1200),
  };
}
export function completeB2bDraft(c: any, evidence: any[]) {
  return Boolean(
    c?.profile_type &&
    c?.capability_summary?.trim() &&
    c?.capability_types?.length &&
    c?.industries_served?.length &&
    c?.engagement_types?.length &&
    c?.service_area_summary?.trim() &&
    c?.lead_time_bands?.trim() &&
    evidence.length,
  );
}
