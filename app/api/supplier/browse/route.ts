import { type NextRequest } from "next/server";
import { dbCall } from "@/lib/listings-db";
import { context, isAnswer, json } from "@/lib/franchise-server";
import { badgesFor } from "@/lib/supplier-server";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FIELDS = "id,owner_subject,title,summary,category,area_name,area_level,organization_name,published_at,listing_supplier_capability(*)";

/**
 * Published supplier profiles with their FLAME PH trust badges, newest first (up to 50; the page filters them).
 * ?id=<listing> answers one profile. The member codes used to ask FLAME PH are never sent to the browser.
 */
export async function GET(req: NextRequest) {
  const ctx = context(req, { member: false });
  if (isAnswer(ctx)) return ctx;
  const id = req.nextUrl.searchParams.get("id");
  const q = new URLSearchParams({ select: FIELDS, listing_type: "eq.supplier_capability", status: "eq.published", order: "published_at.desc", limit: "50" });
  if (id) { if (!ID.test(id)) return json({ configured: true, listings: [] }, 404); q.set("id", `eq.${id}`); }
  const r = await dbCall<({ owner_subject: string } & Record<string, unknown>)[]>(ctx.cfg, `/listings?${q}`, { subject: ctx.cfg.tokenSecret ? ctx.sub : undefined });
  if (!r.ok) return json({ configured: true, error: "unavailable", listings: [] }, 503);
  const rows = r.data ?? [];
  const badges = await badgesFor(rows.map((x) => x.owner_subject));
  const listings = rows.map(({ owner_subject, ...rest }) => ({ ...rest, badge: badges.get(owner_subject) ?? null, mine: !!ctx.sub && owner_subject === ctx.sub }));
  return json({ configured: true, listings });
}

export const dynamic = "force-dynamic";
