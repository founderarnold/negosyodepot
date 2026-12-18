import { spawn, spawnSync } from "node:child_process";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).filter(line => /^[A-Za-z_][A-Za-z0-9_]*=/.test(line)).map(line => { const at = line.indexOf("="); return [line.slice(0, at), line.slice(at + 1)]; }));
const required = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SSO_SECRET_NEGOSYODEPOT"];
for (const name of required) if (!env[name]) throw new Error(`Missing local-only variable ${name}`);
const port = Number(process.env.SECURITY_UPLOAD_PORT || 3243), origin = `http://localhost:${port}`;
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const subject = `security-upload-${randomUUID()}`, email = `${subject}@example.invalid`, now = Math.floor(Date.now() / 1000);
const body = Buffer.from(JSON.stringify({ iss: "negosyodepot", aud: "negosyodepot-session-v2", sub: subject, email, name: "Synthetic Upload Tester", since: now, chk: now, iat: now, exp: now + 3600 })).toString("base64url");
const cookie = `nd_session=v1.${body}.${createHmac("sha256", env.SSO_SECRET_NEGOSYODEPOT).update(body).digest("base64url")}`;
const request = async payload => {
  const response = await fetch(`${origin}/api/fulfillment/hub-operator`, { method: "POST", headers: { cookie, origin, "content-type": "application/json" }, body: JSON.stringify(payload) });
  return { response, data: await response.json() };
};
let server;
try {
  const user = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (user.error) throw user.error;
  await admin.from("ecosystem_identity_links").insert({ user_id: user.data.user.id, issuer: "flameph", subject, verified_email: email, display_name: "Synthetic Upload Tester", source_version: "security-gate" });
  const nextBin = import.meta.resolve("next/dist/bin/next").replace(/^file:\/\//, "").replace(/^\/(.:\/)/, "$1");
  server = spawn(process.execPath, [nextBin, "start", "--hostname", "127.0.0.1", "--port", String(port)], { cwd: process.cwd(), env: { ...process.env, ...env, NEXT_TELEMETRY_DISABLED: "1", PILOT_ACCESS_MODE: "allowlist", PILOT_ALLOWED_SUBJECT_HASHES: createHash("sha256").update(subject).digest("hex") }, stdio: "ignore" });
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt += 1) { try { if ((await fetch(origin)).status < 500) { ready = true; break; } } catch {} await new Promise(resolve => setTimeout(resolve, 300)); }
  if (!ready) throw new Error("Security upload test server did not start");
  const organization = await request({ action: "createOrganization", displayName: "Synthetic Upload Security Test" });
  if (organization.response.status !== 201) throw new Error("Synthetic organization setup failed");
  const application = await request({ action: "create", organizationId: organization.data.organization.id, idempotencyKey: randomUUID().replaceAll("-", "") });
  if (application.response.status !== 201) throw new Error("Synthetic application setup failed");

  const form = new FormData();
  form.set("applicationId", application.data.application.id);
  form.set("evidenceType", "Facility control");
  form.set("file", new File(["<script>alert('forged evidence')</script>"], "forged.pdf", { type: "application/pdf" }));
  const upload = await fetch(`${origin}/api/fulfillment/hub-operator/evidence`, { method: "POST", headers: { cookie, origin }, body: form });
  if (upload.status !== 400 && upload.status !== 415) throw new Error(`SECURITY GATE FAILED: MIME-spoofed evidence was accepted with HTTP ${upload.status}`);
  console.log("Security upload validation passed: MIME-spoofed evidence was rejected.");
} finally {
  server?.kill();
  spawnSync(process.execPath, ["node_modules/supabase/dist/supabase.js", "db", "reset"], { cwd: process.cwd(), stdio: "ignore" });
}
