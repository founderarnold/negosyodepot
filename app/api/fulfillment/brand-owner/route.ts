import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { fulfillmentAdmin } from "@/lib/fulfillment/admin";
import { fulfillmentConfig } from "@/lib/fulfillment/config";
import { fulfillmentActor, requestTooLarge, sameOriginWrite } from "@/lib/fulfillment/request";
import { fulfillmentError, fulfillmentJson } from "@/lib/fulfillment/responses";
import { enforceMutationRateLimit } from "@/lib/fulfillment/rate-limit";
import { completeBrandDraft, keyPattern, productCategories, services, skuBands, text, textList, uuidPattern, volumeBands } from "@/lib/fulfillment/brand-owner";

const editable = new Set(["draft", "more_information_required"]);
const approved = new Set(["approved_for_pilot", "accredited"]);

async function ownedApplication(userId: string, applicationId: unknown) {
  if (typeof applicationId !== "string" || !uuidPattern.test(applicationId)) return null;
  const { data } = await fulfillmentAdmin().from("fulfillment_applications").select("*").eq("id", applicationId).eq("created_by", userId).eq("role", "brand_owner").maybeSingle();
  return data;
}

async function organizationsFor(userId: string) {
  const admin = fulfillmentAdmin();
  const [{ data: owned }, { data: memberships }] = await Promise.all([
    admin.from("organizations").select("id,display_name,status").eq("created_by", userId).eq("status", "active"),
    admin.from("organization_memberships").select("organization_id,role").eq("user_id", userId).eq("status", "active"),
  ]);
  const memberIds = (memberships ?? []).map(row => row.organization_id);
  const { data: memberOrgs } = memberIds.length ? await admin.from("organizations").select("id,display_name,status").in("id", memberIds).eq("status", "active") : { data: [] };
  return [...new Map([...(owned ?? []), ...(memberOrgs ?? [])].map(org => [org.id, org])).values()];
}

