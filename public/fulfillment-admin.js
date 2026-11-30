(() => {
  const route = "/fulfillment-admin",
    esc = (x) =>
      String(x ?? "").replace(
        /[&<>"']/g,
        (c) =>
          ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;",
          })[c],
      );
  window.fulfillmentAdminPage = () =>
    `<section class="page-hero"><div class="container"><div class="section-kicker">Protected administration</div><h1>Review fulfillment work within your assigned scope.</h1><p>Role, geography, evidence permissions, reconciliation authority, conflict checks, and separation of duties are enforced on the server.</p></div></section><section class="section"><div class="container" id="fulfillmentAdminRoot"><p>Loading scoped queues…</p></div></section>`;
  async function load() {
    const root = document.getElementById("fulfillmentAdminRoot");
    if (!root) return;
    const r = await fetch("/api/fulfillment/admin", { credentials: "include" }),
      d = await r.json();
    if (!r.ok) {
      root.innerHTML = `<div class="notice"><b>Protected area</b><p>${r.status === 403 ? "Your account has no assigned reviewer scope." : "Sign in with your linked FLAME PH account."}</p></div>`;
      return;
    }
    root.innerHTML = `<div class="transaction-gate ready"><b>Least-privilege reviewer access</b><p>${esc(d.separationOfDuties)}</p></div><div class="transaction-grid"><section class="transaction-panel"><h2>Application queue</h2>${
      d.assignments.length
        ? d.assignments
            .map((x) => {
              const a = x.fulfillment_applications,
                areas = d.serviceAreas.filter((v) => v.application_id === a.id),
                evidence = d.evidence.filter((v) => v.application_id === a.id),
                history = d.statusHistory.filter(
                  (v) => v.application_id === a.id,
                );
              return `<article class="transaction-row"><b>${esc(a.reference_number)}</b><br>${esc(a.role)} · ${esc(a.status)}<br><small>Assignment: ${esc(x.review_scope)}</small><details><summary>Review details and decide</summary><p><b>Coverage:</b> ${areas.map((v) => `${esc(v.area_name)} (${v.approved ? "approved" : "requested"})`).join(", ") || "None recorded"}</p><p><b>Evidence metadata:</b> ${evidence.map((v) => `${esc(v.evidence_type)} · ${esc(v.review_status)}`).join(", ") || "None recorded"}</p><p><b>Status history:</b> ${history.map((v) => `${esc(v.to_status)} · ${esc(v.reason_code || "no reason code")}`).join("; ") || "No prior event"}</p><form data-admin-review="${a.id}"><label>Review dimension<select name="dimension"><option value="profile_completeness">Profile completeness</option><option value="identity_verification">Identity verification</option><option value="organization_verification">Organization verification</option><option value="capability_review">Capability review</option><option value="program_accreditation">Program accreditation</option></select></label><label>Dimension status<select name="dimensionStatus"><option value="in_review">In review</option><option value="passed">Passed</option><option value="correction_required">Correction required</option><option value="failed">Failed</option><option value="expired">Expired</option></select></label><label>User-visible reason<textarea name="visible" required></textarea></label><label>Private internal reason<textarea name="internal" required></textarea></label><button class="btn btn-outline" name="intent" value="dimension">Record dimension</button><label>Application decision<select name="decision"><option value="more_information_required">Request correction</option><option value="approved_for_pilot">Approve for pilot</option><option value="suspended">Suspend</option><option value="expired">Expire</option><option value="rejected">Reject</option></select></label><label>Reason code<input name="reasonCode" required></label><button class="btn btn-primary" name="intent" value="decision">Record application decision</button><span role="status"></span></form></details></article>`;
            })
            .join("")
        : "<p>No applications are assigned within your role and geography.</p>"
    }</section><section class="transaction-panel"><h2>Reconciliation queue</h2>${d.reconciliationCases.length ? d.reconciliationCases.map((x) => `<article class="transaction-row"><b>${esc(x.case_type)}</b> · ${esc(x.severity)}<br>${esc(x.summary)}<br><small>${esc(x.status)} · ${esc(x.geography_name || "No public geography")}</small></article>`).join("") : "<p>No scoped catalog, stock, shipment, fee, payment, document, complaint, or circumvention cases.</p>"}</section><section class="transaction-panel"><h2>Review dimensions</h2><p>Profile completeness, identity verification, organization verification, capability review, and program accreditation stay separate.</p>${d.dimensions.map((x) => `<div class="transaction-row"><b>${esc(x.dimension)}</b> · ${esc(x.status)}</div>`).join("") || "<p>No dimension decisions recorded.</p>"}</section><section class="transaction-panel"><h2>High-impact approvals</h2>${d.highImpactRequests.length ? d.highImpactRequests.map((x) => `<article class="transaction-row"><b>${esc(x.change_domain)}</b> · ${esc(x.status)}<br>Reason: ${esc(x.reason_code)}<br><small>${x.evidence_references.length} protected evidence reference(s); ${x.required_approvals} independent approvals required.</small></article>`).join("") : "<p>No high-impact changes await independent approval.</p>"}</section></div><div class="notice"><b>Export controls</b><p>Exports must be scoped, reason-coded, audited, time-limited, and generated only by an authorized server workflow. This screen does not expose a bulk-export shortcut.</p></div>`;
    root.querySelectorAll("[data-admin-review]").forEach((form) =>
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const data = new FormData(form),
          intent = event.submitter?.value,
          payload =
            intent === "dimension"
              ? {
                  action: "reviewDimension",
                  applicationId: form.dataset.adminReview,
                  dimension: data.get("dimension"),
                  status: data.get("dimensionStatus"),
                  userVisibleReason: data.get("visible"),
                  internalReason: data.get("internal"),
                }
              : {
                  action: "decideApplication",
                  applicationId: form.dataset.adminReview,
                  decision: data.get("decision"),
                  reasonCode: data.get("reasonCode"),
                  userVisibleReason: data.get("visible"),
                  internalReason: data.get("internal"),
                };
        const response = await fetch("/api/fulfillment/admin", {
            method: "POST",
            credentials: "include",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(payload),
          }),
          result = await response.json();
        form.querySelector('[role="status"]').textContent = response.ok
          ? "Server-confirmed and audited."
          : `Not recorded: ${esc(result.error)}`;
        if (response.ok) await load();
      }),
    );
  }
  const base = window.layout;
  window.layout = layout = function (body) {
    base(body);
    if (current === route) load();
  };
  function routePage() {
    const p = location.hash.slice(1).split("?")[0] || "/";
    if (p !== route) return;
    current = p;
    layout(window.fulfillmentAdminPage());
    scrollTo(0, 0);
  }
  addEventListener("hashchange", routePage);
  addEventListener("DOMContentLoaded", routePage);
  if (location.hash.startsWith(`#${route}`)) routePage();
})();
