(() => {
  const routes = new Set([
      "/buy-business",
      "/sell-business",
      "/pasalo-business",
    ]),
    api = "/api/business-acquisitions",
    state = { public: [], private: null };
  const esc = (v) =>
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
      n == null
        ? "Not publicly stated"
        : new Intl.NumberFormat("en-PH", {
            style: "currency",
            currency: "PHP",
            maximumFractionDigits: 0,
          }).format(Number(n) / 100),
    post = async (body, button) => {
      if (button) button.disabled = true;
      try {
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
  const tabs = (path) =>
    `<nav class="acquisition-tabs" aria-label="Business acquisition journeys"><a href="#/buy-business"${path === "/buy-business" ? ' aria-current="page"' : ""}>Buy a Business</a><a href="#/sell-business"${path === "/sell-business" ? ' aria-current="page"' : ""}>Sell a Business</a><a href="#/pasalo-business"${path === "/pasalo-business" ? ' aria-current="page"' : ""}>Pasalo / Business for Assumption</a></nav>`;
  const hero = (path) => {
    const d =
      path === "/buy-business"
        ? [
            "For prospective business buyers",
            "Buy a business with informed due diligence.",
            "Compare reviewed public facts, ask focused questions, and verify authority, obligations, transferability, and records with qualified independent advisers.",
          ]
        : path === "/pasalo-business"
          ? [
              "For owners and assumption buyers",
              "Pasalo a business with full disclosure.",
              "Explain what may be assumed, what is excluded, which obligations require review, and what approvals or consents may still be needed.",
            ]
          : [
              "For MSME owners ready for their next chapter",
              "Sell your business with clarity.",
              "Prepare a structured sale listing, state your authority, disclose inclusions and obligations at a safe level, and submit it for moderation before publication.",
            ];
    return `<section class="page-hero"><div class="container"><div class="breadcrumbs"><a href="#/">Home</a> / ${d[0]}</div><div class="section-kicker">${d[0]}</div><h1>${d[1]}</h1><p>${d[2]}</p></div></section>`;
  };
  window.businessAcquisitionPage = (path) =>
    `${hero(path)}<section class="section" style="padding-top:12px"><div class="container acquisition-root" id="acquisitionRoot" aria-live="polite">${tabs(path)}<div class="sync-skeleton"><span></span><span></span><span></span></div></div></section>`;
  function safety() {
    return `<section class="acquisition-panel"><div class="section-kicker">Safety and due diligence</div><h2>Pause before you rely on a listing.</h2><div class="acquisition-safety-grid"><article><h3>Verification is limited</h3><p>“Reviewed” means an assigned reviewer checked the stated evidence under the current process. It is not a guarantee of ownership, accuracy, value, profitability, or transferability.</p></article><article><h3>Keep sensitive records private</h3><p>Never publish financial statements, contacts, credentials, employee data, landlord records, government IDs, or account details. Private document sharing remains disabled pending legal and privacy approval.</p></article><article><h3>Use independent help</h3><p>NegosyoDepot does not provide investment, valuation, brokerage, legal, tax, or regulatory advice. Confirm the deal and required consents with qualified advisers.</p></article></div><div class="acquisition-notice acquisition-warning"><b>No guarantee:</b> a listing, badge, inquiry, or moderation decision does not promise a buyer, price, financing, approval, transfer, earnings, or transaction outcome.</div></section>`;
  }
  function cards(items) {
    return (
      items
        .map(
          (x) =>
            `<article class="acquisition-card" data-kind="${x.listing_type}" data-search="${esc([x.title, x.summary, x.industry, x.location_name].join(" ").toLowerCase())}"><div class="acquisition-meta">${esc(label(x.listing_type))} · ${esc(x.industry)} · ${esc(label(x.location_level))}: ${esc(x.location_name)}</div><h3>${esc(x.title)}</h3><p>${esc(x.summary)}</p><div class="acquisition-badges"><span>Authority: ${esc(label(x.authority_verification_status))}</span><span>Due diligence: ${esc(label(x.due_diligence_status))}</span></div><p><b>Reason category:</b> ${esc(label(x.reason_category))}<br><b>Included:</b> ${esc(x.assets_inclusions.join(", "))}<br><b>Obligations:</b> ${esc(x.obligations_disclosure || "Ask during controlled due diligence")}</p><p><b>Asking structure:</b> ${esc(label(x.asking_structure))} · ${x.asking_structure === "range" ? `${money(x.asking_min_minor)}–${money(x.asking_max_minor)}` : money(x.asking_min_minor)}</p><p class="acquisition-meta">${esc(x.verification_disclosure)}</p><div class="acquisition-actions"><button class="btn btn-primary" type="button" data-acquisition-inquire="${x.listing_id}">Make a private inquiry</button><button class="btn btn-outline" type="button" data-acquisition-report="${x.listing_id}">Report concern</button></div><form data-inquiry-form="${x.listing_id}" hidden><h4>Private buyer inquiry</h4><label>Your purpose and questions<textarea name="intent" minlength="20" required></textarea></label><label>Preferred timeline<input name="timeline"></label><label>Readiness<select name="readiness"><option value="exploring">Exploring</option><option value="preparing_advisers">Preparing advisers</option><option value="funding_plan_in_progress">Funding plan in progress</option><option value="ready_for_initial_review">Ready for initial review</option></select></label><button class="btn btn-primary" type="submit">Send private inquiry</button><span role="status"></span></form><form data-report-form="${x.listing_id}" hidden><h4>Private report</h4><label>Reason<select name="reason"><option value="suspected_fraud">Suspected fraud</option><option value="false_or_misleading_information">False or misleading information</option><option value="authority_concern">Seller authority concern</option><option value="privacy_or_sensitive_data">Privacy or sensitive data</option><option value="duplicate_or_unavailable">Duplicate or unavailable</option><option value="prohibited_content">Prohibited content</option><option value="other">Other</option></select></label><label>What should moderators review?<textarea name="details" minlength="20" required></textarea></label><button class="btn btn-outline" type="submit">Send report privately</button><span role="status"></span></form></article>`,
        )
        .join("") ||
      '<div class="acquisition-empty"><h3>No reviewed listings yet</h3><p>No sample businesses are presented as live sale or pasalo opportunities.</p></div>'
    );
  }
  function directory(path) {
    const preferred =
      path === "/pasalo-business" ? "pasalo_business_assumption" : "";
    return `<section class="acquisition-panel"><div class="section-kicker">Moderated public opportunities</div><h2>${path === "/buy-business" ? "Businesses available for buyer review" : "Reviewed listings"}</h2><p>Only moderated and explicitly published listings appear. Public cards contain broad facts—not confidential records.</p><div class="acquisition-filter"><label>Search<input id="acquisitionSearch" type="search" placeholder="Industry, location, or business"></label><label>Listing type<select id="acquisitionType"><option value="">All structured types</option><option value="operating_business_sale">Operating business sale</option><option value="asset_sale">Asset sale</option><option value="share_sale">Share sale</option><option value="pasalo_business_assumption"${preferred ? " selected" : ""}>Pasalo / assumption</option></select></label></div><div class="acquisition-grid" id="acquisitionResults">${cards(state.public)}</div></section>`;
  }
  function sellerForm(path) {
    if (!state.private)
      return `<section class="acquisition-panel"><h2>Sign in to prepare or manage a listing</h2><p>Your FLAME PH-linked account keeps drafts, moderation, inquiries, and reports owner-scoped.</p><a class="btn btn-primary" href="#/login">Sign in</a></section>`;
    const p = state.private,
      forPasalo = path === "/pasalo-business",
      existing =
        p.listings.find((x) =>
          forPasalo
            ? x.listing_type === "pasalo_business_assumption"
            : x.listing_type !== "pasalo_business_assumption",
        ) || null;
    return `<section class="acquisition-panel"><div class="section-kicker">Private seller workspace</div><h2>${forPasalo ? "Prepare a pasalo / assumption listing" : "Prepare a business sale listing"}</h2>${existing ? `<p class="acquisition-status"><b>Status:</b> ${esc(label(existing.status))} · <b>Moderation:</b> ${esc(label(existing.moderation_status))}</p>` : ""}<form id="acquisitionListing"><input type="hidden" name="listingId" value="${existing?.id || ""}"><div class="acquisition-form-grid"><label>Structured listing type<select name="listingType" required>${[
      ["operating_business_sale", "Operating business sale"],
      ["asset_sale", "Asset sale"],
      ["share_sale", "Share sale"],
      ["pasalo_business_assumption", "Pasalo / business assumption"],
    ]
      .map(
        ([v, l]) =>
          `<option value="${v}"${(existing?.listing_type || (forPasalo && "pasalo_business_assumption")) === v ? " selected" : ""}>${l}</option>`,
      )
      .join(
        "",
      )}</select></label><label>Seller authority<select name="sellerAuthority" required><option value="owner">Owner</option><option value="authorized_representative">Authorized representative</option><option value="court_or_estate_representative">Court or estate representative</option><option value="other_documented_authority">Other documented authority</option></select></label><label class="full">Public title<input name="title" value="${esc(existing?.title)}" minlength="8" maxlength="160" required></label><label class="full">Public summary<textarea name="summary" minlength="20" maxlength="1200" required>${esc(existing?.summary)}</textarea></label><label>Industry<input name="industry" value="${esc(existing?.industry)}" required></label><label>Location level<select name="locationLevel"><option value="city_municipality">City / municipality</option><option value="province">Province</option><option value="region">Region</option><option value="multiple_regions">Multiple regions</option><option value="national">National</option></select></label><label>Public-safe location<input name="locationName" value="${esc(existing?.location_name)}" placeholder="City, province, or region only" required></label><label>Reason category<select name="reasonCategory"><option value="retirement">Retirement</option><option value="relocation">Relocation</option><option value="health_or_family">Health or family</option><option value="career_change">Career change</option><option value="partnership_change">Partnership change</option><option value="capital_constraint">Capital constraint</option><option value="strategic_exit">Strategic exit</option><option value="lease_or_site_change">Lease or site change</option><option value="other_private_reason">Other private reason</option></select></label><fieldset class="full"><legend>Assets and inclusions</legend><div class="acquisition-checks">${["equipment", "inventory", "brand_or_trade_name", "customer_channels", "operating_processes", "supplier_relationships", "lease_interest_subject_to_consent", "licenses_subject_to_transfer", "training_and_handover"].map((v) => `<label><input name="asset" type="checkbox" value="${v}"${existing?.assets_inclusions?.includes(v) ? " checked" : ""}>${label(v)}</label>`).join("")}</div></fieldset><label class="full">Exclusions summary<textarea name="exclusions">${esc(existing?.exclusions_summary)}</textarea></label><label class="full">Obligations subject to controlled disclosure<textarea name="obligations" placeholder="Broad categories only—do not paste statements, contracts, employee data, IDs, contacts, or account details.">${esc(existing?.obligations_summary)}</textarea></label><label>Asking structure<select name="askingStructure"><option value="fixed_asking">Fixed asking</option><option value="negotiable_asking">Negotiable asking</option><option value="range">Range</option><option value="assumption_plus_cash">Assumption plus cash</option><option value="request_for_offer">Request for offer</option></select></label><label>Minimum / asking amount (PHP)<input name="askingMin" type="number" min="0" step="1" value="${existing?.asking_min_minor != null ? existing.asking_min_minor / 100 : ""}"></label><label>Maximum amount for range (PHP)<input name="askingMax" type="number" min="0" step="1" value="${existing?.asking_max_minor != null ? existing.asking_max_minor / 100 : ""}"></label><label>Due-diligence status<select name="diligence"><option value="not_started">Not started</option><option value="seller_records_organized">Seller records organized</option><option value="selected_records_reviewed">Selected records reviewed</option><option value="buyer_review_in_progress">Buyer review in progress</option><option value="independent_review_completed">Independent review completed</option></select></label><label class="full">Transition support<textarea name="transition">${esc(existing?.transition_support)}</textarea></label></div><div class="acquisition-notice acquisition-warning"><b>Do not upload or paste sensitive records.</b> Private document sharing is disabled until legal/privacy review and access controls are approved.</div><div class="acquisition-actions"><button class="btn btn-outline" type="submit">Save private draft</button>${existing && ["draft", "changes_required"].includes(existing.status) ? '<button class="btn btn-primary" type="button" data-submit-acquisition>Submit for moderation</button>' : ""}<span id="acquisitionSaveStatus" role="status"></span></div><label class="check-row"><input id="acquisitionAccurate" type="checkbox">I confirm the listing is accurate to the best of my knowledge.</label><label class="check-row"><input id="acquisitionNoSensitive" type="checkbox">I confirm no sensitive records, contacts, credentials, employee data, landlord documents, or government IDs are included.</label></form>${inquiryWorkspace(p, existing)}</section>`;
  }
  function inquiryWorkspace(p, listing) {
    if (!listing) return "";
    const items = p.sellerInquiries.filter((x) => x.listing_id === listing.id);
    return `<div style="margin-top:28px"><h3>Private buyer inquiries</h3>${items.map((x) => `<article class="acquisition-card"><b>${esc(x.public_reference)}</b> · ${esc(label(x.status))}<p>${esc(x.intent_summary)}</p><form data-inquiry-response="${x.id}"><label>Response<textarea name="response"></textarea></label><label>Status<select name="status"><option value="acknowledged">Acknowledge</option><option value="declined">Decline</option><option value="closed">Close</option></select></label><button class="btn btn-outline">Confirm response</button></form></article>`).join("") || "<p>No inquiries yet.</p>"}</div>`;
  }
  function reviewer() {
    const p = state.private;
    if (!p?.reviewQueue?.length) return "";
    return `<section class="acquisition-panel"><h2>Assigned moderation queue</h2>${p.reviewQueue.map((x) => `<p><b>${esc(x.business_acquisition_listings.title)}</b> · ${esc(label(x.business_acquisition_listings.status))} <button class="btn btn-outline" type="button" data-review-acquisition="${x.listing_id}">Review</button></p>`).join("")}${p.reviewDetail?.listing ? `<form data-acquisition-review><input type="hidden" name="listingId" value="${p.reviewDetail.listing.id}"><pre class="acquisition-review-json">${esc(JSON.stringify(p.reviewDetail.listing, null, 2))}</pre><label>Action<select name="action"><option value="under_review">Under review</option><option value="changes_required">Changes required</option><option value="approve">Approve</option><option value="publish">Publish</option><option value="pause">Pause</option><option value="reject">Reject</option><option value="archive">Archive</option></select></label><label>Reason code<input name="reason" required></label><label>Seller-visible note<textarea name="note" required></textarea></label><label>Private moderator note<textarea name="privateNote"></textarea></label><label class="check-row"><input name="authorityReviewed" type="checkbox">Seller authority evidence reviewed through the approved process</label><button class="btn btn-primary">Record moderation action</button></form>` : ""}</section>`;
  }
  async function load(path) {
    const root = document.getElementById("acquisitionRoot");
    if (!root) return;
    try {
      const r = await fetch(`${api}/public`),
        d = await r.json();
      state.public = r.ok ? d.listings || [] : [];
    } catch {
      state.public = [];
    }
    try {
      const r = await fetch(api, { credentials: "same-origin" });
      state.private = r.ok ? await r.json() : null;
    } catch {
      state.private = null;
    }
    render(path);
  }
  function render(path) {
    const root = document.getElementById("acquisitionRoot");
    if (!root || current !== path) return;
    root.innerHTML =
      tabs(path) +
      (path === "/buy-business"
        ? directory(path) +
          (state.private
            ? `<section class="acquisition-panel"><h2>Your private buyer inquiries</h2>${state.private.buyerInquiries.map((x) => `<p><b>${esc(x.public_reference)}</b> · ${esc(label(x.status))} · ${esc(x.intent_summary)}</p>`).join("") || "<p>No inquiries yet.</p>"}</section>`
            : '<section class="acquisition-panel"><h2>Sign in before contacting a seller</h2><a class="btn btn-primary" href="#/login">Sign in</a></section>')
        : sellerForm(path) + directory(path)) +
      reviewer() +
      safety();
    const form = document.getElementById("acquisitionListing");
    if (form && state.private) {
      const existing = state.private.listings.find((item) =>
        path === "/pasalo-business"
          ? item.listing_type === "pasalo_business_assumption"
          : item.listing_type !== "pasalo_business_assumption",
      );
      if (existing) {
        const savedSelections = {
          sellerAuthority: existing.seller_authority_category,
          locationLevel: existing.location_level,
          reasonCategory: existing.reason_category,
          askingStructure: existing.asking_structure,
          diligence: existing.due_diligence_status,
        };
        Object.entries(savedSelections).forEach(([name, value]) => {
          const field = form.elements.namedItem(name);
          if (field && value) field.value = value;
        });
      }
    }
    bindFilters(path);
  }
  function bindFilters(path) {
    const q = document.getElementById("acquisitionSearch"),
      t = document.getElementById("acquisitionType");
    if (!q || !t) return;
    const filter = () =>
      document
        .querySelectorAll("#acquisitionResults .acquisition-card")
        .forEach(
          (x) =>
            (x.hidden = Boolean(
              (q.value && !x.dataset.search.includes(q.value.toLowerCase())) ||
              (t.value && x.dataset.kind !== t.value),
            )),
        );
    q.oninput = filter;
    t.onchange = filter;
    if (path === "/pasalo-business") {
      t.value = "pasalo_business_assumption";
      filter();
    }
  }
  document.addEventListener("click", async (e) => {
    const b = e.target.closest?.(
      "[data-acquisition-inquire],[data-acquisition-report],[data-submit-acquisition],[data-review-acquisition]",
    );
    if (!b) return;
    if (b.dataset.acquisitionInquire) {
      const f = document.querySelector(
        `[data-inquiry-form="${b.dataset.acquisitionInquire}"]`,
      );
      if (!state.private) {
        location.hash = "#/login";
        return;
      }
      f.hidden = !f.hidden;
      return;
    }
    if (b.dataset.acquisitionReport) {
      const f = document.querySelector(
        `[data-report-form="${b.dataset.acquisitionReport}"]`,
      );
      if (!state.private) {
        location.hash = "#/login";
        return;
      }
      f.hidden = !f.hidden;
      return;
    }
    if (b.dataset.reviewAcquisition) {
      const r = await fetch(
          `${api}?reviewListingId=${encodeURIComponent(b.dataset.reviewAcquisition)}`,
        ),
        d = await r.json();
      if (r.ok) {
        state.private = d;
        render(current);
      }
      return;
    }
    if (b.hasAttribute("data-submit-acquisition")) {
      const id = document.querySelector(
        '#acquisitionListing [name="listingId"]',
      ).value;
      try {
        await post(
          {
            action: "submit",
            listingId: id,
            confirmAccurate: document.getElementById("acquisitionAccurate")
              .checked,
            confirmNoSensitiveData: document.getElementById(
              "acquisitionNoSensitive",
            ).checked,
          },
          b,
        );
        await load(current);
        document
          .getElementById("acquisitionRoot")
          .insertAdjacentHTML(
            "afterbegin",
            '<div class="acquisition-notice">Submitted for moderation—not published or verified.</div>',
          );
      } catch (x) {
        document.getElementById("acquisitionSaveStatus").textContent =
          `Submission stopped: ${label(x.data?.error)}`;
      }
    }
  });
  document.addEventListener("submit", async (e) => {
    if (e.target.id === "acquisitionListing") {
      e.preventDefault();
      const f = new FormData(e.target),
        payload = {
          action: "saveDraft",
          listingId: f.get("listingId") || null,
          listingType: f.get("listingType"),
          sellerAuthority: f.get("sellerAuthority"),
          title: f.get("title"),
          summary: f.get("summary"),
          industry: f.get("industry"),
          locationLevel: f.get("locationLevel"),
          locationName: f.get("locationName"),
          reasonCategory: f.get("reasonCategory"),
          assetsInclusions: f.getAll("asset"),
          exclusionsSummary: f.get("exclusions"),
          obligationsSummary: f.get("obligations"),
          askingStructure: f.get("askingStructure"),
          askingMinMinor: f.get("askingMin")
            ? Math.round(Number(f.get("askingMin")) * 100)
            : null,
          askingMaxMinor: f.get("askingMax")
            ? Math.round(Number(f.get("askingMax")) * 100)
            : null,
          dueDiligenceStatus: f.get("diligence"),
          transitionSupport: f.get("transition"),
        };
      try {
        await post(payload, e.submitter);
        await load(current);
      } catch (x) {
        document.getElementById("acquisitionSaveStatus").textContent =
          `Not saved: ${label(x.data?.error)}`;
      }
      return;
    }
    if (e.target.matches("[data-inquiry-form]")) {
      e.preventDefault();
      const f = new FormData(e.target);
      try {
        const d = await post(
          {
            action: "inquire",
            listingId: e.target.dataset.inquiryForm,
            intentSummary: f.get("intent"),
            preferredTimeline: f.get("timeline"),
            readinessCategory: f.get("readiness"),
          },
          e.submitter,
        );
        e.target.querySelector('[role="status"]').textContent =
          `Sent privately as ${d.inquiry.public_reference}.`;
      } catch (x) {
        e.target.querySelector('[role="status"]').textContent =
          `Not sent: ${label(x.data?.error)}`;
      }
      return;
    }
    if (e.target.matches("[data-report-form]")) {
      e.preventDefault();
      const f = new FormData(e.target);
      try {
        await post(
          {
            action: "report",
            listingId: e.target.dataset.reportForm,
            reasonCategory: f.get("reason"),
            details: f.get("details"),
          },
          e.submitter,
        );
        e.target.querySelector('[role="status"]').textContent =
          "Report sent privately for moderation.";
      } catch (x) {
        e.target.querySelector('[role="status"]').textContent =
          `Not sent: ${label(x.data?.error)}`;
      }
      return;
    }
    if (e.target.matches("[data-inquiry-response]")) {
      e.preventDefault();
      const f = new FormData(e.target);
      await post(
        {
          action: "respondInquiry",
          inquiryId: e.target.dataset.inquiryResponse,
          status: f.get("status"),
          sellerResponse: f.get("response"),
        },
        e.submitter,
      );
      await load(current);
      return;
    }
    if (e.target.matches("[data-acquisition-review]")) {
      e.preventDefault();
      const f = new FormData(e.target);
      await post(
        {
          action: "moderate",
          listingId: f.get("listingId"),
          moderationAction: f.get("action"),
          reasonCode: f.get("reason"),
          sellerNote: f.get("note"),
          privateNote: f.get("privateNote"),
          authorityEvidenceReviewed: f.get("authorityReviewed") === "on",
        },
        e.submitter,
      );
      await load(current);
    }
  });
  const base = window.layout;
  window.layout = layout = function acquisitionLayout(body) {
    base(body);
    if (routes.has(current)) load(current);
  };
  const routePage = () => {
    let path = location.hash.slice(1).split("?")[0] || "/";
    const aliases = {
      "/buy-a-business": "/buy-business",
      "/sell-a-business": "/sell-business",
      "/business-for-assumption": "/pasalo-business",
      "/pasalo": "/pasalo-business",
    };
    if (aliases[path]) {
      location.replace(`#${aliases[path]}`);
      return;
    }
    if (!routes.has(path)) return;
    current = path;
    layout(window.businessAcquisitionPage(path));
    scrollTo(0, 0);
  };
  addEventListener("hashchange", routePage);
  addEventListener("DOMContentLoaded", routePage);
  if (routes.has(location.hash.slice(1).split("?")[0])) routePage();
})();
