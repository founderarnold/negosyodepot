/*
 * Journeys: Home asks "What do you want to do?" with two sides, "Buy or start" and "Sell or supply", and ten choices.
 * The choice is saved in the member's NegosyoDepot profile (nd_member_profile_v1, kept on this device until
 * NegosyoDepot has a hosted database). "Your next step" (nav-shell.js) asks NDJourney.nextStep() for the journey,
 * the stage (Discover, Qualify, Connect, Deal, Grow) and one action. Plain rules from what this device already
 * knows; no AI and no server. Every action opens a page that already exists.
 */
(() => {
  const PROFILE_KEY = "nd_member_profile_v1";
  const STAGES = ["Discover", "Qualify", "Connect", "Deal", "Grow"];

  // Each journey: its side, label, a short hint, and `step(ctx)` -> [stage, title, text, action, href].
  // Rules only go as far as the data this device has. Connect, Deal and Grow need inquiries and deal records,
  // which NegosyoDepot does not keep yet; those journeys stop at the last stage the data can show.
  // The survey's budget (if answered) narrows the browse links: "&max=" is Explore's price filter.
  const withMax = (href, c) => (c.max && href.startsWith("#/explore") ? `${href}${href.includes("?") ? "&" : "?"}max=${c.max}` : href);
  const shopRules = (browse, browseText) => (c) => {
    const browseHref = withMax(browse, c);
    if (c.compare >= 2) return ["Qualify", "Compare your picks side by side", `You have ${c.compare} businesses in compare. Check costs, inclusions and support before you inquire.`, "Open compare", "#/compare"];
    if (c.saved + c.compare > 0) return ["Qualify", "Pick at least two to compare", "Comparing two or more options side by side shows the real differences in cost and support.", "Find one more to compare", browseHref];
    return ["Discover", browseText[0], browseText[1], browseText[2], browseHref];
  };
  const profileFirst = (title, text) => (c) => (c.hasName ? null : ["Discover", title, text, "Finish my profile", "#/profile"]);

  const launchStep = ["Grow", "Work through your launch checklist", "Permits, supplier set-up, FLAME PH's free POS, a MarketplacePH store and your first 30 days.", "Open the launch checklist", "#/launch"];
  const JOURNEYS = [
    { id: "start", side: "buy", label: "Start my first business", hint: "Set a budget and see packages that fit",
      step: (c) => {
        // Budget plan, readiness and launch checklists (budget.js), saved in the profile on this device.
        if (c.launchOpen) return launchStep;
        if (c.compare > 0 || c.saved > 0) return shopRules(c.budgetDone ? "#/budget/results" : "#/find", [])(c);
        if (!c.budgetDone) return ["Discover", "Plan your budget first", "Five short questions: capital, place, time, interests and risk. Then see franchises and packages that fit.", "Plan my budget", "#/budget"];
        if (c.readyCount < 5) return ["Qualify", "Check if you are ready to start", `${c.readyCount} of 5 done: registration, permits, capital, location and supplier.`, "Open the readiness checklist", "#/ready"];
        return ["Discover", "See what fits your budget", "Franchises whose packages fit your plan, with the total investment and the franchisor's payback estimate.", "See my matches", "#/budget/results"];
      } },
    { id: "franchise", side: "buy", label: "Buy a franchise or package", hint: "Compare franchise kits and negosyo packages",
      step: (c) => {
        if (c.launchOpen) return launchStep;
        const browse = c.max ? `#/franchise?max=${c.max}` : "#/franchise";
        if (c.frAsked > 0) return ["Connect", "See replies from franchisors", `You asked ${c.frAsked} ${c.frAsked === 1 ? "franchisor" : "franchisors"}. Read their replies and plan a discovery call.`, "Open my questions", "#/franchise/inquiries"];
        if (c.frCompare >= 2) return ["Qualify", "Compare your picks side by side", `You have ${c.frCompare} franchises in compare. Check the total investment, fees and territory before you ask.`, "Open compare", "#/franchise/compare"];
        if (c.frSaved + c.frCompare > 0) return ["Qualify", "Pick at least two to compare", "Comparing disclosure cards side by side shows the real differences in cost and support.", "Find one more to compare", browse];
        return ["Discover", "Browse franchises", "Every franchise shows the same disclosure card: total cost, fees, term, territory and support.", "Browse franchises", browse];
      } },
    { id: "existing", side: "buy", label: "Buy an existing business", hint: "Businesses for sale and pasalo",
      step: (c) => {
        if (c.dealBuyerOpen > 0) return ["Deal", "Work through your deal room", "Check the records, ask questions and tick the shared checklist before you make an offer.", "Open my deal rooms", "#/deal-rooms"];
        if (c.dealRequested > 0) return ["Connect", "Wait for the seller's answer", "Each seller approves buyers one by one. Your requests and their answers are in one place.", "See my requests", "#/deal-rooms"];
        if (c.saleSaved > 0) return ["Qualify", "Ask for the deal room of a business you saved", "Accept the confidentiality promise and introduce yourself. The seller decides who sees the records.", "See businesses for sale", "#/buy-business"];
        return ["Discover", "Browse businesses for sale", "See running businesses and pasalo offers. Teasers hide the seller's name until you are in the deal room.", "Browse businesses for sale", "#/buy-business"];
      } },
    { id: "bulk", side: "buy", label: "Buy in bulk / find suppliers", hint: "Post what you need and get quotes",
      step: (c) => {
        // Buying requirements (requirements.js): counts from the last visit to "My buying requirements".
        if (c.reqQuotes > 0) return ["Deal", "Compare your quotes", `Suppliers sent ${c.reqQuotes} ${c.reqQuotes === 1 ? "quote" : "quotes"}. Compare the price for your quantity, minimum order and delivery terms, then accept one.`, "Compare quotes", "#/requirements"];
        if (c.reqOpen > 0) return ["Connect", "Wait for quotes, or invite suppliers", "Matching suppliers can see your requirement. You can also find suppliers and invite them.", "Find suppliers", "#/suppliers"];
        if (c.reqAwarded > 0) return ["Grow", "Reorder from your supplier", "Your accepted quotes are saved. Reorder in two taps when you need more.", "See my requirements", "#/requirements"];
        if (c.requests > 0) return ["Connect", "Find suppliers for your request", `You have ${c.requests} buying ${c.requests === 1 ? "request" : "requests"} drafted. Look for suppliers who can quote.`, "Find suppliers", "#/suppliers"];
        return ["Discover", "Post what you need to buy", "Say what you need, how much and by when. Matching suppliers answer with a quote.", "Post a buying requirement", "#/requirements/new"];
      } },
    { id: "funding", side: "buy", label: "Find an investor or funder", hint: "Prepare your numbers and find a fit",
      step: (c) => (c.pitch
        ? ["Connect", "Look for funders that fit", "Your pitch deck draft is saved. See which funding offers match your stage and sector.", "See funding offers", "#/investor-funder"]
        : ["Discover", "Learn what funders look for", "Funders ask about your numbers, traction and plan. The guide shows what to prepare.", "Open Funder Finder", "#/funder-finder"]) },
    { id: "invest", side: "buy", label: "Invest in or fund a business", hint: "Publish your mandate and meet MSMEs that fit",
      step: (c) => (c.funderDraft
        ? ["Qualify", "Finish your funding offer", "Your offer draft is saved. Add your ticket size, sectors and requirements so MSMEs can see if they fit.", "Open my offer draft", "#/investor-funder"]
        : ["Discover", "Publish what you fund", "Share your ticket range, sectors and what you need from a business. Get independent advice before you commit money.", "Start my funding offer", "#/investor-funder"]) },
    { id: "franchisor", side: "sell", label: "List my franchise", hint: "Show your package tiers to future partners",
      step: (c) => profileFirst("Tell people about your brand", "Buyers check who is behind a franchise first. Add your business name and what you offer.")(c)
        || (c.franchiseReady
          ? ["Qualify", "Finish your franchise listing", "Fill in the disclosure card: total investment, fees, term, territory, support and package tiers.", "Open my listing", "#/franchisor/listing"]
          : ["Qualify", "Check if you are ready to franchise", "Nine quick questions show what buyers will ask before they invest.", "Take the readiness check", "#/franchisor"]) },
    { id: "seller", side: "sell", label: "Sell or pasalo my business", hint: "Prepare a sale with clear steps",
      step: (c) => {
        if (c.dealSellerWaiting > 0) return ["Connect", "Buyers are waiting for your answer", `${c.dealSellerWaiting} ${c.dealSellerWaiting === 1 ? "buyer has" : "buyers have"} accepted the confidentiality promise. Approve or decline each one.`, "See buyer requests", "#/deal-rooms"];
        if (c.dealSellerOpen > 0) return ["Deal", "Keep your deal room moving", "Share your records, answer questions and tick the shared checklist with the buyer.", "Open my deal rooms", "#/deal-rooms"];
        if (c.teaserSent) return ["Connect", "Wait for buyers to ask", "Once your teaser is published, buyers who accept the confidentiality promise can ask for your deal room.", "See buyer requests", "#/deal-rooms"];
        if (c.salePrep >= 7 || c.teaserDraft) return ["Qualify", "Write your anonymous teaser", "Kind of business, city or province, sales range, years, reason and what is included. Never your name.", "Write my teaser", "#/sell/teaser"];
        return ["Qualify", "Get your business ready to sell", "Ten things buyers will ask about: records, permits, lease, staff and a value range.", "Start the checklist", "#/sell"];
      } },
    { id: "supplier", side: "sell", label: "Supply or manufacture", hint: "Show what you make and your minimum orders",
      step: (c) => {
        if (c.supRequestsOpen > 0) return ["Connect", "Answer your quote and sample requests", `${c.supRequestsOpen} ${c.supRequestsOpen === 1 ? "buyer is" : "buyers are"} waiting for your answer. Reply with a price, or decline.`, "Open my requests", "#/supplier/requests"];
        if (c.reqWaiting > 0) return ["Connect", "Quote on buying requirements", `${c.reqWaiting} buying ${c.reqWaiting === 1 ? "requirement matches" : "requirements match"} your profile. Send a quote with your prices by quantity.`, "See requirements", "#/supplier/requirements"];
        if (c.supStatus === "published") return ["Grow", "Keep your supplier profile current", "Update your price tiers, lead time and delivery areas so buyers get the right quote.", "Update my profile", "#/supplier"];
        if (c.supStatus === "in_review") return ["Qualify", "Your supplier profile is in review", "A reviewer checks it before buyers see it. You can still look at it and plan your price tiers.", "See my profile", "#/supplier"];
        if (c.supDraft) return ["Qualify", "Finish your supplier profile", "Add your minimum order, price tiers by quantity, delivery areas and sample policy, then send it for review.", "Finish my profile", "#/supplier"];
        return ["Discover", "Build your supplier profile", "Start from your FLAME PH business: what you make, your minimum order, price tiers and where you deliver.", "Build my supplier profile", "#/supplier"];
      } },
    { id: "services", side: "sell", label: "Offer professional services", hint: "Fixed-scope packages for MSMEs",
      step: (c) => {
        // Service packages (services.js): the draft's status, and counts from the last visit to "My service packages" or consults.
        if (c.svInboxOpen > 0) return ["Connect", "Answer your consult requests", `${c.svInboxOpen} ${c.svInboxOpen === 1 ? "member is" : "members are"} waiting for your answer. Reply in the private conversation.`, "Open consult requests", "#/consults"];
        if (c.svPublished > 0 || c.svStatus === "published") return ["Grow", "Keep your packages current", "Update your scope, price range and timeline, or add a package for another journey step.", "My service packages", "#/pro"];
        if (c.svStatus === "in_review") return ["Qualify", "Your package is in review", "A reviewer checks it before members see it. You can plan your next package meanwhile.", "My service packages", "#/pro"];
        if (c.svDraft) return ["Qualify", "Finish your service package", "Add what is not included, the price range, the timeline and what the client must provide, then send it for review.", "Finish my package", "#/pro/package"];
        return ["Discover", "Publish a fixed-scope service package", "Say what you do, what is included and not, the price range and timeline. Members see it in the step where they need help.", "Publish a package", "#/pro/package"];
      } },
    { id: "fulfillment", side: "sell", label: "Join Fulfillment by MSMEs", hint: "Store, pack or deliver for other MSMEs",
      step: () => ["Discover", "See how Fulfillment by MSMEs works", "Learn what providers do, what it costs and how you get matched before you register.", "Read how it works", "#/fulfillment/start"] },
  ];
  const byId = Object.fromEntries(JOURNEYS.map((j) => [j.id, j]));

  // FLAME PH member types (sent at sign-in once FLAME PH shares them) and the profile's own "I am here as" field.
  // Only clear matches pick a choice; the rest only open the matching side.
  const SUGGEST = {
    aspiring_entrepreneur: { journey: "start" },
    manufacturer_supplier: { journey: "supplier" },
    professional_expert: { journey: "services" },
    business: { side: "sell" },
    investor_funder: { journey: "invest" },
    "Aspiring entrepreneur": { journey: "start" },
    "MSME owner": { side: "sell" },
    "Supplier or service provider": { journey: "supplier" },
    "Investor or funder": { journey: "invest" },
    "Fulfillment provider": { journey: "fulfillment" },
  };

  const readJson = (key, fallback) => {
    try { const v = JSON.parse(localStorage.getItem(key) || "null"); return v ?? fallback; } catch { return fallback; }
  };
  const profile = () => { const p = readJson(PROFILE_KEY, {}); return p && typeof p === "object" ? p : {}; };
  const filled = (v) => String(v || "").trim() !== "";

  const get = () => byId[profile().journey] || null;
  const set = (id) => {
    if (!byId[id]) return false;
    try { localStorage.setItem(PROFILE_KEY, JSON.stringify({ ...profile(), journey: id, journeyChosenAt: new Date().toISOString() })); return true; } catch { return false; }
  };

  const context = () => {
    const p = profile();
    const list = (key) => { const v = readJson(key, []); return Array.isArray(v) ? v.length : 0; };
    return {
      saved: list("nd_saved"), compare: list("nd_compare"), requests: list("nd_looking_for"),
      pitch: !!readJson("nd_pitch_deck_draft", null), funderDraft: !!readJson("nd_funder_offer_draft", null),
      max: /^\d+$/.test(String(p.budget?.answers?.capital || "")) ? Number(p.budget.answers.capital) : Number(p.survey?.budgetMax) > 0 ? Number(p.survey.budgetMax) : 0,
      budgetDone: !!p.budget?.doneAt,
      readyCount: Object.values(p.readiness || {}).filter((v) => v === true).length,
      launchOpen: !!p.launch?.startedAt && Object.values(p.launchTicks || {}).filter((v) => v === true).length < 5,
      hasName: filled(p.businessName) || filled(p.displayName), hasOffering: filled(p.offering),
      frSaved: list("nd_franchise_saved"), frCompare: list("nd_franchise_compare"), frAsked: list("nd_franchise_asked"),
      franchiseReady: Object.keys(readJson("nd_franchisor_readiness_v1", {}) || {}).length >= 9,
      // Business sale (sale.js): ticks on the preparation checklist, the teaser draft, and room counts from the last visit.
      salePrep: Object.values(readJson("nd_sale_prep_v1", {}) || {}).filter((v) => v === true).length,
      teaserDraft: !!readJson("nd_sale_teaser_v1", null)?.draft?.title,
      teaserSent: ["in_review", "published"].includes(readJson("nd_sale_teaser_v1", null)?.status),
      saleSaved: list("nd_sale_saved"), dealRequested: list("nd_sale_requested"),
      // Supplier profile (supplier.js): the draft's status, and open requests counted on the last visit to the inbox.
      supDraft: !!readJson("nd_supplier_profile_v1", null)?.draft?.businessName,
      supStatus: readJson("nd_supplier_profile_v1", null)?.status || null,
      supRequestsOpen: Math.max(0, Number(readJson("nd_supplier_inbox_v1", null)?.open) || 0),
      // Service packages (services.js): the professional's draft and counts from the last visit.
      svDraft: !!readJson("nd_service_package_v1", null)?.draft?.title,
      svStatus: readJson("nd_service_package_v1", null)?.status || null,
      ...(() => { const v = readJson("nd_service_consults_v1", {}) || {}; const n = (x) => (Number(x) > 0 ? Number(x) : 0); return { svInboxOpen: n(v.inboxOpen), svPublished: n(v.published) }; })(),
      // Buying requirements (requirements.js): counted on the last visit to each list.
      ...(() => { const b = readJson("nd_requirements_v1", {}) || {}; const n = (v) => (Number(v) > 0 ? Number(v) : 0); return { reqOpen: n(b.open), reqQuotes: n(b.quotes), reqAwarded: n(b.awarded), reqWaiting: n((readJson("nd_requirements_inbox_v1", {}) || {}).waiting) }; })(),
      ...(() => { const r = readJson("nd_sale_rooms_v1", {}) || {}; const n = (v) => (Number(v) > 0 ? Number(v) : 0); return { dealSellerWaiting: n(r.sellerWaiting), dealSellerOpen: n(r.sellerOpen), dealBuyerOpen: n(r.buyerOpen) }; })(),
    };
  };

  /** Pure: the next step for a journey id and a context. */
  const decide = (id, ctx) => {
    const j = byId[id];
    if (!j) return { journey: null, stage: null, stageNumber: 0, title: "Tell us what you want to do", text: "Answer a few quick questions, one at a time, and we will guide you step by step.", action: "Answer a few questions", href: "#/welcome" };
    const [stage, title, text, action, href] = j.step(ctx);
    return { journey: j, stage, stageNumber: STAGES.indexOf(stage) + 1, title, text, action, href };
  };
  const nextStep = () => decide(get()?.id, context());

  const memberType = () => window.NegosyoDepotAuth?.signedIn ? window.NegosyoDepotAuth.member?.memberType || null : null;
  /** What to suggest: FLAME PH member type first, then the profile's own "I am here as". */
  const suggestion = () => {
    const flame = memberType();
    if (flame && SUGGEST[flame]) return { ...SUGGEST[flame], source: "flame" };
    const own = profile().memberType;
    return own && SUGGEST[own] ? { ...SUGGEST[own], source: "profile" } : null;
  };

  window.NDJourney = { STAGES, JOURNEYS, SUGGEST, get, set, decide, nextStep, suggestion, context };

  // ---- Home: one question instead of the hero. ----
  if (typeof home !== "function") return;
  const previousHome = home;
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const SIDES = [["buy", "Buy or start"], ["sell", "Sell or supply"]];

  const chooser = () => {
    const chosen = get();
    const hint = suggestion();
    const suggested = hint?.journey || null;
    const side = chosen?.side || (suggested && byId[suggested].side) || hint?.side || "buy";
    const ctx = context();
    const why = hint ? (hint.source === "flame" ? "your FLAME PH member type" : "your profile") : "";
    const choice = (j) => {
      const isChosen = chosen?.id === j.id;
      const isSuggested = !isChosen && suggested === j.id;
      const tag = isChosen ? `<span class="nd-journey-tag">Your current goal</span>` : isSuggested ? `<span class="nd-journey-tag nd-journey-tag-suggest">Suggested from ${why}</span>` : "";
      return `<li><a class="nd-journey-choice${isChosen ? " is-chosen" : ""}${isSuggested ? " is-suggested" : ""}" href="${decide(j.id, ctx).href}" data-nd-journey="${j.id}"${isChosen ? ' aria-current="true"' : ""}><span class="nd-journey-text"><strong>${esc(j.label)}</strong><small>${esc(j.hint)}</small>${tag}</span><span class="nd-journey-go" aria-hidden="true">›</span></a></li>`;
    };
    return `<section class="nd-journey" data-side="${side}" aria-labelledby="ndJourneyTitle"><div class="nd-journey-inner">`
      + `<p class="nd-journey-kicker">NegosyoDepot · part of FLAME PH</p><h1 id="ndJourneyTitle">What do you want to do?</h1>`
      + `<p class="nd-journey-lead">Pick one. We will guide you step by step, from first look to a finished deal.</p>`
      + `<div class="nd-journey-switch" role="group" aria-label="Choose a side">${SIDES.map(([id, label]) => `<button type="button" data-nd-side="${id}" aria-pressed="${id === side}" aria-controls="ndJourney-${id}">${label}</button>`).join("")}</div>`
      + (chosen ? "" : `<p class="nd-journey-note">Not sure? <a href="#/welcome">Answer a few quick questions</a> and we will suggest where to start.</p>`)
      + `<div class="nd-journey-sides">${SIDES.map(([id, label]) => `<section class="nd-journey-side" id="ndJourney-${id}" data-side-panel="${id}" aria-labelledby="ndJourneyH-${id}"><h2 id="ndJourneyH-${id}">${label}</h2><ul>${JOURNEYS.filter((j) => j.side === id).map(choice).join("")}</ul></section>`).join("")}</div>`
      + `</div></section>`;
  };

  window.home = function journeyHome() {
    // The question replaces the hero; the sections below it stay.
    return previousHome().replace(/<section class="hero">[\s\S]*?<\/section>/, chooser());
  };

  document.addEventListener("click", (event) => {
    const sideBtn = event.target.closest?.("[data-nd-side]");
    if (sideBtn) {
      const box = sideBtn.closest(".nd-journey");
      box.dataset.side = sideBtn.dataset.ndSide;
      box.querySelectorAll("[data-nd-side]").forEach((b) => b.setAttribute("aria-pressed", String(b === sideBtn)));
      return;
    }
    const pick = event.target.closest?.("a[data-nd-journey]");
    if (pick && set(pick.dataset.ndJourney) && typeof toast === "function") toast(`Saved your goal: ${byId[pick.dataset.ndJourney].label}`);
  });
})();
