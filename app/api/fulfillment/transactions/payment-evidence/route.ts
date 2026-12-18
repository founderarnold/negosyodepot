import { createHash, randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { fulfillmentAdmin } from "@/lib/fulfillment/admin";
import {
  fulfillmentActor,
  requestTooLarge,
  sameOriginWrite,
} from "@/lib/fulfillment/request";
import { fulfillmentError, fulfillmentJson } from "@/lib/fulfillment/responses";
import { transactionAccess } from "@/lib/fulfillment/transaction-layer";
import { uuidPattern } from "@/lib/fulfillment/brand-owner";
import { evidenceTypes, validateEvidenceContent } from "@/lib/fulfillment/upload-validation";
import { enforceRateLimit } from "@/lib/fulfillment/rate-limit";
export async function GET(req: NextRequest) {
  const actor = await fulfillmentActor(req);
  if (!actor) return fulfillmentError("identity_link_required", 401);
  const id = req.nextUrl.searchParams.get("evidenceId") ?? "";
  if (!uuidPattern.test(id)) return fulfillmentError("invalid_evidence", 400);
  const admin = fulfillmentAdmin(),
    { data: e } = await admin
      .from("payment_evidence")
      .select(
        "id,declaration_id,object_path,original_filename,payment_declarations!inner(transaction_id)",
      )
      .eq("id", id)
      .maybeSingle();
  const tx = (e?.payment_declarations as any)?.transaction_id;
  if (!e || !tx || !(await transactionAccess(actor.userId, tx)))
    return fulfillmentError("evidence_access_denied", 403);
  const signed = await admin.storage
    .from("fulfillment-payment-evidence")
    .createSignedUrl(e.object_path, 60, { download: e.original_filename });
  if (!signed.data?.signedUrl)
    return fulfillmentError("signed_access_failed", 500);
  await admin.from("audit_events").insert({
    actor_user_id: actor.userId,
    actor_type: "member",
    action: "payment_evidence.signed_access",
    entity_type: "payment_evidence",
    entity_id: e.id,
    correlation_id: randomUUID(),
    source_system: "negosyodepot",
    safe_metadata: { expiresInSeconds: 60 },
  });
  return fulfillmentJson({
    ok: true,
    confirmed: true,
    url: signed.data.signedUrl,
    expiresInSeconds: 60,
    filename: e.original_filename,
  });
}
export async function POST(req: NextRequest) {
  if (!sameOriginWrite(req)) return fulfillmentError("invalid_origin", 403);
  if (requestTooLarge(req, 11 * 1024 * 1024))
    return fulfillmentError("evidence_too_large", 413);
  const actor = await fulfillmentActor(req);
  if (!actor) return fulfillmentError("identity_link_required", 401);
  try {
    const limit = await enforceRateLimit(req, "payment_evidence_upload", 6, 60, actor.subject);
    if (!limit.allowed) return fulfillmentError("rate_limit_exceeded", 429, { retryAfter: limit.retryAfter });
  } catch { return fulfillmentError("rate_limit_unavailable", 503); }
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fulfillmentError("invalid_form_data", 400);
  }
  const declarationId = String(form.get("declarationId") ?? ""),
    file = form.get("file");
  if (
    !uuidPattern.test(declarationId) ||
    !(file instanceof File) ||
    !evidenceTypes.has(file.type) ||
    file.size < 1 ||
    file.size > 10 * 1024 * 1024
  )
    return fulfillmentError("invalid_evidence", 400);
  const admin = fulfillmentAdmin(),
    { data: d } = await admin
      .from("payment_declarations")
      .select("id,transaction_id,declared_by")
      .eq("id", declarationId)
      .maybeSingle();
  if (
    !d ||
    d.declared_by !== actor.userId ||
    !(await transactionAccess(actor.userId, d.transaction_id))
  )
    return fulfillmentError("evidence_access_denied", 403);
  const bytes = Buffer.from(await file.arrayBuffer());
  const validation = validateEvidenceContent(file, bytes);
  if (!validation.ok) return fulfillmentError(validation.error, 415);
  const
    name = file.name.replace(/[^A-Za-z0-9._-]/g, "-").slice(-120) || "evidence",
    path = `${actor.userId}/${d.transaction_id}/${declarationId}/${randomUUID()}-${name}`,
    uploaded = await admin.storage
      .from("fulfillment-payment-evidence")
      .upload(path, bytes, { contentType: file.type, upsert: false });
  if (uploaded.error) return fulfillmentError("evidence_upload_failed", 500);
  const saved = await admin
    .from("payment_evidence")
    .insert({
      declaration_id: declarationId,
      uploaded_by: actor.userId,
      object_path: path,
      original_filename: file.name.slice(0, 255),
      content_type: file.type,
      byte_size: file.size,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    })
    .select("id,original_filename,review_status,created_at")
    .single();
  if (saved.error) {
    await admin.storage.from("fulfillment-payment-evidence").remove([path]);
    return fulfillmentError("evidence_record_failed", 500);
  }
  return fulfillmentJson(
    { ok: true, confirmed: true, evidence: saved.data },
    201,
  );
}
export const dynamic = "force-dynamic";
