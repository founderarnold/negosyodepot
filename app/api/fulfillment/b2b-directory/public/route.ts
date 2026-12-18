import { fulfillmentAdmin } from "@/lib/fulfillment/admin";
import { fulfillmentJson } from "@/lib/fulfillment/responses";
export async function GET(){
  const admin=fulfillmentAdmin();
  const{data:profiles}=await admin.from("b2b_public_capability_profiles").select("application_id,public_slug,display_name,profile_type,capability_summary,capability_types,industries_served,engagement_types,service_area_summary,moq_capacity_band,lead_time_band,credential_disclosure,published_at,updated_at").eq("published",true).order("display_name");
  const ids=(profiles??[]).map(x=>x.application_id);
  const{data:links}=ids.length?await admin.from("b2b_marketplace_links").select("application_id,link_type,external_id,external_url,source_system,source_version,publication_state,last_synced_at").in("application_id",ids).not("verified_at","is",null).eq("publication_state","published"):{data:[]};
  return fulfillmentJson({ok:true,sourceAttribution:"NegosyoDepot reviewed capability directory",catalogBoundary:"MarketplacePH identifiers only; product data is available only through the approved fulfillment projection.",profiles:(profiles??[]).map(p=>({...p,marketplaceLinks:(links??[]).filter(l=>l.application_id===p.application_id)}))});
}
export const dynamic="force-dynamic";