export async function GET(req: NextRequest) {
  if (!fulfillmentConfig().enabled) return fulfillmentError("fulfillment_disabled", 503);
  const actor = await fulfillmentActor(req);
  if (!actor) return fulfillmentError("identity_link_required", 401);
  const admin = fulfillmentAdmin();
  const [{ data: applications, error }, organizations, { data: profile }] = await Promise.all([
    admin.from("fulfillment_applications").select("id,reference_number,organization_id,status,public_summary,submitted_at,decided_at,created_at,updated_at").eq("created_by", actor.userId).eq("role", "brand_owner").order("updated_at", { ascending: false }),
    organizationsFor(actor.userId),
    admin.from("profile_field_projections").select("field_name,field_value,source_version,synced_at").eq("user_id", actor.userId),
  ]);
  if (error) return fulfillmentError("brand_owner_unavailable", 503);
  const application = applications?.[0] ?? null;
  let capability = null, areas: unknown[] = [], evidence: unknown[] = [], draft = null;
  if (application) {
    const results = await Promise.all([
      admin.from("brand_capabilities").select("*").eq("application_id", application.id).maybeSingle(),
      admin.from("application_service_areas").select("id,coverage_level,psgc_code,area_name,source_name,source_version,requested,approved").eq("application_id", application.id).order("created_at"),
      admin.from("application_evidence").select("id,evidence_type,original_filename,content_type,byte_size,review_status,created_at").eq("application_id", application.id).order("created_at", { ascending: false }),
      admin.from("brand_owner_application_drafts").select("current_step,draft_version,updated_at").eq("application_id", application.id).maybeSingle(),
    ]);
    capability = results[0].data; areas = results[1].data ?? []; evidence = results[2].data ?? []; draft = results[3].data;
  }
  const organizationId = application?.organization_id ?? organizations[0]?.id ?? null;
  const [{ data: catalog }, { data: hubLocations }] = await Promise.all([
    organizationId ? admin.from("marketplace_catalog_projections").select("id,source_listing_id,title,image_urls,publication_state,commercial_price_minor,currency,catalog_version,price_version,source_updated_at,fresh_until,marketplace_sku_links(id,source_sku_id,merchant_sku,option_summary,publication_state,commercial_price_minor,currency,catalog_version,price_version,inventory_version,source_updated_at)").eq("organization_id", organizationId).eq("publication_state", "published") : Promise.resolve({ data: [] }),
    admin.from("custody_locations").select("id,organization_id,hub_application_id,public_name,psgc_code,status").eq("location_type", "hub").eq("status", "active").not("hub_application_id", "is", null),
  ]);
  const hubAppIds = (hubLocations ?? []).map(row => row.hub_application_id).filter(Boolean);
  const { data: approvedApps } = hubAppIds.length ? await admin.from("fulfillment_applications").select("id,status").in("id", hubAppIds).in("status", ["approved_for_pilot", "accredited"]) : { data: [] };
  const approvedIds = new Set((approvedApps ?? []).map(row => row.id));
  const hubs = (hubLocations ?? []).filter(row => approvedIds.has(row.hub_application_id));

  const { data: transactions } = await admin.from("fulfillment_transactions").select("id,reference_number,organization_id,status,source_version,requested_at,accepted_at,completed_at,created_at,updated_at").eq("created_by", actor.userId).order("created_at", { ascending: false });
  const transactionIds = (transactions ?? []).map(row => row.id);
  const dashboard: Record<string, unknown[]> = {};
  const tables = [
    ["proposals", "hub_display_requests", "transaction_id,projection_id,sku_link_id,hub_location_id,status,quantity,source_catalog_version,source_price_version,source_inventory_version,price_snapshot_minor,currency,packaging_storage_requirements,proposed_fee_summary,response_note,created_at,responded_at"],
    ["reservations", "inventory_reservations", "id,transaction_id,sku_link_id,quantity,status,expected_inventory_version,accepted_inventory_version,price_snapshot_minor,currency,price_version,expires_at,created_at"],
    ["shipments", "shipments", "id,transaction_id,status,external_tracking_reference,planned_dispatch_at,dispatched_at,delivered_at,created_at"],
    ["receipts", "inventory_ledger", "id,transaction_id,sku_link_id,custody_location_id,event_type,quantity_delta,condition,safe_metadata,occurred_at"],
    ["fees", "transaction_fee_line_items", "id,transaction_id,fee_code,description_snapshot,quantity,unit_amount_minor,total_amount_minor,currency,status,created_at"],
    ["payments", "payment_declarations", "id,transaction_id,declaration_type,amount_minor,currency,status,declared_at"],
    ["documents", "fulfillment_documents", "id,transaction_id,document_type,title,visibility,current_version,created_at"],
    ["messages", "transaction_messages", "id,transaction_id,sender_user_id,message_type,body,visibility,created_at"],
  ] as const;
  const dynamicAdmin = admin as any;
  if (transactionIds.length) for (const [key, table, selection] of tables) dashboard[key] = (await dynamicAdmin.from(table).select(selection).in("transaction_id", transactionIds).order("created_at", { ascending: false })).data ?? [];
  else for (const [key] of tables) dashboard[key] = [];
  const hubIds = hubs.map(hub => hub.id);
  dashboard.thresholds = hubIds.length ? (await admin.from("stock_thresholds").select("id,sku_link_id,custody_location_id,threshold_type,quantity,status,updated_at").in("custody_location_id", hubIds)).data ?? [] : [];
  const declarationIds = (dashboard.payments as Array<{ id: string }> ?? []).map(row => row.id);
  dashboard.paymentConfirmations = declarationIds.length ? (await admin.from("payment_confirmations").select("id,declaration_id,confirmation_status,safe_reference,confirmed_at").in("declaration_id", declarationIds).order("confirmed_at", { ascending: false })).data ?? [] : [];
  const shipmentIds = (dashboard.shipments as Array<{ id: string }> ?? []).map(row => row.id);
  dashboard.handoffs = shipmentIds.length ? (await admin.from("shipment_handoffs").select("id,shipment_id,handoff_type,quantity,condition,proof_reference,handed_off_at,acknowledged_at").in("shipment_id", shipmentIds).order("created_at", { ascending: false })).data ?? [] : [];

  return fulfillmentJson({ ok: true, profile: profile ?? [], organizations, applications: applications ?? [], application, capability, areas, evidence, draft, catalog: catalog ?? [], hubs, transactions: transactions ?? [], dashboard, marketplaceManageUrl: "https://www.marketplaceph.com/", applicationComplete: completeBrandDraft(capability, areas) });
}

