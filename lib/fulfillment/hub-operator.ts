import { text, textList } from "@/lib/fulfillment/brand-owner";

export const facilityControls = new Set(["owned", "leased", "authorized_use", "other"]);
export const coverageLevels = new Set(["city_municipality", "province", "region", "multiple_regions", "national"]);
export const storageTypes = new Set(["ambient", "dry", "chilled", "frozen", "secure", "fragile", "oversized", "returns"]);
export const hubServices = new Set(["receiving", "quality_checks", "storage", "inventory_records", "pick_pack", "labeling", "dispatch", "returns"]);
export const intendedUses = new Set(["display_shelf", "showroom", "fulfillment_stock"]);

export function hubDraft(input: Record<string, unknown>) {
  return {
    facility_control: typeof input.facilityControl === "string" && facilityControls.has(input.facilityControl) ? input.facilityControl : null,
    public_location: text(input.publicLocation, 240),
    private_location: text(input.privateLocation, 500),
    operating_hours: input.operatingHours && typeof input.operatingHours === "object" && !Array.isArray(input.operatingHours) ? input.operatingHours : {},
    capacity_bands: input.capacityBands && typeof input.capacityBands === "object" && !Array.isArray(input.capacityBands) ? input.capacityBands : {},
    storage_types: textList(input.storageTypes, storageTypes),
    equipment: textList(input.equipment, undefined, 30),
    staffing_summary: text(input.staffingSummary),
    capabilities: textList(input.capabilities, hubServices),
    inventory_controls: text(input.inventoryControls),
    security_safety_practices: text(input.securitySafetyPractices),
    exclusions: text(input.exclusions),
    service_commitments: text(input.serviceCommitments),
    receiving_process: text(input.receivingProcess),
    quality_checks: text(input.qualityChecks),
    pick_pack_process: text(input.pickPackProcess),
    dispatch_process: text(input.dispatchProcess),
    returns_process: text(input.returnsProcess),
    escalation_contact: text(input.escalationContact, 500),
  };
}

export function completeHubDraft(facility: Record<string, unknown> | null, areas: unknown[], evidence: unknown[]) {
  return Boolean(facility?.facility_control && facility.public_location && facility.private_location
    && Object.keys((facility.operating_hours as object) ?? {}).length
    && Object.keys((facility.capacity_bands as object) ?? {}).length
    && Array.isArray(facility.storage_types) && facility.storage_types.length
    && Array.isArray(facility.capabilities) && facility.capabilities.length
    && facility.staffing_summary && facility.receiving_process && facility.quality_checks
    && facility.pick_pack_process && facility.dispatch_process && facility.inventory_controls
    && facility.returns_process && facility.security_safety_practices && facility.exclusions
    && facility.escalation_contact && areas.length && evidence.length);
}
