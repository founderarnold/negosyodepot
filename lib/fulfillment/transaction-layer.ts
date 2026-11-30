import { createHash } from "node:crypto";
import { fulfillmentAdmin } from "./admin";
export async function actorOrganizations(userId: string) {
  const { data } = await fulfillmentAdmin()
    .from("organization_memberships")
    .select("organization_id,role")
    .eq("user_id", userId)
    .eq("status", "active");
  return data ?? [];
}
export async function transactionAccess(userId: string, transactionId: string) {
  const admin = fulfillmentAdmin(),
    orgs = await actorOrganizations(userId),
    orgIds = orgs.map((x) => x.organization_id),
    { data: transaction } = await admin
      .from("fulfillment_transactions")
      .select("*")
      .eq("id", transactionId)
      .maybeSingle();
  if (!transaction) return null;
  const [{ data: party }, { data: assignment }] = await Promise.all([
    admin
      .from("fulfillment_transaction_parties")
      .select("party_role,status")
      .eq("transaction_id", transactionId)
      .eq("status", "active")
      .or(
        `user_id.eq.${userId}${orgIds.length ? `,organization_id.in.(${orgIds.join(",")})` : ""}`,
      )
      .limit(1)
      .maybeSingle(),
    admin
      .from("transaction_assignments")
      .select("assignment_role,status")
      .eq("transaction_id", transactionId)
      .eq("assignee_user_id", userId)
      .in("status", ["assigned", "accepted"])
      .limit(1)
      .maybeSingle(),
  ]);
  const membership = orgs.find(
      (x) => x.organization_id === transaction.organization_id,
    ),
    canView =
      transaction.created_by === userId ||
      Boolean(membership || party || assignment),
    canManage =
      transaction.created_by === userId ||
      Boolean(
        membership &&
        ["owner", "administrator", "editor"].includes(membership.role),
      ) ||
      Boolean(assignment && assignment.assignment_role === "operations");
  return canView ? { transaction, canManage, orgs, party, assignment } : null;
}
export async function designGate() {
  const admin = fulfillmentAdmin(),
    areas = [
      "operating",
      "accounting",
      "fees",
      "custody",
      "payment_confirmation",
      "disputes",
      "legal",
    ],
    { data } = await admin
      .from("fulfillment_design_approvals")
      .select("design_area,design_version,status,approved_at")
      .eq("status", "approved");
  const approved = data ?? [],
    present = new Set(approved.map((x) => x.design_area));
  return {
    approved: areas.every((x) => present.has(x)),
    missing: areas.filter((x) => !present.has(x)),
    approvals: approved,
  };
}
export async function isOperations(userId: string) {
  const { data } = await fulfillmentAdmin()
    .from("platform_role_assignments")
    .select("role")
    .eq("user_id", userId)
    .eq("status", "active")
    .in("role", ["operations_admin", "security_admin"])
    .limit(1)
    .maybeSingle();
  return Boolean(data);
}
export async function beginCommand(
  userId: string,
  action: string,
  key: string,
  body: unknown,
) {
  const admin = fulfillmentAdmin(),
    hash = createHash("sha256").update(JSON.stringify(body)).digest("hex"),
    since = new Date(Date.now() - 60_000).toISOString(),
    { count } = await admin
      .from("fulfillment_command_receipts")
      .select("id", { count: "exact", head: true })
      .eq("actor_user_id", userId)
      .eq("command_name", action)
      .gte("created_at", since);
  if ((count ?? 0) >= 30) return { error: "rate_limit_exceeded" as const };
  const { data: existing } = await admin
    .from("fulfillment_command_receipts")
    .select("id,request_hash,status,response_summary")
    .eq("actor_user_id", userId)
    .eq("command_name", action)
    .eq("idempotency_key", key)
    .maybeSingle();
  if (existing) {
    if (existing.request_hash !== hash)
      return { error: "idempotency_conflict" as const };
    if (existing.status === "succeeded")
      return { duplicate: existing.response_summary };
    return { error: "command_in_progress" as const };
  }
  const { data, error } = await admin
    .from("fulfillment_command_receipts")
    .insert({
      actor_user_id: userId,
      command_name: action,
      idempotency_key: key,
      request_hash: hash,
      status: "processing",
    })
    .select("id")
    .single();
  return error
    ? { error: "command_receipt_failed" as const }
    : { receiptId: data.id };
}
export async function finishCommand(
  receiptId: string | undefined,
  summary: Record<string, unknown>,
) {
  if (receiptId)
    await fulfillmentAdmin()
      .from("fulfillment_command_receipts")
      .update({
        status: "succeeded",
        response_summary: summary,
        completed_at: new Date().toISOString(),
      })
      .eq("id", receiptId);
}
