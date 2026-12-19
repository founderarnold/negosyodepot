import { type NextRequest } from "next/server";
import { dbCall } from "@/lib/listings-db";
import { context, isAnswer, json } from "@/lib/franchise-server";

// Teaser fields only. Sale listings never carry a business name (the database refuses one).
const FIELDS = "id,title,summary,category,area_name,published_at,listing_business_for_sale(industry,monthly_sales_band,years_operating,employees_band,reason_category,included_assets,asking_price_min_centavos,asking_price_max_centavos)";

/** Published businesses for sale (anonymous teasers), newest first, up to 100. The page filters them. */
export async function GET(req: NextRequest) {
  const ctx = context(req, { member: false });
  if (isAnswer(ctx)) return ctx;
  const q = new URLSearchParams({ select: FIELDS, listing_type: "eq.business_for_sale", status: "eq.published", order: "published_at.desc", limit: "100" });
  const r = await dbCall<unknown[]>(ctx.cfg, `/listings?${q}`, { subject: ctx.cfg.tokenSecret ? ctx.sub : undefined });
  if (!r.ok) return json({ configured: true, error: "unavailable", listings: [] }, 503);
  return json({ configured: true, listings: r.data ?? [] });
}

export const dynamic = "force-dynamic";