export async function POST(req: NextRequest) {
  if (!sameOriginWrite(req)) return fulfillmentError("invalid_origin", 403);
  if (requestTooLarge(req, 96 * 1024)) return fulfillmentError("request_too_large", 413);
  if (!fulfillmentConfig().enabled) return fulfillmentError("fulfillment_disabled", 503);
  const actor = await fulfillmentActor(req);
  if (!actor) return fulfillmentError("identity_link_required", 401);
  const limited = await enforceMutationRateLimit(req, "brand_owner_mutation", actor.subject, 30, 60);
  if (limited) return limited;
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return fulfillmentError("invalid_json", 400); }
  const admin = fulfillmentAdmin();

  if (body.action === "createOrganization") {
    const displayName = text(body.displayName, 160);
    if (displayName.length < 2) return fulfillmentError("invalid_organization_name", 400);
    const created = await admin.from("organizations").insert({ created_by: actor.userId, display_name: displayName, organization_type: "brand", status: "active" }).select("id,display_name,status").single();
    if (created.error) return fulfillmentError("organization_create_failed", 409);
    await admin.from("organization_memberships").insert({ organization_id: created.data.id, user_id: actor.userId, role: "owner", status: "active", granted_by: actor.userId });
    await admin.from("audit_events").insert({ actor_user_id: actor.userId, actor_type: "member", action: "brand_organization.created", entity_type: "organization", entity_id: created.data.id, correlation_id: randomUUID(), source_system: "negosyodepot", changed_fields: ["display_name", "organization_type"], safe_metadata: {} });
    return fulfillmentJson({ ok: true, confirmed: true, organization: created.data }, 201);
  }

  if (body.action === "create") {
    const organizationId = typeof body.organizationId === "string" ? body.organizationId : "";
    if (!uuidPattern.test(organizationId) || !(await organizationsFor(actor.userId)).some(org => org.id === organizationId)) return fulfillmentError("organization_access_denied", 403);
    const idempotencyKey = typeof body.idempotencyKey === "string" ? body.idempotencyKey : "";
    if (!keyPattern.test(idempotencyKey)) return fulfillmentError("invalid_idempotency_key", 400);
    const correlationId = randomUUID();
    const created = await admin.rpc("create_fulfillment_application", { actor_user_id: actor.userId, application_role: "brand_owner", request_idempotency_key: idempotencyKey, request_correlation_id: correlationId, target_organization_id: organizationId });
    if (created.error || !created.data) return fulfillmentError("application_create_failed", 409);
    const application = Array.isArray(created.data) ? created.data[0] : created.data;
    await admin.from("brand_owner_application_drafts").upsert({ application_id: application.id, current_step: 1, draft_version: 1, last_saved_by: actor.userId });
    return fulfillmentJson({ ok: true, confirmed: true, application: { id: application.id, referenceNumber: application.reference_number, status: application.status } }, 201);
  }

  if (body.action === "saveDraft") {
    const application = await ownedApplication(actor.userId, body.applicationId);
    if (!application || !editable.has(application.status)) return fulfillmentError("application_not_editable", 409);
    const product_categories = textList(body.productCategories, productCategories);
    const required_services = textList(body.requiredServices, services);
    const sku_count_band = typeof body.skuCountBand === "string" && skuBands.has(body.skuCountBand) ? body.skuCountBand : null;
    const monthly_order_volume_band = typeof body.currentOrderVolumeBand === "string" && volumeBands.has(body.currentOrderVolumeBand) ? body.currentOrderVolumeBand : null;
    const target_order_volume_band = typeof body.targetOrderVolumeBand === "string" && volumeBands.has(body.targetOrderVolumeBand) ? body.targetOrderVolumeBand : null;
    const areas = Array.isArray(body.targetAreas) ? body.targetAreas.slice(0, 20).filter(item => item && typeof item === "object" && typeof (item as Record<string, unknown>).name === "string") : [];
    const capability = { application_id: application.id, product_categories, sku_count_band, monthly_order_volume_band, target_order_volume_band, current_service_areas: textList(body.currentServiceAreas, undefined, 20), target_service_areas: areas.map(item => text((item as Record<string, unknown>).name, 120)), handling_constraints: text(body.handlingConstraints), shelf_life_considerations: text(body.shelfLifeConsiderations), regulated_product_considerations: text(body.regulatedProductConsiderations), replenishment_needs: text(body.replenishmentNeeds), wholesale_preferences: text(body.wholesalePreferences), required_services, readiness_evidence_summary: text(body.readinessEvidenceSummary) };
    const saved = await admin.from("brand_capabilities").upsert(capability);
    if (saved.error) return fulfillmentError("draft_save_failed", 500);
    await admin.from("application_service_areas").delete().eq("application_id", application.id).eq("approved", false);
    if (areas.length) {
      const areaRows = areas.map(item => { const row = item as Record<string, unknown>; const level = row.level === "city_municipality" ? "city_municipality" : "province"; return { application_id: application.id, coverage_level: level, psgc_code: text(row.psgcCode, 20) || null, area_name: text(row.name, 120), source_name: "user_selected_psgc", source_version: "psgc-selection-v1", requested: true, approved: false }; });
      const areaResult = await admin.from("application_service_areas").insert(areaRows);
      if (areaResult.error) return fulfillmentError("area_save_failed", 500);
    }
    const step = typeof body.currentStep === "number" ? Math.min(5, Math.max(1, Math.trunc(body.currentStep))) : 1;
    await admin.from("brand_owner_application_drafts").upsert({ application_id: application.id, current_step: step, draft_version: Number(body.draftVersion ?? 0) + 1, last_saved_by: actor.userId });
    await admin.from("audit_events").insert({ actor_user_id: actor.userId, actor_type: "member", action: "brand_application.draft_saved", entity_type: "fulfillment_application", entity_id: application.id, correlation_id: randomUUID(), source_system: "negosyodepot", changed_fields: ["brand_capabilities", "service_areas"], safe_metadata: { step, areaCount: areas.length, categoryCount: product_categories.length, serviceCount: required_services.length } });
    return fulfillmentJson({ ok: true, confirmed: true, savedAt: new Date().toISOString(), nextDraftVersion: Number(body.draftVersion ?? 0) + 1 });
  }

  if (body.action === "submit") {
    const application = await ownedApplication(actor.userId, body.applicationId);
    if (!application || !editable.has(application.status)) return fulfillmentError("application_not_editable", 409);
    const [{ data: capability }, { data: areas }] = await Promise.all([admin.from("brand_capabilities").select("*").eq("application_id", application.id).maybeSingle(), admin.from("application_service_areas").select("id").eq("application_id", application.id).eq("requested", true)]);
    if (!completeBrandDraft(capability, areas ?? [])) return fulfillmentError("application_incomplete", 422);
    if (body.confirmAccurate !== true) return fulfillmentError("submission_confirmation_required", 428);
    const now = new Date().toISOString();
    const updated = await admin.from("fulfillment_applications").update({ status: "submitted", submitted_at: now }).eq("id", application.id).eq("status", application.status).select("reference_number,status").single();
    if (updated.error) return fulfillmentError("submission_failed", 409);
    await admin.from("fulfillment_application_status_history").insert({ application_id: application.id, from_status: application.status, to_status: "submitted", actor_user_id: actor.userId, correlation_id: randomUUID() });
    return fulfillmentJson({ ok: true, confirmed: true, referenceNumber: updated.data.reference_number, status: updated.data.status, submittedAt: now });
  }

  if (body.action === "createProposal") {
    const application = await ownedApplication(actor.userId, body.applicationId);
    if (!application || !approved.has(application.status) || !application.organization_id) return fulfillmentError("approved_brand_application_required", 409);
    const skuId = typeof body.skuLinkId === "string" ? body.skuLinkId : "", hubId = typeof body.hubLocationId === "string" ? body.hubLocationId : "", key = typeof body.idempotencyKey === "string" ? body.idempotencyKey : "";
    if (!uuidPattern.test(skuId) || !uuidPattern.test(hubId) || !keyPattern.test(key)) return fulfillmentError("invalid_proposal", 400);
    const quantity = Number(body.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000000) return fulfillmentError("invalid_quantity", 400);
    const { data: sku } = await admin.from("marketplace_sku_links").select("*,marketplace_catalog_projections!inner(id,organization_id,catalog_version,image_urls,title)").eq("id", skuId).eq("marketplace_catalog_projections.organization_id", application.organization_id).maybeSingle();
    const { data: hub } = await admin.from("custody_locations").select("id,organization_id,hub_application_id,public_name").eq("id", hubId).eq("location_type", "hub").eq("status", "active").maybeSingle();
    if (!sku || !hub?.hub_application_id) return fulfillmentError("catalog_or_hub_unavailable", 409);
    const { data: hubApp } = await admin.from("fulfillment_applications").select("status").eq("id", hub.hub_application_id).maybeSingle();
    if (!hubApp || !approved.has(hubApp.status)) return fulfillmentError("hub_not_approved", 409);
    const existing = await admin.from("hub_display_requests").select("id,transaction_id,status").eq("idempotency_key", key).maybeSingle();
    if (existing.data) return fulfillmentJson({ ok: true, confirmed: true, duplicate: true, proposal: existing.data });
    const transaction = await admin.from("fulfillment_transactions").insert({ created_by: actor.userId, organization_id: application.organization_id, status: "requested", source_version: 1, idempotency_key: key, requested_at: new Date().toISOString() }).select("id,reference_number,status").single();
    if (transaction.error) return fulfillmentError("proposal_transaction_failed", 409);
    const { data: hubOrg } = await admin.from("organizations").select("created_by").eq("id", hub.organization_id).single();
    if (!hubOrg) {
      await admin.from("fulfillment_transactions").delete().eq("id", transaction.data.id);
      return fulfillmentError("hub_contact_unavailable", 409);
    }
    await admin.from("fulfillment_transaction_parties").insert([
      { transaction_id: transaction.data.id, organization_id: application.organization_id, user_id: actor.userId, party_role: "brand_owner", status: "active" },
      { transaction_id: transaction.data.id, organization_id: hub.organization_id, user_id: hubOrg.created_by, party_role: "hub", status: "invited" },
    ]);
    const projection = (sku as Record<string, any>).marketplace_catalog_projections;
    const proposal = await admin.from("hub_display_requests").insert({ transaction_id: transaction.data.id, projection_id: projection.id, sku_link_id: sku.id, brand_organization_id: application.organization_id, hub_location_id: hub.id, created_by: actor.userId, status: "requested", quantity, source_catalog_version: sku.catalog_version, source_price_version: sku.price_version, source_inventory_version: sku.inventory_version, price_snapshot_minor: sku.commercial_price_minor, currency: sku.currency, packaging_storage_requirements: text(body.packagingStorageRequirements), proposed_fee_summary: body.proposedFeeSummary && typeof body.proposedFeeSummary === "object" ? body.proposedFeeSummary : {}, public_note: text(body.note, 500), idempotency_key: key }).select("id,status,transaction_id").single();
    if (proposal.error) {
      await admin.from("fulfillment_transaction_parties").delete().eq("transaction_id", transaction.data.id);
      await admin.from("fulfillment_transactions").delete().eq("id", transaction.data.id);
      return fulfillmentError("proposal_create_failed", 409);
    }
    await admin.from("fulfillment_transaction_status_history").insert({ transaction_id: transaction.data.id, from_status: null, to_status: "requested", actor_user_id: actor.userId, correlation_id: randomUUID() });
    return fulfillmentJson({ ok: true, confirmed: true, transaction: transaction.data, proposal: proposal.data }, 201);
  }

  if (body.action === "respondProposal") {
    const proposalId = typeof body.proposalId === "string" ? body.proposalId : "";
    const decision = typeof body.decision === "string" ? body.decision : "";
    if (!uuidPattern.test(proposalId) || !["accepted", "rejected", "countered", "clarification_requested"].includes(decision)) return fulfillmentError("invalid_hub_response", 400);
    const { data: proposal } = await admin.from("hub_display_requests").select("*,custody_locations!hub_location_id(organization_id)").eq("id", proposalId).in("status", ["requested", "under_review", "countered", "clarification_requested"]).maybeSingle();
    if (!proposal) return fulfillmentError("proposal_not_respondable", 409);
    const hubOrganizationId = (proposal as Record<string, any>).custody_locations?.organization_id;
    const allowedOrgs = await organizationsFor(actor.userId);
    if (!allowedOrgs.some(org => org.id === hubOrganizationId)) return fulfillmentError("hub_response_forbidden", 403);
    await admin.from("hub_display_requests").update({ status: decision, response_note: text(body.responseNote, 1000), proposed_fee_summary: body.proposedFeeSummary && typeof body.proposedFeeSummary === "object" ? body.proposedFeeSummary : proposal.proposed_fee_summary, responded_by: actor.userId, responded_at: new Date().toISOString() }).eq("id", proposal.id);
    if (decision === "accepted") {
      await admin.from("inventory_reservations").insert({ transaction_id: proposal.transaction_id, sku_link_id: proposal.sku_link_id, requested_by: proposal.created_by, quantity: proposal.quantity, status: "pending_source_acceptance", expected_inventory_version: proposal.source_inventory_version, price_snapshot_minor: proposal.price_snapshot_minor, currency: proposal.currency, price_version: proposal.source_price_version, expires_at: new Date(Date.now() + 48 * 3600_000).toISOString(), idempotency_key: `hub-accepted:${proposal.id}` });
    }
    return fulfillmentJson({ ok: true, confirmed: true, status: decision, reservationCreated: decision === "accepted" });
  }

  if (body.action === "message") {
    const transactionId = typeof body.transactionId === "string" ? body.transactionId : "";
    const message = text(body.message, 4000);
    if (!uuidPattern.test(transactionId) || !message) return fulfillmentError("invalid_message", 400);
    const { data: transaction } = await admin.from("fulfillment_transactions").select("id").eq("id", transactionId).or(`created_by.eq.${actor.userId}`).maybeSingle();
    if (!transaction) return fulfillmentError("message_forbidden", 403);
    const sent = await admin.from("transaction_messages").insert({ transaction_id: transactionId, sender_user_id: actor.userId, message_type: "message", body: message, visibility: "parties" }).select("id,created_at").single();
    if (sent.error) return fulfillmentError("message_failed", 409);
    return fulfillmentJson({ ok: true, confirmed: true, message: sent.data }, 201);
  }
  return fulfillmentError("unsupported_action", 400);
}

export const dynamic = "force-dynamic";
