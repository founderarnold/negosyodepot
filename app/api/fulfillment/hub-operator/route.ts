import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { fulfillmentAdmin } from "@/lib/fulfillment/admin";
import { fulfillmentConfig } from "@/lib/fulfillment/config";
import { fulfillmentActor, requestTooLarge, sameOriginWrite } from "@/lib/fulfillment/request";
import { fulfillmentError, fulfillmentJson } from "@/lib/fulfillment/responses";
import { enforceMutationRateLimit } from "@/lib/fulfillment/rate-limit";
import { keyPattern, text, uuidPattern } from "@/lib/fulfillment/brand-owner";
import { completeHubDraft, coverageLevels, hubDraft, intendedUses } from "@/lib/fulfillment/hub-operator";

const editable = new Set(["draft", "more_information_required"]);
const approved = new Set(["approved_for_pilot", "accredited"]);
const reviewDecisions = new Set(["under_review", "more_information_required", "approved_for_pilot", "accredited", "suspended", "expired", "rejected"]);

async function organizationsFor(userId: string) {
  const admin = fulfillmentAdmin();
  const { data } = await admin.from("organization_memberships").select("organization_id,role,organizations!inner(id,display_name,organization_type,status)").eq("user_id", userId).eq("status", "active");
  return (data ?? []).map(row => ({ ...(row.organizations as unknown as { id: string; display_name: string; organization_type: string; status: string }), memberRole: row.role }));
}

async function ownedHubApplication(userId: string, value: unknown) {
  if (typeof value !== "string" || !uuidPattern.test(value)) return null;
  const { data } = await fulfillmentAdmin().from("fulfillment_applications").select("id,created_by,organization_id,role,status,reference_number").eq("id", value).eq("created_by", userId).eq("role", "hub_operator").maybeSingle();
  return data;
}

async function assignedReviewer(userId: string, applicationId: string) {
  const { data } = await fulfillmentAdmin().from("application_review_assignments").select("application_id,review_scope,status").eq("application_id", applicationId).eq("reviewer_user_id", userId).eq("status", "assigned").maybeSingle();
  return data;
}

