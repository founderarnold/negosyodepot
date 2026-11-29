import { spawn } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const localEnv = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).filter(line => /^[A-Za-z_][A-Za-z0-9_]*=/.test(line)).map(line => { const at = line.indexOf("="); return [line.slice(0, at), line.slice(at + 1)]; }));
for (const name of ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SSO_SECRET_NEGOSYODEPOT"]) if (!localEnv[name]) throw new Error(`Missing ${name} in local test environment`);

const port = Number(process.env.BRAND_OWNER_API_PORT || 3222);
const origin = `http://localhost:${port}`;
const admin = createClient(localEnv.NEXT_PUBLIC_SUPABASE_URL, localEnv.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const subject = `synthetic-brand-${randomUUID()}`;
const email = `${subject}@example.invalid`;
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
let server, userId, organizationId, applicationId, hubUserId, hubOrganizationId, hubApplicationId, hubLocationId, projectionId, skuId, transactionId, proposalId;

function cookie(sessionSubject = subject, sessionEmail = email, name = "Synthetic Brand Owner") {
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({ iss: "negosyodepot", aud: "negosyodepot-session-v2", email: sessionEmail, name, sub: sessionSubject, since: now, chk: now, iat: now, exp: now + 3600 })).toString("base64url");
  return `nd_session=v1.${body}.${createHmac("sha256", localEnv.SSO_SECRET_NEGOSYODEPOT).update(body).digest("base64url")}`;
}

async function request(method = "GET", body, sessionCookie = cookie()) {
  const response = await fetch(`${origin}/api/fulfillment/brand-owner`, { method, headers: { cookie: sessionCookie, origin, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { response, data: await response.json() };
}

try {
  const created = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (created.error || !created.data.user) throw created.error || new Error("Synthetic user creation failed");
  userId = created.data.user.id;
  const linked = await admin.from("ecosystem_identity_links").insert({ user_id: userId, issuer: "flameph", subject, verified_email: email, display_name: "Synthetic Brand Owner", source_version: "synthetic-test" });
  if (linked.error) throw linked.error;

  const nextBin = import.meta.resolve("next/dist/bin/next").replace(/^file:\/\//, "").replace(/^\/(.:\/)/, "$1");
  server = spawn(process.execPath, [nextBin, "dev", "--hostname", "127.0.0.1", "--port", String(port)], { cwd: process.cwd(), env: { ...process.env, ...localEnv, NEXT_TELEMETRY_DISABLED: "1" }, stdio: "ignore" });
  for (let attempt = 0; attempt < 150; attempt += 1) { try { if ((await fetch(origin)).status < 500) break; } catch {} await wait(400); }

  const organization = await request("POST", { action: "createOrganization", displayName: "Synthetic Brand Journey" });
  assert(organization.response.status === 201 && organization.data.confirmed, "Brand organization creation was not confirmed");
  organizationId = organization.data.organization.id;
  const application = await request("POST", { action: "create", organizationId, idempotencyKey: randomUUID().replaceAll("-", "") });
  assert(application.response.status === 201 && application.data.confirmed && application.data.application.status === "draft", "Draft application creation failed");
  applicationId = application.data.application.id;

  const draft = await request("POST", {
    action: "saveDraft", applicationId, currentStep: 5, draftVersion: 1,
    productCategories: ["food_beverage"], skuCountBand: "6_20",
    currentOrderVolumeBand: "51_200", targetOrderVolumeBand: "201_1000",
    targetAreas: [{ level: "city_municipality", name: "Quezon City", psgcCode: "137404000" }],
    currentServiceAreas: ["Quezon City"], handlingConstraints: "Dry, clean storage",
    shelfLifeConsiderations: "Minimum six months", regulatedProductConsiderations: "Applicable permits required",
    replenishmentNeeds: "Weekly", wholesalePreferences: "Case packs", requiredServices: ["receiving", "storage", "dispatch"],
    readinessEvidenceSummary: "Synthetic test evidence summary",
  });
  assert(draft.response.ok && draft.data.confirmed, `Draft save failed (${draft.data.error || draft.response.status})`);

  const missingConfirmation = await request("POST", { action: "submit", applicationId, confirmAccurate: false });
  assert(missingConfirmation.response.status === 428, "Submission succeeded without explicit confirmation");
  const submitted = await request("POST", { action: "submit", applicationId, confirmAccurate: true });
  assert(submitted.response.ok && submitted.data.confirmed && submitted.data.status === "submitted", "Submission was not server-confirmed");
  assert(submitted.data.status !== "approved_for_pilot" && submitted.data.status !== "accredited", "Submission incorrectly granted approval");

  const loaded = await request();
  assert(loaded.response.ok && loaded.data.application.reference_number === submitted.data.referenceNumber && loaded.data.application.status === "submitted", "Reference and status tracking failed");

  const hubSubject = `synthetic-hub-${randomUUID()}`, hubEmail = `${hubSubject}@example.invalid`;
  const hubUser = await admin.auth.admin.createUser({ email: hubEmail, email_confirm: true });
  if (hubUser.error || !hubUser.data.user) throw hubUser.error || new Error("Synthetic hub user creation failed");
  hubUserId = hubUser.data.user.id;
  await admin.from("ecosystem_identity_links").insert({ user_id: hubUserId, issuer: "flameph", subject: hubSubject, verified_email: hubEmail, display_name: "Synthetic Hub Owner", source_version: "synthetic-test" });
  const hubOrg = await admin.from("organizations").insert({ created_by: hubUserId, display_name: "Synthetic Approved Hub", organization_type: "hub" }).select("id").single();
  if (hubOrg.error) throw hubOrg.error; hubOrganizationId = hubOrg.data.id;
  await admin.from("organization_memberships").insert({ organization_id: hubOrganizationId, user_id: hubUserId, role: "owner", status: "active", granted_by: hubUserId });
  const hubApp = await admin.from("fulfillment_applications").insert({ created_by: hubUserId, organization_id: hubOrganizationId, role: "hub_operator", status: "approved_for_pilot", idempotency_key: randomUUID().replaceAll("-", "") }).select("id").single();
  if (hubApp.error) throw hubApp.error; hubApplicationId = hubApp.data.id;
  const hubLocation = await admin.from("custody_locations").insert({ organization_id: hubOrganizationId, hub_application_id: hubApplicationId, location_type: "hub", public_name: "Synthetic Approved Hub", psgc_code: "137404000", created_by: hubUserId }).select("id").single();
  if (hubLocation.error) throw hubLocation.error; hubLocationId = hubLocation.data.id;
  await admin.from("fulfillment_applications").update({ status: "approved_for_pilot" }).eq("id", applicationId);
  const projection = await admin.from("marketplace_catalog_projections").insert({ source_listing_id: `synthetic-${randomUUID()}`, organization_id: organizationId, title: "Synthetic Product", publication_state: "published", commercial_price_minor: 12500, catalog_version: 4, price_version: 7, approved_public: true, source_updated_at: new Date().toISOString(), fresh_until: new Date(Date.now() + 86400000).toISOString() }).select("id").single();
  if (projection.error) throw projection.error; projectionId = projection.data.id;
  const sku = await admin.from("marketplace_sku_links").insert({ projection_id: projectionId, source_sku_id: `synthetic-sku-${randomUUID()}`, merchant_sku: "SYN-1", publication_state: "published", commercial_price_minor: 12500, catalog_version: 4, price_version: 7, inventory_version: 12, approved_public: true, source_updated_at: new Date().toISOString() }).select("id").single();
  if (sku.error) throw sku.error; skuId = sku.data.id;

  const proposal = await request("POST", { action: "createProposal", applicationId, skuLinkId: skuId, hubLocationId, quantity: 10, packagingStorageRequirements: "Dry storage; sealed case", proposedFeeSummary: { summary: "For hub review" }, idempotencyKey: randomUUID().replaceAll("-", "") });
  assert(proposal.response.status === 201 && proposal.data.confirmed, `Hub proposal failed (${proposal.data.error || proposal.response.status})`);
  proposalId = proposal.data.proposal.id; transactionId = proposal.data.transaction.id;
  const beforeAcceptance = await admin.from("inventory_reservations").select("id", { count: "exact", head: true }).eq("transaction_id", transactionId);
  assert(beforeAcceptance.count === 0, "Reservation was created before hub acceptance");
  const hubSession = cookie(hubSubject, hubEmail, "Synthetic Hub Owner");
  const accepted = await request("POST", { action: "respondProposal", proposalId, decision: "accepted", responseNote: "Synthetic acceptance" }, hubSession);
  assert(accepted.response.ok && accepted.data.confirmed && accepted.data.reservationCreated === true, `Hub acceptance failed (${accepted.data.error || accepted.response.status})`);
  const afterAcceptance = await admin.from("inventory_reservations").select("status").eq("transaction_id", transactionId).single();
  assert(afterAcceptance.data?.status === "pending_source_acceptance", "Accepted proposal did not create the protected pending reservation");

  console.log("Local brand-owner API passed: authorization, progressive draft, explicit non-approval submission, Marketplace snapshots, hub acceptance gate, and delayed reservation.");
} finally {
  server?.kill();
  if (userId) {
    await admin.from("audit_events").delete().eq("actor_user_id", userId);
    if (transactionId) {
      await admin.from("inventory_reservation_status_history").delete().in("reservation_id", (await admin.from("inventory_reservations").select("id").eq("transaction_id", transactionId)).data?.map(row => row.id) || []);
      await admin.from("inventory_reservations").delete().eq("transaction_id", transactionId);
      await admin.from("hub_display_requests").delete().eq("transaction_id", transactionId);
      await admin.from("fulfillment_transaction_status_history").delete().eq("transaction_id", transactionId);
      await admin.from("fulfillment_transaction_parties").delete().eq("transaction_id", transactionId);
      await admin.from("fulfillment_transactions").delete().eq("id", transactionId);
    }
    if (hubLocationId) await admin.from("custody_locations").delete().eq("id", hubLocationId);
    if (skuId) await admin.from("marketplace_sku_links").delete().eq("id", skuId);
    if (projectionId) await admin.from("marketplace_catalog_projections").delete().eq("id", projectionId);
    if (hubApplicationId) await admin.from("fulfillment_applications").delete().eq("id", hubApplicationId);
    if (hubOrganizationId) {
      await admin.from("organization_memberships").delete().eq("organization_id", hubOrganizationId);
      await admin.from("organizations").delete().eq("id", hubOrganizationId);
    }
    if (hubUserId) {
      await admin.from("ecosystem_identity_links").delete().eq("user_id", hubUserId);
      await admin.auth.admin.deleteUser(hubUserId);
    }
    if (applicationId) {
      await admin.from("fulfillment_application_status_history").delete().eq("application_id", applicationId);
      await admin.from("brand_owner_application_drafts").delete().eq("application_id", applicationId);
      await admin.from("application_service_areas").delete().eq("application_id", applicationId);
      await admin.from("brand_capabilities").delete().eq("application_id", applicationId);
      await admin.from("fulfillment_applications").delete().eq("id", applicationId);
    }
    if (organizationId) {
      await admin.from("organization_memberships").delete().eq("organization_id", organizationId);
      await admin.from("organizations").delete().eq("id", organizationId);
    }
    await admin.from("ecosystem_identity_links").delete().eq("user_id", userId);
    await admin.auth.admin.deleteUser(userId);
  }
}
