import { fulfillmentAdmin } from "@/lib/fulfillment/admin";
import { fulfillmentJson } from "@/lib/fulfillment/responses";

export async function GET() {
  const { data } = await fulfillmentAdmin().from("hub_public_capability_profiles")
    .select("application_id,public_slug,display_name,public_location,coverage_summary,hours_summary,storage_types,equipment_summary,services,safety_summary,exclusions,current_availability,published_at,updated_at")
    .eq("published", true).in("current_availability", ["available", "limited", "temporarily_unavailable"]).order("display_name");
  return fulfillmentJson({ ok: true, profiles: data ?? [] });
}

export const dynamic = "force-dynamic";
