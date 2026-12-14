import { createHash, randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { fulfillmentAdmin } from "@/lib/fulfillment/admin";
import {
  fulfillmentActor,
  requestTooLarge,
  sameOriginWrite,
} from "@/lib/fulfillment/request";
import { fulfillmentError, fulfillmentJson } from "@/lib/fulfillment/responses";
import { keyPattern, text, uuidPattern } from "@/lib/fulfillment/brand-owner";
import {
  actorOrganizations,
  beginCommand,
  designGate,
  finishCommand,
  isOperations,
  transactionAccess,
} from "@/lib/fulfillment/transaction-layer";
const feeCategories = new Set([
    "product",
    "packaging",
    "storage",
    "packing",
    "fulfillment",
    "shipping",
    "override_commission",
    "administration",
    "miscellaneous",
    "automation",
    "discount",
    "tax",
    "adjustment",
  ]),
  messageCategories = new Set([
    "inquiry",
    "observation",
    "complaint",
    "clarification",
    "resolution",
  ]),
  paymentMethods = new Set([
    "walk_in_cash",
    "rider_pickup",
    "e_wallet",
    "bank_transfer",
  ]),
  documentTypes = new Set([
    "order_slip",
    "packing_list",
    "shipping_manifest",
    "waybill",
    "stock_transfer_receipt",
    "acknowledgement_receipt",
  ]),
  inventoryKinds = new Set([
    "reserved",
    "reservation_released",
    "received",
    "allocated",
    "picked",
    "packed",
    "dispatched",
    "returned",
    "damaged",
    "lost",
    "reconciled",
    "compensating_adjustment",
  ]),
  conditions = new Set([
    "sellable",
    "quarantine",
    "damaged",
    "expired",
    "returned",
    "unknown",
  ]);
async function accessibleTransactions(userId: string) {
  const admin = fulfillmentAdmin(),
    orgs = await actorOrganizations(userId),
    orgIds = orgs.map((x) => x.organization_id),
    ids = new Set<string>();
  const own = await admin
    .from("fulfillment_transactions")
    .select("id")
    .eq("created_by", userId);
  own.data?.forEach((x) => ids.add(x.id));
  if (orgIds.length) {
    const byOrg = await admin
      .from("fulfillment_transactions")
      .select("id")
      .in("organization_id", orgIds);
    byOrg.data?.forEach((x) => ids.add(x.id));
    const partyOrg = await admin
      .from("fulfillment_transaction_parties")
      .select("transaction_id")
      .in("organization_id", orgIds)
      .eq("status", "active");
    partyOrg.data?.forEach((x) => ids.add(x.transaction_id));
  }
  const [partyUser, assignments] = await Promise.all([
    admin
      .from("fulfillment_transaction_parties")
      .select("transaction_id")
      .eq("user_id", userId)
      .eq("status", "active"),
    admin
      .from("transaction_assignments")
      .select("transaction_id")
      .eq("assignee_user_id", userId)
      .in("status", ["assigned", "accepted"]),
  ]);
  partyUser.data?.forEach((x) => ids.add(x.transaction_id));
  assignments.data?.forEach((x) => ids.add(x.transaction_id));
  return [...ids];
}
async function transactionDashboard(ids: string[]) {
  const admin = fulfillmentAdmin(),
    result: Record<string, any[]> = {
      transactions: [],
      serviceRequests: [],
      matches: [],
      parties: [],
      acceptances: [],
      products: [],
      reservations: [],
      allocations: [],
      allocationZones: [],
      ledger: [],
      receipts: [],
      thresholds: [],
      fees: [],
      shipments: [],
      shipmentLegs: [],
      handoffs: [],
      payments: [],
      paymentConfirmations: [],
      paymentAllocations: [],
      paymentHistory: [],
      documents: [],
      documentPayloads: [],
      documentAcknowledgements: [],
      messages: [],
      disputes: [],
      reconciliations: [],
      notifications: [],
      conductReports: [],
    };
  if (!ids.length) return result;
  result.transactions =
    (
      await admin
        .from("fulfillment_transactions")
        .select("*")
        .in("id", ids)
        .order("created_at", { ascending: false })
    ).data ?? [];
  for (const [k, t] of [
    ["serviceRequests", "fulfillment_service_requests"],
    ["parties", "fulfillment_transaction_parties"],
    ["acceptances", "transaction_party_acceptances"],
    ["products", "transaction_product_snapshots"],
    ["reservations", "inventory_reservations"],
    ["allocations", "fulfillment_allocations"],
    ["ledger", "inventory_ledger"],
    ["receipts", "inventory_receipt_details"],
    ["fees", "transaction_fee_line_items"],
    ["shipments", "shipments"],
    ["payments", "payment_declarations"],
    ["documents", "fulfillment_documents"],
    ["messages", "transaction_messages"],
    ["disputes", "transaction_disputes"],
    ["reconciliations", "payment_reconciliations"],
    ["notifications", "transaction_notifications"],
    ["conductReports", "fulfillment_conduct_reports"],
  ] as const)
    result[k] =
      (
        await (admin as any)
          .from(t)
          .select("*")
          .in("transaction_id", ids)
          .order("created_at", { ascending: false })
      ).data ?? [];
  const requestIds = result.serviceRequests.map((x) => x.id),
    allocationIds = result.allocations.map((x) => x.id),
    shipmentIds = result.shipments.map((x) => x.id),
    paymentIds = result.payments.map((x) => x.id),
    documentIds = result.documents.map((x) => x.id);
  if (requestIds.length)
    result.matches =
      (
        await admin
          .from("fulfillment_match_candidates")
          .select("*")
          .in("service_request_id", requestIds)
      ).data ?? [];
  if (allocationIds.length)
    result.allocationZones =
      (
        await admin
          .from("inventory_allocation_zones")
          .select("*")
          .in("allocation_id", allocationIds)
      ).data ?? [];
  if (shipmentIds.length) {
    result.shipmentLegs =
      (
        await admin
          .from("shipment_leg_assignments")
          .select("*")
          .in("shipment_id", shipmentIds)
      ).data ?? [];
    result.handoffs =
      (
        await admin
          .from("shipment_handoffs")
          .select("*")
          .in("shipment_id", shipmentIds)
      ).data ?? [];
  }
  if (paymentIds.length) {
    result.paymentConfirmations =
      (
        await admin
          .from("payment_confirmations")
          .select("*")
          .in("declaration_id", paymentIds)
      ).data ?? [];
    result.paymentAllocations =
      (
        await admin
          .from("payment_allocations")
          .select("*")
          .in("declaration_id", paymentIds)
      ).data ?? [];
    result.paymentHistory =
      (
        await admin
          .from("payment_status_history")
          .select("*")
          .in("declaration_id", paymentIds)
      ).data ?? [];
  }
  if (documentIds.length) {
    result.documentPayloads =
      (
        await admin
          .from("fulfillment_document_payloads")
          .select("*")
          .in("document_id", documentIds)
      ).data ?? [];
    result.documentAcknowledgements =
      (
        await admin
          .from("fulfillment_document_acknowledgements")
          .select("*")
          .in("document_id", documentIds)
      ).data ?? [];
  }
  const locationIds = [
    ...new Set(result.ledger.map((x) => x.custody_location_id)),
  ];
  if (locationIds.length)
    result.thresholds =
      (
        await admin
          .from("stock_thresholds")
          .select("*")
          .in("custody_location_id", locationIds)
      ).data ?? [];
  return result;
}
export async function GET(req: NextRequest) {
  const actor = await fulfillmentActor(req);
  if (!actor) return fulfillmentError("identity_link_required", 401);
  const ids = await accessibleTransactions(actor.userId),
    dashboard = await transactionDashboard(ids),
    gate = await designGate(),
    admin = fulfillmentAdmin();
  const [{ data: preferences }, { data: apps }] = await Promise.all([
    admin
      .from("notification_preferences")
      .select("*")
      .eq("user_id", actor.userId)
      .maybeSingle(),
    admin
      .from("fulfillment_applications")
      .select("id,organization_id,role,status,reference_number")
      .eq("created_by", actor.userId)
      .in("status", ["approved_for_pilot", "accredited"]),
  ]);
  return fulfillmentJson({
    ok: true,
    designGate: gate,
    applications: apps ?? [],
    preferences,
    dashboard,
    marketplaceHandoff: {
      baseUrl: "https://www.marketplaceph.com/",
      ownedDomains: [
        "retail_orders",
        "product_listings",
        "ordinary_services",
        "jobs",
        "hiring",
        "rider_booking",
      ],
      safeReturnPath: "/#/transactions",
    },
    activityRule:
      "Material fulfillment activity must be logged in NegosyoDepot. Emergency, safety, legal, accessibility, and outage exceptions must be documented afterward when safe and lawful.",
  });
}
export async function POST(req: NextRequest) {
  if (!sameOriginWrite(req)) return fulfillmentError("invalid_origin", 403);
  if (requestTooLarge(req, 160 * 1024))
    return fulfillmentError("request_too_large", 413);
  const actor = await fulfillmentActor(req);
  if (!actor) return fulfillmentError("identity_link_required", 401);
  let body: Record<string, any>;
  try {
    body = await req.json();
  } catch {
    return fulfillmentError("invalid_json", 400);
  }
  const action = typeof body.action === "string" ? body.action : "",
    key = typeof body.idempotencyKey === "string" ? body.idempotencyKey : "";
  if (!action || !keyPattern.test(key))
    return fulfillmentError("idempotency_key_required", 400);
  const command = await beginCommand(actor.userId, action, key, body);
  if ("error" in command) {
    const commandError = command.error ?? "command_failed";
    return fulfillmentError(
      commandError,
      commandError === "rate_limit_exceeded" ? 429 : 409,
    );
  }
  if ("duplicate" in command)
    return fulfillmentJson({
      ok: true,
      confirmed: true,
      duplicate: true,
      ...command.duplicate,
    });
  const receiptId = command.receiptId,
    admin = fulfillmentAdmin();
  const done = async (summary: Record<string, unknown>, status = 200) => {
    await finishCommand(receiptId, summary);
    return fulfillmentJson({ ok: true, confirmed: true, ...summary }, status);
  };
  if (action === "createServiceRequest") {
    const appId = String(body.applicationId ?? ""),
      role = String(body.requesterRole ?? ""),
      targets = Array.isArray(body.targetRoles)
        ? body.targetRoles
            .filter((x: any) =>
              ["hub_operator", "logistics_provider", "b2b_provider"].includes(
                x,
              ),
            )
            .slice(0, 3)
        : [],
      services = Array.isArray(body.serviceTypes)
        ? body.serviceTypes
            .map((x: any) => text(x, 80))
            .filter(Boolean)
            .slice(0, 20)
        : [],
      areas = Array.isArray(body.coverageAreas)
        ? body.coverageAreas
            .map((x: any) => text(x, 120))
            .filter(Boolean)
            .slice(0, 30)
        : [];
    if (
      !uuidPattern.test(appId) ||
      !["brand_owner", "hub_operator"].includes(role) ||
      !targets.length ||
      !services.length ||
      !areas.length
    )
      return fulfillmentError("invalid_service_request", 400);
    const { data: app } = await admin
      .from("fulfillment_applications")
      .select("id,created_by,organization_id,role,status")
      .eq("id", appId)
      .in("status", ["approved_for_pilot", "accredited"])
      .maybeSingle();
    const orgs = await actorOrganizations(actor.userId);
    if (
      !app?.organization_id ||
      app.role !== role ||
      (app.created_by !== actor.userId &&
        !orgs.some((x) => x.organization_id === app.organization_id))
    )
      return fulfillmentError("approved_application_required", 403);
    const tx = await admin
      .from("fulfillment_transactions")
      .insert({
        created_by: actor.userId,
        organization_id: app.organization_id,
        status: "requested",
        idempotency_key: key,
        requested_at: new Date().toISOString(),
      })
      .select("id,reference_number,status,source_version")
      .single();
    if (tx.error) return fulfillmentError("transaction_create_failed", 409);
    await admin.from("fulfillment_transaction_parties").insert({
      transaction_id: tx.data.id,
      organization_id: app.organization_id,
      user_id: actor.userId,
      party_role: role === "brand_owner" ? "brand_owner" : "hub",
      status: "active",
    });
    const request = await admin
      .from("fulfillment_service_requests")
      .insert({
        transaction_id: tx.data.id,
        requester_application_id: app.id,
        requester_role: role,
        target_roles: targets,
        service_types: services,
        coverage_level: text(body.coverageLevel, 40) || "city_municipality",
        coverage_areas: areas,
        constraints:
          body.constraints && typeof body.constraints === "object"
            ? body.constraints
            : {},
        capacity_band: text(body.capacityBand, 300),
        availability_from: body.availabilityFrom || null,
        availability_until: body.availabilityUntil || null,
        status: "open",
        created_by: actor.userId,
      })
      .select("id,status")
      .single();
    if (request.error) return fulfillmentError("service_request_failed", 409);
    if (body.skuLinkId && uuidPattern.test(body.skuLinkId)) {
      const { data: sku } = await admin
        .from("marketplace_sku_links")
        .select(
          "*,marketplace_catalog_projections!inner(id,source_listing_id,title,image_urls,publication_state,fresh_until)",
        )
        .eq("id", body.skuLinkId)
        .eq("publication_state", "published")
        .maybeSingle();
      const projection = sku?.marketplace_catalog_projections as any;
      if (!sku || !projection || new Date(projection.fresh_until) <= new Date())
        return fulfillmentError("marketplace_projection_unavailable", 409);
      const quantity = Number(body.quantity);
      if (!Number.isInteger(quantity) || quantity < 1)
        return fulfillmentError("invalid_quantity", 400);
      const snapshot = {
        transaction_id: tx.data.id,
        projection_id: projection.id,
        sku_link_id: sku.id,
        source_listing_id: projection.source_listing_id,
        source_sku_id: sku.source_sku_id,
        title_snapshot: projection.title,
        option_snapshot: sku.option_summary,
        image_urls_snapshot: projection.image_urls,
        catalog_version: sku.catalog_version,
        price_version: sku.price_version,
        inventory_version: sku.inventory_version,
        price_snapshot_minor: sku.commercial_price_minor ?? 0,
        currency: sku.currency,
        quantity,
        packaging_storage_requirements: text(
          body.packagingStorageRequirements,
          1000,
        ),
        snapshot_hash: createHash("sha256")
          .update(
            JSON.stringify({
              source: sku.source_sku_id,
              catalog: sku.catalog_version,
              price: sku.price_version,
              amount: sku.commercial_price_minor,
              quantity,
            }),
          )
          .digest("hex"),
      };
      await admin.from("transaction_product_snapshots").insert(snapshot);
    }
    await admin.from("fulfillment_transaction_status_history").insert({
      transaction_id: tx.data.id,
      to_status: "requested",
      actor_user_id: actor.userId,
    });
    return done({ transaction: tx.data, serviceRequest: request.data }, 201);
  }
  if (action === "findMatches") {
    const gate = await designGate();
    if (!gate.approved)
      return fulfillmentError("design_approval_required", 428, {
        missing: gate.missing,
      });
    const requestId = String(body.serviceRequestId ?? ""),
      { data: request } = await admin
        .from("fulfillment_service_requests")
        .select("*")
        .eq("id", requestId)
        .maybeSingle();
    if (!request) return fulfillmentError("request_not_found", 404);
    const access = await transactionAccess(
      actor.userId,
      request.transaction_id,
    );
    if (!access?.canManage)
      return fulfillmentError("transaction_manage_required", 403);
    const roles = request.target_roles as string[],
      { data: apps } = await admin
        .from("fulfillment_applications")
        .select("id,organization_id,role,status")
        .in("role", roles)
        .in("status", ["approved_for_pilot", "accredited"]),
      appIds = (apps ?? []).map((x) => x.id),
      { data: coverage } = appIds.length
        ? await admin
            .from("application_service_areas")
            .select("application_id,coverage_level,area_name,approved")
            .in("application_id", appIds)
            .eq("approved", true)
        : { data: [] };
    const candidates = (apps ?? [])
      .filter((a) =>
        (coverage ?? []).some(
          (c) =>
            c.application_id === a.id &&
            (request.coverage_areas.includes(c.area_name) ||
              c.coverage_level === "national"),
        ),
      )
      .map((a) => ({
        service_request_id: request.id,
        matched_application_id: a.id,
        matched_organization_id: a.organization_id,
        matched_role: a.role,
        score: 80,
        match_reasons: [
          "Approved role",
          "Approved overlapping coverage",
          "Availability requires confirmation",
        ],
        constraints_checked: {
          serviceTypes: request.service_types,
          capacity: request.capacity_band,
        },
        generated_by: "rules_v1",
      }));
    const persistedCandidates = candidates.length
      ? ((
          await admin
            .from("fulfillment_match_candidates")
            .upsert(candidates, {
              onConflict: "service_request_id,matched_application_id",
            })
            .select("*")
        ).data ?? [])
      : [];
    await admin
      .from("fulfillment_service_requests")
      .update({
        status: candidates.length ? "matched" : "matching",
        updated_at: new Date().toISOString(),
      })
      .eq("id", request.id);
    return done({
      candidateCount: persistedCandidates.length,
      candidates: persistedCandidates,
    });
  }
  if (action === "expressInterest") {
    const candidateId = String(body.candidateId ?? ""),
      { data: candidate } = await admin
        .from("fulfillment_match_candidates")
        .select("*,fulfillment_service_requests!inner(transaction_id)")
        .eq("id", candidateId)
        .maybeSingle();
    if (!candidate) return fulfillmentError("candidate_not_found", 404);
    const { data: app } = await admin
        .from("fulfillment_applications")
        .select("created_by,organization_id,status")
        .eq("id", candidate.matched_application_id)
        .maybeSingle(),
      orgs = await actorOrganizations(actor.userId);
    if (
      !app ||
      !["approved_for_pilot", "accredited"].includes(app.status) ||
      (app.created_by !== actor.userId &&
        !orgs.some((x) => x.organization_id === app.organization_id))
    )
      return fulfillmentError("candidate_party_required", 403);
    const amount =
      body.quoteAmountMinor == null ? null : Number(body.quoteAmountMinor);
    if (amount !== null && (!Number.isSafeInteger(amount) || amount < 0))
      return fulfillmentError("invalid_quote", 400);
    const status = amount === null ? "interested" : "quoted";
    await admin
      .from("fulfillment_match_candidates")
      .update({
        status,
        quote_summary: text(body.quoteSummary, 1000),
        quote_amount_minor: amount,
        quote_valid_until: body.quoteValidUntil || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", candidateId);
    return done({ status, candidateId });
  }
  if (action === "acceptMatch") {
    const candidateId = String(body.candidateId ?? ""),
      { data: c } = await admin
        .from("fulfillment_match_candidates")
        .select(
          "*,fulfillment_service_requests!inner(transaction_id,request_version)",
        )
        .eq("id", candidateId)
        .in("status", ["interested", "quoted"])
        .maybeSingle();
    if (!c) return fulfillmentError("interested_candidate_required", 409);
    const req = c.fulfillment_service_requests as any,
      access = await transactionAccess(actor.userId, req.transaction_id);
    if (!access?.canManage)
      return fulfillmentError("transaction_manage_required", 403);
    const { data: matchedApplication } = await admin
      .from("fulfillment_applications")
      .select("created_by")
      .eq("id", c.matched_application_id)
      .maybeSingle();
    if (!matchedApplication?.created_by)
      return fulfillmentError("matched_party_owner_missing", 409);
    await admin
      .from("fulfillment_match_candidates")
      .update({ status: "accepted" })
      .eq("id", candidateId);
    await admin.from("fulfillment_transaction_parties").upsert(
      {
        transaction_id: req.transaction_id,
        organization_id: c.matched_organization_id,
        user_id: matchedApplication.created_by,
        party_role:
          c.matched_role === "hub_operator"
            ? "hub"
            : c.matched_role === "logistics_provider"
              ? "logistics"
              : "operations_contact",
        status: "active",
      },
      { onConflict: "transaction_id,party_role,organization_id,user_id" },
    );
    await admin.from("transaction_party_acceptances").insert({
      transaction_id: req.transaction_id,
      party_organization_id: c.matched_organization_id,
      acceptance_type: "service_scope",
      accepted_version: req.request_version,
      decision: "accepted",
      note: text(body.note, 500),
      decided_by: actor.userId,
    });
    await admin
      .from("fulfillment_transactions")
      .update({ status: "accepted", accepted_at: new Date().toISOString() })
      .eq("id", req.transaction_id);
    await admin.from("fulfillment_transaction_status_history").insert({
      transaction_id: req.transaction_id,
      from_status: "requested",
      to_status: "accepted",
      actor_user_id: actor.userId,
    });
    return done({ status: "accepted", transactionId: req.transaction_id });
  }
  if (action === "addFee") {
    const txId = String(body.transactionId ?? ""),
      access = await transactionAccess(actor.userId, txId),
      gate = await designGate(),
      category = String(body.feeCategory ?? ""),
      description = text(body.description, 300),
      explanation = text(body.explanation, 1000),
      amount = Number(body.amountMinor);
    if (!access?.canManage)
      return fulfillmentError("transaction_manage_required", 403);
    if (!gate.approved)
      return fulfillmentError("design_approval_required", 428, {
        missing: gate.missing,
      });
    if (
      !feeCategories.has(category) ||
      !description ||
      !Number.isSafeInteger(amount) ||
      amount < 0 ||
      (category === "miscellaneous" && explanation.length < 20)
    )
      return fulfillmentError("invalid_fee_line", 422);
    const line = await admin
      .from("transaction_fee_line_items")
      .insert({
        transaction_id: txId,
        fee_code: text(body.feeCode, 80) || category,
        fee_category: category,
        description_snapshot: description,
        quantity: Number(body.quantity) || 1,
        unit_amount_minor: amount,
        total_amount_minor: amount,
        currency: "PHP",
        payer_organization_id: body.payerOrganizationId || null,
        payee_organization_id: body.payeeOrganizationId || null,
        explanation: explanation || null,
        status: "proposed",
      })
      .select("*")
      .single();
    if (line.error) return fulfillmentError("fee_line_failed", 409);
    return done({ fee: line.data }, 201);
  }
  if (action === "acceptFee") {
    const id = String(body.feeLineId ?? ""),
      { data: line } = await admin
        .from("transaction_fee_line_items")
        .select("*")
        .eq("id", id)
        .maybeSingle();
    if (!line || !(await transactionAccess(actor.userId, line.transaction_id)))
      return fulfillmentError("fee_access_denied", 403);
    await admin.from("transaction_party_acceptances").insert({
      transaction_id: line.transaction_id,
      party_user_id: actor.userId,
      acceptance_type: "fees",
      accepted_version: line.line_version,
      decision: body.decision === "rejected" ? "rejected" : "accepted",
      note: text(body.note, 500),
      decided_by: actor.userId,
    });
    if (body.decision !== "rejected")
      await admin
        .from("transaction_fee_line_items")
        .update({
          status: "accepted",
          accepted_by: actor.userId,
          accepted_at: new Date().toISOString(),
        })
        .eq("id", id);
    return done({
      feeLineId: id,
      decision: body.decision === "rejected" ? "rejected" : "accepted",
    });
  }
  if (action === "requestReservationRelease") {
    const gate = await designGate();
    if (!gate.approved) return fulfillmentError("design_approval_required", 428, { missing: gate.missing });
    if (!(await isOperations(actor.userId))) return fulfillmentError("operations_assignment_required", 403);
    const reservationId = String(body.reservationId ?? "");
    if (!uuidPattern.test(reservationId)) return fulfillmentError("invalid_reservation", 400);
    const release = await admin.rpc("queue_marketplace_reservation_release", {
      target_reservation: reservationId, release_reason: "released", actor_user: actor.userId,
    });
    if (release.error) return fulfillmentError(release.error.message.slice(0, 120), 409);
    return done({ reservationId, status: "release_requested", queued: release.data === true });
  }
  if (action === "acceptReservation") {
    // MarketplacePH is authoritative for sellable stock. A browser or an
    // operations user must never self-approve a reservation: only the signed,
    // replay-protected integration event may call the atomic database function.
    return fulfillmentError("marketplace_reservation_decision_required", 409);
    /* istanbul ignore next -- retained temporarily for rollback comparison
    const gate = await designGate();
    if (!gate.approved)
      return fulfillmentError("design_approval_required", 428, {
        missing: gate.missing,
      });
    if (!(await isOperations(actor.userId)))
      return fulfillmentError("operations_assignment_required", 403);
    const id = String(body.reservationId ?? ""),
      sourceVersion = Number(body.sourceInventoryVersion),
      { data: r } = await admin
        .from("inventory_reservations")
        .select("*")
        .eq("id", id)
        .eq("status", "pending_source_acceptance")
        .maybeSingle();
    if (
      !r ||
      !Number.isSafeInteger(sourceVersion) ||
      sourceVersion < r.expected_inventory_version
    )
      return fulfillmentError("source_inventory_version_conflict", 409);
    await admin
      .from("inventory_reservations")
      .update({
        status: "accepted",
        accepted_inventory_version: sourceVersion,
        source_response_code: text(body.sourceResponseCode, 80) || "accepted",
      })
      .eq("id", id);
    await admin.from("inventory_reservation_status_history").insert({
      reservation_id: id,
      from_status: "pending_source_acceptance",
      to_status: "accepted",
      source_inventory_version: sourceVersion,
      reason_code: "marketplace_source_accepted",
      actor_user_id: actor.userId,
      event_id: key,
    });
    await admin.from("integration_outbox").insert({
      destination_system: "marketplaceph",
      event_type: "fulfillment.reservation_accepted",
      aggregate_type: "inventory_reservation",
      aggregate_id: id,
      aggregate_version: sourceVersion,
      idempotency_key: key,
      payload: {
        reservationId: id,
        transactionId: r.transaction_id,
        skuLinkId: r.sku_link_id,
        quantity: r.quantity,
      },
      status: "pending",
    });
    return done({
      reservationId: id,
      status: "accepted",
      sourceInventoryVersion: sourceVersion,
    });
    */
  }
  if (action === "inventoryEvent") {
    const txId = String(body.transactionId ?? ""),
      sku = String(body.skuLinkId ?? ""),
      location = String(body.custodyLocationId ?? ""),
      kind = String(body.eventType ?? ""),
      condition = String(body.condition ?? "sellable"),
      delta = Number(body.quantityDelta),
      expected = Number(body.expectedVersion),
      access = await transactionAccess(actor.userId, txId);
    if (
      !access?.canManage ||
      !uuidPattern.test(sku) ||
      !uuidPattern.test(location) ||
      !inventoryKinds.has(kind) ||
      !conditions.has(condition) ||
      !Number.isInteger(delta) ||
      delta === 0 ||
      !Number.isInteger(expected) ||
      expected < 0
    )
      return fulfillmentError("invalid_inventory_event", 422);
    const rpc = await admin.rpc("append_inventory_event_atomic", {
      target_transaction: txId,
      target_sku: sku,
      target_location: location,
      event_kind: kind,
      delta,
      stock_condition: condition,
      expected_version: expected,
      command_event_id: key,
      actor: actor.userId,
      metadata: { note: text(body.note, 500) },
      compensates: body.compensatesLedgerId || null,
    });
    if (rpc.error) {
      if (!rpc.error.message.includes("inventory_version_conflict"))
        console.error("inventory_event_rpc_failed", {
          code: rpc.error.code,
          message: rpc.error.message,
        });
      return fulfillmentError(
        rpc.error.message.includes("version")
          ? "inventory_version_conflict"
          : rpc.error.message.includes("approval")
            ? "design_approval_required"
            : "inventory_event_failed",
        409,
      );
    }
    const event = Array.isArray(rpc.data) ? rpc.data[0] : rpc.data;
    if (body.receipt && typeof body.receipt === "object") {
      const r = body.receipt;
      await admin.from("inventory_receipt_details").insert({
        transaction_id: txId,
        ledger_event_id: event.ledger_id,
        shipment_id: r.shipmentId || null,
        expected_quantity: Number(r.expectedQuantity) || 0,
        accepted_quantity: Number(r.acceptedQuantity) || 0,
        rejected_quantity: Number(r.rejectedQuantity) || 0,
        damaged_quantity: Number(r.damagedQuantity) || 0,
        quarantined_quantity: Number(r.quarantinedQuantity) || 0,
        discrepancy_note: text(r.discrepancyNote, 1000),
        received_by: actor.userId,
      });
    }
    return done({ inventoryEvent: event });
  }
  if (action === "declarePayment") {
    const txId = String(body.transactionId ?? ""),
      access = await transactionAccess(actor.userId, txId),
      gate = await designGate(),
      method = String(body.paymentMethod ?? ""),
      amount = Number(body.amountMinor),
      external = text(body.externalReference, 300);
    if (!access || !gate.approved)
      return fulfillmentError(
        !access ? "transaction_access_denied" : "design_approval_required",
        !access ? 403 : 428,
        { missing: gate.missing },
      );
    if (
      !paymentMethods.has(method) ||
      !Number.isSafeInteger(amount) ||
      amount < 0 ||
      !external
    )
      return fulfillmentError("invalid_payment_declaration", 422);
    const hash = createHash("sha256").update(external).digest("hex"),
      safe = `…${external.slice(-4)}`,
      declaration = await admin
        .from("payment_declarations")
        .insert({
          transaction_id: txId,
          declared_by: actor.userId,
          declaration_type: body.declarationType || "external_payment_reported",
          payment_method: method,
          amount_minor: amount,
          currency: "PHP",
          external_reference_hash: hash,
          safe_reference: safe,
          payer_organization_id: body.payerOrganizationId || null,
          payee_organization_id: body.payeeOrganizationId || null,
          occurred_at: body.occurredAt || new Date().toISOString(),
          status: "declared",
        })
        .select("id,status,safe_reference")
        .single();
    if (declaration.error)
      return fulfillmentError("payment_declaration_failed", 409);
    await admin.from("payment_status_history").insert({
      declaration_id: declaration.data.id,
      to_status: "declared",
      reason_code: "external_payment_reported",
      actor_user_id: actor.userId,
      event_id: key,
    });
    return done(
      {
        declaration: declaration.data,
        disclaimer:
          "External payment declaration only; NegosyoDepot did not process or hold funds.",
      },
      201,
    );
  }
  if (action === "confirmPayment") {
    const id = String(body.declarationId ?? ""),
      { data: d } = await admin
        .from("payment_declarations")
        .select("*")
        .eq("id", id)
        .maybeSingle(),
      gate = await designGate();
    if (!d || !gate.approved)
      return fulfillmentError(
        !d ? "declaration_not_found" : "design_approval_required",
        !d ? 404 : 428,
        { missing: gate.missing },
      );
    const access = await transactionAccess(actor.userId, d.transaction_id);
    if (!access?.canManage)
      return fulfillmentError("payment_confirmation_forbidden", 403);
    const status = ["confirmed", "rejected", "needs_information"].includes(
      body.confirmationStatus,
    )
      ? body.confirmationStatus
      : "needs_information";
    const c = await admin
      .from("payment_confirmations")
      .insert({
        declaration_id: id,
        confirmed_by: actor.userId,
        confirmation_status: status,
        safe_reference: d.safe_reference,
      })
      .select("id,confirmation_status,confirmed_at")
      .single();
    await admin
      .from("payment_declarations")
      .update({
        status:
          status === "confirmed"
            ? "confirmed"
            : status === "rejected"
              ? "rejected"
              : "under_review",
      })
      .eq("id", id);
    await admin.from("payment_status_history").insert({
      declaration_id: id,
      from_status: d.status,
      to_status:
        status === "confirmed"
          ? "confirmed"
          : status === "rejected"
            ? "rejected"
            : "under_review",
      reason_code: text(body.reasonCode, 80) || status,
      actor_user_id: actor.userId,
      event_id: key,
    });
    return done({ confirmation: c.data });
  }
  if (action === "generateDocument") {
    const txId = String(body.transactionId ?? ""),
      type = String(body.documentType ?? ""),
      access = await transactionAccess(actor.userId, txId),
      gate = await designGate();
    if (!access?.canManage || !documentTypes.has(type) || !gate.approved)
      return fulfillmentError(
        !access?.canManage
          ? "transaction_manage_required"
          : !gate.approved
            ? "design_approval_required"
            : "invalid_document_type",
        !access?.canManage ? 403 : 422,
        { missing: gate.missing },
      );
    const payload =
        body.payload && typeof body.payload === "object" ? body.payload : {},
      required = [
        "parties",
        "origin",
        "destination",
        "items",
        "handlingInstructions",
        "timestamps",
      ];
    if (!required.every((k) => k in payload))
      return fulfillmentError("document_payload_incomplete", 422);
    const number = `ND-${type.toUpperCase().replaceAll("_", "").slice(0, 8)}-${new Date().getFullYear()}-${randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase()}`,
      title =
        type === "acknowledgement_receipt"
          ? "Internal acknowledgement — not an official receipt"
          : labelDoc(type),
      doc = await admin
        .from("fulfillment_documents")
        .insert({
          transaction_id: txId,
          document_type: type,
          title,
          document_number: number,
          created_by: actor.userId,
          current_version: 1,
          status: "issued",
        })
        .select(
          "id,document_number,title,current_version,acknowledgement_label",
        )
        .single();
    if (doc.error) return fulfillmentError("document_create_failed", 409);
    await admin.from("fulfillment_document_payloads").insert({
      document_id: doc.data.id,
      version: 1,
      payload,
      payload_hash: createHash("sha256")
        .update(JSON.stringify(payload))
        .digest("hex"),
      created_by: actor.userId,
    });
    return done({ document: doc.data }, 201);
  }
  if (action === "message") {
    const txId = String(body.transactionId ?? ""),
      category = String(body.messageCategory ?? ""),
      message = text(body.message, 4000);
    if (
      !(await transactionAccess(actor.userId, txId)) ||
      !messageCategories.has(category) ||
      !message
    )
      return fulfillmentError("invalid_transaction_message", 422);
    const sent = await admin
      .from("transaction_messages")
      .insert({
        transaction_id: txId,
        sender_user_id: actor.userId,
        message_type: "message",
        message_category: category,
        body: message,
        visibility: "parties",
      })
      .select("id,created_at")
      .single();
    return done({ message: sent.data }, 201);
  }
  if (action === "openDispute") {
    const txId = String(body.transactionId ?? ""),
      access = await transactionAccess(actor.userId, txId),
      gate = await designGate(),
      summary = text(body.summary, 1000),
      category = String(body.category ?? "other");
    if (
      !access ||
      !gate.approved ||
      summary.length < 10 ||
      ![
        "quantity",
        "condition",
        "handoff",
        "fee",
        "payment_declaration",
        "service_level",
        "other",
      ].includes(category)
    )
      return fulfillmentError(
        !gate.approved ? "design_approval_required" : "invalid_dispute",
        422,
        { missing: gate.missing },
      );
    const dispute = await admin
      .from("transaction_disputes")
      .insert({
        transaction_id: txId,
        opened_by: actor.userId,
        category,
        summary,
        status: "open",
      })
      .select("id,status")
      .single();
    if (dispute.error) return fulfillmentError("dispute_failed", 409);
    await admin.from("dispute_status_history").insert({
      dispute_id: dispute.data.id,
      to_status: "open",
      reason_code: "party_opened",
      actor_user_id: actor.userId,
    });
    await admin
      .from("fulfillment_transactions")
      .update({ status: "disputed" })
      .eq("id", txId);
    return done({ dispute: dispute.data }, 201);
  }
  if (action === "savePreferences") {
    const prefs = await admin
      .from("notification_preferences")
      .upsert({
        user_id: actor.userId,
        critical_stock: body.criticalStock !== false,
        shipment_exceptions: body.shipmentExceptions !== false,
        payment_discrepancies: body.paymentDiscrepancies !== false,
        disputes: body.disputes !== false,
        quiet_hours_start: body.quietHoursStart || null,
        quiet_hours_end: body.quietHoursEnd || null,
        timezone: "Asia/Manila",
        escalation_after_minutes: Math.min(
          10080,
          Math.max(15, Number(body.escalationAfterMinutes) || 1440),
        ),
        updated_at: new Date().toISOString(),
      })
      .select("*")
      .single();
    return done({ preferences: prefs.data });
  }
  if (action === "conductReport") {
    const txId = body.transactionId ? String(body.transactionId) : null;
    if (txId && !(await transactionAccess(actor.userId, txId)))
      return fulfillmentError("transaction_access_denied", 403);
    const category = String(body.category ?? ""),
      summary = text(body.summary, 1200),
      exception = [
        "emergency",
        "safety",
        "legal",
        "accessibility",
        "outage",
      ].includes(body.exceptionClaimed)
        ? body.exceptionClaimed
        : null;
    if (
      ![
        "circumvention",
        "fraud",
        "harassment",
        "privacy",
        "unsafe_activity",
        "other",
      ].includes(category) ||
      summary.length < 20
    )
      return fulfillmentError("invalid_conduct_report", 422);
    const report = await admin
      .from("fulfillment_conduct_reports")
      .insert({
        transaction_id: txId,
        reported_by: actor.userId,
        reported_user_id: body.reportedUserId || null,
        reported_organization_id: body.reportedOrganizationId || null,
        category,
        summary,
        exception_claimed: exception,
      })
      .select("id,status")
      .single();
    return done(
      { report: report.data, exceptionRecorded: Boolean(exception) },
      201,
    );
  }
  if (action === "appeal") {
    const enforcementId = String(body.enforcementActionId ?? ""),
      grounds = text(body.grounds, 1200),
      { data: e } = await admin
        .from("fulfillment_enforcement_actions")
        .select("id,fulfillment_conduct_reports!inner(reported_user_id)")
        .eq("id", enforcementId)
        .maybeSingle();
    if (
      !e ||
      (e.fulfillment_conduct_reports as any).reported_user_id !==
        actor.userId ||
      grounds.length < 20
    )
      return fulfillmentError("appeal_forbidden", 403);
    const appeal = await admin
      .from("fulfillment_enforcement_appeals")
      .insert({
        enforcement_action_id: enforcementId,
        appellant_user_id: actor.userId,
        grounds,
      })
      .select("id,status")
      .single();
    return done({ appeal: appeal.data }, 201);
  }
  return fulfillmentError("unsupported_action", 400);
}
function labelDoc(type: string) {
  return type.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
export const dynamic = "force-dynamic";
