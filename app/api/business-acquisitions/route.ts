import { type NextRequest } from "next/server";
import { fulfillmentAdmin } from "@/lib/fulfillment/admin";
import {
  fulfillmentActor,
  requestTooLarge,
  sameOriginWrite,
} from "@/lib/fulfillment/request";
import { fulfillmentError, fulfillmentJson } from "@/lib/fulfillment/responses";
import { enforceMutationRateLimit } from "@/lib/fulfillment/rate-limit";
import { uuidPattern } from "@/lib/fulfillment/brand-owner";
import {
  acquisitionDraft,
  clean,
  completeAcquisition,
  containsSensitive,
  reportTypes,
} from "@/lib/business-acquisition";

const editable = new Set(["draft", "changes_required"]),
  moderationActions = new Set([
    "under_review",
    "changes_required",
    "approve",
    "publish",
    "pause",
    "reject",
    "archive",
  ]);
async function organizations(userId: string) {
  const { data } = await fulfillmentAdmin()
    .from("organization_memberships")
    .select(
      "organization_id,role,organizations!inner(id,display_name,organization_type,status)",
    )
    .eq("user_id", userId)
    .eq("status", "active");
  return (data ?? []).map((x) => ({
    ...(x.organizations as any),
    memberRole: x.role,
  }));
}
async function own(userId: string, id: unknown) {
  if (typeof id !== "string" || !uuidPattern.test(id)) return null;
  return (
    await fulfillmentAdmin()
      .from("business_acquisition_listings")
      .select("*")
      .eq("id", id)
      .eq("owner_user_id", userId)
      .maybeSingle()
  ).data;
}
async function assigned(userId: string, id: string) {
  return (
    await fulfillmentAdmin()
      .from("business_acquisition_review_assignments")
      .select("listing_id")
      .eq("listing_id", id)
      .eq("reviewer_user_id", userId)
      .eq("status", "assigned")
      .maybeSingle()
  ).data;
}

export async function GET(req: NextRequest) {
  const actor = await fulfillmentActor(req);
  if (!actor) return fulfillmentError("identity_link_required", 401);
  const admin = fulfillmentAdmin(),
    orgs = await organizations(actor.userId);
  const [{ data: listings }, { data: assignments }, { data: buyerInquiries }] =
    await Promise.all([
      admin
        .from("business_acquisition_listings")
        .select("*")
        .eq("owner_user_id", actor.userId)
        .order("updated_at", { ascending: false }),
      admin
        .from("business_acquisition_review_assignments")
        .select(
          "listing_id,status,business_acquisition_listings!inner(id,title,listing_type,status,submitted_at)",
        )
        .eq("reviewer_user_id", actor.userId)
        .eq("status", "assigned"),
      admin
        .from("business_acquisition_inquiries")
        .select(
          "id,public_reference,listing_id,intent_summary,preferred_timeline,readiness_category,status,seller_response,created_at,updated_at",
        )
        .eq("buyer_user_id", actor.userId)
        .order("created_at", { ascending: false }),
    ]);
  const listingIds = (listings ?? []).map((x) => x.id);
  const { data: sellerInquiries } = listingIds.length
    ? await admin
        .from("business_acquisition_inquiries")
        .select(
          "id,public_reference,listing_id,intent_summary,preferred_timeline,readiness_category,status,seller_response,created_at,updated_at",
        )
        .in("listing_id", listingIds)
        .order("created_at", { ascending: false })
    : { data: [] };
  let reviewDetail = null;
  const reviewId = req.nextUrl.searchParams.get("reviewListingId") ?? "";
  if (uuidPattern.test(reviewId) && (await assigned(actor.userId, reviewId))) {
    const [{ data: listing }, { data: actions }, { data: reports }] =
      await Promise.all([
        admin
          .from("business_acquisition_listings")
          .select("*")
          .eq("id", reviewId)
          .maybeSingle(),
        admin
          .from("business_acquisition_moderation_actions")
          .select(
            "action,reason_code,seller_note,authority_evidence_reviewed,created_at",
          )
          .eq("listing_id", reviewId)
          .order("created_at", { ascending: false }),
        admin
          .from("business_acquisition_reports")
          .select("id,reason_category,details,status,created_at")
          .eq("listing_id", reviewId),
      ]);
    reviewDetail = { listing, actions: actions ?? [], reports: reports ?? [] };
  }
  return fulfillmentJson({
    ok: true,
    organizations: orgs,
    listings: listings ?? [],
    sellerInquiries: sellerInquiries ?? [],
    buyerInquiries: buyerInquiries ?? [],
    reviewQueue: assignments ?? [],
    reviewDetail,
    documentSharing: {
      enabled: false,
      reason:
        "Pending legal/privacy review, retention rules, secure object access, and access-audit approval.",
    },
  });
}

