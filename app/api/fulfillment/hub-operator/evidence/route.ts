import { createHash, randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { fulfillmentAdmin } from "@/lib/fulfillment/admin";
import { fulfillmentConfig } from "@/lib/fulfillment/config";
import { fulfillmentActor, requestTooLarge, sameOriginWrite } from "@/lib/fulfillment/request";
import { fulfillmentError, fulfillmentJson } from "@/lib/fulfillment/responses";
import { text, uuidPattern } from "@/lib/fulfillment/brand-owner";
import { evidenceTypes, validateEvidenceContent } from "@/lib/fulfillment/upload-validation";
import { enforceRateLimit } from "@/lib/fulfillment/rate-limit";


export async function GET(req: NextRequest) {
  if (!fulfillmentConfig().enabled) return fulfillmentError("fulfillment_disabled", 503);
  const actor = await fulfillmentActor(req);
  if (!actor) return fulfillmentError("identity_link_required", 401);
  const evidenceId = req.nextUrl.searchParams.get("evidenceId") ?? "";
  if (!uuidPattern.test(evidenceId)) return fulfillmentError("invalid_evidence", 400);
  const admin = fulfillmentAdmin();
  const { data: evidence } = await admin.from("application_evidence").select("id,application_id,object_path,original_filename,content_type").eq("id", evidenceId).maybeSingle();
  if (!evidence) return fulfillmentError("evidence_not_found", 404);
  const [{ data: application }, { data: assignment }] = await Promise.all([
    admin.from("fulfillment_applications").select("created_by,role").eq("id", evidence.application_id).maybeSingle(),
    admin.from("application_review_assignments").select("application_id").eq("application_id", evidence.application_id).eq("reviewer_user_id", actor.userId).eq("status", "assigned").maybeSingle(),
  ]);
  if (!application || application.role !== "hub_operator" || (application.created_by !== actor.userId && !assignment)) return fulfillmentError("evidence_access_denied", 403);
  const signed = await admin.storage.from("fulfillment-evidence").createSignedUrl(evidence.object_path, 60, { download: evidence.original_filename });
  if (signed.error || !signed.data?.signedUrl) return fulfillmentError("signed_access_failed", 500);
  await admin.from("audit_events").insert({ actor_user_id: actor.userId, actor_type: assignment ? "reviewer" : "member", action: "hub_evidence.signed_access", entity_type: "application_evidence", entity_id: evidence.id, correlation_id: randomUUID(), source_system: "negosyodepot", changed_fields: [], safe_metadata: { expiresInSeconds: 60 } });
  return fulfillmentJson({ ok: true, confirmed: true, url: signed.data.signedUrl, expiresInSeconds: 60, filename: evidence.original_filename });
}

export async function POST(req: NextRequest) {
  if (!sameOriginWrite(req)) return fulfillmentError("invalid_origin", 403);
  if (requestTooLarge(req, 11 * 1024 * 1024)) return fulfillmentError("evidence_too_large", 413);
  if (!fulfillmentConfig().enabled) return fulfillmentError("fulfillment_disabled", 503);
  const actor = await fulfillmentActor(req);
  if (!actor) return fulfillmentError("identity_link_required", 401);
  try {
    const limit = await enforceRateLimit(req, "evidence_upload", 10, 60, actor.subject);
    if (!limit.allowed) return fulfillmentError("rate_limit_exceeded", 429, { retryAfter: limit.retryAfter });
  } catch { return fulfillmentError("rate_limit_unavailable", 503); }
  let form: FormData; try { form = await req.formData(); } catch { return fulfillmentError("invalid_form_data", 400); }
  const applicationId = String(form.get("applicationId") ?? ""), evidenceType = text(form.get("evidenceType"), 80), file = form.get("file");
  if (!uuidPattern.test(applicationId) || !evidenceType || !(file instanceof File)) return fulfillmentError("invalid_evidence", 400);
  if (!evidenceTypes.has(file.type) || file.size < 1 || file.size > 10 * 1024 * 1024) return fulfillmentError("unsupported_evidence", 400);
  const admin = fulfillmentAdmin();
  const { data: application } = await admin.from("fulfillment_applications").select("id,status").eq("id", applicationId).eq("created_by", actor.userId).eq("role", "hub_operator").in("status", ["draft", "more_information_required"]).maybeSingle();
  if (!application) return fulfillmentError("application_not_editable", 409);
  const bytes = Buffer.from(await file.arrayBuffer());
  const validation = validateEvidenceContent(file, bytes);
  if (!validation.ok) return fulfillmentError(validation.error, 415);
  const safeName = file.name.replace(/[^A-Za-z0-9._-]/g, "-").slice(-120) || "evidence";
  const objectPath = `${actor.userId}/${applicationId}/${randomUUID()}-${safeName}`;
  const uploaded = await admin.storage.from("fulfillment-evidence").upload(objectPath, bytes, { contentType: file.type, upsert: false });
  if (uploaded.error) return fulfillmentError("evidence_upload_failed", 500);
  const metadata = await admin.from("application_evidence").insert({ application_id: applicationId, uploaded_by: actor.userId, object_path: objectPath, evidence_type: evidenceType, original_filename: file.name.slice(0, 255), content_type: file.type, byte_size: file.size, sha256: createHash("sha256").update(bytes).digest("hex"), review_status: "pending" }).select("id,evidence_type,original_filename,content_type,byte_size,review_status,created_at").single();
  if (metadata.error) { await admin.storage.from("fulfillment-evidence").remove([objectPath]); return fulfillmentError("evidence_record_failed", 500); }
  return fulfillmentJson({ ok: true, confirmed: true, evidence: metadata.data }, 201);
}

export const dynamic = "force-dynamic";
