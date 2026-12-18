import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { fulfillmentActor, requestTooLarge, sameOriginWrite } from "@/lib/fulfillment/request";
import { readJsonBodyLimited } from "@/lib/fulfillment/body-limit";
import { fulfillmentAdmin } from "@/lib/fulfillment/admin";
import { fulfillmentError, fulfillmentJson } from "@/lib/fulfillment/responses";
import { enforceMutationRateLimit } from "@/lib/fulfillment/rate-limit";
import { text } from "@/lib/fulfillment/brand-owner";
const decisions = new Set([
    "more_information_required",
    "approved_for_pilot",
    "suspended",
    "expired",
    "rejected",
  ]),
  dimensions = new Set([
    "profile_completeness",
    "identity_verification",
    "organization_verification",
    "capability_review",
    "program_accreditation",
  ]);
async function authority(userId: string) {
  const a = fulfillmentAdmin(),
    [{ data: roles }, { data: scopes }] = await Promise.all([
      a
        .from("platform_role_assignments")
        .select("role,status")
        .eq("user_id", userId)
        .eq("status", "active"),
      a
        .from("fulfillment_reviewer_scopes")
        .select("*")
        .eq("reviewer_user_id", userId)
        .eq("status", "active"),
    ]);
  return {
    roles: roles ?? [],
    scopes: scopes ?? [],
    admin: (roles ?? []).some((x) =>
      ["operations_admin", "security_admin"].includes(x.role),
    ),
    reviewer: (roles ?? []).some((x) =>
      [
        "application_reviewer",
        "accreditation_reviewer",
        "operations_admin",
        "security_admin",
      ].includes(x.role),
    ),
  };
}
async function scopedApplication(userId: string, id: string) {
  const a = fulfillmentAdmin(),
    auth = await authority(userId);
  if (!auth.reviewer) return null;
  const { data: app } = await a
    .from("fulfillment_applications")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (!app) return null;
  if (auth.admin) return app;
  const { data: assignment } = await a
    .from("application_review_assignments")
    .select("id")
    .eq("application_id", id)
    .eq("reviewer_user_id", userId)
    .in("status", ["assigned", "accepted"])
    .maybeSingle();
  if (!assignment) return null;
  const { data: areas } = await a
    .from("application_service_areas")
    .select("area_name,coverage_level")
    .eq("application_id", id);
  return auth.scopes.some(
    (s) =>
      s.role_scope === app.role &&
      (s.geography_level === "national" ||
        (areas ?? []).some((x) => s.geography_names.includes(x.area_name))),
  )
    ? app
    : null;
}
export async function GET(req: NextRequest) {
  const actor = await fulfillmentActor(req);
  if (!actor) return fulfillmentError("identity_link_required", 401);
  const a = fulfillmentAdmin(),
    auth = await authority(actor.userId);
  if (!auth.reviewer) return fulfillmentError("reviewer_role_required", 403);
  const { data: assignments } = await a
    .from("application_review_assignments")
    .select(
      "application_id,review_scope,status,assigned_at,fulfillment_applications(id,reference_number,role,status,created_by,organization_id,submitted_at)",
    )
    .eq("reviewer_user_id", actor.userId)
    .in("status", ["assigned", "accepted"]);
  const visible = [];
  for (const x of assignments ?? []) {
    if (await scopedApplication(actor.userId, x.application_id))
      visible.push(x);
  }
  const visibleIds = visible.map((x: any) => x.application_id),
    safeIds = visibleIds.length
      ? visibleIds
      : ["00000000-0000-0000-0000-000000000000"];
  const [
    { data: dimensionsData },
    { data: areas },
    { data: evidence },
    { data: statusHistory },
    { data: cases },
    { data: changes },
    { data: approvals },
  ] = await Promise.all([
    a
      .from("application_review_dimensions")
      .select("*")
      .in("application_id", safeIds),
    a
      .from("application_service_areas")
      .select("application_id,coverage_level,area_name,requested,approved")
      .in("application_id", safeIds),
    a
      .from("application_evidence")
      .select(
        "id,application_id,evidence_type,original_filename,content_type,byte_size,review_status,created_at",
      )
      .in("application_id", safeIds),
    a
      .from("fulfillment_application_status_history")
      .select(
        "application_id,from_status,to_status,reason_code,reason_note,created_at",
      )
      .in("application_id", safeIds)
      .order("created_at", { ascending: false }),
    a
      .from("fulfillment_reconciliation_cases")
      .select("*")
      .or(
        `assigned_to.eq.${actor.userId}${auth.admin ? ",assigned_to.is.null" : ""}`,
      )
      .order("created_at", { ascending: false }),
    a
      .from("high_impact_change_requests")
      .select("*")
      .in("status", ["pending", "approved"])
      .order("requested_at", { ascending: false }),
    a
      .from("high_impact_change_approvals")
      .select("*")
      .eq("reviewer_user_id", actor.userId),
  ]);
  return fulfillmentJson({
    ok: true,
    authority: auth,
    assignments: visible,
    dimensions: dimensionsData ?? [],
    serviceAreas: areas ?? [],
    evidence: evidence ?? [],
    statusHistory: statusHistory ?? [],
    reconciliationCases: cases ?? [],
    highImpactRequests: auth.admin ? (changes ?? []) : [],
    myApprovals: approvals ?? [],
    separationOfDuties:
      "High-risk stock, fee, payment, refund, commission, and status changes require evidence, a reason code, and two independent approvals.",
  });
}
export async function POST(req: NextRequest) {
  if (!sameOriginWrite(req)) return fulfillmentError("invalid_origin", 403);
  if (requestTooLarge(req)) return fulfillmentError("request_too_large", 413);
  const actor = await fulfillmentActor(req);
  if (!actor) return fulfillmentError("identity_link_required", 401);
  const limited = await enforceMutationRateLimit(req, "reviewer_mutation", actor.subject, 40, 60);
  if (limited) return limited;
  const parsed = await readJsonBodyLimited(req, 64 * 1024);
  if (!parsed.ok) return fulfillmentError(parsed.error, parsed.error === "request_too_large" ? 413 : 400);
  const body = parsed.value as any;
  if (!body) return fulfillmentError("invalid_json", 400);
  const a = fulfillmentAdmin(),
    auth = await authority(actor.userId),
    action = String(body.action || "");
  if (!auth.reviewer) return fulfillmentError("reviewer_role_required", 403);
  if (action === "reviewDimension") {
    const app = await scopedApplication(
        actor.userId,
        String(body.applicationId || ""),
      ),
      dimension = String(body.dimension || ""),
      status = String(body.status || "");
    if (
      !app ||
      !dimensions.has(dimension) ||
      ![
        "not_started",
        "in_review",
        "passed",
        "correction_required",
        "failed",
        "expired",
      ].includes(status)
    )
      return fulfillmentError("review_scope_required", 403);
    if (
      dimension === "program_accreditation" &&
      !auth.scopes.some((x) => x.can_accredit) &&
      !auth.admin
    )
      return fulfillmentError("accreditation_scope_required", 403);
    const row = await a
      .from("application_review_dimensions")
      .upsert(
        {
          application_id: app.id,
          dimension,
          status,
          user_visible_reason: text(body.userVisibleReason, 1000),
          internal_reason: text(body.internalReason, 1000),
          reviewed_by: actor.userId,
          reviewed_at: new Date().toISOString(),
        },
        { onConflict: "application_id,dimension" },
      )
      .select()
      .single();
    await a.from("audit_events").insert({
      actor_user_id: actor.userId,
      actor_type: "reviewer",
      action: "fulfillment.review_dimension",
      entity_type: "fulfillment_application",
      entity_id: app.id,
      correlation_id: randomUUID(),
      source_system: "negosyodepot",
      changed_fields: [dimension],
      safe_metadata: { status },
    });
    return fulfillmentJson({ ok: true, confirmed: true, review: row.data });
  }
  if (action === "decideApplication") {
    const app = await scopedApplication(
        actor.userId,
        String(body.applicationId || ""),
      ),
      decision = String(body.decision || "");
    if (
      !app ||
      !decisions.has(decision) ||
      !text(body.userVisibleReason, 1000) ||
      !text(body.internalReason, 1000)
    )
      return fulfillmentError("decision_requirements_missing", 422);
    if (
      ["approved_for_pilot"].includes(decision) &&
      !(
        await a
          .from("application_review_dimensions")
          .select("dimension")
          .eq("application_id", app.id)
          .eq("status", "passed")
      ).data?.some((x) => x.dimension === "capability_review")
    )
      return fulfillmentError("capability_review_required", 428);
    await a
      .from("fulfillment_applications")
      .update({
        status: decision,
        decided_at: new Date().toISOString(),
        private_notes: text(body.internalReason, 1000),
      })
      .eq("id", app.id);
    await a.from("fulfillment_application_status_history").insert({
      application_id: app.id,
      from_status: app.status,
      to_status: decision,
      reason_code: text(body.reasonCode, 80) || decision,
      reason_note: text(body.userVisibleReason, 1000),
      actor_user_id: actor.userId,
      correlation_id: randomUUID(),
    });
    return fulfillmentJson({ ok: true, confirmed: true, status: decision });
  }
  if (action === "proposeHighImpact") {
    if (!auth.admin) return fulfillmentError("operations_admin_required", 403);
    const evidence = Array.isArray(body.evidenceReferences)
      ? body.evidenceReferences.map((x: any) => text(x, 300)).filter(Boolean)
      : [];
    if (
      ![
        "stock",
        "fee",
        "payment",
        "refund",
        "commission",
        "application_status",
      ].includes(body.changeDomain) ||
      !text(body.reasonCode, 80) ||
      !evidence.length
    )
      return fulfillmentError("high_impact_evidence_required", 422);
    const row = await a
      .from("high_impact_change_requests")
      .insert({
        transaction_id: body.transactionId || null,
        change_domain: body.changeDomain,
        target_type: text(body.targetType, 80),
        target_id: body.targetId || null,
        proposed_change: body.proposedChange || {},
        reason_code: text(body.reasonCode, 80),
        evidence_references: evidence,
        requested_by: actor.userId,
      })
      .select()
      .single();
    return fulfillmentJson(
      { ok: true, confirmed: true, request: row.data },
      201,
    );
  }
  if (action === "approveHighImpact") {
    if (!auth.admin) return fulfillmentError("operations_admin_required", 403);
    const { data: r } = await a
      .from("high_impact_change_requests")
      .select("*")
      .eq("id", body.requestId)
      .eq("status", "pending")
      .maybeSingle();
    if (!r || r.requested_by === actor.userId || body.conflictChecked !== true)
      return fulfillmentError("separation_of_duties_required", 403);
    await a.from("high_impact_change_approvals").insert({
      request_id: r.id,
      reviewer_user_id: actor.userId,
      decision: body.decision === "reject" ? "reject" : "approve",
      conflict_checked: true,
      conflict_note: text(body.conflictNote, 500),
    });
    const { data: votes } = await a
      .from("high_impact_change_approvals")
      .select("decision")
      .eq("request_id", r.id);
    const rejected = (votes ?? []).some((x) => x.decision === "reject"),
      approved =
        (votes ?? []).filter((x) => x.decision === "approve").length >=
        r.required_approvals;
    await a
      .from("high_impact_change_requests")
      .update({
        status: rejected ? "rejected" : approved ? "approved" : "pending",
        decided_at: rejected || approved ? new Date().toISOString() : null,
      })
      .eq("id", r.id);
    return fulfillmentJson({
      ok: true,
      confirmed: true,
      status: rejected ? "rejected" : approved ? "approved" : "pending",
      approvalCount: (votes ?? []).length,
    });
  }
  return fulfillmentError("unsupported_action", 400);
}
export const dynamic = "force-dynamic";
