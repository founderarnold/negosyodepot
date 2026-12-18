import { spawn, spawnSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
const env = Object.fromEntries(
    readFileSync(".env.local", "utf8")
      .split(/\r?\n/)
      .filter((x) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(x))
      .map((x) => {
        const i = x.indexOf("=");
        return [x.slice(0, i), x.slice(i + 1)];
      }),
  ),
  admin = createClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false } },
  ),
  port = 3228,
  origin = `http://localhost:${port}`,
  assert = (c, m) => {
    if (!c) throw new Error(m);
  },
  wait = (ms) => new Promise((r) => setTimeout(r, ms));
let server;
function session(subject, email, name) {
  const now = Math.floor(Date.now() / 1000),
    body = Buffer.from(
      JSON.stringify({
        iss: "negosyodepot",
        aud: "negosyodepot-session-v2",
        sub: subject,
        email,
        name,
        since: now,
        chk: now,
        iat: now,
        exp: now + 3600,
      }),
    ).toString("base64url");
  return `nd_session=v1.${body}.${createHmac("sha256", env.SSO_SECRET_NEGOSYODEPOT).update(body).digest("base64url")}`;
}
async function identity(name) {
  const subject = `${name.toLowerCase().replace(/[^a-z]+/g, "-")}-${randomUUID()}`,
    email = `${subject}@example.invalid`,
    u = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (u.error) throw u.error;
  await admin
    .from("ecosystem_identity_links")
    .insert({
      user_id: u.data.user.id,
      issuer: "flameph",
      subject,
      verified_email: email,
      display_name: name,
      source_version: "test",
    });
  return { id: u.data.user.id, cookie: session(subject, email, name) };
}
async function request(
  cookie,
  method = "GET",
  body,
  path = "/api/fulfillment/b2b-directory",
) {
  const r = await fetch(origin + path, {
    method,
    headers: {
      cookie,
      origin,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { r, data: await r.json() };
}
try {
  const provider = await identity("Synthetic Provider"),
    reviewer = await identity("Synthetic Reviewer"),
    buyer = await identity("Synthetic Buyer"),
    outsider = await identity("Synthetic Outsider");
  const bin = import.meta
    .resolve("next/dist/bin/next")
    .replace(/^file:\/\//, "")
    .replace(/^\/(.:\/)/, "$1");
  server = spawn(
    process.execPath,
    [bin, "dev", "--hostname", "127.0.0.1", "--port", String(port)],
    {
      cwd: process.cwd(),
      env: { ...process.env, ...env, NEXT_TELEMETRY_DISABLED: "1" },
      stdio: "ignore",
    },
  );
  for (let i = 0; i < 150; i++) {
    try {
      if ((await fetch(origin)).status < 500) break;
    } catch {}
    await wait(400);
  }
  const orgResult = await request(provider.cookie, "POST", {
    action: "createOrganization",
    displayName: "Synthetic Packaging Cooperative",
  });
  assert(orgResult.r.status === 201, "organization failed");
  const organizationId = orgResult.data.organization.id;
  const appResult = await request(provider.cookie, "POST", {
    action: "create",
    organizationId,
    idempotencyKey: randomUUID().replaceAll("-", ""),
  });
  assert(appResult.r.status === 201, "application failed");
  const applicationId = appResult.data.application.id;
  const draft = await request(provider.cookie, "POST", {
    action: "saveDraft",
    applicationId,
    currentStep: 5,
    draftVersion: 1,
    profileType: "packaging_provider",
    capabilitySummary: "Food-safe flexible packaging preparation for MSMEs",
    capabilityTypes: ["packaging"],
    industriesServed: ["Food", "Personal care"],
    engagementTypes: ["project", "service_contract"],
    serviceAreaSummary: "NCR and nearby provinces",
    moqCapacityBand: "500–2,000 units per run",
    leadTimeBand: "2–4 weeks",
    certificationsSummary: "Evidence submitted for review",
    confidentialCommercialTerms: "Private target pricing",
  });
  assert(draft.data.confirmed, "draft failed");
  const link = await request(provider.cookie, "POST", {
    action: "addMarketplaceLink",
    applicationId,
    linkType: "store",
    externalId: "synthetic-store-123",
    externalUrl: "https://www.marketplaceph.com/",
  });
  assert(link.r.status === 201, "identifier link failed");
  const form = new FormData();
  form.set("applicationId", applicationId);
  form.set("evidenceType", "Capability evidence");
  form.set(
    "file",
    new File([new Uint8Array([37, 80, 68, 70])], "capability.pdf", {
      type: "application/pdf",
    }),
  );
  const uploaded = await fetch(
    origin + "/api/fulfillment/b2b-directory/evidence",
    {
      method: "POST",
      headers: { cookie: provider.cookie, origin },
      body: form,
    },
  );
  assert(uploaded.status === 201, "evidence failed");
  const submitted = await request(provider.cookie, "POST", {
    action: "submit",
    applicationId,
    confirmAccurate: true,
  });
  assert(submitted.data.status === "submitted", "submit failed");
  await admin
    .from("application_review_assignments")
    .insert({
      application_id: applicationId,
      reviewer_user_id: reviewer.id,
      review_scope: "application",
      assigned_by: reviewer.id,
    });
  const reviewed = await request(reviewer.cookie, "POST", {
    action: "review",
    applicationId,
    decision: "approved_for_pilot",
    reasonCode: "capability_reviewed",
    applicantNote: "Approved for synthetic pilot",
    evidenceReviewed: true,
  });
  assert(reviewed.data.publicProfilePublished, "review failed");
  await admin
    .from("b2b_marketplace_links")
    .update({
      verified_by: reviewer.id,
      verified_at: new Date().toISOString(),
      publication_state: "published",
      source_version: "synthetic-v1",
      last_synced_at: new Date().toISOString(),
    })
    .eq("application_id", applicationId);
  const pub = await fetch(
      origin + "/api/fulfillment/b2b-directory/public",
    ).then((r) => r.json()),
    profile = pub.profiles.find((x) => x.application_id === applicationId);
  assert(
    profile && profile.marketplaceLinks.length === 1,
    "public profile or verified identifier absent",
  );
  assert(
    !("confidential_commercial_terms" in profile) &&
      !("certifications_summary" in profile),
    "private application field leaked",
  );
  assert(
    !("title" in profile.marketplaceLinks[0]) &&
      !("price" in profile.marketplaceLinks[0]),
    "MarketplacePH master data cloned",
  );
  const quote = await request(buyer.cookie, "POST", {
    action: "requestQuote",
    applicationId,
    needSummary: "Need packaging for a 1,000-unit food pilot",
    serviceArea: "Quezon City",
    quantityCapacityBand: "1,000 units",
    targetTimeline: "Next month",
    confidentialTerms: "Private budget band",
    shareTerms: true,
  });
  assert(quote.r.status === 201, "RFQ failed");
  const unshared = await request(buyer.cookie, "POST", {
    action: "requestQuote",
    applicationId,
    needSummary: "Need a second packaging option",
    confidentialTerms: "Must remain with requester",
    shareTerms: false,
  });
  assert(unshared.r.status === 201, "unshared RFQ failed");
  const providerView = await request(provider.cookie);
  assert(
    providerView.data.incomingQuotes.length === 2 &&
      providerView.data.incomingQuotes.some(
        (item) => item.confidential_terms === "Private budget band",
      ) &&
      providerView.data.incomingQuotes.some(
        (item) => item.id === unshared.data.quote.id && item.confidential_terms === null,
      ),
    "provider RFQ visibility failed",
  );
  const outsiderView = await request(outsider.cookie);
  assert(
    outsiderView.data.incomingQuotes.length === 0 &&
      outsiderView.data.requestedQuotes.length === 0,
    "unrelated RFQ exposed",
  );
  const response = await request(provider.cookie, "POST", {
    action: "respondQuote",
    quoteId: quote.data.quote.id,
    status: "clarification_requested",
    providerResponse: "Please confirm material specifications",
  });
  assert(response.data.confirmed, "provider response failed");
  console.log(
    "Local B2B directory API passed: application, private evidence, review publication, identifier-only MarketplacePH link, RFQ party isolation, and provider response.",
  );
} finally {
  server?.kill();
  spawnSync(
    process.execPath,
    ["node_modules/supabase/dist/supabase.js", "db", "reset"],
    { cwd: process.cwd(), stdio: "ignore" },
  );
}
