import { type NextRequest } from "next/server";
import { SESSION_COOKIE, hubCall, readSession } from "@/lib/sso";
import { json } from "@/lib/franchise-server";

type FlameBusiness = { id?: string; name?: string | null; sector?: string | null; description?: string | null; city?: string | null; province?: string | null; region?: string | null; profileUrl?: string };

/**
 * The signed-in member's own businesses on FLAME PH, to pre-fill a franchise listing. FLAME PH's
 * /api/ecosystem/my-businesses answers for this member only (by this site's private code for them), logs every
 * call, and sends a fixed set of public fields. Only what the listing form uses is passed on; nothing is stored.
 */
export async function GET(req: NextRequest) {
  const session = readSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return json({ error: "sign_in", businesses: [] }, 401);
  const res = await hubCall<{ businesses?: FlameBusiness[] }>("/api/ecosystem/my-businesses", "business-share", { sub: session.sub }, 6000);
  if (!res) return json({ available: false, businesses: [] });
  const t = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const businesses = (res.businesses ?? []).slice(0, 20).map((b) => ({
    id: t(b.id, 200), name: t(b.name, 80), sector: t(b.sector, 80), description: t(b.description, 600),
    city: t(b.city, 80), province: t(b.province, 80), region: t(b.region, 80),
    profileUrl: typeof b.profileUrl === "string" && b.profileUrl.startsWith("https://www.flameph.org/") ? b.profileUrl : null,
  })).filter((b) => b.id && b.name);
  return json({ available: true, businesses });
}

export const dynamic = "force-dynamic";
