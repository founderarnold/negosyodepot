import { fulfillmentAdmin } from "@/lib/fulfillment/admin";
import { fulfillmentJson } from "@/lib/fulfillment/responses";
export async function GET(){const{data}=await fulfillmentAdmin().from("logistics_public_profiles").select("application_id,public_slug,display_name,organization_type,service_modes,vehicle_vessel_classes,coverage_summary,operating_schedule_summary,lead_time_bands,tracking_capability,proof_of_delivery,temperature_control,prohibited_goods,rate_disclosure,current_availability,published_at,updated_at").eq("published",true).in("current_availability",["available","limited","temporarily_unavailable"]).order("display_name");return fulfillmentJson({ok:true,profiles:data??[]})}
export const dynamic="force-dynamic";