export async function GET(req: NextRequest) {
  if (!fulfillmentConfig().enabled) return fulfillmentError("fulfillment_disabled", 503);
  const actor = await fulfillmentActor(req);
  if (!actor) return fulfillmentError("identity_link_required", 401);
  const limited = await enforceMutationRateLimit(req, "hub_operator_mutation", actor.subject, 30, 60);
  if (limited) return limited;
  const admin = fulfillmentAdmin();
  const organizations = await organizationsFor(actor.userId);
  const [{ data: applications }, { data: profile }, { data: assignments }] = await Promise.all([
    admin.from("fulfillment_applications").select("id,organization_id,reference_number,status,submitted_at,decided_at,expires_at,updated_at").eq("created_by", actor.userId).eq("role", "hub_operator").order("created_at", { ascending: false }),
    admin.from("profile_field_projections").select("field_name,field_value,source_version,destination_visibility,synced_at").eq("user_id", actor.userId).is("unpublished_at", null).order("field_name"),
    admin.from("application_review_assignments").select("application_id,review_scope,status,fulfillment_applications!inner(id,organization_id,reference_number,status,submitted_at,updated_at)").eq("reviewer_user_id", actor.userId).eq("status", "assigned"),
  ]);
  const application = applications?.[0] ?? null;
  const applicationId = application?.id;
  const [{ data: facility }, { data: areaRows }, { data: evidence }, { data: draft }, { data: reviews }, { data: hubLocation }] = applicationId ? await Promise.all([
    admin.from("hub_facilities").select("*").eq("application_id", applicationId).maybeSingle(),
    admin.from("application_service_areas").select("id,coverage_level,psgc_code,area_name,requested,approved,created_at,hub_coverage_status(status,reason_code,effective_at,expires_at,created_at)").eq("application_id", applicationId).order("created_at"),
    admin.from("application_evidence").select("id,evidence_type,original_filename,content_type,byte_size,review_status,created_at").eq("application_id", applicationId).order("created_at", { ascending: false }),
    admin.from("hub_operator_application_drafts").select("current_step,draft_version,updated_at").eq("application_id", applicationId).maybeSingle(),
    admin.from("hub_application_reviews").select("id,decision,reason_code,applicant_note,evidence_reviewed,created_at").eq("application_id", applicationId).order("created_at", { ascending: false }),
    admin.from("custody_locations").select("id,organization_id,public_name,psgc_code,status").eq("hub_application_id", applicationId).maybeSingle(),
  ]) : [{ data: null }, { data: [] }, { data: [] }, { data: null }, { data: [] }, { data: null }];

  const { data: catalog } = await admin.from("marketplace_catalog_projections").select("id,source_listing_id,organization_id,title,description,image_urls,commercial_price_minor,currency,catalog_version,price_version,source_updated_at,fresh_until,marketplace_sku_links(id,source_sku_id,merchant_sku,option_summary,commercial_price_minor,currency,catalog_version,price_version,inventory_version)").eq("publication_state", "published").eq("approved_public", true).gt("fresh_until", new Date().toISOString()).eq("marketplace_sku_links.publication_state", "published").eq("marketplace_sku_links.approved_public", true).order("title");

  const organizationIds = organizations.map(row => row.id);
  const { data: partyRows } = organizationIds.length ? await admin.from("fulfillment_transaction_parties").select("transaction_id").or(`user_id.eq.${actor.userId},organization_id.in.(${organizationIds.join(",")})`) : { data: [] };
  const transactionIds = [...new Set((partyRows ?? []).map(row => row.transaction_id))];
  const { data: transactions } = transactionIds.length ? await admin.from("fulfillment_transactions").select("id,reference_number,status,source_version,requested_at,accepted_at,created_at,organization_id").in("id", transactionIds).order("created_at", { ascending: false }) : { data: [] };
  const dashboard: Record<string, any[]> = {};
  const tables = [
    ["requests", "hub_display_requests", "id,transaction_id,projection_id,sku_link_id,brand_organization_id,hub_location_id,request_direction,intended_use,quantity,display_storage_capacity,packaging_storage_requirements,requested_start_date,requested_end_date,proposed_terms,source_catalog_version,source_price_version,source_inventory_version,price_snapshot_minor,currency,status,response_note,created_at,responded_at"],
    ["reservations", "inventory_reservations", "id,transaction_id,sku_link_id,quantity,status,expected_inventory_version,price_snapshot_minor,currency,expires_at,created_at"],
    ["ledger", "inventory_ledger", "id,transaction_id,sku_link_id,custody_location_id,event_type,quantity_delta,condition,safe_metadata,occurred_at"],
    ["thresholds", "stock_thresholds", "id,sku_link_id,custody_location_id,threshold_type,quantity,status,updated_at"],
    ["shipments", "shipments", "id,transaction_id,status,external_tracking_reference,planned_dispatch_at,dispatched_at,delivered_at,created_at"],
    ["fees", "transaction_fee_line_items", "id,transaction_id,description_snapshot,total_amount_minor,currency,status,created_at"],
    ["payments", "payment_declarations", "id,transaction_id,amount_minor,currency,status,declared_at"],
    ["reconciliations", "payment_reconciliations", "id,transaction_id,reconciliation_version,difference_minor,status,reconciled_at,created_at"],
    ["documents", "fulfillment_documents", "id,transaction_id,document_type,title,current_version,created_at"],
    ["notifications", "transaction_notifications", "id,transaction_id,notification_type,status,read_at,created_at"],
    ["messages", "transaction_messages", "id,transaction_id,message_type,body,visibility,created_at"],
  ] as const;
  const dynamicAdmin = admin as any;
  for (const [key] of tables) dashboard[key] = [];
  if (transactionIds.length) for (const [key, table, selection] of tables) {
    const column = table === "stock_thresholds" ? "custody_location_id" : "transaction_id";
    const ids = table === "stock_thresholds" ? (hubLocation?.id ? [hubLocation.id] : []) : transactionIds;
    if (ids.length) dashboard[key] = (await dynamicAdmin.from(table).select(selection).in(column, ids).order(table === "stock_thresholds" ? "updated_at" : "created_at", { ascending: false })).data ?? [];
  }
  const declarationIds = dashboard.payments.map(row => row.id);
  dashboard.paymentConfirmations = declarationIds.length ? (await admin.from("payment_confirmations").select("id,declaration_id,confirmation_status,safe_reference,confirmed_at").in("declaration_id", declarationIds)).data ?? [] : [];
  const shipmentIds = dashboard.shipments.map(row => row.id);
  dashboard.handoffs = shipmentIds.length ? (await admin.from("shipment_handoffs").select("id,shipment_id,handoff_type,quantity,condition,handed_off_at,acknowledged_at").in("shipment_id", shipmentIds)).data ?? [] : [];

  const reviewApplicationId = req.nextUrl.searchParams.get("reviewApplicationId") ?? "";
  let reviewDetail = null;
  if (uuidPattern.test(reviewApplicationId) && await assignedReviewer(actor.userId, reviewApplicationId)) {
    const [{ data: reviewApplication }, { data: reviewFacility }, { data: reviewAreas }, { data: reviewEvidence }] = await Promise.all([
      admin.from("fulfillment_applications").select("id,organization_id,reference_number,status,submitted_at,public_summary").eq("id", reviewApplicationId).eq("role", "hub_operator").maybeSingle(),
      admin.from("hub_facilities").select("*").eq("application_id", reviewApplicationId).maybeSingle(),
      admin.from("application_service_areas").select("id,coverage_level,psgc_code,area_name,requested,approved").eq("application_id", reviewApplicationId),
      admin.from("application_evidence").select("id,evidence_type,original_filename,content_type,byte_size,review_status,created_at").eq("application_id", reviewApplicationId),
    ]);
    reviewDetail = { application: reviewApplication, facility: reviewFacility, areas: reviewAreas ?? [], evidence: reviewEvidence ?? [] };
  }

  return fulfillmentJson({ ok: true, profile: profile ?? [], organizations, applications: applications ?? [], application, facility, areas: areaRows ?? [], evidence: evidence ?? [], draft, reviews: reviews ?? [], hubLocation, catalog: approved.has(application?.status ?? "") ? catalog ?? [] : [], transactions: transactions ?? [], dashboard, reviewQueue: assignments ?? [], reviewDetail, applicationComplete: completeHubDraft(facility, areaRows ?? [], evidence ?? []) });
}

