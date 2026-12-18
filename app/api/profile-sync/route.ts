import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { fulfillmentAdmin } from "@/lib/fulfillment/admin";
import { fulfillmentActor, requestTooLarge, sameOriginWrite } from "@/lib/fulfillment/request";
import { fulfillmentError, fulfillmentJson } from "@/lib/fulfillment/responses";
import { enforceMutationRateLimit } from "@/lib/fulfillment/rate-limit";
import { PROFILE_SYNC_CONSENT_VERSION, PROFILE_SYNC_PURPOSE, fieldDefinition, profileFields, safeValue, validSelection } from "@/lib/profile-sync/contract";
import { retrieveAuthorizedFlameProfile } from "@/lib/profile-sync/provider";

const compare = async (req: NextRequest) => {
  const actor = await fulfillmentActor(req);
  if (!actor) return fulfillmentError("sign_in_or_identity_link_required", 401);
  const source = await retrieveAuthorizedFlameProfile(actor.session);
  if (!source.ok) return fulfillmentError(source.code, source.status);
  const admin = fulfillmentAdmin();
  const [{ data: projections, error }, { data: consents }, { data: lastRun }] = await Promise.all([
    admin.from("profile_field_projections").select("field_name,field_value,destination_visibility,is_published,source_version,synced_at").eq("user_id", actor.userId).is("organization_id", null),
    admin.from("profile_sync_consents").select("id,consent_version,approved_fields,field_visibility,granted_at,revoked_at").eq("user_id", actor.userId).eq("source_system", "flameph").eq("destination_system", "negosyodepot").is("revoked_at", null).maybeSingle(),
    admin.from("profile_sync_runs").select("status,finished_at,attempt_count,safe_result").eq("user_id", actor.userId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (error) return fulfillmentError("profile_sync_read_failed", 500);
  const current = new Map((projections ?? []).map((row) => [row.field_name, row]));
  return fulfillmentJson({
    ok: true,
    confirmed: true,
    providerMode: source.mode,
    consentVersion: PROFILE_SYNC_CONSENT_VERSION,
    purpose: PROFILE_SYNC_PURPOSE,
    consent: consents ?? null,
    lastRun: lastRun ?? null,
    sourceVersion: source.profile.version,
    rows: profileFields.map((field) => {
      const row = current.get(field.name);
      return {
        name: field.name, label: field.label, reason: field.reason,
        sourceValue: safeValue(source.profile.values[field.name]),
        currentValue: safeValue(row?.field_value), proposedValue: safeValue(source.profile.values[field.name]),
        visibilities: field.visibilities, visibility: row?.destination_visibility ?? "private",
        published: Boolean(row?.is_published), expectedSyncedAt: row?.synced_at ?? null,
        readOnlySource: true,
      };
    }),
  });
};

export async function GET(req: NextRequest) { return compare(req); }

export async function POST(req: NextRequest) {
  if (!sameOriginWrite(req)) return fulfillmentError("invalid_origin", 403);
  if (requestTooLarge(req, 32 * 1024)) return fulfillmentError("request_too_large", 413);
  const actor = await fulfillmentActor(req);
  if (!actor) return fulfillmentError("sign_in_or_identity_link_required", 401);
  const limited = await enforceMutationRateLimit(req, "profile_sync_mutation", actor.subject, 10, 300);
  if (limited) return limited;
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return fulfillmentError("invalid_json", 400); }
  const admin = fulfillmentAdmin();

  if (body.action === "withdraw") {
    const now = new Date().toISOString();
    const { data: consent, error } = await admin.from("profile_sync_consents").update({ revoked_at: now }).eq("user_id", actor.userId).eq("source_system", "flameph").is("revoked_at", null).select("id").maybeSingle();
    if (error) return fulfillmentError("consent_withdrawal_failed", 500);
    await admin.from("profile_field_projections").update({ is_published: false, unpublished_at: now }).eq("user_id", actor.userId).eq("is_published", true);
    await admin.from("audit_events").insert({ actor_user_id: actor.userId, actor_type: "member", action: "profile_sync.consent_withdrawn", entity_type: "profile_sync_consent", entity_id: consent?.id ?? null, correlation_id: randomUUID(), source_system: "negosyodepot", consent_version: PROFILE_SYNC_CONSENT_VERSION, changed_fields: [], safe_metadata: { futureSyncDisabled: true, eligibleFieldsUnpublished: true } });
    return fulfillmentJson({ ok: true, confirmed: true, consentWithdrawn: true, eligibleFieldsUnpublished: true });
  }

  if (body.action !== "sync") return fulfillmentError("unsupported_action", 400);
  if (body.consentVersion !== PROFILE_SYNC_CONSENT_VERSION) return fulfillmentError("consent_version_changed", 409);
  if (typeof body.idempotencyKey !== "string" || !/^[A-Za-z0-9_-]{16,100}$/.test(body.idempotencyKey)) return fulfillmentError("invalid_idempotency_key", 400);
  if (!Array.isArray(body.fields) || body.fields.length < 1 || body.fields.length > profileFields.length || !body.fields.every(validSelection)) return fulfillmentError("invalid_field_selection", 400);
  const selections = body.fields as Array<{ name: string; visibility: string; expectedSyncedAt?: string | null }>;
  if (new Set(selections.map((item) => item.name)).size !== selections.length) return fulfillmentError("duplicate_field_selection", 400);

  const duplicate = await admin.from("profile_sync_runs").select("id,status,safe_result,changed_fields,finished_at").eq("user_id", actor.userId).eq("idempotency_key", body.idempotencyKey).maybeSingle();
  if (duplicate.data) return fulfillmentJson({ ok: true, confirmed: true, duplicate: true, run: duplicate.data });
  const source = await retrieveAuthorizedFlameProfile(actor.session);
  if (!source.ok) return fulfillmentError(source.code, source.status);

  const fields = selections.map((item) => item.name).sort();
  const visibility = Object.fromEntries(selections.map((item) => [item.name, item.visibility]));
  let { data: consent } = await admin.from("profile_sync_consents").select("id,consent_version,approved_fields,field_visibility").eq("user_id", actor.userId).eq("source_system", "flameph").eq("destination_system", "negosyodepot").is("revoked_at", null).maybeSingle();
  const consentMatches = consent && consent.consent_version === PROFILE_SYNC_CONSENT_VERSION && JSON.stringify([...consent.approved_fields].sort()) === JSON.stringify(fields) && JSON.stringify(consent.field_visibility) === JSON.stringify(visibility);
  if (!consentMatches) {
    if (body.explicitConsent !== true) return fulfillmentError("explicit_consent_required", 428);
    if (consent) await admin.from("profile_sync_consents").update({ revoked_at: new Date().toISOString() }).eq("id", consent.id);
    const created = await admin.from("profile_sync_consents").insert({ user_id: actor.userId, source_system: "flameph", destination_system: "negosyodepot", purpose: PROFILE_SYNC_PURPOSE, consent_version: PROFILE_SYNC_CONSENT_VERSION, approved_fields: fields, field_visibility: visibility }).select("id,consent_version,approved_fields,field_visibility").single();
    if (created.error || !created.data) return fulfillmentError("consent_record_failed", 500);
    consent = created.data;
  }

  const correlationId = randomUUID();
  const started = new Date().toISOString();
  const run = await admin.from("profile_sync_runs").insert({ user_id: actor.userId, consent_id: consent!.id, source_system: "flameph", source_subject: actor.subject, source_version: source.profile.version, idempotency_key: body.idempotencyKey, status: "running", approved_fields: fields, attempt_count: 1, started_at: started }).select("id").single();
  if (run.error || !run.data) return fulfillmentError(run.error?.code === "23505" ? "sync_already_processing" : "sync_run_failed", run.error?.code === "23505" ? 409 : 500);

  const existingResult = await admin.from("profile_field_projections").select("id,field_name,synced_at").eq("user_id", actor.userId).is("organization_id", null).in("field_name", fields);
  const existing = new Map((existingResult.data ?? []).map((row) => [row.field_name, row]));
  const changed: string[] = [], conflicts: string[] = [];
  for (const selection of selections) {
    const current = existing.get(selection.name);
    if (current && selection.expectedSyncedAt !== current.synced_at) {
      conflicts.push(selection.name);
      await admin.from("field_sync_conflicts").insert({ sync_run_id: run.data.id, field_name: selection.name, source_version: source.profile.version, destination_version: current.synced_at });
      continue;
    }
    const payload = { consent_id: consent!.id, field_value: source.profile.values[selection.name as keyof typeof source.profile.values] ?? null, source_version: source.profile.version, destination_visibility: selection.visibility, is_published: ["members", "public"].includes(selection.visibility), source_updated_at: source.profile.updatedAt, synced_at: started, unpublished_at: null };
    const result = current
      ? await admin.from("profile_field_projections").update(payload).eq("id", current.id)
      : await admin.from("profile_field_projections").insert({ user_id: actor.userId, organization_id: null, field_name: selection.name, source_system: "flameph", ...payload });
    if (result.error) conflicts.push(selection.name); else changed.push(selection.name);
  }
  const status = conflicts.length ? (changed.length ? "partial" : "failed") : "succeeded";
  const safeResult = { fieldCount: fields.length, changedCount: changed.length, conflictCount: conflicts.length, providerMode: source.mode };
  await admin.from("profile_sync_runs").update({ status, changed_fields: changed, safe_result: safeResult, finished_at: new Date().toISOString(), next_retry_at: conflicts.length ? new Date(Date.now() + 60_000).toISOString() : null }).eq("id", run.data.id);
  await admin.from("audit_events").insert({ actor_user_id: actor.userId, actor_type: "member", action: "profile_sync.completed", entity_type: "profile_sync_run", entity_id: run.data.id, correlation_id: correlationId, source_system: "flameph", consent_version: PROFILE_SYNC_CONSENT_VERSION, changed_fields: changed, safe_metadata: safeResult });
  return fulfillmentJson({ ok: status !== "failed", confirmed: true, status, runId: run.data.id, changedFields: changed, conflicts, retryable: conflicts.length > 0 }, status === "failed" ? 409 : 200);
}

export const dynamic = "force-dynamic";