export async function POST(req: NextRequest) {
  if (!sameOriginWrite(req)) return fulfillmentError("invalid_origin", 403);
  if (requestTooLarge(req, 128 * 1024))
    return fulfillmentError("request_too_large", 413);
  const actor = await fulfillmentActor(req);
  if (!actor) return fulfillmentError("identity_link_required", 401);
  const limited = await enforceMutationRateLimit(req, "business_acquisition_mutation", actor.subject, 20, 60);
  if (limited) return limited;
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fulfillmentError("invalid_json", 400);
  }
  const admin = fulfillmentAdmin();
  if (body.action === "saveDraft") {
    const draft = acquisitionDraft(body);
    if (
      containsSensitive(
        draft.title,
        draft.summary,
        draft.assets_inclusions,
        draft.exclusions_summary,
        draft.obligations_summary,
        draft.transition_support,
      )
    )
      return fulfillmentError("sensitive_information_not_allowed", 422);
    const requestedOrg =
      typeof body.organizationId === "string" &&
      uuidPattern.test(body.organizationId)
        ? body.organizationId
        : null;
    if (
      requestedOrg &&
      !(await organizations(actor.userId)).some((x) => x.id === requestedOrg)
    )
      return fulfillmentError("organization_access_denied", 403);
    if (body.listingId) {
      const current = await own(actor.userId, body.listingId);
      if (!current || !editable.has(current.status))
        return fulfillmentError("listing_not_editable", 409);
      const saved = await admin
        .from("business_acquisition_listings")
        .update({
          ...draft,
          organization_id: requestedOrg ?? current.organization_id,
          updated_at: new Date().toISOString(),
        })
        .eq("id", current.id)
        .select("*")
        .single();
      if (saved.error) return fulfillmentError("listing_save_failed", 422);
      return fulfillmentJson({
        ok: true,
        confirmed: true,
        listing: saved.data,
      });
    }
    if (!completeAcquisition(draft))
      return fulfillmentError("listing_basics_required", 422);
    const created = await admin
      .from("business_acquisition_listings")
      .insert({
        owner_user_id: actor.userId,
        organization_id: requestedOrg,
        ...draft,
      })
      .select("*")
      .single();
    if (created.error) return fulfillmentError("listing_create_failed", 422);
    return fulfillmentJson(
      { ok: true, confirmed: true, listing: created.data },
      201,
    );
  }
  if (body.action === "submit") {
    const listing = await own(actor.userId, body.listingId);
    if (!listing || !editable.has(listing.status))
      return fulfillmentError("listing_not_editable", 409);
    if (!completeAcquisition(listing))
      return fulfillmentError("listing_incomplete", 422);
    if (body.confirmAccurate !== true || body.confirmNoSensitiveData !== true)
      return fulfillmentError("submission_confirmation_required", 428);
    const now = new Date().toISOString();
    await admin
      .from("business_acquisition_listings")
      .update({
        status: "submitted",
        moderation_status: "pending",
        authority_verification_status: "pending_review",
        submitted_at: now,
        updated_at: now,
      })
      .eq("id", listing.id);
    await admin
      .from("business_acquisition_status_history")
      .insert({
        listing_id: listing.id,
        from_status: listing.status,
        to_status: "submitted",
        actor_user_id: actor.userId,
      });
    return fulfillmentJson({
      ok: true,
      confirmed: true,
      status: "submitted",
      listingId: listing.id,
    });
  }
  if (body.action === "moderate") {
    const id = typeof body.listingId === "string" ? body.listingId : "",
      action =
        typeof body.moderationAction === "string" ? body.moderationAction : "";
    if (
      !uuidPattern.test(id) ||
      !moderationActions.has(action) ||
      !(await assigned(actor.userId, id))
    )
      return fulfillmentError("review_assignment_required", 403);
    const { data: listing } = await admin
      .from("business_acquisition_listings")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (!listing) return fulfillmentError("listing_not_found", 404);
    const reason = clean(body.reasonCode, 80),
      note = clean(body.sellerNote, 1000);
    if (!reason || !note)
      return fulfillmentError("moderation_reason_required", 400);
    if (
      ["approve", "publish"].includes(action) &&
      body.authorityEvidenceReviewed !== true
    )
      return fulfillmentError("authority_review_required", 428);
    const next = (
        {
          under_review: "under_review",
          changes_required: "changes_required",
          approve: "approved",
          publish: "published",
          pause: "paused",
          reject: "rejected",
          archive: "archived",
        } as Record<string, string>
      )[action],
      moderation = (
        {
          under_review: "pending",
          changes_required: "changes_required",
          approve: "approved",
          publish: "approved",
          pause: "suspended",
          reject: "rejected",
          archive: "approved",
        } as Record<string, string>
      )[action],
      now = new Date().toISOString();
    await admin
      .from("business_acquisition_moderation_actions")
      .insert({
        listing_id: id,
        moderator_user_id: actor.userId,
        action,
        reason_code: reason,
        seller_note: note,
        private_note: clean(body.privateNote),
        authority_evidence_reviewed: body.authorityEvidenceReviewed === true,
      });
    await admin
      .from("business_acquisition_listings")
      .update({
        status: next,
        moderation_status: moderation,
        authority_verification_status: ["approve", "publish"].includes(action)
          ? "reviewed"
          : listing.authority_verification_status,
        published_at: action === "publish" ? now : listing.published_at,
        updated_at: now,
      })
      .eq("id", id);
    await admin
      .from("business_acquisition_status_history")
      .insert({
        listing_id: id,
        from_status: listing.status,
        to_status: next,
        actor_user_id: actor.userId,
        reason_code: reason,
      });
    if (action === "publish")
      await admin
        .from("business_acquisition_public_profiles")
        .upsert({
          listing_id: id,
          public_slug: `business-${id.replaceAll("-", "").slice(0, 16)}`,
          listing_type: listing.listing_type,
          title: listing.title,
          summary: listing.summary,
          industry: listing.industry,
          location_level: listing.location_level,
          location_name: listing.location_name,
          reason_category: listing.reason_category,
          assets_inclusions: listing.assets_inclusions,
          exclusions_summary: listing.exclusions_summary,
          obligations_disclosure: listing.obligations_summary,
          asking_structure: listing.asking_structure,
          asking_min_minor: listing.asking_min_minor,
          asking_max_minor: listing.asking_max_minor,
          transition_support: listing.transition_support,
          due_diligence_status: listing.due_diligence_status,
          authority_verification_status: "reviewed",
          verification_disclosure:
            "Authority evidence reviewed under the current platform process. This does not verify valuation, obligations, profitability, transferability, or transaction outcome.",
          published: true,
          published_at: now,
          updated_at: now,
        });
    else if (["pause", "reject", "archive"].includes(action))
      await admin
        .from("business_acquisition_public_profiles")
        .update({ published: false, updated_at: now })
        .eq("listing_id", id);
    return fulfillmentJson({
      ok: true,
      confirmed: true,
      status: next,
      published: action === "publish",
    });
  }
  if (body.action === "inquire") {
    const id = typeof body.listingId === "string" ? body.listingId : "",
      intent = clean(body.intentSummary);
    if (
      !uuidPattern.test(id) ||
      intent.length < 20 ||
      containsSensitive(intent)
    )
      return fulfillmentError("invalid_inquiry", 422);
    const { data: published } = await admin
      .from("business_acquisition_public_profiles")
      .select("listing_id")
      .eq("listing_id", id)
      .eq("published", true)
      .maybeSingle();
    if (!published) return fulfillmentError("listing_unavailable", 404);
    const readiness =
        typeof body.readinessCategory === "string" &&
        [
          "exploring",
          "preparing_advisers",
          "funding_plan_in_progress",
          "ready_for_initial_review",
        ].includes(body.readinessCategory)
          ? body.readinessCategory
          : "exploring",
      org =
        typeof body.buyerOrganizationId === "string" &&
        uuidPattern.test(body.buyerOrganizationId) &&
        (await organizations(actor.userId)).some(
          (x) => x.id === body.buyerOrganizationId,
        )
          ? body.buyerOrganizationId
          : null;
    const result = await admin
      .from("business_acquisition_inquiries")
      .insert({
        listing_id: id,
        buyer_user_id: actor.userId,
        buyer_organization_id: org,
        intent_summary: intent,
        preferred_timeline: clean(body.preferredTimeline, 200),
        readiness_category: readiness,
      })
      .select("id,public_reference,status")
      .single();
    if (result.error) return fulfillmentError("inquiry_failed", 409);
    return fulfillmentJson(
      { ok: true, confirmed: true, inquiry: result.data },
      201,
    );
  }
  if (body.action === "respondInquiry") {
    const id = typeof body.inquiryId === "string" ? body.inquiryId : "",
      status = typeof body.status === "string" ? body.status : "";
    if (
      !uuidPattern.test(id) ||
      !["acknowledged", "declined", "closed"].includes(status)
    )
      return fulfillmentError("invalid_inquiry_response", 400);
    const { data: inquiry } = await admin
      .from("business_acquisition_inquiries")
      .select("id,listing_id")
      .eq("id", id)
      .maybeSingle();
    if (!inquiry || !(await own(actor.userId, inquiry.listing_id)))
      return fulfillmentError("seller_access_required", 403);
    await admin
      .from("business_acquisition_inquiries")
      .update({
        status,
        seller_response: clean(body.sellerResponse, 1000),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);
    return fulfillmentJson({ ok: true, confirmed: true, status });
  }
  if (body.action === "report") {
    const id = typeof body.listingId === "string" ? body.listingId : "",
      reason =
        typeof body.reasonCategory === "string" ? body.reasonCategory : "",
      details = clean(body.details);
    if (
      !uuidPattern.test(id) ||
      !reportTypes.has(reason) ||
      details.length < 20 ||
      containsSensitive(details)
    )
      return fulfillmentError("invalid_report", 422);
    const { data: published } = await admin
      .from("business_acquisition_public_profiles")
      .select("listing_id")
      .eq("listing_id", id)
      .eq("published", true)
      .maybeSingle();
    if (!published) return fulfillmentError("listing_unavailable", 404);
    const result = await admin
      .from("business_acquisition_reports")
      .upsert(
        {
          listing_id: id,
          reporter_user_id: actor.userId,
          reason_category: reason,
          details,
          status: "open",
        },
        { onConflict: "listing_id,reporter_user_id,reason_category" },
      )
      .select("id,status")
      .single();
    if (result.error) return fulfillmentError("report_failed", 409);
    return fulfillmentJson(
      { ok: true, confirmed: true, report: result.data },
      201,
    );
  }
  return fulfillmentError("unsupported_action", 400);
}
export const dynamic = "force-dynamic";
