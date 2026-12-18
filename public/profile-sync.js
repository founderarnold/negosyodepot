(() => {
  const endpoint = "/api/profile-sync";
  const escapeHtml = value => String(value ?? "Not provided").replace(/[&<>'"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"})[c]);
  const state = { data: null, busy: false };

  window.profileSyncPage = function profileSyncPage() {
    return `<section class="page-hero"><div class="container"><div class="breadcrumbs">Home / My Workspace / Sync from FLAME PH</div><div class="section-kicker">You stay in control</div><h1>Sync selected details from FLAME PH.</h1><p>Review every proposed value and choose who can see it before anything is saved to NegosyoDepot.</p></div></section><section class="section" style="padding-top:10px"><div class="container profile-sync-shell"><nav class="profile-sync-side" aria-label="My Workspace sections"><a href="#/dashboard">Overview</a><a href="#/profile">My profile</a><a class="active" href="#/profile-sync" aria-current="page">Sync from FLAME PH</a><a href="#/compare">Saved &amp; compare</a></nav><div class="sync-panel" id="profileSyncRoot" aria-live="polite"><div class="sync-skeleton" aria-label="Loading profile comparison"><span></span><span></span><span></span></div></div></div></section>`;
  };

  function status(title, message, tone = "error", action = "") {
    return `<div class="sync-banner" data-tone="${tone}" role="status"><div><strong>${escapeHtml(title)}</strong><span>${escapeHtml(message)}</span>${action}</div></div>`;
  }

  function render() {
    const root = document.getElementById("profileSyncRoot");
    if (!root || current !== "/profile-sync") return;
    if (!navigator.onLine) {
      root.innerHTML = status("You are offline", "Reconnect to retrieve current FLAME PH details. Nothing has been changed.") + '<button class="btn btn-outline" type="button" data-sync-reload>Try again</button>';
      return;
    }
    const data = state.data;
    if (!data) return;
    const modeNotice = data.providerMode === "synthetic-staging" ? status("Staging preview", "These are synthetic test values. No live FLAME PH profile was read or changed.", "warning") : "";
    const rows = data.rows.map(row => `<tr><td><label><input type="checkbox" data-sync-select="${escapeHtml(row.name)}"><span>${escapeHtml(row.label)}<small class="sync-reason">${escapeHtml(row.reason)}</small></span></label></td><td class="sync-value">${escapeHtml(row.sourceValue)}<span class="sync-source-lock">FLAME PH-owned · read only</span></td><td class="sync-value">${escapeHtml(row.currentValue)}</td><td class="sync-value">${escapeHtml(row.proposedValue)}</td><td><select data-sync-visibility="${escapeHtml(row.name)}" aria-label="Visibility for ${escapeHtml(row.label)}">${row.visibilities.map(value => `<option value="${escapeHtml(value)}"${value === row.visibility ? " selected" : ""}>${escapeHtml(value)}</option>`).join("")}</select><input type="hidden" data-sync-version="${escapeHtml(row.name)}" value="${escapeHtml(row.expectedSyncedAt ?? "")}"></td></tr>`).join("");
    root.innerHTML = `${modeNotice}<h2>Compare before syncing</h2><p>Select only the details NegosyoDepot needs. FLAME PH-owned identity fields stay read-only, and operational records are never overwritten.</p>${rows ? `<div class="sync-table-wrap"><table class="sync-table"><thead><tr><th scope="col">Use field</th><th scope="col">FLAME PH source</th><th scope="col">Current NegosyoDepot</th><th scope="col">Proposed value</th><th scope="col">Destination visibility</th></tr></thead><tbody>${rows}</tbody></table></div>` : status("No authorized fields", "FLAME PH returned no fields within the approved scope.")}<div class="sync-consent"><label><input type="checkbox" data-sync-consent><span>I consent to sync only the selected fields for the purpose shown below.</span></label><p>${escapeHtml(data.purpose)} You can withdraw future consent and unpublish eligible fields later. Required privacy-safe audit and business records remain.</p></div><div class="sync-actions"><button class="btn btn-primary" type="button" data-sync-submit disabled>Review and sync selected fields</button>${data.consent ? '<button class="btn btn-outline" type="button" data-sync-withdraw>Withdraw future consent &amp; unpublish</button>' : ""}<button class="btn btn-soft" type="button" data-sync-reload>Refresh comparison</button></div><p class="sync-meta">Consent version: ${escapeHtml(data.consentVersion)}${data.lastRun?.finished_at ? ` · Last server-confirmed run: ${escapeHtml(new Date(data.lastRun.finished_at).toLocaleString())}` : ""}</p>`;
    updateButton();
  }

  function updateButton() {
    const root = document.getElementById("profileSyncRoot");
    const button = root?.querySelector("[data-sync-submit]");
    if (button) button.disabled = state.busy || !root.querySelector("[data-sync-consent]")?.checked || !root.querySelector("[data-sync-select]:checked");
  }

  async function load() {
    const root = document.getElementById("profileSyncRoot");
    if (!root) return;
    if (!navigator.onLine) return render();
    root.innerHTML = '<div class="sync-skeleton" aria-label="Loading profile comparison"><span></span><span></span><span></span></div>';
    try {
      const response = await fetch(endpoint, { credentials: "same-origin", headers: { accept: "application/json" } });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const messages = {
          sign_in_or_identity_link_required: ["Connect your signed-in identity", "NegosyoDepot needs a stable FLAME PH identity link before syncing."],
          profile_sync_disabled: ["Profile sync is safely disabled", "Enable the isolated staging provider to test this screen. Production remains unchanged."],
          flame_profile_interface_not_approved: ["Live profile sync is not available yet", "The required FLAME PH server interface has not passed the identity and privacy gate."],
        };
        const [title, message] = messages[data.error] || ["Profile comparison unavailable", "No information was changed. Please try again later."];
        const action = data.error === "sign_in_or_identity_link_required" ? '<p><button class="btn btn-primary" type="button" data-sync-link>Connect signed-in FLAME PH identity</button></p>' : '<p><button class="btn btn-outline" type="button" data-sync-reload>Try again</button></p>';
        root.innerHTML = status(title, message, "error", action);
        return;
      }
      state.data = data; render();
    } catch { root.innerHTML = status("Connection interrupted", "The comparison could not be confirmed by the server. Nothing was changed.") + '<button class="btn btn-outline" type="button" data-sync-reload>Try again</button>'; }
  }

  async function post(payload, button) {
    state.busy = true;
    if (button) { button.disabled = true; button.setAttribute("aria-busy", "true"); }
    try {
      const response = await fetch(endpoint, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.confirmed !== true) throw Object.assign(new Error(data.error || "server_confirmation_missing"), { data });
      return data;
    } finally { state.busy = false; if (button) button.removeAttribute("aria-busy"); }
  }

  document.addEventListener("change", event => { if (event.target.closest?.("#profileSyncRoot")) updateButton(); });
  document.addEventListener("click", async event => {
    const button = event.target.closest?.("[data-sync-reload],[data-sync-link],[data-sync-submit],[data-sync-withdraw]");
    if (!button) return;
    if (button.hasAttribute("data-sync-reload")) return load();
    if (button.hasAttribute("data-sync-link")) {
      const response = await fetch("/api/fulfillment/identity", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" } }).catch(() => null);
      if (response?.ok) load(); else document.getElementById("profileSyncRoot")?.insertAdjacentHTML("afterbegin", status("Identity link needs review", "NegosyoDepot will not join accounts by matching email alone."));
      return;
    }
    if (button.hasAttribute("data-sync-withdraw")) {
      try { const result = await post({ action: "withdraw" }, button); if (result.confirmed) { await load(); document.getElementById("profileSyncRoot")?.insertAdjacentHTML("afterbegin", status("Consent withdrawn", "Future sync is off and eligible public fields were unpublished.", "success")); } } catch { document.getElementById("profileSyncRoot")?.insertAdjacentHTML("afterbegin", status("Withdrawal not confirmed", "Nothing is shown as complete because the server did not confirm it.")); }
      return;
    }
    const root = document.getElementById("profileSyncRoot");
    const fields = [...root.querySelectorAll("[data-sync-select]:checked")].map(input => ({ name: input.dataset.syncSelect, visibility: root.querySelector(`[data-sync-visibility="${input.dataset.syncSelect}"]`).value, expectedSyncedAt: root.querySelector(`[data-sync-version="${input.dataset.syncSelect}"]`).value || null }));
    try {
      const result = await post({ action: "sync", explicitConsent: root.querySelector("[data-sync-consent]").checked, consentVersion: state.data.consentVersion, idempotencyKey: crypto.randomUUID().replaceAll("-", ""), fields }, button);
      await load();
      const partial = result.status === "partial";
      document.getElementById("profileSyncRoot")?.insertAdjacentHTML("afterbegin", status(partial ? "Some fields need review" : "Sync confirmed", partial ? `${result.changedFields.length} field(s) synced; ${result.conflicts.length} conflict(s) were left unchanged.` : `${result.changedFields.length} selected field(s) were confirmed by the server.`, partial ? "warning" : "success"));
    } catch (error) {
      const retry = error.data?.error === "consent_version_changed" ? "The consent wording changed. Refresh and review it before trying again." : "No success was recorded. Refresh the comparison and try again.";
      root.insertAdjacentHTML("afterbegin", status("Sync not confirmed", retry)); updateButton();
    }
  });

  const baseLayout = window.layout;
  window.layout = layout = function profileSyncLayout(body) {
    baseLayout(body);
    if (current === "/dashboard") {
      const profileLink = document.querySelector('.dash-side a[href="#/profile"]');
      if (profileLink && !document.querySelector('.dash-side a[href="#/profile-sync"]')) profileLink.insertAdjacentHTML("afterend", '<a href="#/profile-sync">Sync from FLAME PH</a>');
    }
    if (current === "/profile-sync") load();
  };
  const renderProfileRoute = () => {
    const path = location.hash.slice(1).split("?")[0] || "/";
    if (path !== "/profile-sync") return;
    current = path;
    layout(window.profileSyncPage());
    window.scrollTo(0, 0);
  };
  window.addEventListener("hashchange", renderProfileRoute);
  window.addEventListener("DOMContentLoaded", renderProfileRoute);
  window.addEventListener("online", () => current === "/profile-sync" && load());
  window.addEventListener("offline", () => current === "/profile-sync" && render());
  if (location.hash.startsWith("#/profile-sync")) renderProfileRoute();
  else if (typeof page === "function") page();
})();