export async function POST(req: NextRequest) {
  if (!sameOriginWrite(req)) return fulfillmentError("invalid_origin", 403);
  if (requestTooLarge(req, 128 * 1024)) return fulfillmentError("request_too_large", 413);
  if (!fulfillmentConfig().enabled) return fulfillmentError("fulfillment_disabled", 503);
  const actor = await fulfillmentActor(req);
  if (!actor) return fulfillmentError("identity_link_required", 401);
  let body: Record<string, unknown>; try { body = await req.json(); } catch { return fulfillmentError("invalid_json", 400); }
  const admin = fulfillmentAdmin();

  if (body.action === "createOrganization") {
    const displayName = text(body.displayName, 160);
    if (displayName.length < 2) return fulfillmentError("invalid_organization_name", 400);
    const created = await admin.from("organizations").insert({ created_by: actor.userId, display_name: displayName, organization_type: "hub", status: "active" }).select("id,display_name,status").single();
    if (created.error) return fulfillmentError("organization_create_failed", 409);
    await admin.from("organization_memberships").insert({ organization_id: created.data.id, user_id: actor.userId, role: "owner", status: "active", granted_by: actor.userId });
    return fulfillmentJson({ ok: true, confirmed: true, organization: created.data }, 201);
  }

  if (body.action === "create") {
    const organizationId = typeof body.organizationId === "string" ? body.organizationId : "", idempotencyKey = typeof body.idempotencyKey === "string" ? body.idempotencyKey : "";
    if (!uuidPattern.test(organizationId) || !(await organizationsFor(actor.userId)).some(org => org.id === organizationId)) return fulfillmentError("organization_access_denied", 403);
    if (!keyPattern.test(idempotencyKey)) return fulfillmentError("invalid_idempotency_key", 400);
    const created = await admin.rpc("create_fulfillment_application", { actor_user_id: actor.userId, application_role: "hub_operator", request_idempotency_key: idempotencyKey, request_correlation_id: randomUUID(), target_organization_id: organizationId });
    if (created.error || !created.data) return fulfillmentError("application_create_failed", 409);
    const application = Array.isArray(created.data) ? created.data[0] : created.data;
    await admin.from("hub_operator_application_drafts").upsert({ application_id: application.id, current_step: 1, draft_version: 1, last_saved_by: actor.userId });
    return fulfillmentJson({ ok: true, confirmed: true, application: { id: application.id, referenceNumber: application.reference_number, status: application.status } }, 201);
  }

  if (body.action === "saveDraft") {
    const application = await ownedHubApplication(actor.userId, body.applicationId);
    if (!application || !editable.has(application.status)) return fulfillmentError("application_not_editable", 409);
    const facility = hubDraft(body);
    if (facility.facility_control && facility.public_location) {
      const saved = await admin.from("hub_facilities").upsert({ application_id: application.id, ...facility });
      if (saved.error) return fulfillmentError("draft_save_failed", 500);
    } else if (Number(body.currentStep ?? 1) > 2) return fulfillmentError("facility_basics_required", 422);
    await admin.from("application_service_areas").delete().eq("application_id", application.id).eq("approved", false);
    const areas = Array.isArray(body.coverageAreas) ? body.coverageAreas.slice(0, 30).filter(item => item && typeof item === "object") as Record<string, unknown>[] : [];
    const validAreas = areas.map(row => ({ level: typeof row.level === "string" && coverageLevels.has(row.level) ? row.level : "city_municipality", name: text(row.name, 120), psgc: text(row.psgcCode, 20) })).filter(row => row.name);
    if (validAreas.length) {
      const inserted = await admin.from("application_service_areas").insert(validAreas.map(row => ({ application_id: application.id, coverage_level: row.level, area_name: row.name, psgc_code: row.psgc || null, source_name: "user_requested_psgc", source_version: "hub-coverage-v1", requested: true, approved: false }))).select("id");
      if (inserted.error) return fulfillmentError("coverage_save_failed", 500);
      await admin.from("hub_coverage_status").insert((inserted.data ?? []).map(row => ({ service_area_id: row.id, status: "requested" })));
    }
    const step = typeof body.currentStep === "number" ? Math.min(6, Math.max(1, Math.trunc(body.currentStep))) : 1;
    await admin.from("hub_operator_application_drafts").upsert({ application_id: application.id, current_step: step, draft_version: Number(body.draftVersion ?? 0) + 1, last_saved_by: actor.userId });
    await admin.from("audit_events").insert({ actor_user_id: actor.userId, actor_type: "member", action: "hub_application.draft_saved", entity_type: "fulfillment_application", entity_id: application.id, correlation_id: randomUUID(), source_system: "negosyodepot", changed_fields: ["hub_facilities", "application_service_areas"], safe_metadata: { step, requestedAreaCount: validAreas.length } });
    return fulfillmentJson({ ok: true, confirmed: true, savedAt: new Date().toISOString(), nextDraftVersion: Number(body.draftVersion ?? 0) + 1 });
  }

  if (body.action === "submit") {
    const application = await ownedHubApplication(actor.userId, body.applicationId);
    if (!application || !editable.has(application.status)) return fulfillmentError("application_not_editable", 409);
    const [{ data: facility }, { data: areas }, { data: evidence }] = await Promise.all([admin.from("hub_facilities").select("*").eq("application_id", application.id).maybeSingle(), admin.from("application_service_areas").select("id").eq("application_id", application.id).eq("requested", true), admin.from("application_evidence").select("id").eq("application_id", application.id)]);
    if (!completeHubDraft(facility, areas ?? [], evidence ?? [])) return fulfillmentError("application_incomplete", 422);
    if (body.confirmAccurate !== true) return fulfillmentError("submission_confirmation_required", 428);
    const now = new Date().toISOString();
    const updated = await admin.from("fulfillment_applications").update({ status: "submitted", submitted_at: now }).eq("id", application.id).eq("status", application.status).select("reference_number,status").single();
    if (updated.error) return fulfillmentError("submission_failed", 409);
    await admin.from("fulfillment_application_status_history").insert({ application_id: application.id, from_status: application.status, to_status: "submitted", actor_user_id: actor.userId, correlation_id: randomUUID() });
    return fulfillmentJson({ ok: true, confirmed: true, referenceNumber: updated.data.reference_number, status: updated.data.status, submittedAt: now });
  }

  if (body.action === "review") {
    const applicationId = typeof body.applicationId === "string" ? body.applicationId : "", decision = typeof body.decision === "string" ? body.decision : "";
    if (!uuidPattern.test(applicationId) || !reviewDecisions.has(decision) || !(await assignedReviewer(actor.userId, applicationId))) return fulfillmentError("review_assignment_required", 403);
    const reasonCode = text(body.reasonCode, 80), applicantNote = text(body.applicantNote, 1000), privateNote = text(body.privateReviewNote, 2000);
    if (!reasonCode || !applicantNote) return fulfillmentError("review_reason_required", 400);
    const { data: application } = await admin.from("fulfillment_applications").select("id,created_by,status,organization_id,role").eq("id", applicationId).eq("role", "hub_operator").maybeSingle();
    if (!application?.organization_id) return fulfillmentError("hub_application_not_found", 404);
    if (!["submitted", "under_review", "more_information_required", "approved_for_pilot", "accredited"].includes(application.status)) return fulfillmentError("application_not_reviewable", 409);
    if (approved.has(decision) && body.evidenceReviewed !== true) return fulfillmentError("evidence_review_required", 428);
    const now = new Date().toISOString();
    await admin.from("hub_application_reviews").insert({ application_id: applicationId, reviewer_user_id: actor.userId, decision, reason_code: reasonCode, applicant_note: applicantNote, private_review_note: privateNote, evidence_reviewed: body.evidenceReviewed === true });
    if (body.evidenceReviewed === true && approved.has(decision)) await admin.from("application_evidence").update({ review_status: "accepted" }).eq("application_id", applicationId).eq("review_status", "pending");
    await admin.from("fulfillment_applications").update({ status: decision, decided_at: approved.has(decision) || ["rejected", "suspended", "expired"].includes(decision) ? now : null }).eq("id", applicationId);
    await admin.from("fulfillment_application_status_history").insert({ application_id: applicationId, from_status: application.status, to_status: decision, reason_code: reasonCode, reason_note: applicantNote, actor_user_id: actor.userId, correlation_id: randomUUID() });
    const { data: areas } = await admin.from("application_service_areas").select("id,coverage_level,area_name,psgc_code").eq("application_id", applicationId);
    const coverageStatus = approved.has(decision) ? "approved" : decision === "under_review" ? "reviewed" : ["suspended", "expired"].includes(decision) ? decision : null;
    if (coverageStatus && areas?.length) await admin.from("hub_coverage_status").insert(areas.map(area => ({ service_area_id: area.id, status: coverageStatus, reviewed_by: actor.userId, reason_code: reasonCode, effective_at: now })));
    if (approved.has(decision)) {
      await admin.from("application_service_areas").update({ approved: true, approved_by: actor.userId, approved_at: now }).eq("application_id", applicationId).eq("requested", true);
      const [{ data: facility }, { data: org }] = await Promise.all([admin.from("hub_facilities").select("public_location,operating_hours,storage_types,equipment,capabilities,security_safety_practices,exclusions,current_availability").eq("application_id", applicationId).single(), admin.from("organizations").select("display_name").eq("id", application.organization_id).single()]);
      if (facility && org) await admin.from("hub_public_capability_profiles").upsert({ application_id: applicationId, organization_id: application.organization_id, public_slug: `hub-${applicationId.replaceAll("-", "").slice(0, 16)}`, display_name: org.display_name, public_location: facility.public_location, coverage_summary: (areas ?? []).map(area => ({ level: area.coverage_level, name: area.area_name, psgcCode: area.psgc_code })), hours_summary: facility.operating_hours, storage_types: facility.storage_types, equipment_summary: facility.equipment, services: facility.capabilities, safety_summary: facility.security_safety_practices, exclusions: facility.exclusions, current_availability: facility.current_availability === "limited" ? "limited" : "available", published: true, published_at: now });
      const existingLocation = await admin.from("custody_locations").select("id").eq("hub_application_id", applicationId).maybeSingle();
      if (!existingLocation.data && facility) await admin.from("custody_locations").insert({ organization_id: application.organization_id, hub_application_id: applicationId, location_type: "hub", public_name: org?.display_name ?? "Reviewed hub", psgc_code: areas?.[0]?.psgc_code ?? null, status: "active", created_by: application.created_by ?? actor.userId });
    } else if (["suspended", "expired", "rejected"].includes(decision)) {
      await admin.from("hub_public_capability_profiles").update({ published: false, current_availability: decision === "rejected" ? "suspended" : decision }).eq("application_id", applicationId);
    }
    await admin.from("audit_events").insert({ actor_user_id: actor.userId, actor_type: "reviewer", action: "hub_application.reviewed", entity_type: "fulfillment_application", entity_id: applicationId, correlation_id: randomUUID(), source_system: "negosyodepot", changed_fields: ["status", "coverage", "public_profile"], safe_metadata: { decision, evidenceReviewed: body.evidenceReviewed === true } });
    return fulfillmentJson({ ok: true, confirmed: true, status: decision, publicProfilePublished: approved.has(decision) });
  }

  if (body.action === "setCoverageStatus") {
    const application = await ownedHubApplication(actor.userId, body.applicationId);
    const serviceAreaId = typeof body.serviceAreaId === "string" ? body.serviceAreaId : "", status = typeof body.status === "string" ? body.status : "";
    if (!application || !approved.has(application.status) || !uuidPattern.test(serviceAreaId) || !["approved", "temporarily_unavailable"].includes(status)) return fulfillmentError("coverage_update_forbidden", 403);
    const { data: area } = await admin.from("application_service_areas").select("id").eq("id", serviceAreaId).eq("application_id", application.id).eq("approved", true).maybeSingle();
    if (!area) return fulfillmentError("approved_coverage_required", 409);
    await admin.from("hub_coverage_status").insert({ service_area_id: serviceAreaId, status, reviewed_by: actor.userId, reason_code: text(body.reasonCode, 80) || (status === "approved" ? "availability_restored" : "operator_temporarily_unavailable"), effective_at: new Date().toISOString() });
    await admin.from("hub_public_capability_profiles").update({ current_availability: status === "approved" ? "available" : "temporarily_unavailable" }).eq("application_id", application.id);
    await admin.from("audit_events").insert({ actor_user_id: actor.userId, actor_type: "member", action: "hub_coverage.availability_changed", entity_type: "application_service_area", entity_id: serviceAreaId, correlation_id: randomUUID(), source_system: "negosyodepot", changed_fields: ["status"], safe_metadata: { status } });
    return fulfillmentJson({ ok: true, confirmed: true, status });
  }

  if (body.action === "requestProduct") {
    const application = await ownedHubApplication(actor.userId, body.applicationId);
    if (!application || !approved.has(application.status) || !application.organization_id) return fulfillmentError("approved_hub_application_required", 409);
    const skuId = typeof body.skuLinkId === "string" ? body.skuLinkId : "", hubLocationId = typeof body.hubLocationId === "string" ? body.hubLocationId : "", intendedUse = typeof body.intendedUse === "string" ? body.intendedUse : "", idempotencyKey = typeof body.idempotencyKey === "string" ? body.idempotencyKey : "";
    const quantity = Number(body.quantity);
    if (!uuidPattern.test(skuId) || !uuidPattern.test(hubLocationId) || !intendedUses.has(intendedUse) || !keyPattern.test(idempotencyKey) || !Number.isInteger(quantity) || quantity < 1 || quantity > 1000000) return fulfillmentError("invalid_product_request", 400);
    const { data: location } = await admin.from("custody_locations").select("id,organization_id").eq("id", hubLocationId).eq("hub_application_id", application.id).eq("status", "active").maybeSingle();
    const { data: sku } = await admin.from("marketplace_sku_links").select("*,marketplace_catalog_projections!inner(id,organization_id,catalog_version,title)").eq("id", skuId).eq("publication_state", "published").eq("approved_public", true).maybeSingle();
    const projection = (sku as Record<string, any> | null)?.marketplace_catalog_projections;
    if (!location || !sku || !projection?.organization_id || sku.inventory_version == null || sku.price_version == null || sku.commercial_price_minor == null) return fulfillmentError("catalog_or_hub_unavailable", 409);
    const existing = await admin.from("hub_display_requests").select("id,transaction_id,status").eq("idempotency_key", idempotencyKey).maybeSingle();
    if (existing.data) return fulfillmentJson({ ok: true, confirmed: true, duplicate: true, request: existing.data });
    const transaction = await admin.from("fulfillment_transactions").insert({ created_by: actor.userId, organization_id: application.organization_id, status: "requested", source_version: 1, idempotency_key: idempotencyKey, requested_at: new Date().toISOString() }).select("id,reference_number,status").single();
    if (transaction.error) return fulfillmentError("request_transaction_failed", 409);
    const { data: brandOrg } = await admin.from("organizations").select("created_by").eq("id", projection.organization_id).single();
    if (!brandOrg) { await admin.from("fulfillment_transactions").delete().eq("id", transaction.data.id); return fulfillmentError("brand_contact_unavailable", 409); }
    await admin.from("fulfillment_transaction_parties").insert([{ transaction_id: transaction.data.id, organization_id: application.organization_id, user_id: actor.userId, party_role: "hub", status: "active" }, { transaction_id: transaction.data.id, organization_id: projection.organization_id, user_id: brandOrg.created_by, party_role: "brand_owner", status: "invited" }]);
    const request = await admin.from("hub_display_requests").insert({ transaction_id: transaction.data.id, projection_id: projection.id, sku_link_id: sku.id, brand_organization_id: projection.organization_id, hub_location_id: location.id, created_by: actor.userId, request_direction: "hub_to_brand", intended_use: intendedUse, quantity, display_storage_capacity: text(body.displayStorageCapacity), packaging_storage_requirements: text(body.packagingStorageRequirements), requested_start_date: text(body.requestedStartDate, 10) || null, requested_end_date: text(body.requestedEndDate, 10) || null, proposed_terms: text(body.proposedTerms), source_catalog_version: sku.catalog_version, source_price_version: sku.price_version, source_inventory_version: sku.inventory_version, price_snapshot_minor: sku.commercial_price_minor, currency: sku.currency, status: "requested", idempotency_key: idempotencyKey }).select("id,transaction_id,status").single();
    if (request.error) { await admin.from("fulfillment_transaction_parties").delete().eq("transaction_id", transaction.data.id); await admin.from("fulfillment_transactions").delete().eq("id", transaction.data.id); return fulfillmentError("product_request_failed", 409); }
    return fulfillmentJson({ ok: true, confirmed: true, transaction: transaction.data, request: request.data }, 201);
  }

  if (body.action === "respondProductRequest") {
    const requestId = typeof body.requestId === "string" ? body.requestId : "", decision = typeof body.decision === "string" ? body.decision : "";
    if (!uuidPattern.test(requestId) || !["accepted", "rejected", "countered", "clarification_requested"].includes(decision)) return fulfillmentError("invalid_brand_response", 400);
    const { data: request } = await admin.from("hub_display_requests").select("*").eq("id", requestId).eq("request_direction", "hub_to_brand").in("status", ["requested", "under_review", "countered", "clarification_requested"]).maybeSingle();
    if (!request || !(await organizationsFor(actor.userId)).some(org => org.id === request.brand_organization_id)) return fulfillmentError("brand_response_forbidden", 403);
    await admin.from("hub_display_requests").update({ status: decision, response_note: text(body.responseNote, 1000), brand_responded_by: actor.userId, brand_responded_at: new Date().toISOString(), responded_by: actor.userId, responded_at: new Date().toISOString() }).eq("id", request.id);
    if (decision === "accepted") await admin.from("inventory_reservations").insert({ transaction_id: request.transaction_id, sku_link_id: request.sku_link_id, requested_by: request.created_by, quantity: request.quantity, status: "pending_source_acceptance", expected_inventory_version: request.source_inventory_version, price_snapshot_minor: request.price_snapshot_minor, currency: request.currency, price_version: request.source_price_version, expires_at: new Date(Date.now() + 48 * 3600_000).toISOString(), idempotency_key: `brand-accepted:${request.id}` });
    return fulfillmentJson({ ok: true, confirmed: true, status: decision, reservationCreated: decision === "accepted" });
  }

  if (body.action === "setThreshold") {
    const application = await ownedHubApplication(actor.userId, body.applicationId);
    const skuId = typeof body.skuLinkId === "string" ? body.skuLinkId : "", locationId = typeof body.hubLocationId === "string" ? body.hubLocationId : "", thresholdType = typeof body.thresholdType === "string" ? body.thresholdType : "";
    const quantity = Number(body.quantity);
    if (!application || !approved.has(application.status) || !uuidPattern.test(skuId) || !uuidPattern.test(locationId) || !["reorder", "maximum", "quarantine_alert", "expiry_alert"].includes(thresholdType) || !Number.isInteger(quantity) || quantity < 0) return fulfillmentError("invalid_stock_threshold", 400);
    const { data: location } = await admin.from("custody_locations").select("id").eq("id", locationId).eq("hub_application_id", application.id).eq("status", "active").maybeSingle();
    if (!location) return fulfillmentError("hub_location_forbidden", 403);
    const saved = await admin.from("stock_thresholds").upsert({ sku_link_id: skuId, custody_location_id: locationId, threshold_type: thresholdType, quantity, status: "active", created_by: actor.userId }, { onConflict: "sku_link_id,custody_location_id,threshold_type" }).select("id,threshold_type,quantity,status").single();
    if (saved.error) return fulfillmentError("stock_threshold_failed", 409);
    return fulfillmentJson({ ok: true, confirmed: true, threshold: saved.data });
  }

  if (body.action === "recordReceipt") {
    const application = await ownedHubApplication(actor.userId, body.applicationId);
    const transactionId = typeof body.transactionId === "string" ? body.transactionId : "", skuId = typeof body.skuLinkId === "string" ? body.skuLinkId : "", locationId = typeof body.hubLocationId === "string" ? body.hubLocationId : "", condition = typeof body.condition === "string" ? body.condition : "";
    const quantity = Number(body.quantity), eventId = typeof body.eventId === "string" ? body.eventId : "";
    if (!application || !approved.has(application.status) || !uuidPattern.test(transactionId) || !uuidPattern.test(skuId) || !uuidPattern.test(locationId) || !["sellable", "quarantine", "damaged", "expired", "returned", "unknown"].includes(condition) || !Number.isInteger(quantity) || quantity < 1 || !keyPattern.test(eventId)) return fulfillmentError("invalid_receipt", 400);
    const [{ data: location }, { data: request }, { data: reservation }] = await Promise.all([admin.from("custody_locations").select("id").eq("id", locationId).eq("hub_application_id", application.id).maybeSingle(), admin.from("hub_display_requests").select("id,status").eq("transaction_id", transactionId).eq("sku_link_id", skuId).eq("hub_location_id", locationId).eq("status", "accepted").maybeSingle(), admin.from("inventory_reservations").select("id,status").eq("transaction_id", transactionId).eq("sku_link_id", skuId).in("status", ["accepted", "allocated"]).maybeSingle()]);
    if (!location || !request || !reservation) return fulfillmentError("source_accepted_reservation_required", 409);
    const duplicate = await admin.from("inventory_ledger").select("id,event_type,quantity_delta,condition").eq("event_id", eventId).maybeSingle();
    if (duplicate.data) return fulfillmentJson({ ok: true, confirmed: true, duplicate: true, receipt: duplicate.data });
    const latest = await admin.from("inventory_ledger").select("aggregate_version").eq("sku_link_id", skuId).eq("custody_location_id", locationId).order("aggregate_version", { ascending: false }).limit(1).maybeSingle();
    const receipt = await admin.from("inventory_ledger").insert({ transaction_id: transactionId, sku_link_id: skuId, custody_location_id: locationId, event_type: condition === "damaged" ? "damaged" : "received", quantity_delta: quantity, condition, event_id: eventId, aggregate_version: Number(latest.data?.aggregate_version ?? 0) + 1, correlation_id: randomUUID(), actor_user_id: actor.userId, safe_metadata: { note: text(body.note, 500) }, occurred_at: new Date().toISOString() }).select("id,event_type,quantity_delta,condition,occurred_at").single();
    if (receipt.error) return fulfillmentError("receipt_record_failed", 409);
    return fulfillmentJson({ ok: true, confirmed: true, receipt: receipt.data }, 201);
  }

  if (body.action === "message") {
    const transactionId = typeof body.transactionId === "string" ? body.transactionId : "", message = text(body.message, 4000);
    if (!uuidPattern.test(transactionId) || !message) return fulfillmentError("invalid_message", 400);
    const { data: party } = await admin.from("fulfillment_transaction_parties").select("transaction_id").eq("transaction_id", transactionId).eq("user_id", actor.userId).maybeSingle();
    if (!party) return fulfillmentError("message_forbidden", 403);
    const sent = await admin.from("transaction_messages").insert({ transaction_id: transactionId, sender_user_id: actor.userId, message_type: "message", body: message, visibility: "parties" }).select("id,created_at").single();
    if (sent.error) return fulfillmentError("message_failed", 409);
    return fulfillmentJson({ ok: true, confirmed: true, message: sent.data }, 201);
  }

  return fulfillmentError("unsupported_action", 400);
}

export const dynamic = "force-dynamic";
