/*
 * Buyer side of the franchise journey (uses window.NDFranchise from franchise.js).
 *   #/franchise                 Browse published franchises. Filter by budget, area, category and format (a bottom
 *                               sheet on phones). Save, add to compare. From 600px a listing opens beside the list.
 *   #/franchise/listing/<id>    One franchise: disclosure card, "Ask a question", "Request a discovery call".
 *   #/franchise/compare         Side by side: up to 3 on phones and foldables (2 on screen, swipe for the 3rd),
 *                               up to 4 from 1024px.
 *   #/franchise/inquiries       The buyer's questions and call requests, with the franchisor's replies.
 * Listings come from /api/franchise/browse. Until there are real ones, "Show examples" shows four made-up listings,
 * each marked "Example, not a real offer"; they cannot receive questions.
 */
(() => {
  const F = window.NDFranchise;
  if (!F || typeof infoPage !== "function") return;
  const { esc, peso, range, label, read, write, api, disclosureCard, signInPrompt, pageHead, CATEGORIES, FORMATS, TIMELINES } = F;
  const SAVED_KEY = "nd_franchise_saved";
  const COMPARE_KEY = "nd_franchise_compare";
  const ASKED_KEY = "nd_franchise_asked";
  const signedIn = () => window.NegosyoDepotAuth?.signedIn === true;
  const say = (text) => { if (typeof toast === "function") toast(text); };
  const list = (key) => { const v = read(key, []); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; };
  const compareLimit = () => (window.matchMedia("(min-width:1024px)").matches ? 4 : 3);

  // ---- Examples: made up, clearly marked, never sent to anyone ----
  const tier = (format, name, min, max, extra = {}) => ({ format, name, investment_min_centavos: min * 100, investment_max_centavos: max * 100, franchise_fee_centavos: null, territory_level: null, territory_name: null, ...extra });
  const EXAMPLES = [
    { id: "example-tea", title: "Example milk tea franchise", org: "Example Tea Co.", category: "coffee-and-tea", area: "Western Visayas", summary: "Made-up listing to show how a franchise looks here. Milk tea and snacks near schools.",
      f: { brand_name: "Example Tea", payback_months_min: 18, payback_months_max: 30, payback_note: "Example: at about 80 cups a day, after rent and staff", total_investment_min_centavos: 18000000, total_investment_max_centavos: 140000000, working_capital_min_centavos: 3000000, working_capital_max_centavos: 15000000, franchise_fee_centavos: 5000000, royalty_percent: 5, marketing_fee_note: "₱2,000 a month", contract_term_years: 5, renewal_note: "Renew for 5 years, ₱25,000 renewal fee", territory_note: "No other outlet within 1 km", required_suppliers: "Tea base, pearls and cups from the franchisor", training_note: "5 days of store training and an opening visit", support_included: ["Opening day support", "Marketing materials"], outlets_operating: 12, outlets_closed: 2, year_started: 2021,
        package_tiers: [tier("cart", "Cart", 180000, 220000), tier("kiosk", "Kiosk", 380000, 450000), tier("master", "Master franchise, Iloilo", 1200000, 1400000, { territory_level: "province", territory_name: "Iloilo" })] } },
    { id: "example-wash", title: "Example laundry franchise", org: "Example Wash Hub", category: "laundry", area: "Metro Manila", summary: "Made-up listing. Self-service and drop-off laundry.",
      f: { brand_name: "Example Wash", payback_months_min: 24, payback_months_max: 36, total_investment_min_centavos: 65000000, total_investment_max_centavos: 120000000, working_capital_min_centavos: 8000000, working_capital_max_centavos: 15000000, franchise_fee_centavos: 15000000, royalty_percent: 3, marketing_fee_percent: 1, contract_term_years: 5, renewal_note: "Renewable once the store passes an audit", territory_note: "Barangay exclusivity", required_suppliers: "Detergent from the franchisor", training_note: "3 days of training at the head office", support_included: ["Site selection help", "Store design and set-up"], outlets_operating: 30, outlets_closed: 4, year_started: 2018,
        package_tiers: [tier("inline", "Inline store", 650000, 1200000)] } },
    { id: "example-fries", title: "Example fries cart franchise", org: "Example Snacks", category: "food-and-beverage", area: "Nationwide", nationwide: true, summary: "Made-up listing. Fries and drinks from a food cart.",
      f: { brand_name: "Example Fries", payback_months_min: 6, payback_months_max: 12, total_investment_min_centavos: 4500000, total_investment_max_centavos: 9000000, working_capital_min_centavos: 1000000, working_capital_max_centavos: 2000000, franchise_fee_centavos: 0, royalty_note: "None", marketing_fee_note: "None", contract_term_years: 3, renewal_note: "Free renewal", territory_note: "No exclusive territory", required_suppliers: "Fries and seasoning from the franchisor", training_note: "1 day of training", support_included: ["Marketing materials"], outlets_operating: 80, outlets_closed: 25, year_started: 2019,
        package_tiers: [tier("cart", "Food cart", 45000, 90000)] } },
    { id: "example-print", title: "Example print shop franchise", org: "Example Print Center", category: "services", area: "Davao Region", summary: "Made-up listing. Printing, photocopying and ID photos.",
      f: { brand_name: "Example Print", total_investment_min_centavos: 25000000, total_investment_max_centavos: 50000000, working_capital_min_centavos: 5000000, working_capital_max_centavos: 8000000, franchise_fee_centavos: 8000000, royalty_percent: 4, marketing_fee_percent: 2, contract_term_years: 5, renewal_note: "Renew for 3 years", territory_note: "One outlet per mall", required_suppliers: "Paper and ink from approved suppliers", training_note: "4 days of training and a launch visit", support_included: ["Site selection help", "POS or ordering system"], outlets_operating: 9, outlets_closed: 1, year_started: 2022,
        package_tiers: [tier("kiosk", "Mall kiosk", 250000, 350000), tier("master", "Master franchise, Davao Region", 3000000, 3500000, { territory_level: "region", territory_name: "Davao Region" })] } },
  ].map((x) => ({ ...x, example: true }));

  // ---- Data ----
  const fromRow = (r) => ({
    id: r.id, title: r.title, org: r.organization_name, category: r.category, area: r.area_name, nationwide: r.area_level === "national", summary: r.summary,
    f: (Array.isArray(r.listing_franchise) ? r.listing_franchise[0] : r.listing_franchise) || {}, example: false,
  });
  let data = { loaded: false, configured: true, rows: [] };
  const load = async () => {
    if (data.loaded) return data;
    const { body } = await api("/api/franchise/browse");
    data = { loaded: true, configured: body?.configured !== false, rows: Array.isArray(body?.listings) ? body.listings.map(fromRow) : [] };
    return data;
  };
  const withExamples = () => new URLSearchParams(location.hash.split("?")[1] || "").get("examples") === "1";
  const pool = () => [...data.rows, ...(withExamples() ? EXAMPLES : [])];
  const byId = (id) => pool().find((x) => x.id === id) || EXAMPLES.find((x) => x.id === id) || null;

  /** Lowest amount a buyer can start with: the cheapest package, or the total investment. */
  const startFrom = (x) => {
    const mins = [(x.f.package_tiers || []).map((t) => t.investment_min_centavos), x.f.total_investment_min_centavos].flat().filter((n) => n != null).map(Number);
    return mins.length ? Math.min(...mins) : null;
  };
  const formatsOf = (x) => [...new Set((x.f.package_tiers || []).map((t) => t.format))];
  /** Pure filter: budget (pesos), area text, category, formats. */
  const matches = (x, flt) => {
    if (flt.budget) { const s = startFrom(x); if (s == null || s > Number(flt.budget) * 100) return false; }
    if (flt.category && x.category !== flt.category) return false;
    if (flt.formats?.length && !formatsOf(x).some((f) => flt.formats.includes(f))) return false;
    if (flt.area) {
      const q = flt.area.trim().toLowerCase();
      const hay = [x.area, x.f.territory_note, ...(x.f.package_tiers || []).map((t) => t.territory_name)].filter(Boolean).join(" ").toLowerCase();
      if (q && !x.nationwide && !hay.includes(q)) return false;
    }
    return true;
  };
  const BUDGETS = [["", "Any budget"], ["50000", "Up to ₱50,000"], ["100000", "Up to ₱100,000"], ["250000", "Up to ₱250,000"], ["500000", "Up to ₱500,000"], ["1000000", "Up to ₱1 million"], ["3000000", "Up to ₱3 million"]];
  const filtersFrom = (q) => {
    const p = new URLSearchParams(q);
    const budget = p.get("max") || "";
    return { budget: /^\d+$/.test(budget) ? budget : "", area: p.get("area") || "", category: p.get("cat") || "", formats: (p.get("format") || "").split(",").filter((f) => FORMATS.some(([v]) => v === f)) };
  };
  const toQuery = (flt) => {
    const p = new URLSearchParams();
    if (flt.budget) p.set("max", flt.budget);
    if (flt.area) p.set("area", flt.area);
    if (flt.category) p.set("cat", flt.category);
    if (flt.formats.length) p.set("format", flt.formats.join(","));
    if (withExamples()) p.set("examples", "1");
    const s = p.toString();
    return s ? `?${s}` : "";
  };
  const activeCount = (flt) => [flt.budget, flt.area, flt.category, flt.formats.length ? "x" : ""].filter(Boolean).length;

  // ---- Pieces ----
  const exampleFlag = (x) => (x.example ? `<p class="nd-example-flag">Example, not a real offer</p>` : "");
  const saveBtn = (x) => { const on = list(SAVED_KEY).includes(x.id); return `<button type="button" class="nd-fb-toggle" data-nd-fb-save="${esc(x.id)}" aria-pressed="${on}" aria-label="Save ${esc(x.title)}"><span aria-hidden="true">${on ? "♥" : "♡"}</span> ${on ? "Saved" : "Save"}</button>`; };
  const compareBtn = (x) => { const on = list(COMPARE_KEY).includes(x.id); return `<button type="button" class="nd-fb-toggle" data-nd-fb-compare="${esc(x.id)}" aria-pressed="${on}" aria-label="Compare ${esc(x.title)}"><span aria-hidden="true">${on ? "✓" : "+"}</span> Compare</button>`; };
  const card = (x) => `<li><article class="nd-fb-card" data-id="${esc(x.id)}" aria-labelledby="fb-${esc(x.id)}">${exampleFlag(x)}`
    + `<h2 class="nd-fb-card-title" id="fb-${esc(x.id)}"><a href="#/franchise/listing/${encodeURIComponent(x.id)}" data-nd-fb-open="${esc(x.id)}">${esc(x.title)}</a></h2>`
    + `<p class="nd-fb-meta">${esc(label(CATEGORIES, x.category))} · ${esc(x.nationwide ? "Nationwide" : x.area || "Area not given")}</p>`
    + `<dl class="nd-fb-quick"><div><dt>Start from</dt><dd>${peso(startFrom(x)) || "Not given"}</dd></div><div><dt>Total investment</dt><dd>${range(x.f.total_investment_min_centavos, x.f.total_investment_max_centavos) || "Not given"}</dd></div><div><dt>Outlets</dt><dd>${x.f.outlets_operating ?? "?"} open, ${x.f.outlets_closed ?? "?"} closed</dd></div></dl>`
    + `<p class="nd-fb-formats">${formatsOf(x).map((f) => `<span>${esc(label(FORMATS, f))}</span>`).join("")}</p>`
    + `<div class="nd-fb-card-actions">${saveBtn(x)}${compareBtn(x)}</div></article></li>`;

  const filterForm = (flt, idp) => `<form class="nd-fb-filters" data-nd-fb-filters>`
    + `<div class="nd-fr-field"><label for="${idp}-max">Budget</label><select id="${idp}-max" name="max">${BUDGETS.map(([v, l]) => `<option value="${v}"${flt.budget === v ? " selected" : ""}>${l}</option>`).join("")}</select></div>`
    + `<div class="nd-fr-field"><label for="${idp}-area">Area</label><input id="${idp}-area" name="area" value="${esc(flt.area)}" placeholder="City, province or region" autocomplete="off"></div>`
    + `<div class="nd-fr-field"><label for="${idp}-cat">Category</label><select id="${idp}-cat" name="cat"><option value="">All categories</option>${CATEGORIES.map(([v, l]) => `<option value="${v}"${flt.category === v ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></div>`
    + `<fieldset class="nd-fb-formats-pick"><legend>Format</legend>${FORMATS.map(([v, l]) => `<label class="nd-fr-check"><input type="checkbox" name="format" value="${v}"${flt.formats.includes(v) ? " checked" : ""}><span>${esc(l)}</span></label>`).join("")}</fieldset>`
    + `<div class="nd-fb-filter-actions"><button type="submit" class="nd-fr-btn">Show results</button><button type="button" class="nd-fr-link" data-nd-fb-clear>Clear filters</button></div></form>`;

  const compareBar = () => {
    const n = list(COMPARE_KEY).length;
    return `<div class="nd-fr-actions nd-fb-bar" data-nd-fb-bar><button type="button" class="nd-fr-btn nd-fr-btn-soft nd-fb-filter-btn" data-nd-fb-open-filters aria-haspopup="dialog">Filters<span data-nd-fb-fcount></span></button>`
      + (n >= 2 ? `<a class="nd-fr-btn" href="#/franchise/compare">Compare ${n}</a>` : `<span class="nd-fb-bar-note">${n === 1 ? "Add one more to compare" : "Tap Compare on two or more"}</span>`) + `</div>`;
  };

  // ---- #/franchise ----
  let flt = null;
  const browsePage = (query) => {
    flt = filtersFrom(query);
    return pageHead("Franchises", "Buy a franchise · Discover", "Find a franchise that fits your budget", "Every listing shows the same disclosure card: total cost, fees, term, territory, support and package tiers.")
      + `<section class="section nd-fr-wrap"><div class="container">`
      + `<div class="nd-fb-layout"><aside class="nd-fb-side" aria-label="Filters">${filterForm(flt, "fbw")}</aside>`
      + `<div class="nd-fb-main"><div data-nd-fb-results aria-live="polite"><p class="nd-fr-hint">Loading franchises…</p></div>${compareBar()}</div>`
      + `<aside class="nd-fb-detail" aria-label="Franchise details" aria-live="polite"><p class="nd-fr-empty">Choose a franchise to see its disclosure card here.</p></aside></div>`
      + `<p class="nd-fr-link-row"><a class="nd-fr-link" href="#/franchise/inquiries">Your questions and call requests</a></p>`
      + `<p class="nd-fr-advice">NegosyoDepot does not check franchise figures or give legal or financial advice. Payments happen directly between you and the franchisor. Get independent advice before you pay anything.</p>`
      + `</div></section>`
      + `<dialog class="nd-sheet nd-fb-sheet" data-nd-fb-sheet aria-labelledby="fbSheetTitle"><div class="nd-sheet-handle" aria-hidden="true"></div><div class="nd-sheet-head"><h2 id="fbSheetTitle">Filters</h2><button class="nd-icon-btn" type="button" data-nd-fb-close aria-label="Close filters"><span aria-hidden="true">✕</span></button></div>${filterForm(flt, "fbs")}</dialog>`;
  };
  const renderResults = () => {
    const box = document.querySelector("[data-nd-fb-results]");
    if (!box) return;
    const rows = pool().filter((x) => matches(x, flt));
    const fc = document.querySelector("[data-nd-fb-fcount]");
    if (fc) fc.textContent = activeCount(flt) ? ` (${activeCount(flt)})` : "";
    if (!pool().length) {
      box.innerHTML = `<div class="nd-fr-note"><p><strong>No franchise listings yet.</strong> ${data.configured ? "Franchisors are preparing their listings. Each one is reviewed before it shows here." : "Franchise listings open when NegosyoDepot's database is switched on."}</p><p>You can look at examples to see how listings and the compare screen work. They are made up and marked as examples.</p><a class="nd-fr-btn nd-fr-btn-soft" href="#/franchise${toQuery(flt).replace(/^\?/, "?examples=1&").replace(/&$/, "") || "?examples=1"}">Show examples</a><a class="nd-fr-link" href="#/franchisor">Are you a franchisor? List your franchise</a></div>`;
      return;
    }
    box.innerHTML = `<p class="nd-fb-count">${rows.length} ${rows.length === 1 ? "franchise" : "franchises"}${activeCount(flt) ? " match your filters" : ""}${withExamples() ? ` · <a class="nd-fr-link" href="#/franchise${toQuery({ ...flt }).replace(/[?&]examples=1/, "")}">Hide examples</a>` : ""}</p>`
      + (rows.length ? `<ul class="nd-fb-list">${rows.map(card).join("")}</ul>` : `<div class="nd-fr-empty"><p>No franchise matches these filters.</p><button type="button" class="nd-fr-link" data-nd-fb-clear>Clear filters</button></div>`);
  };

  // ---- Detail (pane and page) ----
  const detailBody = (x, h = 2) => `${exampleFlag(x)}<h${h} class="nd-fb-detail-title" tabindex="-1">${esc(x.title)}</h${h}>`
    + `<p class="nd-fb-meta">${x.org ? `By ${esc(x.org)} · ` : ""}FLAME PH member · ${esc(label(CATEGORIES, x.category))} · ${esc(x.nationwide ? "Nationwide" : x.area || "")}</p>`
    + (x.summary ? `<p>${esc(x.summary)}</p>` : "")
    + `<div class="nd-fb-card-actions">${saveBtn(x)}${compareBtn(x)}</div>`
    + disclosureCard(x.f, { heading: "Disclosure card", headingLevel: h + 1 });
  const askButtons = (x, sticky) => `<div class="${sticky ? "nd-fr-actions" : "nd-fb-ask-row"}"><button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-fb-ask="${esc(x.id)}" data-kind="discovery_call" aria-haspopup="dialog">Request a discovery call</button><button type="button" class="nd-fr-btn" data-nd-fb-ask="${esc(x.id)}" data-kind="question" aria-haspopup="dialog">Ask a question</button></div>`;
  const detailPage = (id) => {
    const shell = (inner) => `<section class="section nd-fr-wrap nd-fb-page"><div class="container nd-fr-narrow">${inner}</div></section>`;
    const crumb = `<a href="#/franchise">Franchises</a>`;
    setTimeout(async () => {
      await load();
      const x = byId(id);
      const box = document.querySelector("[data-nd-fb-page]");
      if (!box) return;
      if (!x) { box.innerHTML = `<div class="nd-fr-note"><p>This franchise is not listed right now.</p><a class="nd-fr-link" href="#/franchise">See all franchises</a></div>`; return; }
      box.innerHTML = detailBody(x, 2).replace(/<h2 class="nd-fb-detail-title" tabindex="-1">[\s\S]*?<\/h2>/, "") + askButtons(x, true) + leadDialog();
      document.querySelector("#main h1").textContent = x.title;
    }, 0);
    return pageHead(crumb, "Buy a franchise · Qualify", "Franchise details", "") + shell(`<div data-nd-fb-page><p class="nd-fr-hint">Loading…</p></div>`);
  };

  // ---- Ask a question / Request a discovery call ----
  const leadDialog = () => `<dialog class="nd-sheet nd-fb-sheet" data-nd-fb-ask-dialog aria-labelledby="fbAskTitle"><div class="nd-sheet-handle" aria-hidden="true"></div><div class="nd-sheet-head"><h2 id="fbAskTitle">Ask a question</h2><button class="nd-icon-btn" type="button" data-nd-fb-close aria-label="Close"><span aria-hidden="true">✕</span></button></div><div data-nd-fb-ask-body></div></dialog>`;
  const askForm = (x, kind) => {
    if (x.example) return `<div class="nd-fr-note"><p><strong>This is an example, not a real offer.</strong> Questions and call requests work on real listings.</p></div>`;
    if (!signedIn()) return signInPrompt(kind === "question" ? "ask the franchisor" : "request a call");
    const p = read("nd_member_profile_v1", {}) || {};
    const budget = Number(p.survey?.budgetMax) > 0 ? String(p.survey.budgetMax) : "";
    const tiers = formatsOf(x);
    return `<form class="nd-fr-form" data-nd-fb-ask-form data-id="${esc(x.id)}" data-kind="${kind}">`
      + `<p class="nd-fr-hint">About <strong>${esc(x.title)}</strong>. The franchisor sees your message, budget, area and timeline, and replies in "Your questions and call requests".</p>`
      + `<div class="nd-fr-field"><label for="fbMsg">${kind === "question" ? "Your question" : "What would you like to talk about?"}</label><textarea id="fbMsg" name="message" rows="4" maxlength="1000" required placeholder="${kind === "question" ? "For example: Is a cart allowed near a school?" : "For example: Saturday morning works for me."}"></textarea></div>`
      + `<div class="nd-fr-pair-row"><div class="nd-fr-field"><label for="fbBudget">Your budget, up to</label><div class="nd-fr-prefix"><span aria-hidden="true">₱</span><input id="fbBudget" name="budget" inputmode="numeric" value="${esc(budget)}" autocomplete="off"></div></div>`
      + `<div class="nd-fr-field"><label for="fbArea">Where you want to open</label><input id="fbArea" name="area" value="${esc(flt?.area || "")}" autocomplete="off"></div></div>`
      + `<div class="nd-fr-pair-row"><div class="nd-fr-field"><label for="fbWhen">When you want to start</label><select id="fbWhen" name="timeline"><option value="">Choose one</option>${TIMELINES.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select></div>`
      + `<div class="nd-fr-field"><label for="fbTier">Package</label><select id="fbTier" name="tier"><option value="">Not sure yet</option>${tiers.map((v) => `<option value="${v}">${esc(label(FORMATS, v))}</option>`).join("")}</select></div></div>`
      + `<div class="nd-fr-field"><label for="fbContact">How to reach you (optional)</label><p class="nd-fr-hint" id="fbContactHint">For example your Messenger name. Never share passwords or bank details.</p><input id="fbContact" name="contact" maxlength="200" aria-describedby="fbContactHint" autocomplete="off"></div>`
      + `<p class="nd-fr-saved" data-nd-fb-ask-msg role="status" aria-live="polite"></p>`
      + `<button type="submit" class="nd-fr-btn">${kind === "question" ? "Send question" : "Request the call"}</button></form>`;
  };
  const openAsk = (x, kind, opener) => {
    let dlg = document.querySelector("[data-nd-fb-ask-dialog]");
    if (!dlg) { document.querySelector("#main").insertAdjacentHTML("beforeend", leadDialog()); dlg = document.querySelector("[data-nd-fb-ask-dialog]"); }
    dlg.querySelector("#fbAskTitle").textContent = kind === "question" ? "Ask a question" : "Request a discovery call";
    dlg.querySelector("[data-nd-fb-ask-body]").innerHTML = askForm(x, kind);
    dlg._opener = opener;
    dlg.showModal();
    (dlg.querySelector("textarea, a, button.nd-fr-btn") || dlg.querySelector("[data-nd-fb-close]")).focus();
  };

  // ---- #/franchise/compare ----
  const comparePage = () => {
    setTimeout(async () => {
      await load();
      const box = document.querySelector("[data-nd-fb-compare]");
      if (!box) return;
      const ids = list(COMPARE_KEY);
      const limit = compareLimit();
      const rows = ids.map(byId).filter(Boolean).slice(0, limit);
      const hidden = ids.length - rows.length;
      if (rows.length < 2) { box.innerHTML = `<div class="nd-fr-note"><p>Pick at least two franchises to compare. Tap <strong>Compare</strong> on each one.</p><a class="nd-fr-btn" href="#/franchise">Find franchises</a></div>`; return; }
      const val = (x, f) => f(x) || `<span class="nd-fr-missing">Not given</span>`;
      const fee = (p, note) => [p != null ? `${Number(p)}% of sales` : "", note ? esc(note) : ""].filter(Boolean).join(". ");
      const ROWS = [
        ["Start from", (x) => peso(startFrom(x))],
        ["Total investment, including working capital", (x) => range(x.f.total_investment_min_centavos, x.f.total_investment_max_centavos)],
        ["Working capital", (x) => range(x.f.working_capital_min_centavos, x.f.working_capital_max_centavos)],
        ["Franchise fee", (x) => (x.f.franchise_fee_centavos != null ? (Number(x.f.franchise_fee_centavos) === 0 ? "None" : peso(x.f.franchise_fee_centavos)) : "")],
        ["Royalty fee", (x) => fee(x.f.royalty_percent, x.f.royalty_note)],
        ["Marketing fee", (x) => fee(x.f.marketing_fee_percent, x.f.marketing_fee_note)],
        ["Term", (x) => (x.f.contract_term_years ? `${esc(x.f.contract_term_years)} years` : "")],
        ["Renewal", (x) => esc(x.f.renewal_note || "")],
        ["Territory", (x) => esc(x.f.territory_note || "")],
        ["Required suppliers", (x) => esc(x.f.required_suppliers || "")],
        ["Training and support", (x) => esc(x.f.training_note || "")],
        ["Outlets", (x) => (x.f.outlets_operating == null ? "" : `${esc(x.f.outlets_operating)} open, ${esc(x.f.outlets_closed ?? "?")} closed`)],
        ["Package tiers", (x) => (x.f.package_tiers || []).map((t) => `${esc(label(FORMATS, t.format))}: ${range(t.investment_min_centavos, t.investment_max_centavos)}${t.territory_name ? ` (${esc(t.territory_name)})` : ""}`).join("<br>")],
      ];
      box.innerHTML = (hidden > 0 ? `<p class="nd-fr-hint">${hidden} more ${hidden === 1 ? "is" : "are"} in your compare list. This screen fits ${limit}; open compare on a larger screen to see ${hidden === 1 ? "it" : "them"}, or remove one.</p>` : "")
        + `<p class="nd-fr-hint nd-fb-swipe">${rows.length > 2 ? "Swipe sideways to see all of them." : ""}</p>`
        + `<div class="nd-fb-compare" style="--cols:${rows.length}" role="region" aria-label="Franchises side by side" tabindex="0">${rows.map((x) => `<section class="nd-fb-col" aria-labelledby="fbc-${esc(x.id)}">${exampleFlag(x)}<h2 id="fbc-${esc(x.id)}"><a href="#/franchise/listing/${encodeURIComponent(x.id)}">${esc(x.title)}</a></h2>`
          + `<dl>${ROWS.map(([t, f]) => `<div><dt>${t}</dt><dd>${val(x, f)}</dd></div>`).join("")}</dl>`
          + `<div class="nd-fb-col-actions"><button type="button" class="nd-fr-btn" data-nd-fb-ask="${esc(x.id)}" data-kind="question" aria-haspopup="dialog">Ask a question</button><button type="button" class="nd-fr-link" data-nd-fb-uncompare="${esc(x.id)}">Remove</button></div></section>`).join("")}</div>`
        + `<p class="nd-fr-advice">The franchisors gave these figures. NegosyoDepot has not checked them. Get independent legal and financial advice before you pay anything.</p>`;
    }, 0);
    return pageHead(`<a href="#/franchise">Franchises</a> / Compare`, "Buy a franchise · Qualify", "Compare franchises", "The same facts side by side. Look at the total investment and the fees, not just the package price.")
      + `<section class="section nd-fr-wrap"><div class="container"><div data-nd-fb-compare><p class="nd-fr-hint">Loading…</p></div></div></section>`;
  };

  // ---- #/franchise/inquiries ----
  const inquiriesPage = () => {
    setTimeout(async () => {
      const box = document.querySelector("[data-nd-fb-inquiries]");
      if (!box || !signedIn()) return;
      const { body } = await api("/api/franchise/leads?view=sent");
      if (!document.contains(box)) return;
      if (body?.configured === false) { box.innerHTML = `<div class="nd-fr-note"><p>Questions to franchisors open when NegosyoDepot's database is switched on.</p></div>`; return; }
      const rows = Array.isArray(body?.leads) ? body.leads : null;
      if (!rows) { box.innerHTML = `<div class="nd-fr-note nd-fr-note-warn" role="alert"><p>${esc(body?.error || "Could not load your questions. Please try again.")}</p></div>`; return; }
      box.innerHTML = rows.length ? `<ul class="nd-fb-inq">${rows.map((l) => `<li><article class="nd-fr-lead-detail"><h2>${l.kind === "discovery_call" ? "Discovery call request" : "Question"}: ${esc(l.title)}</h2><p class="nd-fr-hint">Sent ${esc(new Date(l.created_at).toLocaleDateString("en-PH", { year: "numeric", month: "short", day: "numeric" }))} · Stage: ${esc(label(F.STAGES, l.stage))}</p><blockquote class="nd-fr-quote">${esc(l.message)}</blockquote>${l.reply ? `<div class="nd-fr-note nd-fr-note-ok"><p><strong>Reply from the franchisor:</strong></p><p>${esc(l.reply)}</p>${(window.NDScam ? window.NDScam.note(l.reply) : "")}</div>` : `<p class="nd-fr-hint">No reply yet.</p>`}<a class="nd-fr-link" href="#/franchise/listing/${encodeURIComponent(l.listing_id)}">See the listing</a>${l.stage === "signed" ? `<div class="nd-fr-note nd-fr-note-ok"><p><strong>Signed. Congratulations!</strong> Plan your first month: permits, supplier, POS and your online store.</p><a class="nd-fr-btn" href="#/launch?start=1&from=franchise&title=${encodeURIComponent(l.title || "")}">Start my launch checklist</a></div>` : ""}</article></li>`).join("")}</ul>` : `<div class="nd-fr-note"><p>You have not asked any franchisor yet.</p><a class="nd-fr-btn" href="#/franchise">Find franchises</a></div>`;
    }, 0);
    return pageHead(`<a href="#/franchise">Franchises</a> / Your questions`, "Buy a franchise · Connect", "Your questions and call requests", "Replies from franchisors show here.")
      + `<section class="section nd-fr-wrap"><div class="container nd-fr-narrow"><div data-nd-fb-inquiries>${signedIn() ? `<p class="nd-fr-hint">Loading…</p>` : signInPrompt("see your questions")}</div></div></section>`;
  };

  // ---- Routing ----
  const previousInfoPage = infoPage;
  window.infoPage = function franchiseBuyerOrInfoPage(path) {
    const query = location.hash.split("?").slice(1).join("?");
    if (path === "/franchise") { setTimeout(async () => { await load(); renderResults(); }, 0); return browsePage(query); }
    if (path === "/franchise/compare") return comparePage();
    if (path === "/franchise/inquiries") return inquiriesPage();
    if (path.startsWith("/franchise/listing/")) return detailPage(decodeURIComponent(path.split("/")[3] || ""));
    return previousInfoPage(path);
  };

  // ---- Events ----
  const toggle = (key, id, max) => {
    const cur = list(key);
    if (cur.includes(id)) { write(key, cur.filter((x) => x !== id)); return false; }
    if (max && cur.length >= max) return null;
    write(key, [...cur, id]);
    return true;
  };
  const refreshToggles = (id) => {
    const x = byId(id);
    if (!x) return;
    document.querySelectorAll(`[data-nd-fb-save="${CSS.escape(id)}"]`).forEach((b) => { b.outerHTML = saveBtn(x); });
    document.querySelectorAll(`[data-nd-fb-compare="${CSS.escape(id)}"]`).forEach((b) => { b.outerHTML = compareBtn(x); });
    const bar = document.querySelector("[data-nd-fb-bar]");
    if (bar) { bar.outerHTML = compareBar(); const fc = document.querySelector("[data-nd-fb-fcount]"); if (fc && flt) fc.textContent = activeCount(flt) ? ` (${activeCount(flt)})` : ""; }
  };
  const showDetail = (x) => {
    const pane = document.querySelector(".nd-fb-detail");
    if (!pane) return false;
    pane.innerHTML = detailBody(x, 2) + askButtons(x, false);
    document.querySelectorAll(".nd-fb-card").forEach((c) => c.toggleAttribute("aria-current", c.dataset.id === x.id));
    pane.querySelector(".nd-fb-detail-title").focus({ preventScroll: true });
    return true;
  };
  const applyFilters = (form) => {
    const d = new FormData(form);
    const next = { budget: String(d.get("max") || ""), area: String(d.get("area") || "").trim().slice(0, 80), category: String(d.get("cat") || ""), formats: d.getAll("format").map(String) };
    form.closest("dialog")?.close();
    location.hash = `/franchise${toQuery(next)}`;
  };

  document.addEventListener("submit", async (e) => {
    const ff = e.target.closest?.("[data-nd-fb-filters]");
    if (ff) { e.preventDefault(); applyFilters(ff); return; }
    const af = e.target.closest?.("[data-nd-fb-ask-form]");
    if (!af) return;
    e.preventDefault();
    const d = new FormData(af);
    const msg = af.querySelector("[data-nd-fb-ask-msg]");
    const message = String(d.get("message") || "").trim();
    if (message.length < 10) { msg.textContent = "Write at least 10 letters so the franchisor knows what you need."; af.querySelector("#fbMsg").focus(); return; }
    msg.textContent = "Sending…";
    const payload = { listingId: af.dataset.id, kind: af.dataset.kind, message, budget: d.get("budget"), area: d.get("area"), timeline: d.get("timeline") || undefined, tier: d.get("tier") || undefined, contact: d.get("contact") };
    const { status, body } = await api("/api/franchise/leads", { method: "POST", body: JSON.stringify(payload) });
    if (status === 201) {
      write(ASKED_KEY, [...new Set([...list(ASKED_KEY), af.dataset.id])]);
      af.outerHTML = `<div class="nd-fr-note nd-fr-note-ok" role="status"><p><strong>Sent.</strong> The franchisor will reply in <a href="#/franchise/inquiries">Your questions and call requests</a>. Do not send money before you have the agreement in writing.</p></div>`;
      say("Sent to the franchisor");
    } else msg.textContent = body?.configured === false ? "Questions open when NegosyoDepot's database is switched on." : body?.error || (body?.errors || []).join(" ") || "Could not send. Please try again.";
  });

  document.addEventListener("click", (e) => {
    const t = e.target;
    const sv = t.closest?.("[data-nd-fb-save]");
    if (sv) { const on = toggle(SAVED_KEY, sv.dataset.ndFbSave); refreshToggles(sv.dataset.ndFbSave); say(on ? "Saved" : "Removed from saved"); document.querySelector(`[data-nd-fb-save="${CSS.escape(sv.dataset.ndFbSave)}"]`)?.focus(); return; }
    const cp = t.closest?.("[data-nd-fb-compare]");
    if (cp) {
      const id = cp.dataset.ndFbCompare;
      const on = toggle(COMPARE_KEY, id, compareLimit());
      if (on === null) { say(`You can compare up to ${compareLimit()} on this screen. Remove one first.`); return; }
      refreshToggles(id);
      say(on ? `Added to compare (${list(COMPARE_KEY).length})` : "Removed from compare");
      document.querySelector(`[data-nd-fb-compare="${CSS.escape(id)}"]`)?.focus();
      return;
    }
    const un = t.closest?.("[data-nd-fb-uncompare]");
    if (un) { toggle(COMPARE_KEY, un.dataset.ndFbUncompare); if (typeof page === "function") page(); return; }
    const open = t.closest?.("[data-nd-fb-open]");
    if (open && window.matchMedia("(min-width:600px)").matches) { const x = byId(open.dataset.ndFbOpen); if (x && showDetail(x)) e.preventDefault(); return; }
    const ask = t.closest?.("[data-nd-fb-ask]");
    if (ask) { const x = byId(ask.dataset.ndFbAsk); if (x) openAsk(x, ask.dataset.kind, ask); return; }
    if (t.closest?.("[data-nd-fb-open-filters]")) { const d = document.querySelector("[data-nd-fb-sheet]"); d._opener = t.closest("button"); d.showModal(); d.querySelector("select")?.focus(); return; }
    if (t.closest?.("[data-nd-fb-clear]")) { t.closest("dialog")?.close(); location.hash = `/franchise${withExamples() ? "?examples=1" : ""}`; return; }
    const dlg = t.closest?.("dialog.nd-fb-sheet");
    if (dlg && (t === dlg || t.closest("[data-nd-fb-close]"))) dlg.close();
  });
  document.addEventListener("close", (e) => {
    if (e.target.matches?.("dialog.nd-fb-sheet") && e.target._opener && document.contains(e.target._opener)) e.target._opener.focus();
  }, true);

  window.NDFranchiseBuyer = { matches, startFrom, filtersFrom, toQuery, EXAMPLES, compareLimit };
})();
