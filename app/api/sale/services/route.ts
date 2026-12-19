import { type NextRequest } from "next/server";
import { dbCall } from "@/lib/listings-db";
import { context, isAnswer, json } from "@/lib/franchise-server";

const FIELDS = "id,title,summary,area_name,listing_service_package(service_kind,scope_summary,deliverables,price_centavos,price_is_starting,turnaround_days,journey_stage,delivery_mode)";

/**
 * Published fixed-scope service packages for the deal stage (records, valuation, contracts), shown inside the deal
 * room's records step. Only what members really listed; nothing when there are none.
 */
export async function GET(req: NextRequest) {
  const ctx = context(req, { member: false });
  if (isAnswer(ctx)) return ctx;
  const q = new URLSearchParams({ select: FIELDS, listing_type: "eq.service_package", status: "eq.published", order: "published_at.desc", limit: "50" });
  const r = await dbCall<{ listing_service_package?: { journey_stage?: string | null } | { journey_stage?: string | null }[] }[]>(ctx.cfg, `/listings?${q}`);
  if (!r.ok) return json({ configured: true, error: "unavailable", services: [] }, 503);
  const stageOf = (x: (typeof r.data & object)[number]) => (Array.isArray(x.listing_service_package) ? x.listing_service_package[0] : x.listing_service_package)?.journey_stage;
  const services = (r.data ?? []).filter((x) => ["deal", "qualify"].includes(String(stageOf(x)))).slice(0, 6);
  return json({ configured: true, services });
}

export const dynamic = "force-dynamic";
