import { spawn } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const localEnv = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).filter(line => /^[A-Za-z_][A-Za-z0-9_]*=/.test(line)).map(line => { const at = line.indexOf("="); return [line.slice(0, at), line.slice(at + 1)]; }));
const required = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SSO_SECRET_NEGOSYODEPOT"];
for (const name of required) if (!localEnv[name]) throw new Error(`Missing ${name} in local test environment`);
if (localEnv.PROFILE_SYNC_PROVIDER !== "synthetic") throw new Error("Local profile API test requires the synthetic provider");

const port = Number(process.env.PROFILE_SYNC_API_PORT || 3220);
const origin = `http://localhost:${port}`;
const admin = createClient(localEnv.NEXT_PUBLIC_SUPABASE_URL, localEnv.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const subject = `synthetic-api-${randomUUID()}`;
const email = `${subject}@example.invalid`;
let server, userId, runIds = [];
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function cookie() {
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({ iss: "negosyodepot", aud: "negosyodepot-session-v2", email, name: "Synthetic API Member", sub: subject, since: now, chk: now, iat: now, exp: now + 3600 })).toString("base64url");
  const signature = createHmac("sha256", localEnv.SSO_SECRET_NEGOSYODEPOT).update(body).digest("base64url");
  return `nd_session=v1.${body}.${signature}`;
}

async function request(method, body) {
  const response = await fetch(`${origin}/api/profile-sync`, { method, headers: { cookie: cookie(), origin, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { response, data: await response.json() };
}

try {
  const created = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (created.error || !created.data.user) throw created.error || new Error("Synthetic user creation failed");
  userId = created.data.user.id;
  const linked = await admin.from("ecosystem_identity_links").insert({ user_id: userId, issuer: "flameph", subject, verified_email: email, display_name: "Synthetic API Member", source_version: "synthetic-test" });
  if (linked.error) throw linked.error;

  const nextBin = import.meta.resolve("next/dist/bin/next").replace(/^file:\/\//, "").replace(/^\/(.:\/)/, "$1");
  server = spawn(process.execPath, [nextBin, "dev", "--hostname", "127.0.0.1", "--port", String(port)], { cwd: process.cwd(), env: { ...process.env, ...localEnv, NEXT_TELEMETRY_DISABLED: "1" }, stdio: "ignore" });
  for (let attempt = 0; attempt < 150; attempt += 1) { try { if ((await fetch(origin)).status < 500) break; } catch {} await wait(400); }

  const initial = await request("GET");
  assert(initial.response.ok && initial.data.providerMode === "synthetic-staging", "Authorized comparison failed");
  const selected = initial.data.rows.find(row => row.name === "display_name");
  const idempotencyKey = randomUUID().replaceAll("-", "");
  const payload = { action: "sync", explicitConsent: true, consentVersion: initial.data.consentVersion, idempotencyKey, fields: [{ name: "display_name", visibility: "members", expectedSyncedAt: selected.expectedSyncedAt }] };
  const synced = await request("POST", payload);
  assert(synced.response.ok && synced.data.confirmed && synced.data.status === "succeeded", `Server-confirmed sync failed (${synced.response.status}: ${synced.data.error || synced.data.status || "unknown"})`);
  runIds.push(synced.data.runId);

  const duplicate = await request("POST", payload);
  assert(duplicate.response.ok && duplicate.data.duplicate === true, "Idempotent duplicate did not reuse the confirmed run");

  const compared = await request("GET");
  const current = compared.data.rows.find(row => row.name === "display_name");
  await admin.from("profile_field_projections").update({ synced_at: new Date(Date.now() + 1000).toISOString() }).eq("user_id", userId).eq("field_name", "display_name");
  const conflict = await request("POST", { ...payload, idempotencyKey: randomUUID().replaceAll("-", ""), fields: [{ name: "display_name", visibility: "members", expectedSyncedAt: current.expectedSyncedAt }] });
  assert(conflict.response.status === 409 && conflict.data.status === "failed" && conflict.data.conflicts.includes("display_name"), "Stale destination version was overwritten");
  runIds.push(conflict.data.runId);

  const withdrawn = await request("POST", { action: "withdraw" });
  assert(withdrawn.response.ok && withdrawn.data.confirmed && withdrawn.data.eligibleFieldsUnpublished, "Consent withdrawal was not confirmed");
  console.log("Local profile-sync API passed: authorization, consent, idempotency, conflict protection, audit-backed confirmation, and withdrawal.");
} finally {
  server?.kill();
  if (userId) {
    await admin.from("audit_events").delete().eq("actor_user_id", userId);
    await admin.from("profile_field_projections").delete().eq("user_id", userId);
    if (runIds.length) await admin.from("field_sync_conflicts").delete().in("sync_run_id", runIds);
    await admin.from("profile_sync_runs").delete().eq("user_id", userId);
    await admin.from("profile_sync_consents").delete().eq("user_id", userId);
    await admin.from("ecosystem_identity_links").delete().eq("user_id", userId);
    await admin.auth.admin.deleteUser(userId);
  }
}
