import "server-only";
import { unstable_cache } from "next/cache";
import { BADGE_TAG, hubCall } from "@/lib/sso";

/** What FLAME PH says about a member, in the fields NegosyoDepot shows. Never decided here. */
export type TrustBadge = { level: string | null; verified: boolean; counted: number; memberSince: string | null; accredited: boolean; partnerRoles: string[] };

type Raw = { sub: string; shown: boolean; level?: string | null; verified?: boolean; counted?: number; memberSince?: string | null; accredited?: unknown; partnerRoles?: unknown };
const ROLES = ["supplier", "service_provider", "toll_manufacturer"];

/**
 * FLAME PH badges (consent 3) for up to 50 members at once, from flameph.org's /api/ecosystem/badges, which checks every
 * rule and sends only the allowed fields. "accredited" is shown only when FLAME PH sends it as true.
 * Kept at most 5 minutes, and dropped at once when flameph.org sends a notice (same tag as /api/me).
 */
export async function badgesFor(subs: string[]): Promise<Map<string, TrustBadge>> {
  const wanted = [...new Set(subs.filter((s) => typeof s === "string" && s.length > 0 && s.length <= 200))].sort().slice(0, 50);
  const out = new Map<string, TrustBadge>();
  if (!wanted.length) return out;
  const rows = await unstable_cache(async (): Promise<Raw[]> => {
    const res = await hubCall<{ badges?: Raw[] }>("/api/ecosystem/badges", "badges", { subs: wanted }, 4000);
    return Array.isArray(res?.badges) ? res.badges : [];
  }, ["flame-badges-many", wanted.join(",")], { revalidate: 300, tags: [BADGE_TAG] })().catch(() => [] as Raw[]);
  for (const b of rows) {
    if (!b || !wanted.includes(b.sub) || !b.shown) continue;
    out.set(b.sub, {
      level: typeof b.level === "string" ? b.level : null,
      verified: b.verified === true,
      counted: Number.isInteger(b.counted) ? Number(b.counted) : 0,
      memberSince: typeof b.memberSince === "string" && /^\d{4}-\d{2}$/.test(b.memberSince) ? b.memberSince : null,
      accredited: b.accredited === true,
      partnerRoles: Array.isArray(b.partnerRoles) ? b.partnerRoles.filter((r): r is string => typeof r === "string" && ROLES.includes(r)) : [],
    });
  }
  return out;
}
