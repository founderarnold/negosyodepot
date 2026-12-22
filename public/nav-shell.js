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
    store: '<path d="M4 9l1.5-5h13L20 9M4 9h16v11H4zM4 9a2.7 2.7 0 005.3 0 2.7 2.7 0 005.4 0 2.7 2.7 0 005.3 0M10 20v-5h4v5"/>',
    tag: '<path d="M3 12V4h8l10 10-8 8zM7.5 8.5h.01"/>',
    target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><path d="M12 12h.01"/>',
    columns: '<path d="M4 4h6v16H4zM14 4h6v16h-6z"/>',
    factory: '<path d="M3 21V10l6 4v-4l6 4V5h6v16z"/>',
    briefcase: '<path d="M3 7h18v13H3zM8 7V4h8v3M3 12h18"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/>',
    sprout: '<path d="M12 21v-9M12 12C12 8 9 5 4 5c0 4 3 7 8 7zM12 14c0-3 2.5-6 8-6 0 4-3 6-8 6z"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    funnel: '<path d="M3 5h18l-7 8v6l-4 2v-8z"/>',
    lock: '<path d="M5 11h14v10H5zM8 11V7a4 4 0 018 0v4"/>',
    idcard: '<path d="M3 5h18v14H3zM7 10a2 2 0 104 0 2 2 0 00-4 0M6 16a3 3 0 016 0M14 9h4M14 13h4"/>',
    arrows: '<path d="M4 7h13l-3-3M20 17H7l3 3"/>',
    bell: '<path d="M6 16v-5a6 6 0 0112 0v5l2 2H4zM10 21h4"/>',
    network: '<circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="19" r="2.5"/><circle cx="19" cy="19" r="2.5"/><path d="M12 7.5v4l-5.5 5.5M12 11.5l5.5 5.5"/>',
    box: '<path d="M3 7l9-4 9 4-9 4zM3 7v10l9 4 9-4V7M12 11v10"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/>',
    users: '<path d="M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M16 3.5a4 4 0 010 7.5M22 21a7 7 0 00-4-6.3"/>',
    truck: '<path d="M3 7h11v10H3zM14 11h4l3 3v3h-7"/><circle cx="7.5" cy="18.5" r="1.5"/><circle cx="17.5" cy="18.5" r="1.5"/>',
    pin: '<path d="M12 21s7-6 7-11a7 7 0 00-14 0c0 5 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    userplus: '<path d="M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M19 8v6M16 11h6"/>',
    peso: '<path d="M8 20V4h5a4 4 0 010 8H8M5 8h14M5 11h14"/>',
    calc: '<path d="M5 3h14v18H5zM8 7h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15v3"/>',
    coins: '<ellipse cx="9" cy="6" rx="6" ry="3"/><path d="M3 6v5c0 1.7 2.7 3 6 3s6-1.3 6-3V6M9 14v4c0 1.7 2.7 3 6 3s6-1.3 6-3v-5c0-1.7-2.7-3-6-3"/>',
    trend: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
    book: '<path d="M12 7a3 3 0 00-3-3H4v14h5a3 3 0 013 3zM12 7a3 3 0 013-3h5v14h-5a3 3 0 00-3 3z"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 015 .5c0 1.5-2.5 2-2.5 3.5M12 17h.01"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
    star: '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z"/>',
    sparkle: '<path d="M12 3l2 6 6 2-6 2-2 7-2-7-6-2 6-2z"/>',
    link: '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7L11.5 7M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1.5-1.5"/>',
    phone: '<path d="M7 2h10v20H7zM11 18h2"/>',
    mail: '<path d="M3 5h18v14H3z"/><path d="M3 6l9 7 9-7"/>',
    cart: '<path d="M3 4h2l2.4 11h10.2L20 8H6.2M9 20h.01M17 20h.01"/>',
    gift: '<path d="M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-1.5-3-5-3-5-1s3 1 5 1zm0 0c1.5-3 5-3 5-1s-3 1-5 1z"/>',
    rocket: '<path d="M12 15l-3-3c1-4 4-8 10-9-1 6-5 9-9 10zM9 12l-4 1-2 4 5-1M12 15l-1 4-4 2 1-5"/>',
    chev: '<path d="M6 9l6 6 6-6"/>',
  };
  // A small icon for every menu link (by address). Anything not listed gets a plain arrow-free dot icon.
  const LINK_ICONS = {
    "#/": "home", "#/me": "gift", "#/explore": "explore", "#/franchise": "store", "#/buy-business": "tag", "#/find": "target",
    "#/compare": "columns", "#/requirements/new": "need", "#/requirements": "listing", "#/suppliers": "factory",
    "#/services": "briefcase", "#/consults?view=sent": "chat", "#/grow": "sprout", "#/post": "create", "#/franchisor": "flag",
    "#/franchisor/leads": "funnel", "#/sell": "sell", "#/deal-rooms": "lock", "#/supplier": "idcard", "#/supplier/requests": "arrows",
    "#/supplier/requirements": "bell", "#/fulfillment/b2b": "network", "#/pro/package": "service", "#/pro": "box", "#/consults": "chat",
    "#/scale": "globe", "#/partners": "users", "#/fulfillment": "truck", "#/fulfillment/providers": "pin",
    "#/fulfillment/provider-register": "userplus", "#/fulfillment/pricing": "peso", "#/fulfillment/cost-estimator": "calc",
    "#/funder-finder": "coins", "#/investor-funder": "trend", "#/resources": "book", "#/faq": "help", "#/trust": "shield",
    "#/membership": "star", "#/ai": "sparkle", "#/ecosystem": "link", "#/install": "phone", "#/contact": "mail", "#/inbox": "inbox",
  };
  const linkIcon = (href, size = 20) => icon(LINK_ICONS[href] || "listing", size);
  const icon = (name, size = 22) => `<svg aria-hidden="true" focusable="false" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;

  // The four Create actions (phone sheet, rail and desktop share them).
  const CREATE_ACTIONS = [
    { label: "Post a listing", hint: "A business package, franchise or opportunity", href: "#/post", icon: "listing" },
    { label: "Post a buying requirement", hint: "Tell suppliers what you need and compare quotes", href: "#/requirements/new", icon: "need" },
    { label: "Offer a service", hint: "A fixed-scope professional service package", href: "#/pro/package", icon: "service" },
    { label: "Sell my business", hint: "Prepare a sale or pasalo with clear steps", href: "#/sell", icon: "sell" },
    // Shared stories (owner, 20 Dec 2026): posted on FLAME PH, shown here too when the member ticks NegosyoDepot.
    { label: "Post a story", hint: "A photo or video on FLAME PH, shown on NegosyoDepot too if you choose", href: "https://www.flameph.org/new-post?share=negosyodepot&story=1#post-photos", icon: "listing" },
  ];

  // Main menu. B2B Network now sits in "Sell or supply" instead of under More.
  const MENU_GROUPS = [
    { title: "Buy or start", icon: "cart", links: [["Explore businesses", "#/explore"], ["Franchises", "#/franchise"], ["Businesses for sale", "#/buy-business"], ["Plan my budget", "#/budget"], ["Business finder", "#/find"], ["Readiness checklist", "#/ready"], ["Launch checklist", "#/launch"], ["Compare", "#/compare"], ["Post a buying requirement", "#/requirements/new"], ["My buying requirements", "#/requirements"], ["Find suppliers", "#/suppliers"], ["Find a professional", "#/services"], ["My consults", "#/consults?view=sent"], ["Grow locally", "#/grow"]] },
    { title: "Sell or supply", icon: "store", links: [["Post a listing", "#/post"], ["List my franchise", "#/franchisor"], ["Franchise leads", "#/franchisor/leads"], ["Sell my business", "#/sell"], ["Deal rooms", "#/deal-rooms"], ["My supplier profile", "#/supplier"], ["Quote and sample requests", "#/supplier/requests"], ["Buying requirements for you", "#/supplier/requirements"], ["B2B Network", "#/fulfillment/b2b"], ["Offer a service", "#/pro/package"], ["My service packages", "#/pro"], ["Consult requests", "#/consults"], ["Scale globally", "#/scale"], ["Corporate partners", "#/partners"]] },
    { title: "Fulfillment", icon: "truck", links: [["Fulfillment by MSMEs", "#/fulfillment"], ["Find a provider", "#/fulfillment/providers"], ["Join as a provider", "#/fulfillment/provider-register"], ["Service pricing", "#/fulfillment/pricing"], ["Estimate order costs", "#/fulfillment/cost-estimator"]] },
    { title: "Funding", icon: "coins", links: [["Funder Finder", "#/funder-finder"], ["Investors and funders", "#/investor-funder"]] },
    { title: "Resources", icon: "book", links: [["Resources", "#/resources"], ["FAQ", "#/faq"], ["Trust and safety", "#/trust"], ["Membership", "#/membership"], ["NegosyoDepot AI", "#/ai"], ["How the ecosystem connects", "#/ecosystem"], ["Add to Home Screen", "#/install"], ["Contact", "#/contact"]] },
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
    if (["/me", "/dashboard", "/profile", "/login", "/deal-rooms"].includes(path) || path.startsWith("/deal-room/")) return "me";
    return null;
  };

  const menuLinks = (prefix) => MENU_GROUPS.map((group, i) => `<section class="nd-menu-group" aria-labelledby="${prefix}-g${i}"><h2 id="${prefix}-g${i}">${group.title}</h2><ul>${group.links.map(([label, href]) => `<li><a href="${href}"${isActive(href) ? ' aria-current="page"' : ""}>${linkIcon(href, 18)}<span>${label}</span></a></li>`).join("")}</ul></section>`).join("")
    + `<details class="nd-menu-all"><summary>All pages</summary><ul>${allPages().map(([label, href]) => `<li><a href="${href}"${isActive(href) ? ' aria-current="page"' : ""}>${escapeHtml(label)}</a></li>`).join("")}</ul></details>`;

  const memberInitial = () => {
    const m = auth().member || {};
    return escapeHtml((m.name || m.email || "M").trim().slice(0, 1).toUpperCase());
  };

  // New NegosyoDepot logo (owner, 20 Dec 2026): blue N, red D and a yellow cart. The wide file has the words beside the mark.
  // Phones under 360px show the mark alone so the top bar keeps room for its buttons.
  const LOGO = `<picture><source media="(max-width:359px)" srcset="/assets/nd2026-negosyodepot-mark-small.webp" width="184" height="120"><img class="nd-logo-img" src="/assets/nd2026-negosyodepot-logo-wide.webp" width="756" height="136" alt="NegosyoDepot.com" decoding="async"></picture>`;

  const ecosystemSwitcher = () => `<details class="nd-switcher"><summary aria-label="Apps: switch between FLAME PH apps">${icon("grid", 20)}<span class="nd-switcher-label">Apps</span></summary><div class="nd-popover" role="group" aria-label="FLAME PH ecosystem apps"><a href="${FLAME}" rel="noopener"><strong>FLAME PH</strong><small>Community, learning and your account</small></a><a href="${signedIn() ? MARKETPLACE_SSO : MARKETPLACE}" rel="noopener"><strong>MarketplacePH</strong><small>Products, delivery and jobs</small></a><a href="#/" aria-current="true"><strong>NegosyoDepot</strong><small>You are here: business opportunities and B2B</small></a></div></details>`;

  const accountButton = () => signedIn()
    ? `<details class="nd-account"><summary aria-label="Your account"><span class="nd-avatar" aria-hidden="true">${memberInitial()}</span></summary><div class="nd-popover nd-popover-end"><p class="nd-popover-name">${escapeHtml(auth().member?.name || "FLAME PH member")}</p><a href="#/me">Me and my points</a><a href="#/dashboard">My workspace</a><a href="#/profile">My profile</a><a href="${FLAME_INBOX}" rel="noopener">Inbox on FLAME PH</a><button type="button" data-mobile-signout>Log out</button></div></details>`
    : `<a class="nd-signin" href="#/login" data-open-signup>Sign in</a>`;

  window.header = function navShellHeader() {
    return `<header class="nd-topbar"><div class="nd-topbar-row">`
      + `<button class="nd-icon-btn nd-menu-btn" type="button" data-nd-open-menu aria-label="Open menu" aria-haspopup="dialog">${icon("menu")}</button>`
      + `<a class="nd-logo" href="#/" aria-label="NegosyoDepot home">${LOGO}</a>`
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
  // Me always opens NegosyoDepot's own Me page. Signing in is a clear button there, so tapping Me never jumps to
  // flameph.org by surprise (it used to send signed-out visitors straight to FLAME PH's login).
  const meHref = () => "#/me";
  const signupAttr = () => (signedIn() ? "" : " data-open-signup");

  // Phone tab bar, same order and style as flameph.org: Home, Explore, Create (+), Inbox, Me.
  window.mobileDock = function navShellTabBar() {
    return `<nav class="nd-tabbar" aria-label="Main"><ul>`
      + tab("home", "Home", "#/")
      + tab("explore", "Explore", "#/explore")
      + createTab("nd-tab nd-tab-create")
      + inboxTab()
      + tab("me", "Me", meHref())
      + `</ul></nav>`;
  };

  const rail = () => `<nav class="nd-rail" aria-label="Main"><ul>`
    + tab("home", "Home", "#/")
    + tab("explore", "Explore", "#/explore")
    + createTab("nd-tab nd-tab-create")
    + inboxTab()
    + tab("me", "Me", meHref())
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

  // Phone and tablet menu, laid out like flameph.org's: account buttons, search, shortcuts, "What do you want to do?",
  // Add to home screen and Invite friends, then each menu group as a section that opens in place. Every link has an icon.
  const QUICK = [["Find suppliers", "#/suppliers"], ["Franchises", "#/franchise"], ["Fulfillment", "#/fulfillment"]];
  const GOALS = [["rocket", "Start a business", "#/budget"], ["store", "Buy a franchise", "#/franchise"], ["sell", "Sell or supply", "#/post"], ["need", "Buy in bulk", "#/requirements/new"]];
  const drawerAccount = () => signedIn()
    ? `<a class="nd-drawer-member" href="#/me"><span class="nd-avatar" aria-hidden="true">${memberInitial()}</span><span><strong>${escapeHtml(auth().member?.name || "FLAME PH member")}</strong><small>Me, my points and my invite link</small></span>${icon("chev", 18)}</a>`
    : `<div class="nd-drawer-auth"><button class="nd-btn nd-btn-flame" type="button" data-nd-join>Join for Free</button><button class="nd-btn nd-btn-outline" type="button" data-nd-signin>Log in</button></div><p class="nd-drawer-fine">One free FLAME PH account for FLAME PH, NegosyoDepot and MarketplacePH.</p>`;
  const acc = (key, iconName, label, body) => `<details class="nd-acc" name="nd-acc" data-nd-acc="${key}"><summary>${icon(iconName, 22)}<span>${label}</span>${icon("chev", 18)}</summary><div class="nd-acc-panel">${body}</div></details>`;
  const P = () => window.NDPoints;
  const menuDrawer = () => `<dialog class="nd-drawer" data-nd-menu aria-labelledby="ndMenuTitle">`
    + `<div class="nd-drawer-head"><a class="nd-logo" href="#/" aria-label="NegosyoDepot home">${LOGO}</a><h2 id="ndMenuTitle" class="sr-only">Menu</h2><button class="nd-close-btn" type="button" data-nd-close aria-label="Close menu">${icon("close", 20)}<span aria-hidden="true">Close</span></button></div>`
    + drawerAccount()
    + `<form class="nd-drawer-search" role="search" data-nd-search><label class="sr-only" for="ndDrawerSearch">Search businesses, suppliers and services</label><input id="ndDrawerSearch" name="q" type="search" placeholder="Search businesses, suppliers, services…" autocomplete="off"><button type="submit" aria-label="Search">${icon("search", 20)}</button></form>`
    + `<ul class="nd-quick">${QUICK.map(([l, h]) => `<li><a href="${h}">${linkIcon(h, 22)}<span>${l}</span></a></li>`).join("")}</ul>`
    + `<h3 class="nd-drawer-q">What do you want to do?</h3>`
    + `<ul class="nd-goals">${GOALS.map(([i, l, h]) => `<li><a href="${h}">${icon(i, 20)}<span>${l}</span></a></li>`).join("")}</ul>`
    + `<div class="nd-acc-list">`
    + (P() ? acc("install", "phone", "Add NegosyoDepot to my phone's home screen", P().installBlock("drawer")) + acc("invite", "userplus", "Copy link &amp; invite friends for rewards points", P().inviteBlock("drawer")) : "")
    + `</div>`
    + `<nav class="nd-drawer-nav" aria-label="Main menu">`
    + `<a class="nd-drawer-link" href="#/"${route() === "/" ? ' aria-current="page"' : ""}>${icon("home", 22)}<span>Home</span></a>`
    + `<a class="nd-drawer-link" href="#/me"${route() === "/me" ? ' aria-current="page"' : ""}>${icon("gift", 22)}<span>Me and my rewards points</span></a>`
    + MENU_GROUPS.map((g) => `<details class="nd-menu-acc" name="nd-menu"${g.links.some(([, h]) => isActive(h)) ? " open" : ""}><summary>${icon(g.icon, 22)}<span>${g.title}</span>${icon("chev", 18)}</summary><ul>${g.links.map(([label, href]) => `<li><a href="${href}"${isActive(href) ? ' aria-current="page"' : ""}>${linkIcon(href, 18)}<span>${label}</span></a></li>`).join("")}</ul></details>`).join("")
    + `<details class="nd-menu-acc"><summary>${icon("grid", 22)}<span>All pages</span>${icon("chev", 18)}</summary><ul>${allPages().map(([label, href]) => `<li><a href="${href}"${isActive(href) ? ' aria-current="page"' : ""}>${linkIcon(href, 18)}<span>${escapeHtml(label)}</span></a></li>`).join("")}</ul></details>`
    + `</nav></dialog>`;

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
    appRoot.querySelectorAll("[data-nd-search]").forEach((form) => form.addEventListener("submit", (event) => {
      event.preventDefault();
      const q = new FormData(event.currentTarget).get("q")?.toString().trim() || "";
      closeDialog(form.closest("dialog"));
      location.hash = q ? `/explore?q=${encodeURIComponent(q)}` : "/explore?focus=search";
    }));
    // In the menu, one section open at a time (like flameph.org).
    appRoot.querySelectorAll("dialog.nd-drawer details").forEach((d) => d.addEventListener("toggle", () => {
      if (d.open) appRoot.querySelectorAll("dialog.nd-drawer details").forEach((o) => { if (o !== d && o.parentElement === d.parentElement) o.open = false; });
    }));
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
