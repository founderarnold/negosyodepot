import "server-only";
import type { Session } from "@/lib/sso";
import type { SourceProfile } from "@/lib/profile-sync/contract";

export type ProfileProviderResult =
  | { ok: true; mode: "synthetic-staging"; profile: SourceProfile }
  | { ok: false; code: string; status: number };

export function profileSyncAvailable() {
  const provider = process.env.PROFILE_SYNC_PROVIDER ?? "disabled";
  const enabled = process.env.PROFILE_SYNC_ENABLED === "true";
  const syntheticAllowed = provider === "synthetic" && (process.env.NODE_ENV !== "production" || process.env.PROFILE_SYNC_ALLOW_SYNTHETIC === "true");
  return { enabled: enabled && (syntheticAllowed || provider === "flameph"), provider, syntheticAllowed };
}

export async function retrieveAuthorizedFlameProfile(session: Session): Promise<ProfileProviderResult> {
  const config = profileSyncAvailable();
  if (!config.enabled) return { ok: false, code: "profile_sync_disabled", status: 503 };
  if (config.syntheticAllowed) {
    return {
      ok: true,
      mode: "synthetic-staging",
      profile: {
        version: "synthetic-2026-11-29.1",
        updatedAt: "2026-11-29T00:00:00.000Z",
        values: {
          display_name: session.name ?? "Synthetic FLAME PH Member",
          verified_email: session.email,
          membership_status: "Synthetic active member",
          membership_tier: "Synthetic MSME member",
          chapter: "Synthetic staging chapter",
          organization_identity: { id: `synthetic-org-${session.sub.slice(0, 12)}`, displayName: "Synthetic staging business" },
        },
      },
    };
  }
  // Prompt 3's stop gate remains active: flameph.org has no approved compatible
  // server-side profile endpoint yet. Do not improvise browser/database access.
  return { ok: false, code: "flame_profile_interface_not_approved", status: 503 };
}
