/*
 * Me: the member's own page, FLAME PH reward points, and inviting friends.
 *   #/me   Signed in: name, FLAME PH points and level (FLAME PH keeps the only balance; read through this site's server,
 *          /api/points), "Redeem on FLAME PH", shortcuts to the member's own pages, Add to Home Screen, the invite link
 *          and how points work.
 *          Signed out: what the account is, "Sign in with FLAME PH" and "Join free" (each says it opens flameph.org),
 *          Add to Home Screen, the invite section and how points work. The Me tab always opens this page, so tapping
 *          it never jumps to flameph.org by surprise.
 * window.NDPoints is shared with the menu and the Add to Home Screen page:
 *   installBlock(prefix)   the Add to Home Screen box (pwa.js fills the button and status)
 *   inviteBlock(prefix)    "Invite friends for rewards points": the link, Copy Link, Invite Friends for Rewards Points
 *                          (the phone's share sheet, or SMS and Messenger), and tips
 * "+20 points" message: after the member does something (a quote, an offer, an answer), this asks the server once for
 * newly accepted points and shows each in the toast. Points are FLAME PH's: no cash value, used on FLAME PH Rewards.
 */
(() => {
  if (typeof infoPage !== "function") return;
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const auth = () => window.NegosyoDepotAuth || {};
  const signedIn = () => auth().signedIn === true;
  const SITE = "https://www.negosyodepot.com/";
  const REDEEM = "https://www.flameph.org/account/rewards";
  const say = (text) => { if (typeof toast === "function") toast(text); };

  // Minimal icons (24px grid, 1.9 stroke, round caps), the same drawing style as the tab bar.
  const P = {
    gift: '<path d="M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-1.5-3-5-3-5-1s3 1 5 1zm0 0c1.5-3 5-3 5-1s-3 1-5 1z"/>',
    copy: '<path d="M9 9h11v11H9z"/><path d="M5 15H4V4h11v1"/>',
    share: '<path d="M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M19 8v6M16 11h6"/>',
    phone: '<path d="M7 2h10v20H7zM11 18h2M12 7v6M9 10h6"/>',
    star: '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z"/>',
    briefcase: '<path d="M3 7h18v13H3zM8 7V4h8v3M3 12h18"/>', user: '<path d="M12 11a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0"/>',
    inbox: '<path d="M4 13l2.5-8h11L20 13v6H4z"/><path d="M4 13h5l1 2h4l1-2h5"/>', list: '<path d="M4 4h16v16H4zM8 9h8M8 13h8M8 17h5"/>',
    lock: '<path d="M5 11h14v10H5zM8 11V7a4 4 0 018 0v4"/>', bag: '<path d="M5 8h14l-1 12H6zM9 8V6a3 3 0 016 0v2"/>',
    factory: '<path d="M3 21V10l6 4v-4l6 4V5h6v16z"/>', chat: '<path d="M4 5h16v11H9l-5 4z"/>', logout: '<path d="M10 4H5v16h5M14 8l4 4-4 4M8 12h10"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  };
  const icon = (name, size = 22) => `<svg aria-hidden="true" focusable="false" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${P[name] || ""}</svg>`;

  // ---- Points (read through /api/points; nothing is kept on this device) ----
  const state = { points: null, loading: false, loaded: false };
  const loadPoints = async () => {
    if (!signedIn() || state.loading) return;
    state.loading = true;
    try {
      const r = await fetch("/api/points", { credentials: "same-origin", cache: "no-store" });
      const j = r.ok ? await r.json() : null;
      state.points = j?.points || null;
      (j?.toasts || []).forEach(showToast);
    } catch { state.points = null; }
    state.loading = false;
    state.loaded = true;
    document.querySelectorAll("[data-nd-points]").forEach((el) => { el.outerHTML = pointsCard(); });
    document.querySelectorAll("[data-nd-invite-link]").forEach((input) => { input.value = inviteUrl(); });
    document.querySelectorAll("[data-nd-invite-note]").forEach((p) => { p.innerHTML = inviteNote(); });
  };

  const LABELS = {
    first_listing_approved: "your first listing was approved",
    quote_answered_fast: "you answered a quote request within 48 hours",
    deal_confirmed: "a deal was confirmed by both sides",
  };
  const showToast = (t) => {
    const n = Math.max(0, Math.floor(Number(t?.points) || 0));
    if (!n) return;
    say(`+${n} FLAME PH points: ${LABELS[t.event_type] || "thanks for using NegosyoDepot"}. See them in Me.`);
  };
  let toastTimer = null;
  const checkToasts = () => {
    clearTimeout(toastTimer);
    toastTimer = setTimeout(async () => {
      if (!signedIn()) return;
      try {
        const r = await fetch("/api/points?toasts=1", { credentials: "same-origin", cache: "no-store" });
        const j = r.ok ? await r.json() : null;
        (j?.toasts || []).forEach(showToast);
        if ((j?.toasts || []).length) state.loaded = false;
      } catch {}
    }, 1500);
  };
  // After the member sends something (a quote, an offer, an answer), look once for points it earned.
  if (typeof window.fetch === "function") {
    const realFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const p = realFetch(input, init);
      try {
        const url = typeof input === "string" ? input : input?.url || "";
        const method = String(init?.method || (typeof input === "object" && input?.method) || "GET").toUpperCase();
        if (method !== "GET" && /^\/api\/(requirements|supplier|sale|services|franchise|listings)\b/.test(url.replace(location.origin, ""))) {
          p.then((r) => { if (r.ok) checkToasts(); }).catch(() => {});
        }
      } catch {}
      return p;
    };
  }

  const inviteUrl = () => state.points?.invite || SITE;
  const inviteNote = () => signedIn()
    ? (state.points?.code
      ? `This link has your FLAME PH member code <strong>${esc(state.points.code)}</strong>. Friends who join with it count for you.`
      : state.loaded ? "Your member code could not be loaded right now, so this is the plain link. Try again later to get your own invite link." : "Getting your own invite link…")
    : `<button type="button" class="nd-inline-link" data-nd-signin>Sign in</button> to add your FLAME PH member code to this link, so friends who join count for you.`;

  const pointsCard = () => {
    if (!signedIn()) return "";
    const p = state.points;
    if (!state.loaded) return `<section class="nd-points-card" data-nd-points aria-busy="true" aria-label="Your FLAME PH points"><p class="nd-points-kicker">${icon("gift", 18)} Your FLAME PH points</p><p class="nd-points-wait">Loading your points…</p></section>`;
    if (!p) return `<section class="nd-points-card" data-nd-points aria-label="Your FLAME PH points"><p class="nd-points-kicker">${icon("gift", 18)} Your FLAME PH points</p><p>Your points could not be loaded right now. They are safe on FLAME PH.</p><a class="nd-btn nd-btn-outline" href="${REDEEM}" rel="noopener">See my points on FLAME PH</a></section>`;
    const lv = p.level || {};
    const pct = Math.max(0, Math.min(100, Number(lv.progress) || 0));
    return `<section class="nd-points-card" data-nd-points aria-label="Your FLAME PH points">`
      + `<p class="nd-points-kicker">${icon("gift", 18)} Your FLAME PH points</p>`
      + `<p class="nd-points-balance"><strong>${esc(Number(p.balance).toLocaleString("en-PH"))}</strong> <span>points</span></p>`
      + `<p class="nd-points-level">${icon("star", 18)} <strong>Level: ${esc(lv.name)}</strong></p>`
      + `<p class="nd-points-next">${lv.next ? `${esc(lv.toNext)} more points to ${esc(lv.next)}` : "You reached the top level"}</p>`
      + `<div class="nd-points-bar" role="progressbar" aria-label="Progress to the next level" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div>`
      + `<p class="nd-points-note">${p.fromSite ? `${esc(p.fromSite)} of your points came from NegosyoDepot. ` : ""}One balance across FLAME PH, NegosyoDepot, MarketplacePH and Manager's Pizza.</p>`
      + `<a class="nd-btn nd-btn-flame" href="${REDEEM}" rel="noopener">Redeem on FLAME PH ${icon("arrow", 18)}</a>`
      + `</section>`;
  };

  const TIPS = [
    [50, "A friend joins FLAME PH with your link and confirms their email"],
    [50, "That friend gets their first NegosyoDepot listing approved"],
    [30, "Your first listing on NegosyoDepot gets approved"],
    [20, "A deal is confirmed by both sides: an accepted quote, an accepted offer or an agreed consult"],
    [5, "You answer a quote request within 48 hours (up to 10 a month)"],
  ];
  // One FLAME PH points system on all four sites (owner, 21 Dec 2026): same words as flameph.org's Rewards page.
  const ECO_SITES = [["FLAME PH", "https://www.flameph.org"], ["NegosyoDepot", "https://www.negosyodepot.com"], ["MarketplacePH", "https://www.marketplaceph.com"], ["Manager's Pizza", "https://www.managerspizza.com"]];
  const ecoBlock = () => `<div class="nd-eco-points" data-nd-eco-points><h4>One points balance for the whole FLAME PH ecosystem</h4>`
    + `<p>Your FLAME PH reward points are the same points on FLAME PH, NegosyoDepot, MarketplacePH and Manager's Pizza. Earn them on any of these sites and use them anywhere in the ecosystem. Levels, by points earned: Bronze (start), Silver (50), Gold (100), Platinum (300), Diamond (750) and Black Diamond (1,500).</p>`
    + `<ul class="nd-eco-sites" aria-label="FLAME PH ecosystem sites">${ECO_SITES.map(([n, u]) => `<li><a href="${u}" rel="noopener">${esc(n)}</a></li>`).join("")}</ul>`
    + shareEarnHtml() + `</div>`;

  // Share and earn (FLAME PH 0063, owner approved 22 Dec 2026). FLAME PH keeps the rules and the one balance; this only
  // shows its public list of live NegosyoDepot offers. "Coming soon" until FLAME PH switches it on, or if FLAME PH can't
  // be reached. NegosyoDepot has no checkout, so offers here reward verified visits only. Points only, never pesos.
  const SHARE_API = "https://www.flameph.org/api/ecosystem/share-earn?site=negosyodepot";
  const SHARE_PAGE = "https://www.flameph.org/account/rewards/share";
  const share = { offers: null, asked: false };
  const shareOffers = (j) => (j && j.on === true && Array.isArray(j.offers) ? j.offers : [])
    .filter((o) => o && typeof o.title === "string" && typeof o.url === "string" && o.url.startsWith(SHARE_PAGE + "/") && !/[\s"'<>]/.test(o.url))
    .slice(0, 3)
    .map((o) => ({ title: o.title.slice(0, 80), business: String(o.business || "").slice(0, 120), visit: Math.max(0, Math.min(5, Number(o.visitPoints) | 0)), url: o.url }))
    .filter((o) => o.visit > 0);
  const shareEarnHtml = () => {
    if (!share.asked) { share.asked = true; setTimeout(loadShareEarn, 0); }
    if (!share.offers) {
      return `<p data-nd-share-earn><strong>Share and earn (coming soon).</strong> Members on higher membership tiers will be able to offer points to FLAME PH members who share links to their products and services.</p>`;
    }
    return `<div class="nd-share-earn" data-nd-share-earn="live"><p><strong>Share and earn.</strong> I-share ang alok ng isang NegosyoDepot business mula sa FLAME PH. May points ka kapag binuksan ng naka-sign in na FLAME PH member ang link mo. Points lang ito, hindi pera.</p>`
      + (share.offers.length ? `<ul class="nd-share-offers">${share.offers.map((o) => `<li><strong>${esc(o.title)}</strong>${o.business ? `<span>${esc(o.business)}</span>` : ""}`
        + `<span class="nd-share-pts">+${esc(o.visit.toLocaleString("en-PH"))} points bawat bisita</span>`
        + `<a href="${esc(o.url)}" rel="noopener">I-share ito sa FLAME PH</a></li>`).join("")}</ul>` : "")
      + `<a class="nd-share-all" href="${SHARE_PAGE}" rel="noopener">Tingnan lahat ng alok</a></div>`;
  };
  const loadShareEarn = async () => {
    try {
      const r = await fetch(SHARE_API, { credentials: "omit", cache: "default" });
      const j = r.ok ? await r.json() : null;
      if (!j || j.on !== true) return;
      share.offers = shareOffers(j);
    } catch { return; }
    document.querySelectorAll("[data-nd-share-earn]").forEach((el) => { el.outerHTML = shareEarnHtml(); });
  };
  const tipsBlock = () => `<div class="nd-tips"><h3>${icon("star", 18)} How rewards points work</h3><ul>${TIPS.map(([n, t]) => `<li><span class="nd-tip-pts">+${n}</span><span>${t}</span></li>`).join("")}</ul>`
    + `<p>Points also come from FLAME PH itself: trainings and events, reviews and growth milestones. Use them on FLAME PH Rewards, like event perks, merch and partner discounts.</p>`
    + ecoBlock()
    + `<p class="nd-tips-fine">Tip: send your link to fellow entrepreneurs, suppliers and resellers who can use NegosyoDepot. Points are free, have no cash value and can't be sold. A friend counts once. Up to 100 points a day from NegosyoDepot.</p></div>`;

  const shareText = () => "Sali ka sa FLAME PH at NegosyoDepot, libre! Find franchises, suppliers and business opportunities, and post what you need. Join here:";
  const inviteBlock = (prefix = "me") => `<section class="nd-invite" aria-labelledby="${prefix}-invite-title" data-nd-invite>`
    + `<h2 id="${prefix}-invite-title">${icon("gift", 22)} Invite friends for rewards points</h2>`
    + `<p>Share NegosyoDepot with fellow entrepreneurs. When they join FLAME PH with your link, you earn <strong>50 points</strong> per friend, and <strong>50 more</strong> when their first listing is approved.</p>`
    + `<label class="sr-only" for="${prefix}-invite-link">Your invite link</label>`
    + `<div class="nd-invite-row"><input id="${prefix}-invite-link" class="nd-invite-input" type="text" readonly value="${esc(inviteUrl())}" data-nd-invite-link><button class="nd-btn nd-btn-primary" type="button" data-nd-copy-link>${icon("copy", 18)}<span>Copy Link</span></button></div>`
    + `<p class="nd-invite-note" data-nd-invite-note>${inviteNote()}</p>`
    + `<button class="nd-btn nd-btn-flame nd-btn-wide" type="button" data-nd-share-invite>${icon("share", 20)}<span>Invite Friends for Rewards Points</span></button>`
    + `<div class="nd-share-fallback" data-nd-share-fallback hidden><a class="nd-btn nd-btn-outline" data-nd-share-sms>Send by SMS</a><a class="nd-btn nd-btn-outline" data-nd-share-messenger target="_blank" rel="noopener">Send by Messenger</a></div>`
    + `<p class="sr-only" role="status" data-nd-copy-status></p>`
    + tipsBlock() + `</section>`;

  const installBlock = (prefix = "me") => `<section class="nd-install-box" aria-labelledby="${prefix}-install-title">`
    + `<h2 id="${prefix}-install-title">${icon("phone", 22)} Add NegosyoDepot to your home screen</h2>`
    + `<p>Open NegosyoDepot in one tap, like an app. Free, no app store, uses very little space.</p>`
    + `<button class="nd-btn nd-btn-primary" type="button" data-install-app hidden>Add to home screen now</button>`
    + `<p class="nd-install-status" data-install-status role="status"></p>`
    + `<a class="nd-inline-link" href="#/install">See the steps for your phone</a></section>`;

  // ---- Copy and share (event delegation, so the menu and pages share one handler) ----
  document.addEventListener("click", async (event) => {
    const copy = event.target.closest("[data-nd-copy-link]");
    const share = event.target.closest("[data-nd-share-invite]");
    if (!copy && !share) return;
    const box = event.target.closest("[data-nd-invite]");
    const link = box?.querySelector("[data-nd-invite-link]")?.value || inviteUrl();
    const status = box?.querySelector("[data-nd-copy-status]");
    if (copy) {
      let ok = false;
      try { await navigator.clipboard.writeText(link); ok = true; } catch {
        const input = box?.querySelector("[data-nd-invite-link]");
        if (input) { input.focus(); input.select(); try { ok = document.execCommand("copy"); } catch {} }
      }
      const label = copy.querySelector("span");
      if (label) { label.textContent = ok ? "Copied ✓" : "Copy Link"; setTimeout(() => { label.textContent = "Copy Link"; }, 2500); }
      if (status) status.textContent = ok ? "Link copied" : "Select the link and copy it";
      say(ok ? "Invite link copied. Paste it in a message to a friend." : "Select the link and copy it.");
      return;
    }
    const text = shareText();
    if (typeof navigator.share === "function") {
      try { await navigator.share({ title: "NegosyoDepot", text, url: link }); return; } catch (e) { if (e && e.name === "AbortError") return; }
    }
    const fb = box?.querySelector("[data-nd-share-fallback]");
    if (fb) {
      const mobile = /android|iphone|ipad|ipod/i.test(navigator.userAgent);
      fb.querySelector("[data-nd-share-sms]").href = `sms:?&body=${encodeURIComponent(`${text} ${link}`)}`;
      fb.querySelector("[data-nd-share-messenger]").href = mobile ? `fb-messenger://share/?link=${encodeURIComponent(link)}` : `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}`;
      fb.hidden = false;
      fb.querySelector("a")?.focus();
    }
  });

  // ---- The Me page ----
  const SHORTCUTS = [
    ["briefcase", "My workspace", "#/dashboard"], ["user", "My profile", "#/profile"], ["inbox", "Inbox", "#/inbox"],
    ["list", "Post a listing", "#/post"], ["lock", "Deal rooms", "#/deal-rooms"], ["bag", "My buying requirements", "#/requirements"],
    ["factory", "My supplier profile", "#/supplier"], ["chat", "My consults", "#/consults?view=sent"],
  ];
  const mePage = () => {
    const m = auth().member || {};
    const name = m.name || "FLAME PH member";
    const head = signedIn()
      ? `<section class="nd-me-head"><span class="nd-me-avatar" aria-hidden="true">${esc((name || "M").trim().slice(0, 1).toUpperCase())}</span><div><h1 tabindex="-1">${esc(name)}</h1><p>Signed in with your FLAME PH account</p></div></section>`
      : `<section class="nd-me-head nd-me-head-out"><div><h1 tabindex="-1">Your NegosyoDepot account</h1><p>NegosyoDepot uses your free FLAME PH account: one sign-in for FLAME PH, NegosyoDepot and MarketplacePH, and one rewards points balance.</p></div>`
        + `<div class="nd-me-actions"><button class="nd-btn nd-btn-flame" type="button" data-nd-join>Join free</button><button class="nd-btn nd-btn-outline" type="button" data-nd-signin>Log in</button></div>`
        + `<p class="nd-me-fine">You sign in on flameph.org, then come right back here.</p></section>`;
    const shortcuts = signedIn()
      ? `<section class="nd-me-links" aria-labelledby="me-links-title"><h2 id="me-links-title">My NegosyoDepot</h2><ul>${SHORTCUTS.map(([i, l, h]) => `<li><a href="${h}">${icon(i)}<span>${l}</span></a></li>`).join("")}</ul></section>`
      : "";
    const out = signedIn() ? `<button class="nd-btn nd-btn-quiet nd-me-logout" type="button" data-nd-logout>${icon("logout", 18)}<span>Log out</span></button>` : "";
    return `<div class="nd-me">${head}${pointsCard()}${shortcuts}${installBlock("me")}${inviteBlock("me")}${out}</div>`;
  };

  document.addEventListener("click", (event) => {
    if (event.target.closest("[data-nd-signin]")) { event.preventDefault(); (auth().signIn || (() => { location.hash = "/login"; }))(); }
    if (event.target.closest("[data-nd-join]")) { event.preventDefault(); (auth().signUp || (() => { location.hash = "/login"; }))(); }
    if (event.target.closest("[data-nd-logout]")) { event.preventDefault(); (auth().signOutEverywhere || auth().signOut || (() => {}))(); }
  });

  const previousInfoPage = infoPage;
  window.infoPage = function meOrInfoPage(path) {
    if (path === "/me") {
      if (signedIn() && !state.loaded) setTimeout(loadPoints, 0);
      return mePage();
    }
    return previousInfoPage(path);
  };
  if (typeof routeNames === "object") routeNames["/me"] = "Me";

  // The Add to Home Screen page gets the invite section right under the install steps.
  const addToInstallPage = () => {
    if (!/^#\/install(\?|$)/.test(location.hash)) return;
    const main = document.getElementById("main");
    const hero = main?.querySelector(":scope > .page-hero");
    if (!hero || main.querySelector("[data-nd-invite]")) return;
    hero.insertAdjacentHTML("afterend", `<section class="section nd-install-invite"><div class="container">${inviteBlock("install")}</div></section>`);
    if (signedIn() && !state.loaded) loadPoints();
  };
  new MutationObserver(addToInstallPage).observe(document.getElementById("app") || document.body, { childList: true });
  addEventListener("hashchange", () => requestAnimationFrame(addToInstallPage));

  // Once the member is known (auth.js re-renders), look for points earned since the last visit.
  let looked = false;
  addEventListener("hashchange", () => { if (signedIn() && !looked) { looked = true; checkToasts(); } });

  window.NDPoints = { load: loadPoints, card: pointsCard, inviteBlock, installBlock, state, shareOffers, share };
})();
