import { type NextRequest } from "next/server";
import { dbCall } from "@/lib/listings-db";
import { context, isAnswer, json } from "@/lib/franchise-server";

const FIELDS = "id,title,summary,category,area_name,area_level,organization_name,published_at,listing_franchise(*)";

/** Published franchise listings with their disclosure cards, newest first (up to 100; the page filters them). */
export async function GET(req: NextRequest) {
  const ctx = context(req, { member: false });
  if (isAnswer(ctx)) return ctx;
  const q = new URLSearchParams({ select: FIELDS, listing_type: "eq.franchise", status: "eq.published", order: "published_at.desc", limit: "100" });
  const r = await dbCall<unknown[]>(ctx.cfg, `/listings?${q}`, { subject: ctx.cfg.tokenSecret ? ctx.sub : undefined });
  if (!r.ok) return json({ configured: true, error: "unavailable", listings: [] }, 503);
  return json({ configured: true, listings: r.data ?? [] });
}

export const dynamic = "force-dynamic";
