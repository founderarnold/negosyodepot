export const PROFILE_SYNC_CONSENT_VERSION = "negosyodepot-profile-sync-v1";
export const PROFILE_SYNC_PURPOSE = "Use selected FLAME PH profile fields to complete the member's NegosyoDepot profile.";

export const profileFields = [
  { name: "display_name", label: "Display name", reason: "Shows people who they are connecting with.", visibilities: ["private", "members", "public"] },
  { name: "verified_email", label: "Verified email", reason: "Supports account recovery and verified contact; it is never the permanent account key.", visibilities: ["private"] },
  { name: "membership_status", label: "Membership status", reason: "Shows whether the FLAME PH membership claim is current.", visibilities: ["private", "members", "public"] },
  { name: "membership_tier", label: "Membership tier", reason: "Helps apply relevant member services without exposing it unless selected.", visibilities: ["private", "members", "public"] },
  { name: "chapter", label: "FLAME PH chapter", reason: "Helps route local introductions and programs.", visibilities: ["private", "members", "public"] },
  { name: "organization_identity", label: "Organization identity", reason: "Links the correct organization using its stable ID, never an email match.", visibilities: ["private", "organization", "members", "public"] },
] as const;

export type ProfileFieldName = (typeof profileFields)[number]["name"];
export type ProfileVisibility = "private" | "organization" | "members" | "public";
export type SourceProfile = { version: string; updatedAt: string; values: Partial<Record<ProfileFieldName, unknown>> };

export function fieldDefinition(name: string) {
  return profileFields.find((field) => field.name === name);
}

export function validSelection(value: unknown): value is { name: ProfileFieldName; visibility: ProfileVisibility; expectedSyncedAt?: string | null } {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  const field = typeof item.name === "string" ? fieldDefinition(item.name) : undefined;
  return Boolean(field && typeof item.visibility === "string" && (field.visibilities as readonly string[]).includes(item.visibility));
}

export function safeValue(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === "string") return value.slice(0, 300);
  if (typeof value === "boolean" || typeof value === "number") return String(value);
  if (typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    const label = record.displayName ?? record.name ?? record.id;
    return typeof label === "string" ? label.slice(0, 300) : null;
  }
  return null;
}
