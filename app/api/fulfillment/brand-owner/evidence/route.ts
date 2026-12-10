import { createHash, randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { fulfillmentAdmin } from "@/lib/fulfillment/admin";
import { fulfillmentConfig } from "@/lib/fulfillment/config";
import { fulfillmentActor, requestTooLarge, sameOriginWrite } from "@/lib/fulfillment/request";
import { fulfillmentError, fulfillmentJson } from "@/lib/fulfillment/responses";
import { text, uuidPattern } from "@/lib/fulfillment/brand-owner";
import { evidenceTypes, validateEvidenceContent } from "@/lib/fulfillment/upload-validation";
import { enforceRateLimit } from "@/lib/fulfillment/rate-limit";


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
  let form: FormData;
  try { form = await req.formData(); } catch { return fulfillmentError("invalid_form_data", 400); }
  const applicationId = String(form.get("applicationId") ?? "");
  const evidenceType = text(form.get("evidenceType"), 80);
  const file = form.get("file");
  if (!uuidPattern.test(applicationId) || !evidenceType || !(file instanceof File)) return fulfillmentError("invalid_evidence", 400);
  if (!evidenceTypes.has(file.type) || file.size < 1 || file.size > 10 * 1024 * 1024) return fulfillmentError("unsupported_evidence", 400);
  const admin = fulfillmentAdmin();
  const { data: application } = await admin.from("fulfillment_applications").select("id,status").eq("id", applicationId).eq("created_by", actor.userId).eq("role", "brand_owner").in("status", ["draft", "more_information_required"]).maybeSingle();
  if (!application) return fulfillmentError("application_not_editable", 409);
  const bytes = Buffer.from(await file.arrayBuffer());
  const validation = validateEvidenceContent(file, bytes);
  if (!validation.ok) return fulfillmentError(validation.error, 415);
  const safeName = file.name.replace(/[^A-Za-z0-9._-]/g, "-").slice(-120) || "evidence";
  const objectPath = `${actor.userId}/${applicationId}/${randomUUID()}-${safeName}`;
  const uploaded = await admin.storage.from("fulfillment-evidence").upload(objectPath, bytes, { contentType: file.type, upsert: false });
  if (uploaded.error) return fulfillmentError("evidence_upload_failed", 500);
  const metadata = await admin.from("application_evidence").insert({ application_id: applicationId, uploaded_by: actor.userId, object_path: objectPath, evidence_type: evidenceType, original_filename: file.name.slice(0, 255), content_type: file.type, byte_size: file.size, sha256: createHash("sha256").update(bytes).digest("hex"), review_status: "pending" }).select("id,evidence_type,original_filename,content_type,byte_size,review_status,created_at").single();
  if (metadata.error) {
    await admin.storage.from("fulfillment-evidence").remove([objectPath]);
    return fulfillmentError("evidence_record_failed", 500);
  }
  return fulfillmentJson({ ok: true, confirmed: true, evidence: metadata.data }, 201);
}

export const dynamic = "force-dynamic";
