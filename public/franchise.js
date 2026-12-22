/*
 * Franchisor side of the franchise journey.
 *   #/franchisor          Readiness self-check (saved on this device), then "Start my listing".
 *   #/franchisor/listing  Step-by-step listing form. Step 1 can fill in the business from FLAME PH
 *                         (/api/franchise/my-businesses). The last step shows the standard disclosure card; a listing
 *                         goes to review only when every part of the card is filled in (the database checks it too).
 *   #/franchisor/leads    Lead pipeline: inquiry, call, site check, offer, signed, lost, with each lead's budget,
 *                         area and timeline (/api/franchise/leads).
 * The draft is always kept on this device as well, so nothing typed is lost when the database is off or the phone
 * goes offline. window.NDFranchise holds the shared parts (disclosure card, labels, money) for the buyer pages.
 * No payments, no legal advice: every money screen says to get independent advice.
 */
(() => {
  if (typeof infoPage !== "function") return;
  const DRAFT_KEY = "nd_franchise_draft_v1";
  const READY_KEY = "nd_franchisor_readiness_v1";
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const read = (key, fallback) => { try { const v = JSON.parse(localStorage.getItem(key) || "null"); return v ?? fallback; } catch { return fallback; } };
  const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };
  const signedIn = () => window.NegosyoDepotAuth?.signedIn === true;
  const say = (text) => { if (typeof toast === "function") toast(text); };

  // ---- Shared labels and money ----
  const CATEGORIES = [
    ["food-and-beverage", "Food and drinks"], ["coffee-and-tea", "Coffee and tea"], ["retail", "Retail"], ["services", "Services"],
    ["health-and-beauty", "Health and beauty"], ["education", "Education and tutoring"], ["laundry", "Laundry"],
    ["water-refilling", "Water refilling"], ["automotive", "Automotive"], ["agriculture", "Agriculture"], ["logistics", "Logistics and delivery"], ["other", "Other"],
  ];
  const FORMATS = [["cart", "Food cart"], ["kiosk", "Kiosk"], ["inline", "Inline store"], ["master", "Master franchise"]];
  const STAGES = [["inquiry", "Inquiry"], ["call", "Call"], ["site_check", "Site check"], ["offer", "Offer"], ["signed", "Signed"], ["lost", "Lost"]];
  const TIMELINES = [["now", "Ready now"], ["3_months", "Within 3 months"], ["6_months", "Within 6 months"], ["12_months", "Within a year"], ["exploring", "Just exploring"]];
  const SUPPORT = ["Site selection help", "Store design and set-up", "Opening day support", "Marketing materials", "POS or ordering system", "Regular store visits"];
  const label = (list, id) => (list.find((x) => x[0] === id) || [id, id || ""])[1];

  const peso = (centavos) => (centavos === null || centavos === undefined || centavos === "" ? "" : "₱" + Math.round(Number(centavos) / 100).toLocaleString("en-PH"));
  const range = (a, b) => (a == null && b == null ? "" : a == null || b == null ? peso(a ?? b) : Number(a) === Number(b) ? peso(a) : `${peso(a)} to ${peso(b)}`);
  const toCentavos = (v) => {
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/[₱,\s]/g, "")) : NaN;
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
  };
  const num = (v, min, max) => { const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN; return Number.isInteger(n) && n >= min && n <= max ? n : null; };
  const pct = (v) => { const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/[%\s]/g, "")) : NaN; return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null; };
  const txt = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);

  /** The form's draft in the database's shape (same rules as lib/franchise.ts), for the preview card. */
  const toDetail = (d) => ({
    brand_name: txt(d.brandName) || "",
    total_investment_min_centavos: toCentavos(d.investmentMin), total_investment_max_centavos: toCentavos(d.investmentMax),
    working_capital_min_centavos: toCentavos(d.workingCapitalMin), working_capital_max_centavos: toCentavos(d.workingCapitalMax),
    franchise_fee_centavos: toCentavos(d.franchiseFee),
    royalty_percent: pct(d.royaltyPercent), royalty_note: txt(d.royaltyNote),
    marketing_fee_percent: pct(d.marketingPercent), marketing_fee_note: txt(d.marketingNote),
    contract_term_years: num(d.termYears, 1, 50), renewal_note: txt(d.renewal), territory_note: txt(d.territory),
    required_suppliers: txt(d.suppliers), training_note: txt(d.training), support_included: Array.isArray(d.support) ? d.support : [],
    year_started: num(d.yearStarted, 1900, 2100), outlets_operating: num(d.outletsOpen, 0, 100000), outlets_closed: num(d.outletsClosed, 0, 100000),
    requirements: txt(d.requirements),
    payback_months_min: num(d.paybackMin, 1, 240), payback_months_max: num(d.paybackMax, 1, 240), payback_note: txt(d.paybackNote),
    package_tiers: (Array.isArray(d.tiers) ? d.tiers : []).filter((t) => t && txt(t.name)).map((t) => ({
      format: t.format, name: txt(t.name), investment_min_centavos: toCentavos(t.investmentMin), investment_max_centavos: toCentavos(t.investmentMax),
      franchise_fee_centavos: toCentavos(t.fee), territory_level: t.format === "master" ? t.territoryLevel || null : null, territory_name: t.format === "master" ? txt(t.territoryName) : null,
    })),
  });
  /** What is still missing from a disclosure card (same list as the database). */
  const missing = (f) => {
    const has = (v) => v !== null && v !== undefined && !(typeof v === "string" && !v.trim());
    const out = [];
    if (!has(f.total_investment_min_centavos) || !has(f.total_investment_max_centavos)) out.push("total investment range");
    if (!has(f.working_capital_min_centavos) || !has(f.working_capital_max_centavos)) out.push("working capital");
    if (!has(f.franchise_fee_centavos)) out.push("franchise fee");
    if (!has(f.royalty_percent) && !has(f.royalty_note)) out.push("royalty fee");
    if (!has(f.marketing_fee_percent) && !has(f.marketing_fee_note)) out.push("marketing fee");
    if (!has(f.contract_term_years)) out.push("contract term");
    if (!has(f.renewal_note)) out.push("renewal terms");
    if (!has(f.territory_note)) out.push("territory");
    if (!has(f.required_suppliers)) out.push("required suppliers");
    if (!has(f.training_note)) out.push("training and support");
    if (!has(f.outlets_operating)) out.push("outlets open");
    if (!has(f.outlets_closed)) out.push("outlets closed");
    if (!f.package_tiers || !f.package_tiers.length) out.push("package tiers");
    return out;
  };

  const months = (n) => { const m = Number(n); return m % 12 === 0 ? `${m / 12} ${m === 12 ? "year" : "years"}` : `${m} ${m === 1 ? "month" : "months"}`; };
  /** The franchisor's own payback estimate in plain words, or "" when they gave none. Never our own figure. */
  const payback = (f) => {
    const a = f.payback_months_min, b = f.payback_months_max;
    if (a == null && b == null) return "";
    if (a != null && b != null && Number(a) !== Number(b)) return Number(a) % 12 === 0 && Number(b) % 12 === 0 ? `${Number(a) / 12} to ${months(b)}` : `${a} to ${b} months`;
    return months(a ?? b);
  };
  const fee = (p, note, unit) => [p != null ? `${Number(p)}% ${unit}` : "", note ? esc(note) : ""].filter(Boolean).join(". ");
  const notGiven = `<span class="nd-fr-missing">Not given yet</span>`;
  const row = (term, value) => `<div><dt>${term}</dt><dd>${value || notGiven}</dd></div>`;
  const tierRow = (t) => `<li><strong>${esc(label(FORMATS, t.format))}: ${esc(t.name)}</strong><span>${range(t.investment_min_centavos, t.investment_max_centavos) || notGiven} total investment${t.franchise_fee_centavos != null ? `, ${peso(t.franchise_fee_centavos)} franchise fee` : ""}</span>${t.format === "master" && t.territory_name ? `<span>Territory: ${esc(t.territory_name)} (${t.territory_level === "region" ? "region" : "province"})</span>` : ""}</li>`;

  /** The standard disclosure card. `f` is a listing_franchise row (or toDetail()). Every value is escaped. */
  const disclosureCard = (f, { heading = "Disclosure card", headingLevel = 2, example = false } = {}) => {
    const outlets = f.outlets_operating == null && f.outlets_closed == null ? "" : `${f.outlets_operating ?? "?"} open, ${f.outlets_closed ?? "?"} closed${f.year_started ? `, franchising since ${esc(f.year_started)}` : ""}`;
    const support = [f.training_note ? esc(f.training_note) : "", (f.support_included || []).length ? `Also: ${f.support_included.map(esc).join(", ")}` : ""].filter(Boolean).join("<br>");
    const term = f.contract_term_years ? `${esc(f.contract_term_years)} ${Number(f.contract_term_years) === 1 ? "year" : "years"}` : "";
    const h = `h${headingLevel}`;
    return `<section class="nd-fr-card" aria-label="${esc(heading)}">${example ? `<p class="nd-example-flag">Example, not a real offer</p>` : ""}<${h} class="nd-fr-card-title">${esc(heading)}</${h}>`
      + `<dl class="nd-fr-facts">`
      + row("Total investment, including working capital", range(f.total_investment_min_centavos, f.total_investment_max_centavos))
      + row("Working capital", range(f.working_capital_min_centavos, f.working_capital_max_centavos))
      + row("Franchise fee", f.franchise_fee_centavos != null ? (Number(f.franchise_fee_centavos) === 0 ? "None" : peso(f.franchise_fee_centavos)) : "")
      + row("Royalty fee", fee(f.royalty_percent, f.royalty_note, "of sales"))
      + row("Marketing fee", fee(f.marketing_fee_percent, f.marketing_fee_note, "of sales"))
      + row("Term", term)
      + row("Renewal", f.renewal_note ? esc(f.renewal_note) : "")
      + row("Territory", f.territory_note ? esc(f.territory_note) : "")
      + row("Required suppliers", f.required_suppliers ? esc(f.required_suppliers) : "")
      + row("Training and support", support)
      + row("Outlets", outlets)
      + (payback(f) || f.payback_note ? row("Payback, the franchisor's estimate", [payback(f) ? esc(payback(f)) : "", f.payback_note ? esc(f.payback_note) : ""].filter(Boolean).join(". ")) : "")
      + `</dl><h${headingLevel + 1} class="nd-fr-tiers-title">Package tiers</h${headingLevel + 1}>`
      + ((f.package_tiers || []).length ? `<ul class="nd-fr-tiers">${f.package_tiers.map(tierRow).join("")}</ul>` : `<p>${notGiven}</p>`)
      + `<p class="nd-fr-advice">The franchisor gave these figures. NegosyoDepot has not checked them. Ask for the franchise agreement in writing, and get independent legal and financial advice before you pay anything.</p></section>`;
  };

  const api = async (path, init = {}) => {
    try {
      const r = await fetch(path, { credentials: "same-origin", cache: "no-store", ...init, headers: { "content-type": "application/json", ...(init.headers || {}) } });
      const ok = (r.headers.get("content-type") || "").includes("json");
      return { status: r.status, body: ok ? await r.json() : null };
    } catch {
      return { status: 0, body: null };
    }
  };
  const signInPrompt = (what) => `<div class="nd-fr-note" role="status"><p><strong>Sign in to ${what}.</strong> Use your FLAME PH account. It is free.</p><a class="nd-fr-btn" href="#/login" data-open-signup>Sign in or join free</a></div>`;
  const pageHead = (crumb, kicker, title, lead) => `<section class="page-hero nd-fr-hero"><div class="container"><div class="breadcrumbs"><a href="#/">Home</a> / ${crumb}</div><div class="section-kicker">${kicker}</div><h1 tabindex="-1">${title}</h1>${lead ? `<p>${lead}</p>` : ""}</div></section>`;

  window.NDFranchise = { payback, CATEGORIES, FORMATS, STAGES, TIMELINES, label, peso, range, toDetail, missing, disclosureCard, api, esc, read, write, signInPrompt, pageHead };

  // =============================================================================================================
  // #/franchisor: readiness self-check
  // =============================================================================================================
  const READINESS = [
    ["proven", "Has your first outlet run for at least one year?", "Buyers want proof the business works in more than one season."],
    ["profit", "Does that outlet make money after all costs, including your own pay?", "A franchise copies your numbers. If one outlet loses money, every franchisee will too."],
    ["manual", "Have you written down how to run it (recipes, steps, checklists)?", "An operations manual is how a new owner runs the business the same way you do."],
    ["training", "Can you train a new owner and their staff in a set number of days?", "Write the training plan down: topics, days, and who teaches."],
    ["supply", "Can you deliver supplies on time to outlets outside your city?", "Late supplies are a common reason franchise outlets close."],
    ["brand", "Have you registered or applied to register your brand name and logo?", "Ask IPOPHL about trademark registration. A lawyer can help you check."],
    ["costs", "Do you know the full cost to open one outlet, including working capital?", "Buyers need the whole amount, not just the package price."],
    ["support", "Is there someone who can visit and help franchisees after they open?", "Plan who answers calls and visits stores, and how often."],
    ["agreement", "Do you have a written franchise agreement prepared with a lawyer?", "Get independent legal advice. NegosyoDepot does not give legal advice."],
  ];
  const readiness = () => read(READY_KEY, {}) || {};
  const readinessResult = (answers) => {
    const yes = READINESS.filter(([id]) => answers[id] === "yes").length;
    const answered = READINESS.filter(([id]) => answers[id]).length;
    const gaps = READINESS.filter(([id]) => answers[id] === "no");
    const level = yes >= 8 ? ["ready", "You look ready to list.", "Fill in the listing form. Buyers will see a clear disclosure card."]
      : yes >= 5 ? ["almost", "You are almost ready.", "You can list now. Work on the items below so buyers can trust the offer."]
      : ["build", "Build a little more first.", "You can still start a draft. Most buyers will ask about the items below before they talk."];
    return { yes, answered, gaps, level };
  };

  const readinessPage = () => {
    const a = readiness();
    const r = readinessResult(a);
    const q = READINESS.map(([id, question, hint], i) => `<fieldset class="nd-fr-q"><legend><span class="nd-fr-qn">${i + 1}.</span> ${esc(question)}</legend><p class="nd-fr-hint" id="frq-${id}-hint">${esc(hint)}</p><div class="nd-fr-choices">${[["yes", "Yes"], ["no", "Not yet"]].map(([v, l]) => `<label class="nd-fr-choice"><input type="radio" name="${id}" value="${v}" aria-describedby="frq-${id}-hint"${a[id] === v ? " checked" : ""}><span>${l}</span></label>`).join("")}</div></fieldset>`).join("");
    const result = r.answered < READINESS.length ? "" : `<section class="nd-fr-result nd-fr-result-${r.level[0]}" aria-live="polite" data-nd-fr-result><h2>${r.level[1]}</h2><p>${r.level[2]} You answered yes to ${r.yes} of ${READINESS.length}.</p>${r.gaps.length ? `<h3>Work on these</h3><ul>${r.gaps.map(([, q, hint]) => `<li><strong>${esc(q)}</strong> ${esc(hint)}</li>`).join("")}</ul>` : ""}</section>`;
    return pageHead("List my franchise", "Franchisor · Step 1 of 3", "Are you ready to franchise?", "Nine quick questions. Your answers stay on this device. This is a guide only, not legal or business advice.")
      + `<section class="section nd-fr-wrap"><div class="container nd-fr-narrow">`
      + `<form class="nd-fr-form" data-nd-fr-ready>${q}${result || `<p class="nd-fr-hint" data-nd-fr-result>Answer all nine to see your result.</p>`}`
      + `<div class="nd-fr-actions"><a class="nd-fr-btn" href="#/franchisor/listing">Start my listing</a></div></form>`
      + `<div data-nd-fr-mine></div>`
      + `<p class="nd-fr-advice">Selling franchises involves contracts and money. Get independent advice from a lawyer and an accountant before you sign or accept any payment.</p>`
      + `</div></section>`;
  };

  // Your listings (signed in, database on): status, review notes, and a way back into each one.
  const STATUS = { draft: "Draft", in_review: "In review", published: "Published", paused: "Paused", closed: "Closed" };
  const mineList = async (box) => {
    if (!box || !signedIn()) return;
    const { body } = await api("/api/franchise/listings");
    if (!body?.listings?.length || !document.contains(box)) return;
    box.innerHTML = `<section class="nd-fr-mine"><h2>Your franchise listings</h2><ul>${body.listings.map((l) => {
      const review = (l.listing_reviews || []).slice().sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)))[0];
      const note = review?.status === "changes_requested" && review.decision_note ? `<p class="nd-fr-hint">Reviewer asked: ${esc(review.decision_note)}</p>` : "";
      return `<li><div><strong>${esc(l.title)}</strong><span class="nd-fr-status nd-fr-status-${esc(l.status)}">${esc(STATUS[l.status] || l.status)}</span>${note}</div><a class="nd-fr-link" href="#/franchisor/listing?id=${encodeURIComponent(l.id)}">Open</a></li>`;
    }).join("")}</ul><a class="nd-fr-link" href="#/franchisor/leads">See your leads</a></section>`;
  };

  // =============================================================================================================
  // #/franchisor/listing: step-by-step form
  // =============================================================================================================
  const STEPS = [
    ["business", "Your business"], ["money", "Money"], ["terms", "Terms and territory"],
    ["support", "Training and outlets"], ["tiers", "Package tiers"], ["review", "Check and send"],
  ];
  const blank = () => ({ id: null, status: "draft", step: 0, draft: { tiers: [], support: [] }, savedAt: null });
  let form = null;
  const loadForm = () => { const s = read(DRAFT_KEY, null); return s && typeof s === "object" && s.draft ? { ...blank(), ...s } : blank(); };
  const keepForm = () => { form.savedAt = new Date().toISOString(); write(DRAFT_KEY, form); };

  const field = (name, lab, { type = "text", hint = "", value, inputmode, required = false, rows = 0, min, prefix = "", placeholder = "" } = {}) => {
    const v = value ?? form.draft[name] ?? "";
    const id = `fr-${name.replace(/\W/g, "-")}`;
    const describedBy = hint ? ` aria-describedby="${id}-hint"` : "";
    const control = rows
      ? `<textarea id="${id}" name="${name}" rows="${rows}"${describedBy}${required ? " required" : ""} placeholder="${esc(placeholder)}">${esc(v)}</textarea>`
      : `<input id="${id}" name="${name}" type="${type}" value="${esc(v)}"${inputmode ? ` inputmode="${inputmode}"` : ""}${min !== undefined ? ` min="${min}"` : ""}${describedBy}${required ? " required" : ""} placeholder="${esc(placeholder)}" autocomplete="off">`;
    return `<div class="nd-fr-field"><label for="${id}">${lab}${required ? ` <span class="nd-fr-req">(needed)</span>` : ""}</label>${hint ? `<p class="nd-fr-hint" id="${id}-hint">${hint}</p>` : ""}${prefix ? `<div class="nd-fr-prefix"><span aria-hidden="true">${prefix}</span>${control}</div>` : control}</div>`;
  };
  const money = (name, lab, hint) => field(name, lab, { inputmode: "numeric", prefix: "₱", hint, placeholder: "0" });
  const pair = (a, b, lab, hint) => `<fieldset class="nd-fr-pair"><legend>${lab}</legend>${hint ? `<p class="nd-fr-hint">${hint}</p>` : ""}<div class="nd-fr-pair-row">${money(a, "From")}${money(b, "Up to")}</div></fieldset>`;
  const select = (name, lab, options, hint = "") => {
    const id = `fr-${name}`;
    return `<div class="nd-fr-field"><label for="${id}">${lab}</label>${hint ? `<p class="nd-fr-hint" id="${id}-hint">${hint}</p>` : ""}<select id="${id}" name="${name}"${hint ? ` aria-describedby="${id}-hint"` : ""}><option value="">Choose one</option>${options.map(([v, l]) => `<option value="${esc(v)}"${form.draft[name] === v ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></div>`;
  };

  const stepBusiness = () => `<div data-nd-fr-flame>${signedIn() ? `<p class="nd-fr-hint">Looking for your businesses on FLAME PH…</p>` : ""}</div>`
    + field("brandName", "Brand name", { required: true, hint: "The name buyers will see on the outlet." })
    + field("title", "Listing title", { required: true, hint: "For example: Example Tea milk tea franchise, carts and kiosks." })
    + select("category", "Category", CATEGORIES)
    + field("summary", "Short description", { rows: 3, hint: "What you sell and who buys it. Up to 600 letters." })
    + field("areaName", "Where you offer franchises", { hint: "Cities, provinces or regions." })
    + `<label class="nd-fr-check"><input type="checkbox" name="nationwide"${form.draft.nationwide ? " checked" : ""}><span>Anywhere in the Philippines</span></label>`
    + field("yearStarted", "Year you started franchising", { inputmode: "numeric", hint: "Leave empty if you have not franchised yet." });

  const stepMoney = () => `<p class="nd-fr-hint">Write amounts in pesos. Show the whole cost so buyers can plan. Buyers compare these numbers side by side.</p>`
    + pair("investmentMin", "investmentMax", "Total investment, including working capital", "Everything a buyer pays to open: fee, equipment, renovation, first stocks and working capital.")
    + pair("workingCapitalMin", "workingCapitalMax", "Working capital", "Money a buyer needs to keep running in the first months: rent, salaries, supplies.")
    + money("franchiseFee", "Franchise fee", "Write 0 if there is no franchise fee.")
    + `<fieldset class="nd-fr-pair"><legend>Royalty fee</legend><p class="nd-fr-hint">A percent of sales, a fixed amount, or both. Write 0 if there is none.</p><div class="nd-fr-pair-row">${field("royaltyPercent", "Percent of sales", { inputmode: "decimal", placeholder: "0" })}${field("royaltyNote", "Or describe it", { placeholder: "For example: ₱3,000 a month" })}</div></fieldset>`
    + `<fieldset class="nd-fr-pair"><legend>Marketing fee</legend><p class="nd-fr-hint">A percent of sales, a fixed amount, or both. Write 0 if there is none.</p><div class="nd-fr-pair-row">${field("marketingPercent", "Percent of sales", { inputmode: "decimal", placeholder: "0" })}${field("marketingNote", "Or describe it", { placeholder: "For example: ₱1,000 a month" })}</div></fieldset>`
    + `<fieldset class="nd-fr-pair"><legend>Payback time (optional)</legend><p class="nd-fr-hint">How long an outlet usually takes to earn back the total investment, in months. Buyers see it as your estimate, with your note. Leave it empty if you do not know yet.</p><div class="nd-fr-pair-row">${field("paybackMin", "Shortest, in months", { inputmode: "numeric", placeholder: "12" })}${field("paybackMax", "Longest, in months", { inputmode: "numeric", placeholder: "24" })}</div>${field("paybackNote", "How you worked it out", { rows: 2, placeholder: "For example: at 80 cups a day, after rent and staff" })}</fieldset>`
    + `<p class="nd-fr-advice">Payments happen directly between you and the buyer. NegosyoDepot never holds money.</p>`;

  const stepTerms = () => field("termYears", "Contract term in years", { inputmode: "numeric", placeholder: "5" })
    + field("renewal", "Renewal", { rows: 2, hint: "Can the buyer renew? For how long, and is there a renewal fee?" })
    + field("territory", "Territory", { rows: 3, hint: "What area does each outlet get? For example: no other outlet of the brand within 1 km." })
    + field("suppliers", "Required suppliers", { rows: 3, hint: "What must the buyer buy from you or from suppliers you choose? Write \"None\" if nothing." });

  const stepSupport = () => field("training", "Training and support", { rows: 3, hint: "How many days of training, where, and what help you give after opening." })
    + `<fieldset class="nd-fr-pair"><legend>Also included</legend><div class="nd-fr-checks">${SUPPORT.map((s) => `<label class="nd-fr-check"><input type="checkbox" name="support" value="${esc(s)}"${(form.draft.support || []).includes(s) ? " checked" : ""}><span>${esc(s)}</span></label>`).join("")}</div></fieldset>`
    + `<fieldset class="nd-fr-pair"><legend>Outlets</legend><p class="nd-fr-hint">Count your own and franchised outlets. Closed outlets count too: buyers ask, and an honest answer builds trust.</p><div class="nd-fr-pair-row">${field("outletsOpen", "Open now", { inputmode: "numeric", placeholder: "0" })}${field("outletsClosed", "Closed so far", { inputmode: "numeric", placeholder: "0" })}</div></fieldset>`
    + field("requirements", "Who can apply", { rows: 2, hint: "Optional. For example: owner works in the store full time." });

  const tierBox = (t, i) => {
    const n = (k) => `tiers.${i}.${k}`;
    const val = (k) => t[k] ?? "";
    const id = (k) => `fr-t${i}-${k}`;
    const input = (k, lab, extra = "") => `<div class="nd-fr-field"><label for="${id(k)}">${lab}</label><div class="${/investment|fee/i.test(k) ? "nd-fr-prefix" : ""}">${/investment|fee/i.test(k) ? '<span aria-hidden="true">₱</span>' : ""}<input id="${id(k)}" name="${n(k)}" value="${esc(val(k))}" autocomplete="off"${extra}></div></div>`;
    return `<fieldset class="nd-fr-tier" data-tier="${i}"><legend>${esc(label(FORMATS, t.format))}</legend>`
      + input("name", "Package name")
      + `<div class="nd-fr-pair-row">${input("investmentMin", "Total investment from", ' inputmode="numeric"')}${input("investmentMax", "Up to", ' inputmode="numeric"')}</div>`
      + input("fee", "Franchise fee for this package (optional)", ' inputmode="numeric"')
      + (t.format === "master" ? `<div class="nd-fr-pair-row"><div class="nd-fr-field"><label for="${id("territoryLevel")}">Sold by</label><select id="${id("territoryLevel")}" name="${n("territoryLevel")}"><option value="">Choose one</option><option value="province"${t.territoryLevel === "province" ? " selected" : ""}>Province</option><option value="region"${t.territoryLevel === "region" ? " selected" : ""}>Region</option></select></div>${input("territoryName", "Which province or region")}</div>` : "")
      + `<button type="button" class="nd-fr-link" data-nd-fr-remove="${i}">Remove this package</button></fieldset>`;
  };
  const stepTiers = () => `<p class="nd-fr-hint">Add each package you offer. A master franchise gives one partner the rights to a whole province or region.</p>`
    + `<div data-nd-fr-tiers>${(form.draft.tiers || []).map(tierBox).join("") || `<p class="nd-fr-empty">No packages yet.</p>`}</div>`
    + `<div class="nd-fr-add" role="group" aria-label="Add a package">${FORMATS.map(([v, l]) => `<button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-fr-add="${v}">Add ${esc(l.toLowerCase())}</button>`).join("")}</div>`;

  const stepReview = () => {
    const detail = toDetail(form.draft);
    const gaps = missing(detail);
    const locked = form.status !== "draft";
    return `<p class="nd-fr-hint">This is how buyers will see your disclosure card.</p>`
      + (gaps.length ? `<div class="nd-fr-note nd-fr-note-warn" role="status"><p><strong>Still missing:</strong> ${gaps.map(esc).join(", ")}.</p><p>You can save a draft now. To send it for review, fill these in.</p></div>` : `<div class="nd-fr-note nd-fr-note-ok" role="status"><p><strong>Your disclosure card is complete.</strong> A FLAME PH reviewer checks it before buyers see it.</p></div>`)
      + `<h3 class="nd-fr-preview-title">${esc(form.draft.title || "Your listing")}</h3>`
      + disclosureCard(detail, { heading: `${form.draft.brandName || "Your brand"} disclosure card`, headingLevel: 3 })
      + (locked ? `<div class="nd-fr-note" role="status"><p>This listing is ${esc((STATUS[form.status] || form.status).toLowerCase())}. To change it, move it back to draft. It will need a new review.</p><button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-fr-edit>Move back to draft</button></div>` : "")
      + `<div data-nd-fr-server role="status" aria-live="polite"></div>`;
  };

  const STEP_BODY = { business: stepBusiness, money: stepMoney, terms: stepTerms, support: stepSupport, tiers: stepTiers, review: stepReview };
  const formBody = () => {
    const [key, name] = STEPS[form.step];
    const last = form.step === STEPS.length - 1;
    const locked = form.status !== "draft";
    const main = last
      ? (locked ? "" : `<button type="button" class="nd-fr-btn" data-nd-fr-submit>Send for review</button>`)
      : `<button type="submit" class="nd-fr-btn">Next: ${esc(STEPS[form.step + 1][1])}</button>`;
    return `<ol class="nd-fr-steps" aria-label="Steps">${STEPS.map(([, n], i) => `<li${i === form.step ? ' aria-current="step"' : ""}${i < form.step ? ' class="is-done"' : ""}><button type="button" data-nd-fr-goto="${i}"><span class="nd-fr-step-n">${i + 1}</span><span class="nd-fr-step-name">${esc(n)}</span></button></li>`).join("")}</ol>`
      + `<form class="nd-fr-form" data-nd-fr-form data-step="${key}" novalidate><h2 class="nd-fr-step-title" tabindex="-1">Step ${form.step + 1} of ${STEPS.length}: ${esc(name)}</h2>`
      + `<fieldset class="nd-fr-body"${locked ? " disabled" : ""}><legend class="sr-only">${esc(name)}</legend>${STEP_BODY[key]()}</fieldset>`
      + `<p class="nd-fr-saved" data-nd-fr-saved aria-live="polite">${form.savedAt ? "Saved on this device." : ""}</p>`
      + `<div class="nd-fr-actions">${form.step > 0 ? `<button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-fr-back>Back</button>` : ""}${last && !locked ? `<button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-fr-save>Save draft</button>` : ""}${main}</div></form>`;
  };

  const listingPage = (query) => {
    const wanted = new URLSearchParams(query).get("id");
    form = loadForm();
    if (new URLSearchParams(query).get("new") === "1") form = blank();
    form.pendingId = wanted && wanted !== form.id ? wanted : null;
    return pageHead(`<a href="#/franchisor">List my franchise</a> / Listing`, "Franchisor · Step 2 of 3", "List your franchise", "Six short steps. Everything you type is saved on this device as you go.")
      + `<section class="section nd-fr-wrap"><div class="container nd-fr-narrow">${signedIn() ? "" : signInPrompt("save your listing and send it for review")}<div data-nd-fr-root>${formBody()}</div>`
      + `<p class="nd-fr-link-row"><a class="nd-fr-link" href="#/franchisor/listing?new=1">Start a new listing</a></p></div></section>`;
  };

  const rerenderForm = (focusTitle = true) => {
    const root = document.querySelector("[data-nd-fr-root]");
    if (!root) return;
    root.innerHTML = formBody();
    if (focusTitle) root.querySelector(".nd-fr-step-title")?.focus({ preventScroll: false });
    hydrateStep();
  };

  // FLAME PH businesses for step 1: pick one to fill in the brand, description and area.
  let flameBusinesses = null;
  const SECTOR_TO_CATEGORY = [[/coffee|tea|milk ?tea/i, "coffee-and-tea"], [/food|beverage|bake|restaurant|kitchen/i, "food-and-beverage"], [/beauty|wellness|health|salon|spa/i, "health-and-beauty"], [/laundry/i, "laundry"], [/water/i, "water-refilling"], [/auto|car|motor/i, "automotive"], [/agri|farm/i, "agriculture"], [/logistic|delivery|courier/i, "logistics"], [/school|tutor|education|learning/i, "education"], [/retail|sari|store|shop/i, "retail"], [/service/i, "services"]];
  const showFlame = (box) => {
    if (!box) return;
    if (!flameBusinesses?.length) { box.innerHTML = signedIn() && flameBusinesses ? `<p class="nd-fr-hint">No businesses found on your FLAME PH profile. Type your details below, or <a href="https://www.flameph.org/workspace" rel="noopener">add your business on FLAME PH</a> first.</p>` : ""; return; }
    box.innerHTML = `<fieldset class="nd-fr-flame"><legend>Fill in from your FLAME PH business</legend><p class="nd-fr-hint">Choose one to fill in the fields below. You can change anything after. Nothing is copied to NegosyoDepot until you save.</p><div class="nd-fr-flame-list">${flameBusinesses.map((b, i) => `<button type="button" class="nd-fr-flame-pick${form.draft.business?.id === b.id ? " is-picked" : ""}" data-nd-fr-flame-pick="${i}" aria-pressed="${form.draft.business?.id === b.id}"><strong>${esc(b.name)}</strong><span>${esc([b.sector, b.city || b.province].filter(Boolean).join(" · "))}</span></button>`).join("")}</div></fieldset>`;
  };
  const pickFlame = (b) => {
    const d = form.draft;
    d.business = { id: b.id, name: b.name };
    d.brandName = b.name || d.brandName;
    if (!txt(d.title)) d.title = `${b.name} franchise`;
    if (!txt(d.summary) && b.description) d.summary = b.description.slice(0, 600);
    if (!txt(d.areaName)) d.areaName = [b.city, b.province].filter(Boolean).join(", ") || b.region || "";
    if (!d.category && b.sector) d.category = (SECTOR_TO_CATEGORY.find(([re]) => re.test(b.sector)) || [null, "other"])[1];
    keepForm();
    rerenderForm(false);
    say(`Filled in from ${b.name}. Check each field.`);
  };

  const hydrateStep = async () => {
    const key = STEPS[form?.step ?? 0]?.[0];
    if (key === "business" && signedIn()) {
      if (flameBusinesses === null) {
        const { body } = await api("/api/franchise/my-businesses");
        flameBusinesses = Array.isArray(body?.businesses) ? body.businesses : [];
      }
      showFlame(document.querySelector("[data-nd-fr-flame]"));
    }
  };

  // A saved listing from the database replaces the device copy when opened with ?id=.
  const fromRow = (l) => {
    const f = (Array.isArray(l.listing_franchise) ? l.listing_franchise[0] : l.listing_franchise) || {};
    const p = (c) => (c == null ? "" : String(Math.round(Number(c) / 100)));
    return {
      id: l.id, status: l.status, step: 0, savedAt: l.updated_at,
      draft: {
        title: l.title, summary: l.summary || "", category: l.category, areaName: l.area_level === "national" ? "" : l.area_name || "", nationwide: l.area_level === "national",
        business: l.organization_ref ? { id: l.organization_ref, name: l.organization_name } : null,
        brandName: f.brand_name || "", investmentMin: p(f.total_investment_min_centavos), investmentMax: p(f.total_investment_max_centavos),
        workingCapitalMin: p(f.working_capital_min_centavos), workingCapitalMax: p(f.working_capital_max_centavos), franchiseFee: p(f.franchise_fee_centavos),
        royaltyPercent: f.royalty_percent ?? "", royaltyNote: f.royalty_note || "", marketingPercent: f.marketing_fee_percent ?? "", marketingNote: f.marketing_fee_note || "",
        termYears: f.contract_term_years ?? "", renewal: f.renewal_note || "", territory: f.territory_note || "", suppliers: f.required_suppliers || "",
        training: f.training_note || "", support: f.support_included || [], yearStarted: f.year_started ?? "", outletsOpen: f.outlets_operating ?? "", outletsClosed: f.outlets_closed ?? "",
        requirements: f.requirements || "",
        paybackMin: f.payback_months_min ?? "", paybackMax: f.payback_months_max ?? "", paybackNote: f.payback_note || "",
        paybackClear: f.payback_months_min != null || f.payback_months_max != null || !!f.payback_note,
        tiers: (f.package_tiers || []).map((t) => ({ format: t.format, name: t.name, investmentMin: p(t.investment_min_centavos), investmentMax: p(t.investment_max_centavos), fee: p(t.franchise_fee_centavos), territoryLevel: t.territory_level || "", territoryName: t.territory_name || "" })),
      },
    };
  };
  const hydrateListing = async () => {
    if (form?.pendingId && signedIn()) {
      const { body } = await api("/api/franchise/listings");
      const l = (body?.listings || []).find((x) => x.id === form.pendingId);
      if (l) { form = fromRow(l); keepForm(); rerenderForm(false); }
    }
    hydrateStep();
  };

  const serverMessage = (html) => { const box = document.querySelector("[data-nd-fr-server]"); if (box) box.innerHTML = html; };
  const send = async (action) => {
    if (!signedIn()) { serverMessage(signInPrompt("send your listing")); return; }
    serverMessage(`<p class="nd-fr-hint">${action === "submit" ? "Sending for review…" : "Saving…"}</p>`);
    const { status, body } = await api("/api/franchise/listings", { method: "POST", body: JSON.stringify({ id: form.id, draft: form.draft, action }) });
    if (body?.configured === false) { keepForm(); serverMessage(`<div class="nd-fr-note"><p><strong>Saved on this device.</strong> Sending listings for review opens when NegosyoDepot's database is switched on. Your draft will be here when it is.</p></div>`); return; }
    if (body?.id) form.id = body.id;
    if (status >= 200 && status < 300) {
      form.status = body.status || "draft";
      keepForm();
      if (action === "submit") { rerenderForm(false); serverMessage(`<div class="nd-fr-note nd-fr-note-ok"><p><strong>Sent for review.</strong> A FLAME PH reviewer checks your disclosure card. You will see the result under "Your franchise listings".</p><a class="nd-fr-link" href="#/franchisor">See your listings</a></div>`); say("Sent for review"); }
      else { serverMessage(`<div class="nd-fr-note nd-fr-note-ok"><p><strong>Draft saved.</strong>${body.missing?.length ? ` Still missing: ${body.missing.map(esc).join(", ")}.` : ""}</p></div>`); say("Draft saved"); }
      return;
    }
    keepForm();
    const list = body?.errors?.length ? `<ul>${body.errors.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>` : `<p>${esc(body?.error || "Could not save. Your draft is still on this device. Please try again.")}</p>`;
    serverMessage(`<div class="nd-fr-note nd-fr-note-warn" role="alert">${list}</div>`);
  };

  // =============================================================================================================
  // #/franchisor/leads: pipeline
  // =============================================================================================================
  let leads = { list: null, stage: "all", selected: null, message: "" };
  const leadsPage = () => {
    leads = { list: null, stage: "all", selected: null, message: "" };
    return pageHead(`<a href="#/franchisor">List my franchise</a> / Leads`, "Franchisor · Step 3 of 3", "Your franchise leads", "Questions and call requests from buyers. Move each lead along as you talk.")
      + `<section class="section nd-fr-wrap"><div class="container"><div data-nd-fr-leads>${signedIn() ? `<p class="nd-fr-hint">Loading your leads…</p>` : signInPrompt("see your leads")}</div></div></section>`;
  };
  const timelineText = (v) => label(TIMELINES, v) || "Not said";
  const leadCard = (l) => `<li><button type="button" class="nd-fr-lead${leads.selected === l.id ? " is-open" : ""}" data-nd-fr-lead="${esc(l.id)}" aria-pressed="${leads.selected === l.id}">`
    + `<span class="nd-fr-lead-top"><strong>${l.kind === "discovery_call" ? "Discovery call" : "Question"}</strong><span class="nd-fr-status nd-fr-stage-${esc(l.stage)}">${esc(label(STAGES, l.stage))}</span></span>`
    + `<span class="nd-fr-lead-title">${esc(l.title)}</span>`
    + `<span class="nd-fr-lead-meta"><span>Budget: ${l.budget_max_centavos != null ? `up to ${peso(l.budget_max_centavos)}` : "Not said"}</span><span>Area: ${esc(l.area_name || "Not said")}</span><span>When: ${esc(timelineText(l.timeline))}</span></span></button></li>`;
  const leadDetail = (l) => `<article class="nd-fr-lead-detail" aria-labelledby="frLeadTitle"><button type="button" class="nd-fr-link nd-fr-back" data-nd-fr-lead-close>Back to all leads</button>`
    + `<h2 id="frLeadTitle" tabindex="-1">${l.kind === "discovery_call" ? "Discovery call request" : "Question"} about ${esc(l.title)}</h2>`
    + `<p class="nd-fr-hint">Received ${esc(new Date(l.created_at).toLocaleDateString("en-PH", { year: "numeric", month: "short", day: "numeric" }))}</p>`
    + `<dl class="nd-fr-facts nd-fr-facts-tight"><div><dt>Budget</dt><dd>${l.budget_max_centavos != null ? `Up to ${peso(l.budget_max_centavos)}` : "Not said"}</dd></div><div><dt>Area</dt><dd>${esc(l.area_name || "Not said")}</dd></div><div><dt>Timeline</dt><dd>${esc(timelineText(l.timeline))}</dd></div><div><dt>Package</dt><dd>${esc(l.preferred_tier ? label(FORMATS, l.preferred_tier) : "Not said")}</dd></div>${l.contact_note ? `<div><dt>How to reach them</dt><dd>${esc(l.contact_note)}</dd></div>` : ""}</dl>`
    + `<blockquote class="nd-fr-quote">${esc(l.message)}</blockquote>${(window.NDScam ? window.NDScam.note(l.message) : "")}`
    + `<form class="nd-fr-form" data-nd-fr-lead-form data-id="${esc(l.id)}"><fieldset class="nd-fr-pair"><legend>Stage</legend><div class="nd-fr-stage-pick">${STAGES.map(([v, n]) => `<label class="nd-fr-choice"><input type="radio" name="stage" value="${v}"${l.stage === v ? " checked" : ""}><span>${n}</span></label>`).join("")}</div></fieldset>`
    + `<div class="nd-fr-field" data-nd-fr-lost${l.stage === "lost" ? "" : " hidden"}><label for="frLost">Why it was lost (only you see this)</label><input id="frLost" name="lostReason" value="${esc(l.lost_reason || "")}" maxlength="300"></div>`
    + `<div class="nd-fr-field"><label for="frReply">Reply to the buyer</label><p class="nd-fr-hint" id="frReplyHint">The buyer sees this in their inquiries. Do not ask for payment here.</p><textarea id="frReply" name="reply" rows="3" maxlength="2000" aria-describedby="frReplyHint">${esc(l.reply || "")}</textarea></div>`
    + `<div class="nd-fr-field"><label for="frNote">Private note</label><p class="nd-fr-hint" id="frNoteHint">Only you see this.</p><textarea id="frNote" name="note" rows="2" maxlength="2000" aria-describedby="frNoteHint">${esc(l.owner_note || "")}</textarea></div>`
    + `<p class="nd-fr-saved" data-nd-fr-lead-msg role="status" aria-live="polite">${esc(leads.message)}</p>`
    + `<div class="nd-fr-actions"><button type="submit" class="nd-fr-btn">Save lead</button></div></form></article>`;
  const renderLeads = (focus) => {
    const box = document.querySelector("[data-nd-fr-leads]");
    if (!box || !Array.isArray(leads.list)) return;
    const counts = Object.fromEntries(STAGES.map(([s]) => [s, leads.list.filter((l) => l.stage === s).length]));
    const shown = leads.stage === "all" ? leads.list : leads.list.filter((l) => l.stage === leads.stage);
    const sel = leads.list.find((l) => l.id === leads.selected);
    box.innerHTML = `<div class="nd-fr-stages" role="group" aria-label="Show leads by stage">${[["all", "All", leads.list.length], ...STAGES.map(([s, n]) => [s, n, counts[s]])].map(([s, n, c]) => `<button type="button" data-nd-fr-stage="${s}" aria-pressed="${leads.stage === s}">${n} <span class="nd-fr-count">${c}</span></button>`).join("")}</div>`
      + `<div class="nd-fr-pipeline${sel ? " has-selection" : ""}"><div class="nd-fr-lead-list">${shown.length ? `<ul>${shown.map(leadCard).join("")}</ul>` : `<p class="nd-fr-empty">${leads.list.length ? "No leads at this stage." : "No leads yet. When buyers ask a question or request a call, they show up here."}</p>`}</div>`
      + `<div class="nd-fr-lead-pane" aria-live="polite">${sel ? leadDetail(sel) : `<p class="nd-fr-empty">Choose a lead to see the details.</p>`}</div></div>`;
    if (focus === "detail") box.querySelector("#frLeadTitle")?.focus({ preventScroll: window.matchMedia("(min-width:600px)").matches });
    if (focus === "list") box.querySelector(`[data-nd-fr-lead]`)?.focus();
  };
  const hydrateLeads = async () => {
    const box = document.querySelector("[data-nd-fr-leads]");
    if (!box || !signedIn()) return;
    const { body } = await api("/api/franchise/leads?view=pipeline");
    if (!document.contains(box)) return;
    if (body?.configured === false) { box.innerHTML = `<div class="nd-fr-note"><p><strong>Your lead pipeline opens when NegosyoDepot's database is switched on.</strong> Buyers can't send questions until then, so there are no leads to show.</p><a class="nd-fr-link" href="#/franchisor/listing">Work on your listing</a></div>`; return; }
    if (!Array.isArray(body?.leads)) { box.innerHTML = `<div class="nd-fr-note nd-fr-note-warn" role="alert"><p>${esc(body?.error || "Could not load your leads. Please try again.")}</p></div>`; return; }
    leads.list = body.leads;
    renderLeads();
  };

  // =============================================================================================================
  // Routing and events
  // =============================================================================================================
  const previousInfoPage = infoPage;
  window.infoPage = function franchisorOrInfoPage(path) {
    const query = location.hash.split("?").slice(1).join("?");
    if (path === "/franchisor") { setTimeout(() => mineList(document.querySelector("[data-nd-fr-mine]")), 0); return readinessPage(); }
    if (path === "/franchisor/listing") { setTimeout(hydrateListing, 0); return listingPage(query); }
    if (path === "/franchisor/leads") { setTimeout(hydrateLeads, 0); return leadsPage(); }
    return previousInfoPage(path);
  };

  const setPath = (obj, path, value) => {
    const parts = path.split(".");
    let o = obj;
    for (let i = 0; i < parts.length - 1; i++) { const k = /^\d+$/.test(parts[i]) ? Number(parts[i]) : parts[i]; o[k] = o[k] ?? {}; o = o[k]; }
    o[parts[parts.length - 1]] = value;
  };

  document.addEventListener("input", (e) => {
    const el = e.target;
    if (el.closest?.("[data-nd-fr-ready]") && el.type === "radio") {
      const a = { ...readiness(), [el.name]: el.value };
      write(READY_KEY, a);
      const r = readinessResult(a);
      const box = document.querySelector("[data-nd-fr-result]");
      if (box && r.answered === READINESS.length) {
        const tmp = document.createElement("div");
        tmp.innerHTML = readinessPage();
        box.replaceWith(tmp.querySelector("[data-nd-fr-result]"));
      }
      return;
    }
    const f = el.closest?.("[data-nd-fr-form]");
    if (f && form && el.name) {
      if (el.name === "support") form.draft.support = [...f.querySelectorAll('input[name="support"]:checked')].map((x) => x.value);
      else if (el.name === "nationwide") form.draft.nationwide = el.checked;
      else setPath(form.draft, el.name, el.value);
      keepForm();
      const s = f.querySelector("[data-nd-fr-saved]");
      if (s) s.textContent = "Saved on this device.";
      return;
    }
    const lf = el.closest?.("[data-nd-fr-lead-form]");
    if (lf && el.name === "stage") lf.querySelector("[data-nd-fr-lost]").hidden = el.value !== "lost";
  });
  document.addEventListener("change", (e) => {
    // Selects and checkboxes on some browsers only fire change.
    if (e.target.closest?.("[data-nd-fr-form]") && (e.target.tagName === "SELECT" || e.target.type === "checkbox")) e.target.dispatchEvent(new Event("input", { bubbles: true }));
  });

  document.addEventListener("submit", async (e) => {
    const f = e.target.closest?.("[data-nd-fr-form]");
    if (f) { e.preventDefault(); if (form.step < STEPS.length - 1) { form.step += 1; keepForm(); rerenderForm(); window.scrollTo(0, 0); } return; }
    const lf = e.target.closest?.("[data-nd-fr-lead-form]");
    if (lf) {
      e.preventDefault();
      const data = new FormData(lf);
      const payload = { id: lf.dataset.id, stage: data.get("stage"), reply: data.get("reply") || "", note: data.get("note") || "", lostReason: data.get("lostReason") || "" };
      const msg = lf.querySelector("[data-nd-fr-lead-msg]");
      msg.textContent = "Saving…";
      const { status, body } = await api("/api/franchise/leads", { method: "PATCH", body: JSON.stringify(payload) });
      if (status === 200 && body?.lead) {
        if (String(payload.reply).trim()) window.NDChatSound?.play("sent");
        const l = leads.list.find((x) => x.id === payload.id);
        Object.assign(l, body.lead, { owner_note: payload.note });
        leads.message = "Saved.";
        renderLeads("detail");
        leads.message = "";
        say("Lead saved");
      } else msg.textContent = body?.error || (body?.errors || []).join(" ") || "Could not save. Please try again.";
    }
  });

  document.addEventListener("click", (e) => {
    const t = e.target;
    if (t.closest?.("[data-nd-fr-back]")) { form.step = Math.max(0, form.step - 1); keepForm(); rerenderForm(); return; }
    const go = t.closest?.("[data-nd-fr-goto]");
    if (go) { form.step = Number(go.dataset.ndFrGoto); keepForm(); rerenderForm(); return; }
    const add = t.closest?.("[data-nd-fr-add]");
    if (add) {
      const fmt = add.dataset.ndFrAdd;
      form.draft.tiers = [...(form.draft.tiers || []), { format: fmt, name: fmt === "master" ? "Master franchise" : label(FORMATS, fmt) }];
      keepForm();
      rerenderForm(false);
      const boxes = document.querySelectorAll(".nd-fr-tier");
      boxes[boxes.length - 1]?.querySelector("input")?.focus();
      return;
    }
    const rm = t.closest?.("[data-nd-fr-remove]");
    if (rm) { form.draft.tiers.splice(Number(rm.dataset.ndFrRemove), 1); keepForm(); rerenderForm(false); document.querySelector("[data-nd-fr-add]")?.focus(); return; }
    const pick = t.closest?.("[data-nd-fr-flame-pick]");
    if (pick && flameBusinesses) { pickFlame(flameBusinesses[Number(pick.dataset.ndFrFlamePick)]); return; }
    if (t.closest?.("[data-nd-fr-save]")) { send("save"); return; }
    if (t.closest?.("[data-nd-fr-submit]")) {
      const gaps = missing(toDetail(form.draft));
      if (gaps.length) { serverMessage(`<div class="nd-fr-note nd-fr-note-warn" role="alert"><p>Finish the disclosure card first: ${gaps.map(esc).join(", ")}.</p></div>`); return; }
      send("submit");
      return;
    }
    if (t.closest?.("[data-nd-fr-edit]")) {
      (async () => {
        const { status, body } = await api("/api/franchise/listings", { method: "POST", body: JSON.stringify({ id: form.id, action: "edit" }) });
        if (status === 200) { form.status = "draft"; keepForm(); rerenderForm(false); say("Moved back to draft"); }
        else serverMessage(`<div class="nd-fr-note nd-fr-note-warn" role="alert"><p>${esc(body?.error || "Could not change it. Please try again.")}</p></div>`);
      })();
      return;
    }
    const st = t.closest?.("[data-nd-fr-stage]");
    if (st) { leads.stage = st.dataset.ndFrStage; renderLeads(); document.querySelector(`[data-nd-fr-stage="${leads.stage}"]`)?.focus(); return; }
    const ld = t.closest?.("[data-nd-fr-lead]");
    if (ld) { leads.selected = ld.dataset.ndFrLead; renderLeads("detail"); return; }
    if (t.closest?.("[data-nd-fr-lead-close]")) { leads.selected = null; renderLeads("list"); }
  });
})();
