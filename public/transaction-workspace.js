(() => {
  const route = "/transactions",
    api = "/api/fulfillment/transactions",
    state = { data: null, selected: null, tab: "overview" },
    esc = (v) =>
      String(v ?? "").replace(
        /[&<>'"]/g,
        (c) =>
          ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            "'": "&#39;",
            '"': "&quot;",
          })[c],
      ),
    label = (v) =>
      String(v || "")
        .replaceAll("_", " ")
        .replace(/\b\w/g, (c) => c.toUpperCase()),
    money = (n) =>
      new Intl.NumberFormat("en-PH", {
        style: "currency",
        currency: "PHP",
      }).format(Number(n || 0) / 100),
    post = async (body, button) => {
      if (button) button.disabled = true;
      try {
        body.idempotencyKey =
          body.idempotencyKey || crypto.randomUUID().replaceAll("-", "");
        const r = await fetch(api, {
            method: "POST",
            credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
          d = await r.json().catch(() => ({}));
        if (!r.ok || !d.confirmed)
          throw Object.assign(new Error(d.error || "not_confirmed"), {
            data: d,
          });
        return d;
      } finally {
        if (button) button.disabled = false;
      }
    };
  window.transactionWorkspacePage = () =>
    `<section class="page-hero"><div class="container"><div class="breadcrumbs"><a href="#/">Home</a> / My Workspace / Fulfillment transactions</div><div class="section-kicker">Shared role-aware operations</div><h1>Manage fulfillment work with every material step on record.</h1><p>Match approved parties, accept scope and fees, track custody and inventory, record external payments, issue controlled documents, resolve discrepancies, and keep MarketplacePH as the retail system of record.</p></div></section><section class="section" style="padding-top:12px"><div class="container transaction-workspace" id="transactionRoot" aria-live="polite"><div class="sync-skeleton"><span></span><span></span><span></span></div></div></section>`;
  const items = (list, empty, render) =>
      list.length
        ? `<div class="transaction-list">${list.map(render).join("")}</div>`
        : `<p class="transaction-empty">${empty}</p>`,
    txData = (id) => {
      const d = state.data.dashboard;
      const scoped = Object.fromEntries(
        Object.entries(d).map(([k, v]) => [
          k,
          Array.isArray(v) ? v.filter((x) => x.transaction_id === id) : v,
        ]),
      );
      const requestIds = scoped.serviceRequests.map((x) => x.id),
        allocationIds = scoped.allocations.map((x) => x.id),
        shipmentIds = scoped.shipments.map((x) => x.id),
        paymentIds = scoped.payments.map((x) => x.id),
        documentIds = scoped.documents.map((x) => x.id);
      scoped.matches = d.matches.filter((x) =>
        requestIds.includes(x.service_request_id),
      );
      scoped.allocationZones = d.allocationZones.filter((x) =>
        allocationIds.includes(x.allocation_id),
      );
      scoped.shipmentLegs = d.shipmentLegs.filter((x) =>
        shipmentIds.includes(x.shipment_id),
      );
      scoped.handoffs = d.handoffs.filter((x) =>
        shipmentIds.includes(x.shipment_id),
      );
      scoped.paymentConfirmations = d.paymentConfirmations.filter((x) =>
        paymentIds.includes(x.declaration_id),
      );
      scoped.paymentAllocations = d.paymentAllocations.filter((x) =>
        paymentIds.includes(x.declaration_id),
      );
      scoped.paymentHistory = d.paymentHistory.filter((x) =>
        paymentIds.includes(x.declaration_id),
      );
      scoped.documentPayloads = d.documentPayloads.filter((x) =>
        documentIds.includes(x.document_id),
      );
      scoped.documentAcknowledgements = d.documentAcknowledgements.filter((x) =>
        documentIds.includes(x.document_id),
      );
      return scoped;
    },
    gate = () => {
      const g = state.data.designGate;
      return `<div class="transaction-gate ${g.approved ? "ready" : ""}"><b>${g.approved ? "Owner design gate approved" : "Automation remains paused"}</b><p>${g.approved ? "The recorded operating, accounting, fee, custody, payment-confirmation, dispute, and legal designs are approved for this local/staging workflow." : `Missing approvals: ${g.missing.map(label).join(", ")}. Drafts remain visible, but automated operational commands must not run.`}</p></div>`;
    };
  function createRequest() {
    const apps = state.data.applications.filter((a) =>
      ["brand_owner", "hub_operator"].includes(a.role),
    );
    if (!apps.length)
      return `<section class="transaction-panel"><h2>Create a service request</h2><p>An approved Brand Owner or Hub Operator application is required before creating an operational request.</p><a class="btn btn-primary" href="#/fulfillmentbymsmes">Open role journeys</a></section>`;
    return `<section class="transaction-panel"><h2>Create a fulfillment service request</h2><p>A match is a suggestion—not a booking or reservation. Required parties must express interest and accept inside NegosyoDepot.</p><form id="serviceRequestForm"><div class="transaction-fields"><label>Approved role application<select name="applicationId">${apps.map((a) => `<option value="${a.id}" data-role="${a.role}">${esc(a.reference_number)} · ${label(a.role)}</option>`).join("")}</select></label><fieldset><legend>Target roles</legend><label><input type="checkbox" name="targetRole" value="hub_operator" checked> Hub operator</label><label><input type="checkbox" name="targetRole" value="logistics_provider"> Logistics provider</label><label><input type="checkbox" name="targetRole" value="b2b_provider"> B2B provider</label></fieldset><label class="full">Service types, comma-separated<input name="serviceTypes" placeholder="storage, packing, shipping" required></label><label>Coverage level<select name="coverageLevel"><option value="city_municipality">City / municipality</option><option value="province">Province</option><option value="region">Region</option><option value="national">National</option><option value="lane">Lane</option></select></label><label>Coverage areas, comma-separated<input name="coverageAreas" required></label><label>Capacity band<input name="capacityBand"></label><label>MarketplacePH SKU identifier (optional)<input name="skuLinkId" placeholder="Approved projection UUID"></label><label>Quantity<input name="quantity" type="number" min="1"></label><label class="full">Packaging / storage requirements<textarea name="requirements"></textarea></label></div><div class="transaction-actions"><button class="btn btn-primary">Create private request</button><span role="status"></span></div></form></section>`;
  }
  function summary(tx) {
    const all = txData(tx.id);
    return `<article class="transaction-card"><span class="transaction-status">${label(tx.status)}</span><h3>${esc(tx.reference_number)}</h3><p>Version ${tx.source_version} · Requested ${tx.requested_at ? new Date(tx.requested_at).toLocaleString() : "Not issued"}</p><div class="transaction-metrics"><article><small>Products</small><strong>${all.products.length}</strong></article><article><small>Reservations</small><strong>${all.reservations.length}</strong></article><article><small>Stock events</small><strong>${all.ledger.length}</strong></article><article><small>Shipments</small><strong>${all.shipments.length}</strong></article><article><small>Fees</small><strong>${all.fees.length}</strong></article><article><small>Disputes</small><strong>${all.disputes.length}</strong></article></div><div class="transaction-actions"><button class="btn btn-primary" type="button" data-open-transaction="${tx.id}">Open transaction</button></div></article>`;
  }
  function overview(tx, d) {
    return `<div class="transaction-grid"><section><h3>Immutable MarketplacePH snapshots</h3>${items(d.products, "No product snapshot attached.", (x) => `<div class="transaction-row"><b>${esc(x.title_snapshot)}</b><br>${esc(x.source_sku_id)} · Catalog v${x.catalog_version} · Price v${x.price_version || "—"} · Inventory v${x.inventory_version || "—"}<br>${x.quantity} units · ${money(x.price_snapshot_minor)} each<br><a href="https://www.marketplaceph.com/" target="_blank" rel="noopener noreferrer">Open MarketplacePH ↗</a></div>`)}</section><section><h3>Matches and party acceptance</h3>${items(
      d.serviceRequests,
      "No service request.",
      (r) => {
        const matches = state.data.dashboard.matches.filter(
          (m) => m.service_request_id === r.id,
        );
        return `<div class="transaction-row"><b>${esc(r.service_types.join(", "))}</b><br>${esc(r.coverage_areas.join(", "))}<div class="transaction-actions"><button class="btn btn-outline" data-find-matches="${r.id}" ${state.data.designGate.approved ? "" : "disabled"}>Find approved matches</button></div>${matches.map((m) => `<p>${label(m.matched_role)} · Score ${m.score} · ${label(m.status)}${["interested", "quoted"].includes(m.status) ? ` <button class="btn btn-soft" data-accept-match="${m.id}">Accept</button>` : ""}</p>`).join("")}</div>`;
      },
    )}</section></div>`;
  }
  function finance(tx, d) {
    return `<div class="transaction-grid"><section><h3>Visible fee lines</h3>${items(d.fees, "No fee lines.", (f) => `<div class="transaction-row"><b>${label(f.fee_category)}</b> · ${money(f.total_amount_minor)} · ${label(f.status)}<br>${esc(f.description_snapshot)}${f.explanation ? `<br>${esc(f.explanation)}` : ""}${f.status === "proposed" ? `<button class="btn btn-soft" data-accept-fee="${f.id}">Accept line</button>` : ""}</div>`)}<form data-add-fee="${tx.id}"><label>Fee category<select name="category">${["product", "packaging", "storage", "packing", "fulfillment", "shipping", "override_commission", "administration", "miscellaneous", "automation", "discount", "tax", "adjustment"].map((x) => `<option value="${x}">${label(x)}</option>`).join("")}</select></label><label>Description<input name="description" required></label><label>Amount (PHP)<input name="amount" type="number" min="0" step=".01" required></label><label>Explanation (required for miscellaneous)<textarea name="explanation"></textarea></label><button class="btn btn-primary" ${state.data.designGate.approved ? "" : "disabled"}>Propose fee</button></form></section><section><h3>External payment declarations</h3>${items(d.payments, "No external payment declarations.", (p) => `<div class="transaction-row"><b>${label(p.payment_method || p.declaration_type)}</b> · ${money(p.amount_minor)} · ${label(p.status)}<br>Reference ${esc(p.safe_reference || "protected")}<br><small>NegosyoDepot did not process or hold these funds.</small>${p.status === "declared" ? `<button class="btn btn-soft" data-confirm-payment="${p.id}">Confirm record</button>` : ""}</div>`)}<form data-declare-payment="${tx.id}"><label>Method<select name="method"><option value="walk_in_cash">Walk-in cash</option><option value="rider_pickup">Rider pickup payment</option><option value="e_wallet">E-wallet</option><option value="bank_transfer">Bank transfer</option></select></label><label>Amount (PHP)<input name="amount" type="number" min="0" step=".01" required></label><label>External reference<input name="reference" autocomplete="off" required></label><button class="btn btn-primary" ${state.data.designGate.approved ? "" : "disabled"}>Record external declaration</button></form></section></div>`;
  }
  function operations(tx, d) {
    return `<div class="transaction-grid"><section><h3>Custody and inventory ledger</h3>${items(d.ledger, "No custody events.", (x) => `<div class="transaction-row"><b>${label(x.event_type)}</b> · ${x.quantity_delta > 0 ? "+" : ""}${x.quantity_delta} · ${label(x.condition)} · v${x.aggregate_version}</div>`)}<p class="transaction-disclaimer">Ledger rows are append-only. Corrections use compensating adjustments and publish approved stock events through the MarketplacePH outbox.</p></section><section><h3>Shipments and handoffs</h3>${items(d.shipments, "No shipments.", (s) => `<div class="transaction-row"><b>${label(s.status)}</b> · ${esc(s.external_tracking_reference || "No external tracking reference")}</div>`)}${items(d.handoffs, "No handoffs.", (h) => `<div class="transaction-row">${label(h.handoff_type)} · ${label(h.condition || "pending")} · ${h.quantity || "—"} units</div>`)}</section></div>`;
  }
  function documents(tx, d) {
    return `<div class="transaction-grid"><section><h3>Versioned controlled documents</h3>${items(d.documents, "No documents.", (doc) => `<div class="transaction-row"><b>${esc(doc.document_number || doc.title)}</b> · v${doc.current_version}<br>${esc(doc.title)}<br><small>${esc(doc.acknowledgement_label)}</small></div>`)}<form data-generate-document="${tx.id}"><label>Document type<select name="type"><option value="order_slip">Order slip</option><option value="packing_list">Packing list</option><option value="shipping_manifest">Shipping manifest</option><option value="waybill">Waybill</option><option value="stock_transfer_receipt">Stock-transfer receipt</option><option value="acknowledgement_receipt">Internal acknowledgement</option></select></label><label>Origin<input name="origin" required></label><label>Destination<input name="destination" required></label><label>Handling instructions<textarea name="handling" required></textarea></label><button class="btn btn-primary" ${state.data.designGate.approved ? "" : "disabled"}>Generate version 1</button></form></section><section><h3>Messaging, disputes, and reconciliation</h3>${items(d.messages, "No messages.", (m) => `<div class="transaction-row"><b>${label(m.message_category || "clarification")}</b> · ${esc(m.body)}</div>`)}<form data-send-message="${tx.id}"><label>Message type<select name="category"><option value="inquiry">Inquiry</option><option value="observation">Observation</option><option value="complaint">Complaint</option><option value="clarification">Clarification</option><option value="resolution">Resolution</option></select></label><label>Message<textarea name="message" required></textarea></label><button class="btn btn-outline">Log message</button></form>${items(d.disputes, "No disputes.", (x) => `<div class="transaction-row"><b>${label(x.category)}</b> · ${label(x.status)}<br>${esc(x.summary)}</div>`)}</section></div>`;
  }
  function detail(tx) {
    const d = txData(tx.id),
      tabs = [
        ["overview", "Overview"],
        ["operations", "Stock & shipments"],
        ["finance", "Fees & payments"],
        ["documents", "Documents & messages"],
      ];
    return `<section class="transaction-panel"><button class="btn btn-outline" type="button" data-close-transaction>← All transactions</button><div class="section-kicker">${esc(tx.reference_number)}</div><h2>${label(tx.status)} fulfillment transaction</h2><div class="transaction-tabs" role="tablist">${tabs.map(([id, l]) => `<button role="tab" aria-selected="${state.tab === id}" data-transaction-tab="${id}">${l}</button>`).join("")}</div><section class="transaction-section" ${state.tab !== "overview" ? "hidden" : ""}>${overview(tx, d)}</section><section class="transaction-section" ${state.tab !== "operations" ? "hidden" : ""}>${operations(tx, d)}</section><section class="transaction-section" ${state.tab !== "finance" ? "hidden" : ""}>${finance(tx, d)}</section><section class="transaction-section" ${state.tab !== "documents" ? "hidden" : ""}>${documents(tx, d)}</section><div class="transaction-rule"><b>Accepted operating rule</b><p>${esc(state.data.activityRule)}</p><button class="btn btn-outline" data-report-conduct="${tx.id}">Report circumvention or unsafe conduct</button><form data-conduct-report="${tx.id}" hidden><label>Category<select name="category"><option value="circumvention">Deliberate circumvention</option><option value="fraud">Fraud</option><option value="harassment">Harassment</option><option value="privacy">Privacy</option><option value="unsafe_activity">Unsafe activity</option><option value="other">Other</option></select></label><label>Exception, if applicable<select name="exception"><option value="">None</option><option value="emergency">Emergency</option><option value="safety">Safety</option><option value="legal">Legal</option><option value="accessibility">Accessibility</option><option value="outage">Outage</option></select></label><label>What happened?<textarea name="summary" minlength="20" required></textarea></label><button class="btn btn-outline">Send for investigation</button></form></div></section>`;
  }
  function handoff() {
    return `<section class="transaction-panel transaction-handoff"><h2>MarketplacePH handoffs</h2><p>Retail orders, editable product listings, ordinary services, jobs, hiring, and ordinary rider booking remain in MarketplacePH. Stable source identifiers are carried in transaction snapshots; NegosyoDepot does not clone those databases.</p><a href="${state.data.marketplaceHandoff.baseUrl}" target="_blank" rel="noopener noreferrer">Continue to MarketplacePH ↗</a></section>`;
  }
  async function load() {
    const root = document.getElementById("transactionRoot");
    if (!root) return;
    try {
      const r = await fetch(api, { credentials: "same-origin" }),
        d = await r.json();
      if (!r.ok) {
        root.innerHTML =
          '<section class="transaction-panel"><h2>Sign in to open fulfillment transactions</h2><a class="btn btn-primary" href="#/login">Sign in</a></section>';
        return;
      }
      state.data = d;
      render();
    } catch {
      root.innerHTML =
        '<div class="transaction-gate">Transaction workspace is temporarily unavailable.</div>';
    }
  }
  function render() {
    const root = document.getElementById("transactionRoot");
    if (!root || current !== route || !state.data) return;
    const tx = state.data.dashboard.transactions.find(
      (x) => x.id === state.selected,
    );
    root.innerHTML =
      gate() +
      (tx
        ? detail(tx)
        : createRequest() +
          `<section class="transaction-panel"><h2>My role-scoped transactions</h2>${items(state.data.dashboard.transactions, "No transactions yet.", summary)}</section>`) +
      handoff();
  }
  document.addEventListener("click", async (e) => {
    const b = e.target.closest?.(
      "[data-open-transaction],[data-close-transaction],[data-transaction-tab],[data-find-matches],[data-accept-match],[data-accept-fee],[data-confirm-payment],[data-report-conduct]",
    );
    if (!b) return;
    if (b.dataset.openTransaction) {
      state.selected = b.dataset.openTransaction;
      state.tab = "overview";
      render();
      return;
    }
    if (b.hasAttribute("data-close-transaction")) {
      state.selected = null;
      render();
      return;
    }
    if (b.dataset.transactionTab) {
      state.tab = b.dataset.transactionTab;
      render();
      return;
    }
    if (b.dataset.reportConduct) {
      document.querySelector(
        `[data-conduct-report="${b.dataset.reportConduct}"]`,
      ).hidden = false;
      return;
    }
    try {
      if (b.dataset.findMatches)
        await post(
          { action: "findMatches", serviceRequestId: b.dataset.findMatches },
          b,
        );
      if (b.dataset.acceptMatch)
        await post(
          { action: "acceptMatch", candidateId: b.dataset.acceptMatch },
          b,
        );
      if (b.dataset.acceptFee)
        await post(
          {
            action: "acceptFee",
            feeLineId: b.dataset.acceptFee,
            decision: "accepted",
          },
          b,
        );
      if (b.dataset.confirmPayment)
        await post(
          {
            action: "confirmPayment",
            declarationId: b.dataset.confirmPayment,
            confirmationStatus: "confirmed",
            reasonCode: "party_confirmed",
          },
          b,
        );
      await load();
    } catch (x) {
      b.insertAdjacentHTML(
        "afterend",
        `<span role="status">${esc(label(x.data?.error || "not confirmed"))}</span>`,
      );
    }
  });
  document.addEventListener("submit", async (e) => {
    const f = e.target;
    if (
      !f.matches(
        "#serviceRequestForm,[data-add-fee],[data-declare-payment],[data-generate-document],[data-send-message],[data-conduct-report]",
      )
    )
      return;
    e.preventDefault();
    const d = new FormData(f);
    try {
      if (f.id === "serviceRequestForm") {
        const opt = f.querySelector('[name="applicationId"] option:checked');
        await post(
          {
            action: "createServiceRequest",
            applicationId: d.get("applicationId"),
            requesterRole: opt.dataset.role,
            targetRoles: d.getAll("targetRole"),
            serviceTypes: String(d.get("serviceTypes"))
              .split(",")
              .map((x) => x.trim())
              .filter(Boolean),
            coverageLevel: d.get("coverageLevel"),
            coverageAreas: String(d.get("coverageAreas"))
              .split(",")
              .map((x) => x.trim())
              .filter(Boolean),
            capacityBand: d.get("capacityBand"),
            skuLinkId: d.get("skuLinkId") || null,
            quantity: d.get("quantity") ? Number(d.get("quantity")) : null,
            packagingStorageRequirements: d.get("requirements"),
          },
          e.submitter,
        );
      } else if (f.dataset.addFee)
        await post(
          {
            action: "addFee",
            transactionId: f.dataset.addFee,
            feeCategory: d.get("category"),
            description: d.get("description"),
            amountMinor: Math.round(Number(d.get("amount")) * 100),
            explanation: d.get("explanation"),
          },
          e.submitter,
        );
      else if (f.dataset.declarePayment)
        await post(
          {
            action: "declarePayment",
            transactionId: f.dataset.declarePayment,
            paymentMethod: d.get("method"),
            amountMinor: Math.round(Number(d.get("amount")) * 100),
            externalReference: d.get("reference"),
          },
          e.submitter,
        );
      else if (f.dataset.generateDocument) {
        const tx = txData(f.dataset.generateDocument),
          products = tx.products.map((x) => ({
            sourceSkuId: x.source_sku_id,
            quantity: x.quantity,
          }));
        await post(
          {
            action: "generateDocument",
            transactionId: f.dataset.generateDocument,
            documentType: d.get("type"),
            payload: {
              parties: tx.parties,
              origin: d.get("origin"),
              destination: d.get("destination"),
              items: products,
              handlingInstructions: d.get("handling"),
              timestamps: { generatedAt: new Date().toISOString() },
            },
          },
          e.submitter,
        );
      } else if (f.dataset.sendMessage)
        await post(
          {
            action: "message",
            transactionId: f.dataset.sendMessage,
            messageCategory: d.get("category"),
            message: d.get("message"),
          },
          e.submitter,
        );
      else if (f.dataset.conductReport)
        await post(
          {
            action: "conductReport",
            transactionId: f.dataset.conductReport,
            category: d.get("category"),
            exceptionClaimed: d.get("exception") || null,
            summary: d.get("summary"),
          },
          e.submitter,
        );
      await load();
    } catch (x) {
      f.insertAdjacentHTML(
        "afterbegin",
        `<p role="status">Not confirmed: ${esc(label(x.data?.error))}</p>`,
      );
    }
  });
  const base = window.layout;
  window.layout = layout = function transactionLayout(body) {
    base(body);
    if (current === route) load();
  };
  const pageRoute = () => {
    const p = location.hash.slice(1).split("?")[0] || "/";
    if (p !== route) return;
    current = p;
    layout(window.transactionWorkspacePage());
    scrollTo(0, 0);
  };
  addEventListener("hashchange", pageRoute);
  addEventListener("DOMContentLoaded", pageRoute);
  if (location.hash.startsWith(`#${route}`)) pageRoute();
})();
