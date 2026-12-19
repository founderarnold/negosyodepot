import { type NextRequest } from "next/server";
import { dbCall } from "@/lib/listings-db";
import { NEEDS, SERVICE_CATEGORIES, isId } from "@/lib/services";
import { context, isAnswer, json } from "@/lib/franchise-server";
import { badgesFor } from "@/lib/supplier-server";

const FIELDS = "id,owner_subject,title,summary,category,area_name,area_level,organization_name,published_at,listing_service_package!inner(*)";

/**
 * Published service packages with the professional's FLAME PH trust badges, newest first.
 * ?need=<journey step> (the 2-3 packages shown inside a journey), ?category=, ?limit= (1 to 50), ?id=<listing> for one.
 * The member codes used to ask FLAME PH are never sent to the browser.
 */
export async function GET(req: NextRequest) {
  const ctx = context(req, { member: false });
  if (isAnswer(ctx)) return ctx;
  const p = req.nextUrl.searchParams;
  const id = p.get("id");
  const need = p.get("need");
  const category = p.get("category");
  const limit = Math.min(50, Math.max(1, Number.parseInt(p.get("limit") || "50", 10) || 50));
  const q = new URLSearchParams({ select: FIELDS, listing_type: "eq.service_package", status: "eq.published", order: "published_at.desc", limit: String(limit) });
  if (id) { if (!isId(id)) return json({ configured: true, listings: [] }, 404); q.set("id", `eq.${id}`); }
  if (need && (NEEDS as readonly string[]).includes(need)) q.set("listing_service_package.needs", `cs.{${need}}`);
  if (category && (SERVICE_CATEGORIES as readonly string[]).includes(category)) q.set("listing_service_package.service_category", `eq.${category}`);
  const r = await dbCall<({ owner_subject: string } & Record<string, unknown>)[]>(ctx.cfg, `/listings?${q}`, { subject: ctx.cfg.tokenSecret ? ctx.sub : undefined });
  if (!r.ok) return json({ configured: true, error: "unavailable", listings: [] }, 503);
  const rows = r.data ?? [];
  const badges = await badgesFor(rows.map((x) => x.owner_subject));
  const listings = rows.map(({ owner_subject, ...rest }) => ({ ...rest, badge: badges.get(owner_subject) ?? null, mine: !!ctx.sub && owner_subject === ctx.sub }));
  return json({ configured: true, listings });
}

export const dynamic = "force-dynamic";
