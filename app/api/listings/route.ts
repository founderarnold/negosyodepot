import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, readSession } from "@/lib/sso";
import { dbConfig, dbRest } from "@/lib/listings-db";

const TYPES = ["franchise", "business_package", "business_for_sale", "pasalo", "supplier_capability", "service_package", "buying_requirement"];
const FIELDS = "id,listing_type,title,summary,category,psgc_code,area_name,area_level,visibility,organization_name,published_at";

/**
 * Published listings from NegosyoDepot's own database, newest first, 20 at a time.
 * Visitors get public listings; signed-in members also get members-only ones (the database decides, not this code).
 * Answers { configured: false } until the Supabase settings are added in Vercel.
 */
export async function GET(req: NextRequest) {
  const cfg = dbConfig();
  if (!cfg) return NextResponse.json({ configured: false, listings: [] }, { headers: { "Cache-Control": "no-store" } });
  const type = req.nextUrl.searchParams.get("type");
  const page = Math.min(Math.max(Number.parseInt(req.nextUrl.searchParams.get("page") ?? "0", 10) || 0, 0), 50);
  const q = new URLSearchParams({ select: FIELDS, status: "eq.published", order: "published_at.desc", limit: "20", offset: String(page * 20) });
  if (type && TYPES.includes(type)) q.set("listing_type", `eq.${type}`);
  const session = readSession(req.cookies.get(SESSION_COOKIE)?.value);
  const rows = await dbRest<unknown[]>(cfg, `/listings?${q}`, { subject: session?.sub });
  if (!rows) return NextResponse.json({ configured: true, error: "unavailable", listings: [] }, { status: 503, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ configured: true, listings: rows, page }, { headers: { "Cache-Control": "no-store" } });
}

export const dynamic = "force-dynamic";
