/*
 * Navigation shell: one header, menu and tab bar for every hash route. Routes and pages are unchanged.
 * - Phone (below 600px): top bar plus a bottom tab bar in flameph.org's style: Home, Explore, Create (+), Inbox, Me.
 *   Create opens a sheet with four actions. Inbox opens NegosyoDepot's own Inbox (inbox.js) and shows how many are new.
 * - Foldable and tablet (600-1023px): a side rail with the same five places plus Menu. Explore shows the list and a
 *   detail pane side by side.
 * - Laptop and desktop (1024px and up): a side menu in two groups, "Buy or start" and "Sell or supply", plus
 *   Fulfillment, Funding and Resources. From 1280px a context panel holds "Your next step".
 * It replaces header(), mobileDock() and layout() from app-fulfillment.js / redesign.js the same way redesign.js does.
 */
(() => {
  if (typeof layout !== "function" || typeof header !== "function") return;
  const originalLayout = layout;

  const FLAME = "https://www.flameph.org/";
  const FLAME_INBOX = "https://www.flameph.org/workspace/inbox";
  const MARKETPLACE = "https://www.marketplaceph.com/";
  const MARKETPLACE_SSO = "https://www.flameph.org/sso/authorize?client=marketplaceph&return=https%3A%2F%2Fwww.marketplaceph.com%2F";

  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const auth = () => window.NegosyoDepotAuth || {};
  const signedIn = () => auth().signedIn === true;
  const route = () => (typeof current === "string" ? current : (location.hash.slice(1).split("?")[0] || "/"));

  // Icons share flameph.org's tab-bar drawing style (24px grid, 1.9 stroke, round caps).
  const ICONS = {
    home: '<path d="M3 11l9-7 9 7M5 9.5V20h14V9.5M10 20v-5h4v5"/>',
    explore: '<path d="M12 21a9 9 0 100-18 9 9 0 000 18zM15.5 8.5l-2 5-5 2 2-5z"/>',
    create: '<path d="M12 6v12M6 12h12M12 21a9 9 0 100-18 9 9 0 000 18z"/>',
    inbox: '<path d="M4 13l2.5-8h11L20 13v6H4z"/><path d="M4 13h5l1 2h4l1-2h5"/>',
    me: '<path d="M12 11a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    search: '<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/>',
    listing: '<path d="M4 4h16v16H4zM8 9h8M8 13h8M8 17h5"/>',
    need: '<path d="M5 8h14l-1 12H6zM9 8V6a3 3 0 016 0v2"/>',
    service: '<path d="M14 6l4 4-8 8H6v-4zM12 8l4 4"/>',
    sell: '<path d="M3 9l9-5 9 5v11H3zM8 20v-6h8v6"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    grid: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>',
  };
  const icon = (name, size = 22) => `<svg aria-hidden="true" focusable="false" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;

  // The four Create actions (phone sheet, rail and desktop share them).
  const CREATE_ACTIONS = [
    { label: "Post a listing", hint: "A business package, franchise or opportunity", href: "#/post", icon: "listing" },
    { label: "Post a buying requirement", hint: "Tell suppliers what you need and compare quotes", href: "#/requirements/new", icon: "need" },
    { label: "Offer a service", hint: "A fixed-scope professional service package", href: "#/pro/package", icon: "service" },
    { label: "Sell my business", hint: "Prepare a sale or pasalo with clear steps", href: "#/sell", icon: "sell" },
  ];

  // Main menu. B2B Network now sits in "Sell or supply" instead of under More.
  const MENU_GROUPS = [
    { title: "Buy or start", links: [["Explore businesses", "#/explore"], ["Franchises", "#/franchise"], ["Businesses for sale", "#/buy-business"], ["Business finder", "#/find"], ["Compare", "#/compare"], ["Post a buying requirement", "#/requirements/new"], ["My buying requirements", "#/requirements"], ["Find suppliers", "#/suppliers"], ["Find a professional", "#/services"], ["My consults", "#/consults?view=sent"], ["Grow locally", "#/grow"]] },
    { title: "Sell or supply", links: [["Post a listing", "#/post"], ["List my franchise", "#/franchisor"], ["Franchise leads", "#/franchisor/leads"], ["Sell my business", "#/sell"], ["Deal rooms", "#/deal-rooms"], ["My supplier profile", "#/supplier"], ["Quote and sample requests", "#/supplier/requests"], ["Buying requirements for you", "#/supplier/requirements"], ["B2B Network", "#/fulfillment/b2b"], ["Offer a service", "#/pro/package"], ["My service packages", "#/pro"], ["Consult requests", "#/consults"], ["Scale globally", "#/scale"], ["Corporate partners", "#/partners"]] },
    { title: "Fulfillment", links: [["Fulfillment by MSMEs", "#/fulfillment"], ["Find a provider", "#/fulfillment/providers"], ["Join as a provider", "#/fulfillment/provider-register"], ["Service pricing", "#/fulfillment/pricing"], ["Estimate order costs", "#/fulfillment/cost-estimator"]] },
    { title: "Funding", links: [["Funder Finder", "#/funder-finder"], ["Investors and funders", "#/investor-funder"]] },
    { title: "Resources", links: [["Resources", "#/resources"], ["FAQ", "#/faq"], ["Trust and safety", "#/trust"], ["Membership", "#/membership"], ["NegosyoDepot AI", "#/ai"], ["How the ecosystem connects", "#/ecosystem"], ["Add to Home Screen", "#/install"], ["Contact", "#/contact"]] },
  ];

  // Every page the old "More" menu listed stays one tap away under "All pages".
  const allPages = () => {
    const seen = new Set(MENU_GROUPS.flatMap((g) => g.links.map((l) => l[1])));
    const rows = [];
    const add = (label, href) => { if (!seen.has(href)) { seen.add(href); rows.push([label, href]); } };
    if (typeof routeNames === "object") Object.entries(routeNames).forEach(([path, label]) => add(label, `#${path}`));
    if (typeof fulfillmentMenus !== "undefined") fulfillmentMenus.forEach((m) => m.groups.forEach((g) => g[1].forEach(([label, path]) => add(label, `#${path}`))));
    return rows;
  };

  const isActive = (href) => {
    const path = route();
    const target = href.slice(1).split("?")[0];
    return path === target;
  };
  const activeTab = () => {
    const path = route();
    if (path === "/") return "home";
    if (["/explore", "/find", "/compare"].includes(path) || path.startsWith("/opportunity/") || path === "/franchise" || path.startsWith("/franchise/") || path === "/buy-business" || path.startsWith("/buy-business/")) return "explore";
    if (["/post", "/looking-for", "/requirements/new", "/sell-business", "/fulfillment/provider-register"].includes(path) || path.startsWith("/franchisor") || path === "/sell" || path.startsWith("/sell/")) return "create";
    if (path === "/inbox" || path.startsWith("/inbox/")) return "inbox";
    if (["/dashboard", "/profile", "/login", "/deal-rooms"].includes(path) || path.startsWith("/deal-room/")) return "me";
    return null;
  };

  const menuLinks = (prefix) => MENU_GROUPS.map((group, i) => `<section class="nd-menu-group" aria-labelledby="${prefix}-g${i}"><h2 id="${prefix}-g${i}">${group.title}</h2><ul>${group.links.map(([label, href]) => `<li><a href="${href}"${isActive(href) ? ' aria-current="page"' : ""}>${label}</a></li>`).join("")}</ul></section>`).join("")
    + `<details class="nd-menu-all"><summary>All pages</summary><ul>${allPages().map(([label, href]) => `<li><a href="${href}"${isActive(href) ? ' aria-current="page"' : ""}>${escapeHtml(label)}</a></li>`).join("")}</ul></details>`;

  const memberInitial = () => {
    const m = auth().member || {};
    return escapeHtml((m.name || m.email || "M").trim().slice(0, 1).toUpperCase());
  };

  const ecosystemSwitcher = () => `<details class="nd-switcher"><summary aria-label="Apps: switch between FLAME PH apps">${icon("grid", 20)}<span class="nd-switcher-label">Apps</span></summary><div class="nd-popover" role="group" aria-label="FLAME PH ecosystem apps"><a href="${FLAME}" rel="noopener"><strong>FLAME PH</strong><small>Community, learning and your account</small></a><a href="${signedIn() ? MARKETPLACE_SSO : MARKETPLACE}" rel="noopener"><strong>MarketplacePH</strong><small>Products, delivery and jobs</small></a><a href="#/" aria-current="true"><strong>NegosyoDepot</strong><small>You are here: business opportunities and B2B</small></a></div></details>`;

  const accountButton = () => signedIn()
    ? `<details class="nd-account"><summary aria-label="Your account"><span class="nd-avatar" aria-hidden="true">${memberInitial()}</span></summary><div class="nd-popover nd-popover-end"><p class="nd-popover-name">${escapeHtml(auth().member?.name || "FLAME PH member")}</p><a href="#/dashboard">My workspace</a><a href="#/profile">My profile</a><a href="${FLAME_INBOX}" rel="noopener">Inbox on FLAME PH</a><button type="button" data-mobile-signout>Log out</button></div></details>`
    : `<a class="nd-signin" href="#/login" data-open-signup>Sign in</a>`;

  window.header = function navShellHeader() {
    return `<header class="nd-topbar"><div class="nd-topbar-row">`
      + `<button class="nd-icon-btn nd-menu-btn" type="button" data-nd-open-menu aria-label="Open menu" aria-haspopup="dialog">${icon("menu")}</button>`
      + `<a class="nd-logo" href="#/" aria-label="NegosyoDepot home"><span class="nd-wordmark"><b>negosyo</b><strong>depot</strong></span></a>`
      + `<form class="nd-search" role="search" data-nd-search><label class="sr-only" for="ndSearch">Search businesses</label><input id="ndSearch" name="q" type="search" placeholder="Search businesses, suppliers, services" autocomplete="off"><button type="submit" aria-label="Search">${icon("search", 20)}</button></form>`
      + `<button class="nd-icon-btn nd-search-btn" type="button" data-mobile-search aria-label="Search businesses">${icon("search")}</button>`
      + ecosystemSwitcher() + accountButton()
      + `</div></header>`;
  };

  const tab = (key, label, href, extra = "", badge = "") => {
    const active = activeTab() === key;
    return `<li><a class="nd-tab${active ? " is-active" : ""}" href="${href}"${active ? ' aria-current="page"' : ""}${extra}>${icon(key)}<span>${label}</span>${badge}</a></li>`;
  };
  // NegosyoDepot's own Inbox, with how many are new (inbox.js keeps the number fresh).
  const unread = () => (signedIn() && window.NDInbox ? window.NDInbox.count() : 0);
  const inboxTab = () => {
    const n = unread();
    const extra = signedIn() ? ` data-nd-inbox-tab aria-label="${n ? `Inbox, ${n} new` : "Inbox"}"` : signupAttr();
    return tab("inbox", "Inbox", inboxHref(), extra, signedIn() ? `<span class="nd-tab-badge" data-nd-inbox-badge aria-hidden="true"${n ? "" : " hidden"}>${n > 99 ? "99+" : n}</span>` : "");
  };
  const createTab = (cls) => `<li><button class="${cls}${activeTab() === "create" ? " is-active" : ""}" type="button" data-nd-open-create aria-haspopup="dialog">${icon("create")}<span>Create</span></button></li>`;
  const inboxHref = () => (signedIn() ? "#/inbox" : "#/login");
  const meHref = () => (signedIn() ? "#/dashboard" : "#/login");
  const signupAttr = () => (signedIn() ? "" : " data-open-signup");

  // Phone tab bar, same order and style as flameph.org: Home, Explore, Create (+), Inbox, Me.
  window.mobileDock = function navShellTabBar() {
    return `<nav class="nd-tabbar" aria-label="Main"><ul>`
      + tab("home", "Home", "#/")
      + tab("explore", "Explore", "#/explore")
      + createTab("nd-tab nd-tab-create")
      + inboxTab()
      + tab("me", "Me", meHref(), signupAttr())
      + `</ul></nav>`;
  };

  const rail = () => `<nav class="nd-rail" aria-label="Main"><ul>`
    + tab("home", "Home", "#/")
    + tab("explore", "Explore", "#/explore")
    + createTab("nd-tab nd-tab-create")
    + inboxTab()
    + tab("me", "Me", meHref(), signupAttr())
    + `<li><button class="nd-tab" type="button" data-nd-open-menu aria-haspopup="dialog">${icon("menu")}<span>Menu</span></button></li>`
    + `</ul></nav>`;

  const sideInbox = () => {
    if (!signedIn()) return "";
    const n = unread(), on = activeTab() === "inbox";
    return `<a class="nd-side-inbox${on ? " is-active" : ""}" href="#/inbox" data-nd-inbox-tab aria-label="${n ? `Inbox, ${n} new` : "Inbox"}"${on ? ' aria-current="page"' : ""}>${icon("inbox", 20)}<span>Inbox</span><span class="nd-tab-badge" data-nd-inbox-badge aria-hidden="true"${n ? "" : " hidden"}>${n > 99 ? "99+" : n}</span></a>`;
  };
  const sideMenu = () => `<nav class="nd-side" aria-label="Main menu"><button class="nd-create-btn" type="button" data-nd-open-create aria-haspopup="dialog">${icon("create", 20)}<span>Create</span></button>${sideInbox()}${menuLinks("side")}</nav>`;

  // "Your next step": the member's journey, its stage and one action (rules in journey.js). Signed-in members only.
  // On Home before a goal is chosen, and on the welcome survey, the card stays away: the page itself is the next step.
  // In a deal room the page shows the next step for that room instead.
  // New messages come first: the card keeps the member's journey and stage, with one action, "Open my Inbox".
  const nextStep = () => {
    const s = window.NDJourney ? window.NDJourney.nextStep()
      : { journey: null, stage: null, stageNumber: 0, title: "Find a business that fits your budget", text: "Answer a few questions and see matching packages.", action: "Start the business finder", href: "#/find" };
    const n = unread();
    if (!n || route() === "/inbox" || route().startsWith("/inbox/")) return s;
    return { ...s, title: n === 1 ? "Answer your new message" : `Answer your ${n} new messages`, text: "Someone is waiting on an inquiry, a quote, an offer or a deal room. Quick answers win more deals.", action: "Open my Inbox", href: "#/inbox" };
  };
  const nextStepCard = (cls) => {
    if (!signedIn()) return "";
    const s = nextStep();
    // The deal room shows its own "Your next step" for that room (sale.js).
    if ((!s.journey && route() === "/") || route() === "/welcome" || route().startsWith("/deal-room/")) return "";
    const stages = window.NDJourney?.STAGES || [];
    const meta = s.journey
      ? `<p class="nd-next-journey">${escapeHtml(s.journey.label)}</p><p class="nd-next-stage">Stage ${s.stageNumber} of ${stages.length}: ${escapeHtml(s.stage)}</p><ol class="nd-next-bar" aria-hidden="true">${stages.map((_, i) => `<li${i < s.stageNumber ? ' class="is-done"' : ""}></li>`).join("")}</ol>`
      : "";
    return `<section class="nd-next ${cls}" aria-label="Your next step"><p class="nd-next-kicker">Your next step</p>${meta}<h2>${escapeHtml(s.title)}</h2><p>${escapeHtml(s.text)}</p><a class="nd-next-action" href="${s.href}">${escapeHtml(s.action)}</a></section>`;
  };

  const contextPanel = () => `<aside class="nd-context" aria-label="Help for this page">${nextStepCard("nd-next-panel")}<section class="nd-context-card"><h2>Before you pay anyone</h2><p>Payments happen directly between members. Ask for itemized fees and a written agreement, and get independent advice before you commit money.</p><a href="#/trust">Read trust and safety</a></section></aside>`;

  const createSheet = () => `<dialog class="nd-sheet" data-nd-create aria-labelledby="ndCreateTitle"><div class="nd-sheet-handle" aria-hidden="true"></div><div class="nd-sheet-head"><h2 id="ndCreateTitle">What do you want to create?</h2><button class="nd-icon-btn" type="button" data-nd-close aria-label="Close">${icon("close")}</button></div><ul class="nd-create-list">${CREATE_ACTIONS.map((a) => `<li><a href="${a.href}" data-nd-close-after>${icon(a.icon)}<span><strong>${a.label}</strong><small>${a.hint}</small></span></a></li>`).join("")}</ul></dialog>`;

  const menuDrawer = () => `<dialog class="nd-drawer" data-nd-menu aria-labelledby="ndMenuTitle"><div class="nd-sheet-head"><h2 id="ndMenuTitle">Menu</h2><button class="nd-icon-btn" type="button" data-nd-close aria-label="Close menu">${icon("close")}</button></div><nav aria-label="Main menu">${menuLinks("drawer")}</nav></dialog>`;

  // Explore on foldables and larger screens: list and detail side by side. The full page (#/opportunity/...) still works.
  const detailHtml = (x) => `<p class="nd-example-flag">Example listing, not a real offer</p><h2>${escapeHtml(x.name)}</h2><p class="nd-detail-meta">${escapeHtml(x.cat)} · ${escapeHtml(x.model)} · ${escapeHtml(x.city)}</p><p>${escapeHtml(x.desc)}</p><dl class="nd-detail-facts"><div><dt>Package from</dt><dd>${typeof money === "function" ? money(x.price) : escapeHtml(x.price)}</dd></div><div><dt>Estimated startup capital</dt><dd>${escapeHtml(x.capital)}</dd></div></dl><p class="nd-detail-note">Confirm prices, inclusions and terms with the seller, and get independent advice before paying.</p><a class="nd-detail-open" href="#/opportunity/${encodeURIComponent(x.id)}">Open full page</a>`;
  const wide = () => window.matchMedia("(min-width: 600px)").matches;
  const setupDetailPane = (main) => {
    if (route() !== "/explore" || typeof listings === "undefined") return;
    const grid = main.querySelector("#listingGrid");
    if (!grid) return;
    const host = grid.parentElement;
    host.classList.add("nd-list-pane");
    const pane = document.createElement("aside");
    pane.className = "nd-detail-pane";
    pane.setAttribute("aria-label", "Listing details");
    pane.setAttribute("aria-live", "polite");
    pane.innerHTML = `<p class="nd-detail-empty">Choose a listing to see its details here.</p>`;
    host.parentElement.classList.add("nd-list-detail");
    host.after(pane);
    main.addEventListener("click", (event) => {
      const a = event.target.closest('#listingGrid a[href^="#/opportunity/"]');
      if (!a || !wide()) return;
      const id = decodeURIComponent(a.getAttribute("href").split("/")[2] || "");
      const x = listings.find((row) => row.id === id);
      if (!x) return;
      event.preventDefault();
      pane.innerHTML = detailHtml(x);
      main.querySelectorAll("#listingGrid .listing-card").forEach((card) => card.removeAttribute("aria-current"));
      a.closest(".listing-card")?.setAttribute("aria-current", "true");
      pane.querySelector("h2").setAttribute("tabindex", "-1");
      pane.querySelector("h2").focus({ preventScroll: true });
    });
  };

  const openDialog = (dialog, opener) => {
    if (!dialog) return;
    dialog._opener = opener;
    if (typeof dialog.showModal === "function") dialog.showModal(); else dialog.setAttribute("open", "");
    document.body.classList.add("nd-dialog-open");
  };
  const closeDialog = (dialog) => {
    if (!dialog) return;
    if (typeof dialog.close === "function" && dialog.open) dialog.close(); else dialog.removeAttribute("open");
  };

  window.layout = function navShellLayout(body) {
    originalLayout(body);
    const appRoot = document.getElementById("app");
    const main = document.getElementById("main");
    if (!appRoot || !main) return;
    document.body.classList.add("nd-shell-on");
    const shell = document.createElement("div");
    shell.className = "nd-shell";
    shell.innerHTML = rail() + sideMenu();
    main.before(shell);
    shell.append(main);
    shell.insertAdjacentHTML("beforeend", contextPanel());
    // On Home the card sits under the question, so the page still starts with its heading.
    const homeLead = main.querySelector(".nd-journey-lead");
    if (homeLead) homeLead.insertAdjacentHTML("afterend", nextStepCard("nd-next-inline"));
    else main.insertAdjacentHTML("afterbegin", nextStepCard("nd-next-inline"));
    appRoot.insertAdjacentHTML("beforeend", createSheet() + menuDrawer());
    setupDetailPane(main);

    appRoot.querySelectorAll("[data-nd-open-create]").forEach((b) => b.addEventListener("click", () => openDialog(appRoot.querySelector("[data-nd-create]"), b)));
    appRoot.querySelectorAll("[data-nd-open-menu]").forEach((b) => b.addEventListener("click", () => openDialog(appRoot.querySelector("[data-nd-menu]"), b)));
    appRoot.querySelectorAll("dialog.nd-sheet, dialog.nd-drawer").forEach((dialog) => {
      dialog.addEventListener("click", (event) => {
        if (event.target === dialog || event.target.closest("[data-nd-close]")) closeDialog(dialog);
        else if (event.target.closest("a")) closeDialog(dialog);
      });
      dialog.addEventListener("close", () => {
        document.body.classList.remove("nd-dialog-open");
        if (dialog._opener && document.contains(dialog._opener)) dialog._opener.focus();
      });
    });
    appRoot.querySelector("[data-nd-search]")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const q = new FormData(event.currentTarget).get("q")?.toString().trim() || "";
      location.hash = q ? `/explore?q=${encodeURIComponent(q)}` : "/explore?focus=search";
    });
    // Popovers (app switcher, account): one open at a time, close on outside click or Escape.
    const pops = appRoot.querySelectorAll("details.nd-switcher, details.nd-account");
    pops.forEach((d) => d.addEventListener("toggle", () => { if (d.open) pops.forEach((o) => { if (o !== d) o.open = false; }); }));
  };

  document.addEventListener("click", (event) => {
    document.querySelectorAll("details.nd-switcher[open], details.nd-account[open]").forEach((d) => { if (!d.contains(event.target)) d.open = false; });
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    document.querySelectorAll("details.nd-switcher[open], details.nd-account[open]").forEach((d) => { d.open = false; d.querySelector("summary")?.focus(); });
  });

  // inbox.js calls this when the number of new messages changes, so "Your next step" stays true without a reload.
  window.NDNavShell = {
    refreshNextStep() {
      document.querySelectorAll(".nd-next").forEach((el) => {
        const cls = el.classList.contains("nd-next-panel") ? "nd-next-panel" : "nd-next-inline";
        const html = nextStepCard(cls);
        if (html) el.outerHTML = html; else el.remove();
      });
    },
  };

  if (typeof page === "function") page();
})();
