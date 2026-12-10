import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { fulfillmentAdmin } from "@/lib/fulfillment/admin";
import {
  fulfillmentActor,
  requestTooLarge,
  sameOriginWrite,
} from "@/lib/fulfillment/request";
import { fulfillmentError, fulfillmentJson } from "@/lib/fulfillment/responses";
import { enforceMutationRateLimit } from "@/lib/fulfillment/rate-limit";
import { keyPattern, text, uuidPattern } from "@/lib/fulfillment/brand-owner";
import { b2bDraft, completeB2bDraft } from "@/lib/fulfillment/b2b";
const editable = new Set(["draft", "more_information_required"]),
  approved = new Set(["approved_for_pilot", "accredited"]),
  decisions = new Set([
    "under_review",
    "more_information_required",
    "approved_for_pilot",
    "accredited",
    "suspended",
    "expired",
    "rejected",
  ]);
async function orgs(uid: string) {
  const { data } = await fulfillmentAdmin()
    .from("organization_memberships")
    .select(
      "organization_id,role,organizations!inner(id,display_name,organization_type,status)",
    )
    .eq("user_id", uid)
    .eq("status", "active");
  return (data ?? []).map((r) => ({
    ...(r.organizations as any),
    memberRole: r.role,
  }));
}
async function own(uid: string, id: unknown) {
  if (typeof id !== "string" || !uuidPattern.test(id)) return null;
  return (
    await fulfillmentAdmin()
      .from("fulfillment_applications")
      .select("id,created_by,organization_id,status,reference_number")
      .eq("id", id)
      .eq("created_by", uid)
      .eq("role", "b2b_provider")
      .maybeSingle()
  ).data;
}
async function assigned(uid: string, id: string) {
  return (
    await fulfillmentAdmin()
      .from("application_review_assignments")
      .select("id")
      .eq("application_id", id)
      .eq("reviewer_user_id", uid)
      .eq("status", "assigned")
      .maybeSingle()
  ).data;
}
export async function GET(req: NextRequest) {
  const actor = await fulfillmentActor(req);
  if (!actor) return fulfillmentError("identity_link_required", 401);
  const limited = await enforceMutationRateLimit(req, "b2b_mutation", actor.subject, 30, 60);
  if (limited) return limited;
  const admin = fulfillmentAdmin(),
    organizations = await orgs(actor.userId);
  const [{ data: apps }, { data: profile }, { data: queue }] =
    await Promise.all([
      admin
        .from("fulfillment_applications")
        .select(
          "id,organization_id,reference_number,status,submitted_at,decided_at,updated_at",
        )
        .eq("created_by", actor.userId)
        .eq("role", "b2b_provider")
        .order("created_at", { ascending: false }),
      admin
        .from("profile_field_projections")
        .select("field_name,field_value,source_version,synced_at")
        .eq("user_id", actor.userId)
        .is("unpublished_at", null),
      admin
        .from("application_review_assignments")
        .select(
          "application_id,review_scope,fulfillment_applications!inner(id,reference_number,status,submitted_at)",
        )
        .eq("reviewer_user_id", actor.userId)
        .eq("status", "assigned"),
    ]);
  const application = apps?.[0] ?? null,
    id = application?.id;
  const [
    { data: capability },
    { data: evidence },
    { data: draft },
    { data: reviews },
    { data: links },
  ] = id
    ? await Promise.all([
        admin
          .from("provider_capabilities")
          .select("*")
          .eq("application_id", id)
          .maybeSingle(),
        admin
          .from("application_evidence")
          .select("id,evidence_type,original_filename,review_status,created_at")
          .eq("application_id", id),
        admin
          .from("b2b_application_drafts")
          .select("current_step,draft_version,updated_at")
          .eq("application_id", id)
          .maybeSingle(),
        admin
          .from("b2b_capability_reviews")
          .select(
            "id,decision,reason_code,applicant_note,evidence_reviewed,created_at",
          )
          .eq("application_id", id)
          .order("created_at", { ascending: false }),
        admin
          .from("b2b_marketplace_links")
          .select(
            "id,link_type,external_id,external_url,source_version,publication_state,last_synced_at,verified_at",
          )
          .eq("application_id", id),
      ])
    : [
        { data: null },
        { data: [] },
        { data: null },
        { data: [] },
        { data: [] },
      ];
  const { data: requested } = await admin
    .from("b2b_quote_requests")
    .select(
      "id,public_reference,capability_application_id,need_summary,service_area,quantity_capacity_band,target_timeline,status,provider_response,created_at,updated_at",
    )
    .eq("requester_user_id", actor.userId)
    .order("created_at", { ascending: false });
  let incoming: any[] = [];
  if (id)
    incoming =
      (
        await admin
          .from("b2b_quote_requests")
          .select(
            "id,public_reference,need_summary,service_area,quantity_capacity_band,target_timeline,confidential_terms,terms_shared_at,status,provider_response,created_at,updated_at",
          )
          .eq("capability_application_id", id)
          .order("created_at", { ascending: false })
      ).data ?? [];
  incoming = incoming.map((quote) => ({
    ...quote,
    confidential_terms: quote.terms_shared_at ? quote.confidential_terms : null,
  }));
  let reviewDetail = null;
  const reviewId = req.nextUrl.searchParams.get("reviewApplicationId") ?? "";
  if (uuidPattern.test(reviewId) && (await assigned(actor.userId, reviewId))) {
    const [a, c, e, l] = await Promise.all([
      admin
        .from("fulfillment_applications")
        .select("id,reference_number,status,submitted_at")
        .eq("id", reviewId)
        .maybeSingle(),
      admin
        .from("provider_capabilities")
        .select("*")
        .eq("application_id", reviewId)
        .maybeSingle(),
      admin
        .from("application_evidence")
        .select("id,evidence_type,original_filename,review_status")
        .eq("application_id", reviewId),
      admin
        .from("b2b_marketplace_links")
        .select("id,link_type,external_id,publication_state,last_synced_at")
        .eq("application_id", reviewId),
    ]);
    reviewDetail = {
      application: a.data,
      capability: c.data,
      evidence: e.data ?? [],
      links: l.data ?? [],
    };
  }
  return fulfillmentJson({
    ok: true,
    profile: profile ?? [],
    organizations,
    applications: apps ?? [],
    application,
    capability,
    evidence: evidence ?? [],
    draft,
    reviews: reviews ?? [],
    links: links ?? [],
    requestedQuotes: requested ?? [],
    incomingQuotes: incoming,
    reviewQueue: queue ?? [],
    reviewDetail,
    applicationComplete: completeB2bDraft(capability, evidence ?? []),
  });
}
export async function POST(req: NextRequest) {
  if (!sameOriginWrite(req)) return fulfillmentError("invalid_origin", 403);
  if (requestTooLarge(req, 128 * 1024))
    return fulfillmentError("request_too_large", 413);
  const actor = await fulfillmentActor(req);
  if (!actor) return fulfillmentError("identity_link_required", 401);
  let b: Record<string, unknown>;
  try {
    b = await req.json();
  } catch {
    return fulfillmentError("invalid_json", 400);
  }
  const admin = fulfillmentAdmin();
  if (b.action === "createOrganization") {
    const name = text(b.displayName, 160);
    if (name.length < 2)
      return fulfillmentError("invalid_organization_name", 400);
    const x = await admin
      .from("organizations")
      .insert({
        created_by: actor.userId,
        display_name: name,
        organization_type: "provider",
      })
      .select("id,display_name,status")
      .single();
    if (x.error) return fulfillmentError("organization_create_failed", 409);
    await admin
      .from("organization_memberships")
      .insert({
        organization_id: x.data.id,
        user_id: actor.userId,
        role: "owner",
        status: "active",
        granted_by: actor.userId,
      });
    return fulfillmentJson(
      { ok: true, confirmed: true, organization: x.data },
      201,
    );
  }
  if (b.action === "create") {
    const org = typeof b.organizationId === "string" ? b.organizationId : "",
      key = typeof b.idempotencyKey === "string" ? b.idempotencyKey : "";
    if (
      !uuidPattern.test(org) ||
      !(await orgs(actor.userId)).some((o) => o.id === org)
    )
      return fulfillmentError("organization_access_denied", 403);
    if (!keyPattern.test(key))
      return fulfillmentError("invalid_idempotency_key", 400);
    const x = await admin.rpc("create_fulfillment_application", {
      actor_user_id: actor.userId,
      application_role: "b2b_provider",
      request_idempotency_key: key,
      request_correlation_id: randomUUID(),
      target_organization_id: org,
    });
    if (x.error || !x.data)
      return fulfillmentError("application_create_failed", 409);
    const a = Array.isArray(x.data) ? x.data[0] : x.data;
    await admin
      .from("b2b_application_drafts")
      .insert({ application_id: a.id, last_saved_by: actor.userId });
    return fulfillmentJson(
      {
        ok: true,
        confirmed: true,
        application: {
          id: a.id,
          referenceNumber: a.reference_number,
          status: a.status,
        },
      },
      201,
    );
  }
  if (b.action === "saveDraft") {
    const a = await own(actor.userId, b.applicationId);
    if (!a || !editable.has(a.status))
      return fulfillmentError("application_not_editable", 409);
    const c = b2bDraft(b);
    if (c.profile_type && c.capability_summary && c.capability_types.length)
      await admin
        .from("provider_capabilities")
        .upsert({ application_id: a.id, ...c });
    else if (Number(b.currentStep ?? 1) > 2)
      return fulfillmentError("capability_basics_required", 422);
    const v = Number(b.draftVersion ?? 0) + 1;
    await admin
      .from("b2b_application_drafts")
      .upsert({
        application_id: a.id,
        current_step: Math.min(5, Math.max(1, Number(b.currentStep ?? 1))),
        draft_version: v,
        last_saved_by: actor.userId,
      });
    return fulfillmentJson({
      ok: true,
      confirmed: true,
      nextDraftVersion: v,
      savedAt: new Date().toISOString(),
    });
  }
  if (b.action === "addMarketplaceLink") {
    const a = await own(actor.userId, b.applicationId),
      type = typeof b.linkType === "string" ? b.linkType : "",
      external = text(b.externalId, 200),
      url = text(b.externalUrl, 500);
    if (
      !a ||
      !editable.has(a.status) ||
      !["seller", "store", "product"].includes(type) ||
      !external
    )
      return fulfillmentError("invalid_marketplace_link", 400);
    const x = await admin
      .from("b2b_marketplace_links")
      .upsert(
        {
          application_id: a.id,
          link_type: type,
          external_id: external,
          external_url: url || null,
          publication_state: "unknown",
          created_by: actor.userId,
        },
        { onConflict: "application_id,link_type,external_id" },
      )
      .select("id")
      .single();
    if (x.error) return fulfillmentError("marketplace_link_failed", 409);
    return fulfillmentJson({ ok: true, confirmed: true, link: x.data }, 201);
  }
  if (b.action === "submit") {
    const a = await own(actor.userId, b.applicationId);
    if (!a || !editable.has(a.status))
      return fulfillmentError("application_not_editable", 409);
    const [c, e] = await Promise.all([
      admin
        .from("provider_capabilities")
        .select("*")
        .eq("application_id", a.id)
        .maybeSingle(),
      admin
        .from("application_evidence")
        .select("id")
        .eq("application_id", a.id),
    ]);
    if (!completeB2bDraft(c.data, e.data ?? []))
      return fulfillmentError("application_incomplete", 422);
    if (b.confirmAccurate !== true)
      return fulfillmentError("submission_confirmation_required", 428);
    const now = new Date().toISOString();
    await admin
      .from("fulfillment_applications")
      .update({ status: "submitted", submitted_at: now })
      .eq("id", a.id);
    await admin
      .from("fulfillment_application_status_history")
      .insert({
        application_id: a.id,
        from_status: a.status,
        to_status: "submitted",
        actor_user_id: actor.userId,
        correlation_id: randomUUID(),
      });
    return fulfillmentJson({
      ok: true,
      confirmed: true,
      referenceNumber: a.reference_number,
      status: "submitted",
    });
  }
  if (b.action === "review") {
    const id = typeof b.applicationId === "string" ? b.applicationId : "",
      decision = typeof b.decision === "string" ? b.decision : "";
    if (
      !uuidPattern.test(id) ||
      !decisions.has(decision) ||
      !(await assigned(actor.userId, id))
    )
      return fulfillmentError("review_assignment_required", 403);
    const { data: a } = await admin
      .from("fulfillment_applications")
      .select("id,organization_id,status")
      .eq("id", id)
      .eq("role", "b2b_provider")
      .maybeSingle();
    if (!a?.organization_id)
      return fulfillmentError("application_not_reviewable", 409);
    if (approved.has(decision) && b.evidenceReviewed !== true)
      return fulfillmentError("evidence_review_required", 428);
    const reason = text(b.reasonCode, 80),
      note = text(b.applicantNote, 1000);
    if (!reason || !note)
      return fulfillmentError("review_reason_required", 400);
    await admin
      .from("b2b_capability_reviews")
      .insert({
        application_id: id,
        reviewer_user_id: actor.userId,
        decision,
        reason_code: reason,
        applicant_note: note,
        private_review_note: text(b.privateReviewNote),
        evidence_reviewed: b.evidenceReviewed === true,
      });
    await admin
      .from("fulfillment_applications")
      .update({
        status: decision,
        decided_at: approved.has(decision) ? new Date().toISOString() : null,
      })
      .eq("id", id);
    if (approved.has(decision)) {
      const [c, o] = await Promise.all([
        admin
          .from("provider_capabilities")
          .select("*")
          .eq("application_id", id)
          .single(),
        admin
          .from("organizations")
          .select("display_name")
          .eq("id", a.organization_id)
          .single(),
      ]);
      if (c.data && o.data)
        await admin
          .from("b2b_public_capability_profiles")
          .upsert({
            application_id: id,
            organization_id: a.organization_id,
            public_slug: `provider-${id.replaceAll("-", "").slice(0, 16)}`,
            display_name: o.data.display_name,
            profile_type: c.data.profile_type,
            capability_summary: c.data.capability_summary,
            capability_types: c.data.capability_types,
            industries_served: c.data.industries_served,
            engagement_types: c.data.engagement_types,
            service_area_summary: c.data.service_area_summary,
            moq_capacity_band: c.data.moq_capacity_bands,
            lead_time_band: c.data.lead_time_bands,
            credential_disclosure:
              c.data.credentials_review_status === "verified"
                ? "verified"
                : "reviewed",
            published: true,
            published_at: new Date().toISOString(),
          });
      await admin
        .from("application_evidence")
        .update({ review_status: "accepted" })
        .eq("application_id", id)
        .eq("review_status", "pending");
    } else if (["suspended", "expired", "rejected"].includes(decision))
      await admin
        .from("b2b_public_capability_profiles")
        .update({ published: false })
        .eq("application_id", id);
    return fulfillmentJson({
      ok: true,
      confirmed: true,
      status: decision,
      publicProfilePublished: approved.has(decision),
    });
  }
  if (b.action === "requestQuote") {
    const id = typeof b.applicationId === "string" ? b.applicationId : "",
      need = text(b.needSummary, 1200);
    if (!uuidPattern.test(id) || need.length < 10)
      return fulfillmentError("invalid_quote_request", 400);
    const org =
      typeof b.requesterOrganizationId === "string" &&
      uuidPattern.test(b.requesterOrganizationId) &&
      (await orgs(actor.userId)).some((o) => o.id === b.requesterOrganizationId)
        ? b.requesterOrganizationId
        : null;
    const x = await admin
      .from("b2b_quote_requests")
      .insert({
        capability_application_id: id,
        requester_user_id: actor.userId,
        requester_organization_id: org,
        need_summary: need,
        service_area: text(b.serviceArea, 300),
        quantity_capacity_band: text(b.quantityCapacityBand, 300),
        target_timeline: text(b.targetTimeline, 300),
        confidential_terms:
          b.shareTerms === true ? text(b.confidentialTerms, 1200) || null : null,
        terms_shared_at:
          b.shareTerms === true ? new Date().toISOString() : null,
        status: "sent",
      })
      .select("id,public_reference,status")
      .single();
    if (x.error) return fulfillmentError("quote_request_failed", 403);
    return fulfillmentJson({ ok: true, confirmed: true, quote: x.data }, 201);
  }
  if (b.action === "respondQuote") {
    const id = typeof b.quoteId === "string" ? b.quoteId : "",
      status = typeof b.status === "string" ? b.status : "";
    if (
      !uuidPattern.test(id) ||
      ![
        "acknowledged",
        "clarification_requested",
        "quoted",
        "declined",
        "closed",
      ].includes(status)
    )
      return fulfillmentError("invalid_quote_response", 400);
    const { data: q } = await admin
      .from("b2b_quote_requests")
      .select("id,capability_application_id")
      .eq("id", id)
      .maybeSingle();
    if (!q || !(await own(actor.userId, q.capability_application_id)))
      return fulfillmentError("quote_provider_required", 403);
    await admin
      .from("b2b_quote_requests")
      .update({ status, provider_response: text(b.providerResponse, 1200) })
      .eq("id", id);
    return fulfillmentJson({ ok: true, confirmed: true, status });
  }
  return fulfillmentError("unsupported_action", 400);
}
export const dynamic = "force-dynamic";
