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
  port = 3234,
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
  await admin.from("ecosystem_identity_links").insert({
    user_id: u.data.user.id,
    issuer: "flameph",
    subject,
    verified_email: email,
    display_name: name,
    source_version: "test",
  });
  return { id: u.data.user.id, cookie: session(subject, email, name) };
}
async function post(who, body) {
  const r = await fetch(origin + "/api/fulfillment/transactions", {
    method: "POST",
    headers: { cookie: who.cookie, origin, "content-type": "application/json" },
    body: JSON.stringify({
      ...body,
      idempotencyKey: body.idempotencyKey || randomUUID().replaceAll("-", ""),
    }),
  });
  return { r, data: await r.json() };
}
try {
  const brand = await identity("Synthetic Brand Owner"),
    hub = await identity("Synthetic Hub Operator"),
    owner = await identity("Synthetic Design Owner"),
    outsider = await identity("Synthetic Outsider");
  const brandOrg = randomUUID(),
    hubOrg = randomUUID(),
    brandApp = randomUUID(),
    hubApp = randomUUID();
  await admin.from("organizations").insert([
    {
      id: brandOrg,
      created_by: brand.id,
      display_name: "Synthetic Brand",
      organization_type: "brand",
    },
    {
      id: hubOrg,
      created_by: hub.id,
      display_name: "Synthetic Hub",
      organization_type: "hub",
    },
  ]);
  await admin.from("organization_memberships").insert([
    {
      organization_id: brandOrg,
      user_id: brand.id,
      role: "owner",
      status: "active",
      granted_by: brand.id,
    },
    {
      organization_id: hubOrg,
      user_id: hub.id,
      role: "owner",
      status: "active",
      granted_by: hub.id,
    },
  ]);
  await admin.from("fulfillment_applications").insert([
    {
      id: brandApp,
      created_by: brand.id,
      organization_id: brandOrg,
      role: "brand_owner",
      status: "approved_for_pilot",
      idempotency_key: "brand-approved",
      submitted_at: new Date().toISOString(),
    },
    {
      id: hubApp,
      created_by: hub.id,
      organization_id: hubOrg,
      role: "hub_operator",
      status: "approved_for_pilot",
      idempotency_key: "hub-approved",
      submitted_at: new Date().toISOString(),
    },
  ]);
  await admin.from("application_service_areas").insert({
    application_id: hubApp,
    coverage_level: "city_municipality",
    area_name: "Quezon City",
    source_name: "synthetic",
    source_version: "1",
    requested: true,
    approved: true,
    approved_by: owner.id,
    approved_at: new Date().toISOString(),
  });
  const projection = (
      await admin
        .from("marketplace_catalog_projections")
        .insert({
          source_listing_id: "listing-synthetic-1",
          organization_id: brandOrg,
          title: "Synthetic Marketplace Product",
          description: "Synthetic projection",
          publication_state: "published",
          commercial_price_minor: 12500,
          catalog_version: 3,
          price_version: 2,
          approved_public: true,
          source_updated_at: new Date().toISOString(),
          fresh_until: new Date(Date.now() + 86400000).toISOString(),
        })
        .select()
        .single()
    ).data,
    sku = (
      await admin
        .from("marketplace_sku_links")
        .insert({
          projection_id: projection.id,
          source_sku_id: "sku-synthetic-1",
          publication_state: "published",
          commercial_price_minor: 12500,
          catalog_version: 3,
          price_version: 2,
          inventory_version: 4,
          approved_public: true,
          source_updated_at: new Date().toISOString(),
        })
        .select()
        .single()
    ).data;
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
      stdio: ["ignore", "ignore", "inherit"],
    },
  );
  for (let i = 0; i < 150; i++) {
    try {
      if ((await fetch(origin)).status < 500) break;
    } catch {}
    await wait(400);
  }
  const createKey = randomUUID().replaceAll("-", ""),
    createBody = {
      action: "createServiceRequest",
      idempotencyKey: createKey,
      applicationId: brandApp,
      requesterRole: "brand_owner",
      targetRoles: ["hub_operator"],
      serviceTypes: ["storage", "packing"],
      coverageLevel: "city_municipality",
      coverageAreas: ["Quezon City"],
      skuLinkId: sku.id,
      quantity: 12,
      packagingStorageRequirements: "Dry shelf storage",
    },
    created = await post(brand, createBody);
  assert(created.r.status === 201, "service request failed");
  const tx = created.data.transaction.id,
    requestId = created.data.serviceRequest.id;
  const replay = await post(brand, createBody);
  assert(
    replay.data.duplicate === true && replay.data.transaction.id === tx,
    "idempotent replay failed",
  );
  const blocked = await post(brand, {
    action: "findMatches",
    serviceRequestId: requestId,
  });
  assert(
    blocked.r.status === 428 &&
      blocked.data.error === "design_approval_required",
    "design gate failed",
  );
  await admin.from("fulfillment_design_approvals").insert(
    [
      "operating",
      "accounting",
      "fees",
      "custody",
      "payment_confirmation",
      "disputes",
      "legal",
    ].map((design_area) => ({
      design_area,
      design_version: "test-v1",
      status: "approved",
      approved_by: owner.id,
      approved_at: new Date().toISOString(),
    })),
  );
  const matched = await post(brand, {
    action: "findMatches",
    serviceRequestId: requestId,
  });
  assert(matched.data.candidateCount === 1, "matching failed");
  const candidate = matched.data.candidates[0];
  const quote = await post(hub, {
    action: "expressInterest",
    candidateId: candidate.id,
    quoteAmountMinor: 5000,
    quoteSummary: "Synthetic storage quote",
  });
  assert(
    quote.data.status === "quoted",
    `quote failed: ${JSON.stringify(quote.data)}`,
  );
  const accepted = await post(brand, {
    action: "acceptMatch",
    candidateId: candidate.id,
    note: "Accepted for synthetic test",
  });
  assert(accepted.data.status === "accepted", "match acceptance failed");
  const badFee = await post(brand, {
    action: "addFee",
    transactionId: tx,
    feeCategory: "miscellaneous",
    description: "Other",
    amountMinor: 100,
  });
  assert(badFee.r.status === 422, "unexplained miscellaneous fee accepted");
  const fee = await post(brand, {
    action: "addFee",
    transactionId: tx,
    feeCategory: "miscellaneous",
    description: "Special handling",
    explanation: "Exceptional manual repacking requested by both parties.",
    amountMinor: 100,
  });
  assert(fee.r.status === 201, "explained fee failed");
  const feeAccepted = await post(hub, {
    action: "acceptFee",
    feeLineId: fee.data.fee.id,
  });
  assert(feeAccepted.data.decision === "accepted", "fee acceptance failed");
  const payment = await post(brand, {
    action: "declarePayment",
    transactionId: tx,
    paymentMethod: "bank_transfer",
    amountMinor: 100,
    externalReference: "PRIVATE-REFERENCE-9876",
  });
  assert(
    payment.r.status === 201 &&
      !JSON.stringify(payment.data).includes("PRIVATE-REFERENCE"),
    "payment reference leaked",
  );
  const confirmed = await post(brand, {
    action: "confirmPayment",
    declarationId: payment.data.declaration.id,
    confirmationStatus: "confirmed",
  });
  assert(
    confirmed.data.confirmation.confirmation_status === "confirmed",
    "payment confirmation failed",
  );
  const doc = await post(brand, {
    action: "generateDocument",
    transactionId: tx,
    documentType: "acknowledgement_receipt",
    payload: {
      parties: [brandOrg, hubOrg],
      origin: "Brand site",
      destination: "Hub",
      items: [{ sourceSkuId: "sku-synthetic-1", quantity: 12 }],
      handlingInstructions: "Keep dry",
      timestamps: { issuedAt: new Date().toISOString() },
    },
  });
  assert(
    doc.r.status === 201 &&
      /not an official receipt/i.test(doc.data.document.title),
    "document label failed",
  );
  const message = await post(hub, {
    action: "message",
    transactionId: tx,
    messageCategory: "clarification",
    message: "Please confirm the agreed receiving window.",
  });
  assert(message.r.status === 201, "transaction message failed");
  const report = await post(brand, {
    action: "conductReport",
    transactionId: tx,
    category: "circumvention",
    exceptionClaimed: "outage",
    summary: "A synthetic outage required a temporary offline safety handoff.",
  });
  assert(report.data.exceptionRecorded, "conduct exception not recorded");
  const location = (
    await admin
      .from("custody_locations")
      .insert({
        organization_id: hubOrg,
        hub_application_id: hubApp,
        location_type: "hub",
        public_name: "Synthetic Hub",
        created_by: hub.id,
      })
      .select()
      .single()
  ).data;
  const beforeRows = (
    await admin
      .from("inventory_ledger")
      .select("aggregate_version")
      .eq("sku_link_id", sku.id)
      .eq("custody_location_id", location.id)
      .order("aggregate_version", { ascending: false })
      .limit(1)
  ).data;
  const versionBefore = Number(beforeRows?.[0]?.aggregate_version ?? 0);
  const stock = await post(brand, {
    action: "inventoryEvent",
    transactionId: tx,
    skuLinkId: sku.id,
    custodyLocationId: location.id,
    eventType: "received",
    quantityDelta: 12,
    condition: "sellable",
    expectedVersion: versionBefore,
  });
  assert(
    stock.data.inventoryEvent?.new_version === versionBefore + 1,
    `inventory event failed: ${JSON.stringify(stock.data)}`,
  );
  const conflict = await post(brand, {
    action: "inventoryEvent",
    transactionId: tx,
    skuLinkId: sku.id,
    custodyLocationId: location.id,
    eventType: "allocated",
    quantityDelta: -1,
    condition: "sellable",
    expectedVersion: versionBefore,
  });
  assert(
    conflict.data.error === "inventory_version_conflict",
    "optimistic concurrency failed",
  );
  const outbox = await admin
    .from("integration_outbox")
    .select("event_type")
    .eq("event_type", "fulfillment.stock_event")
    .eq("aggregate_id", stock.data.inventoryEvent.ledger_id)
    .single();
  assert(outbox.data, "Marketplace outbox event missing");
  const source = await admin
    .from("marketplace_sku_links")
    .select("commercial_price_minor,inventory_version")
    .eq("id", sku.id)
    .single();
  assert(
    source.data.commercial_price_minor === 12500 &&
      source.data.inventory_version === 4,
    "Marketplace source was mutated",
  );
  const out = await fetch(origin + "/api/fulfillment/transactions", {
    headers: { cookie: outsider.cookie },
  }).then((r) => r.json());
  assert(out.dashboard.transactions.length === 0, "outsider saw transaction");
  console.log(
    "Local transaction API passed: approval gate, matching, party acceptance, fee controls, external payment records, documents, messaging, conduct exceptions, atomic inventory, outbox, and isolation.",
  );
} finally {
  server?.kill();
  spawnSync(
    process.execPath,
    ["node_modules/supabase/dist/supabase.js", "db", "reset"],
    { cwd: process.cwd(), stdio: "ignore" },
  );
}
