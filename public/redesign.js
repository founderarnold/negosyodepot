(() => {
  const originalHome = home;
  const originalHeader = header;
  const originalFooter = footer;
  if (
    typeof originalHome !== "function" ||
    typeof originalHeader !== "function"
  )
    return;

  const engineCards = [
    [
      "shortcut-blue",
      "▣",
      "Business Opportunities",
      "Explore business packages, franchises, and reseller opportunities.",
      "Explore",
      "#/explore",
    ],
    [
      "shortcut-green",
      "⬡",
      "Micro-Fulfillment",
      "Reach more cities with local fulfillment and distribution partners.",
      "Learn more",
      "#/fulfillment/network",
    ],
    [
      "shortcut-purple",
      "↗",
      "Investor & Funder Offers",
      "Review funding pathways and prepare a clear introduction.",
      "View offers",
      "#/investor-funder",
    ],
    [
      "shortcut-orange",
      "♧",
      "Find Partners",
      "Connect with business partners, providers, and collaborators.",
      "Find partners",
      "#/partners",
    ],
    [
      "shortcut-teal",
      "✦",
      "FLAME AI",
      "Get business guidance through the FLAME PH assistant.",
      "Ask FLAME AI",
      "https://flameph.org/bizconsult-ai",
    ],
  ];

  window.home = function redesignedHome() {
    let html = originalHome();
    const hero = `<section class="hero"><div class="container"><div class="hero-grid"><div class="hero-copy-column"><div class="eyebrow">The Philippines’ premier business opportunity &amp; micro-fulfillment gateway for MSMEs</div><div class="hero-brand-wordmark" aria-label="NegosyoDepot.com"><span>negosyo</span><strong>depot</strong><small>.com</small></div><h1>Find New Opportunities. Grow Together.</h1><p class="hero-copy">Discover business opportunities, showcase your products or services, find investors and partners, and access AI-powered tools — all in one place.</p><div class="home-shortcuts" aria-label="Explore NegosyoDepot features">${engineCards.map(([color, icon, title, , , href]) => `<a class="home-shortcut" href="${href}" ${href.startsWith("http") ? 'target="_blank" rel="noopener noreferrer"' : ""}><span class="shortcut-icon ${color}" aria-hidden="true">${icon}</span><span>${title}</span></a>`).join("")}</div><div class="hero-actions"><a class="btn btn-primary" href="#/explore">Explore Opportunities <span aria-hidden="true">→</span></a><a class="btn btn-outline" href="#/login" data-open-signup>Create Your Free Account</a></div><form class="search-panel" id="homeSearch"><div class="search-input"><span aria-hidden="true">⌕</span><input name="q" placeholder="What business are you looking for?" aria-label="Search business opportunities"></div><select name="cap" aria-label="Maximum budget"><option value="">Any budget</option><option value="10000">Under ₱10K</option><option value="25000">Under ₱25K</option><option value="50000">Under ₱50K</option><option value="100000">Under ₱100K</option></select><button class="btn btn-primary">Search</button></form></div><div class="hero-art"><img class="hero-owner-photo" src="/assets/hero-msme-owner.png" alt="Filipina small-business owner planning her next step with a tablet"><div class="hero-art-overlay" aria-hidden="true"></div><a class="hero-story-card showcase-card" href="#/post"><span class="story-thumb story-market" aria-hidden="true">▦</span><strong>Showcase Your Business</strong><span>Sell your products or services and reach more customers.</span><b>Learn More →</b></a><a class="hero-story-card investor-card" href="#/investor-funder"><span class="story-thumb story-growth" aria-hidden="true">↗</span><strong>Attract Investors</strong><span>Connect with people ready to help your business grow.</span><b>Learn More →</b></a><a class="hero-ai-card" href="https://flameph.org/bizconsult-ai" target="_blank" rel="noopener noreferrer"><span class="ai-spark" aria-hidden="true">✦</span><span><strong>FLAME AI</strong><small>Your business assistant</small></span><b>Chat Now →</b></a></div></div></div></section>`;
    html = html.replace(/<section class="hero">[\s\S]*?<\/section>/, hero);
    const cards = `<section class="home-engines"><div class="container"><div class="section-head"><div><div class="section-kicker">One platform. Endless possibilities.</div><h2>Everything you need to grow your business</h2></div></div><div class="engine-grid">${engineCards.map(([color, icon, title, description, action, href]) => `<article class="engine-card"><span class="engine-icon ${color}" aria-hidden="true">${icon}</span><h3>${title}</h3><p>${description}</p><a class="link-arrow" ${href.startsWith("http") ? 'target="_blank" rel="noopener noreferrer"' : ""} href="${href}">${action} →</a></article>`).join("")}</div></div></section>`;
    return html.replace(hero, hero + cards);
  };

  const moreRoutes = Object.entries(routeNames).filter(
    ([path]) =>
      !["/", "/explore", "/find", "/compare", "/profile", "/install"].includes(
        path,
      ),
  );
  const fulfillmentRoutes = fulfillmentMenus.flatMap((menu) =>
    menu.groups.flatMap((group) => group[1]),
  );
  const moreItems = [
    ...new Map(
      [
        ...moreRoutes.map(([path, label]) => [path, label]),
        ...fulfillmentRoutes.map(([label, path]) => [path, label]),
      ].map((item) => [item[0], item]),
    ).values(),
  ];
  const menuGroup = (title, links) =>
    `<section class="mega-group"><h3>${title}</h3>${links.map(([label, href]) => `<a href="${href}"><strong>${label}</strong></a>`).join("")}</section>`;

  window.header = function redesignedHeader() {
    const signedIn = window.NegosyoDepotAuth?.signedIn === true;
    // Signed-in members go to MarketplacePH through flameph.org so they arrive signed in there too.
    const marketplaceHref = signedIn
      ? "https://www.flameph.org/sso/authorize?client=marketplaceph&return=https%3A%2F%2Fwww.marketplaceph.com%2F"
      : "https://www.marketplaceph.com/";
    return `<header class="site-header"><div class="container header-row"><div class="brand-lockup"><a class="flame-ecosystem-brand" href="https://flameph.org/" aria-label="FLAME PH home"><svg class="flame-brand-mark" viewBox="0 0 48 56" aria-hidden="true"><path fill="#0673c7" d="M22 2C20 15 8 20 8 34c0 11 7 19 17 19-7-6-5-14 1-20 0 9 6 13 11 13 4-4 6-9 5-15C40 18 27 14 22 2Z"/><path fill="#14a44d" d="M23 20c-2 8-10 10-10 20 0 7 5 12 12 13-4-5-2-10 2-14 0 5 3 8 8 8-1-7-6-13-12-16 1-4 1-8 0-11Z"/></svg><span class="flame-brand-copy"><strong>FLAME PH</strong></span></a><span class="brand-divider" aria-hidden="true"></span><a class="brand nd-header-brand" href="#/" aria-label="NegosyoDepot home"><span class="nd-header-wordmark"><span><b>negosyo</b><strong>depot</strong><em>.com</em></span><small>Find <i>•</i> Sell <i>•</i> Partner <i>•</i> Grow</small></span></a></div><button class="icon-btn" id="menuToggle" aria-label="Open menu" aria-expanded="false" aria-controls="nav">☰</button><nav class="nav mega-navigation" id="nav" aria-label="Main navigation"><a class="top-nav-link" href="#/">Home</a><details class="mega-menu"><summary>Opportunities</summary><div class="mega-panel"><div class="mega-groups">${menuGroup(
      "Discover",
      [
        ["All business opportunities", "#/explore"],
        ["Business finder", "#/find"],
        ["Compare opportunities", "#/compare"],
      ],
    )}${menuGroup("Start and expand", [
      ["Sell a business", "#/sell-business"],
      ["Grow locally", "#/grow"],
      ["Scale globally", "#/scale"],
      ["Post a business", "#/post"],
    ])}</div></div></details><details class="mega-menu"><summary>Products &amp; Services</summary><div class="mega-panel"><div class="mega-groups">${menuGroup(
      "Explore",
      [
        ["Business packages", "#/explore"],
        ["Product and brand readiness", "#/fulfillment/catalog"],
        ["Supplier and fulfillment services", "#/fulfillment/providers"],
      ],
    )}${menuGroup("Marketplace", [
      ["Visit MarketplacePH", marketplaceHref],
      ["Manager&#39;s Pizza Depot", "https://www.managerspizza.com/"],
    ])}</div></div></details><a class="top-nav-link" href="#/investor-funder">Investors &amp; Funders</a><a class="top-nav-link" href="#/partners">Partners</a><a class="top-nav-link" href="https://flameph.org/bizconsult-ai" target="_blank" rel="noopener noreferrer">AI Assistant</a><a class="top-nav-link" href="#/dashboard">Workspace</a><details class="mega-menu more-menu"><summary>More</summary><div class="mega-panel"><div class="more-links">${moreItems.map(([path, label]) => `<a href="#${path}">${label}</a>`).join("")}<a href="#/profile">My profile</a><a href="#/install">Add to Home Screen</a><a href="https://flameph.org/" target="_blank" rel="noopener noreferrer">FLAME PH</a><a href="${marketplaceHref}" target="_blank" rel="noopener noreferrer">MarketplacePH</a></div></div></details></nav><div class="header-actions"><button class="header-search-btn" type="button" data-mobile-search aria-label="Search business opportunities"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg></button>${signedIn ? `<button class="btn btn-outline" type="button" data-mobile-signout>Log out</button>` : `<a href="#/login" class="btn btn-outline" data-open-signup>Log In</a>`}${signedIn ? "" : `<a href="#/login" class="btn btn-primary" data-open-signup>Sign Up</a>`}</div><div class="mobile-header-actions"><button class="mobile-search-btn" data-mobile-search aria-label="Search business opportunities" title="Search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg></button>${signedIn ? `<button class="mobile-login-btn" type="button" data-mobile-signout>Log out</button>` : `<a class="mobile-login-btn" href="#/login">Log In</a>`}${signedIn ? "" : `<a class="mobile-signup-btn" href="#/login" data-open-signup>Sign Up</a>`}</div></div></header>`;
  };

  window.footer = function redesignedFooter() {
    const banner = `<section class="section ecosystem-section"><div class="container"><div class="ecosystem-banner"><div class="section-kicker" style="color:#dff5e8">Part of the FLAME PH ecosystem</div><h2>One platform. More ways to grow.</h2><p>NegosyoDepot connects business opportunities and partners. FLAME PH brings MSME learning and community support. MarketplacePH is the ecosystem’s product and service marketplace.</p><div class="ecosystem-brand-row"><a href="https://flameph.org/" target="_blank" rel="noopener noreferrer"><strong>FLAME PH</strong></a><span aria-hidden="true">|</span><strong>NegosyoDepot.com</strong><span aria-hidden="true">|</span><a href="https://www.marketplaceph.com/" target="_blank" rel="noopener noreferrer"><strong>MarketplacePH.com</strong></a><a class="btn btn-white" href="#/login" data-open-signup>Create Your Free Account →</a><a class="btn btn-white" href="#/install">Add to Home Screen</a></div><small>MarketplacePH is currently under construction. Account access across platforms depends on each service’s current sign-in setup.</small></div></div></section>`;
    return banner + originalFooter();
  };

  window.mobileDock = function redesignedMobileDock() {
    const links = [
      {
        label: "Home",
        href: "#/",
        icon: '<svg viewBox="0 0 24 24"><path d="m3 11 9-8 9 8v10h-6v-6H9v6H3z"/></svg>',
      },
      {
        label: "Discover",
        href: "#/explore",
        icon: '<svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg>',
      },
      {
        label: "Post",
        href: "#/post",
        aria: "Post your business",
        icon: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
      },
      {
        label: "Workspace",
        href: "#/dashboard",
        icon: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 9h8M8 13h5"/></svg>',
      },
    ];
    return `<nav class="mobile-dock redesigned-dock" aria-label="Quick navigation">${links.map(({ label, href, icon, aria }) => `<a class="dock-item ${current === href.slice(1) ? "active" : ""}" href="${href}" ${aria ? `aria-label="${aria}" title="${aria}"` : ""}><span class="dock-symbol" aria-hidden="true">${icon}</span><span>${label}</span></a>`).join("")}<button class="dock-item dock-more" type="button" data-open-main-menu aria-label="Open more sections"><span class="dock-symbol" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg></span><span>More</span></button></nav>`;
  };

  document.addEventListener("click", (event) => {
    if (event.target.closest("[data-open-main-menu]"))
      document.getElementById("menuToggle")?.click();
  });

  if (typeof page === "function") page();
})();
