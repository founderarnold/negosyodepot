import { type NextRequest } from "next/server";
import { SESSION_COOKIE, hubCall, readSession } from "@/lib/sso";
import { cleanFlameOffers } from "@/lib/services";
import { json } from "@/lib/franchise-server";

/**
 * The signed-in member's own FLAME PH service offers that the national team selected, to pre-fill a service package.
 * FLAME PH's /api/ecosystem/my-service-offers answers only for this member (by this site's private code for them),
 * only while they are an accredited service provider, logs every call, and sends a fixed set of fields.
 * Only what the package form uses is passed on; nothing is stored, and nothing here turns into a trust label.
 * Until flameph.org has that route, this answers { available: false } and the form is filled in by hand.
 */
export async function GET(req: NextRequest) {
  const session = readSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return json({ error: "sign_in", offers: [] }, 401);
  const res = await hubCall<unknown>("/api/ecosystem/my-service-offers", "service-share", { sub: session.sub }, 6000);
  if (!res) return json({ available: false, offers: [] });
  return json({ available: true, offers: cleanFlameOffers(res) });
}

export const dynamic = "force-dynamic";
