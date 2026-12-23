/*
 * Professional service packages (journey 7) and the packages shown inside other journeys (uses window.NDFranchise
 * from franchise.js for the shared labels, money, page head and server calls, and window.NDPsgc from psgc.js).
 *   #/services            Find a professional: fixed-scope packages by journey step, category, words and area. Filters
 *                         in a bottom sheet on phones; list and detail side by side from 600px; filters, list and
 *                         detail from 1024px.
 *   #/services/<id>       One package: scope, what is not included, price range, timeline, what the client provides,
 *                         FLAME PH trust labels in plain words, and the sticky "Request a consult".
 *   #/pro                 The professional's own packages and how many consults wait for an answer.
 *   #/pro/package         Publish or edit one package (?id=<listing>, ?new=1). Fills in from the member's FLAME PH
 *                         service offers when FLAME PH shares them (accredited service providers only). Saved on this
 *                         device as you type; "Send for review" sends it to the review queue (/api/services/packages).
 *   #/consults            Consult requests: received (professional) and sent (client).
 *   #/consults/<id>       The private thread of one consult. The professional can mark that both agreed to go ahead,
 *                         or decline; either side can close it.
 * Inside other journeys, NDServices.slot() shows up to 3 published packages for the step the member is on: "Prepare
 * your records" when selling, "Write your operations manual" when franchising, "Get your FDA LTO" for food suppliers.
 * Never examples there, and nothing when no professional has published one yet except a plain note.
 * Trust labels come only from FLAME PH. NegosyoDepot never handles money, never books work, and gives no legal advice.
 */
(() => {
  const F = window.NDFranchise;
  if (!F || typeof infoPage !== "function") return;
  const { esc, range, label, read, write, api, signInPrompt, pageHead } = F;
  const P = window.NDPsgc || { regions: [], provinces: [], name: () => "", regionOf: () => null, isRegion: () => false };
  const DRAFT_KEY = "nd_service_package_v1";
  const CONSULT_KEY = "nd_service_consults_v1";
  const signedIn = () => window.NegosyoDepotAuth?.signedIn === true;
  const say = (text) => { if (typeof toast === "function") toast(text); };
  const query = () => location.hash.split("?").slice(1).join("?");
  const day = (v) => (v ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00` : v).toLocaleDateString("en-PH", { year: "numeric", month: "short", day: "numeric" }) : "");
  const notGiven = `<span class="nd-fr-missing">Not given yet</span>`;
  const isId = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ""));
  const lines = (v) => [...new Set(String(v || "").split(/\n/).map((x) => x.trim().replace(/\s+/g, " ")).filter((x) => x.length >= 2))].slice(0, 20);

  // ---- Labels ----
  // Journey steps a package can show in: [id, title, who sees it, what to tell the professional]. Same list as lib/services.ts.
  const NEEDS = [
    ["register_business", "Register your business", "Starting a business", "I am starting a business and need help registering it (DTI or SEC, barangay, mayor's permit, BIR)."],
    ["prepare_records", "Prepare your records", "Selling a business", "I am getting my business ready to sell and need my records and simple financial statements in order."],
    ["review_contract", "Have your contract reviewed", "Buying a franchise or a business", "I want a professional to go through a franchise or sale agreement with me before I sign."],
    ["operations_manual", "Write your operations manual", "Franchising", "I want to franchise my business and need an operations manual a new owner can follow."],
    ["fda_lto", "Get your FDA LTO", "Food, drinks and cosmetics suppliers", "I make food, drinks or cosmetics and need help preparing my FDA License to Operate."],
    ["packaging_design", "Design your labels and packaging", "Suppliers and new brands", "I need labels or packaging designed for my products."],
    ["marketing_launch", "Plan your launch marketing", "Opening or growing", "I am opening or growing my business and need help with marketing."],
    ["it_setup", "Set up your online store or POS", "Opening or growing", "I need help setting up an online store, website or point-of-sale system."],
  ];
  const needTitle = (id) => label(NEEDS, id);
  const needAsk = (id) => (NEEDS.find((n) => n[0] === id) || [])[3] || "";
  // FLAME PH's service categories (flameph-web2 0036), in the same words.
  const CATEGORIES = [
    ["accounting_tax", "Accounting, bookkeeping and tax"], ["legal_permits", "Legal, permits and registration"], ["marketing_digital", "Marketing and social media"],
    ["design_printing", "Design, printing and packaging design"], ["it_web", "IT, websites and apps"], ["logistics_delivery", "Logistics, delivery and warehousing"],
    ["repairs_maintenance", "Repairs and maintenance"], ["training_coaching", "Training and coaching"], ["photo_video", "Photo and video"],
    ["business_consulting", "Business consulting"], ["hr_staffing", "HR, payroll and staffing"], ["food_safety_testing", "Food safety, lab tests and FDA help"],
    ["construction_renovation", "Construction and renovation"], ["cleaning_sanitation", "Cleaning, pest control and sanitation"], ["other", "Other services"],
  ];
  const MODES = [["online", "Online, by phone or by courier"], ["on_site", "On-site, at your place"], ["either", "Online or on-site"]];
  const LISTING_STATUS = { draft: "Draft", in_review: "In review", published: "Published", paused: "Paused", closed: "Closed" };
  const CONSULT_STATUS = { open: "Waiting for the professional", talking: "Talking", agreed: "Agreed to go ahead", declined: "Declined", closed: "Closed" };
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const areaName = (code) => P.name(code) || code;
  const ADVICE = "The professional wrote these details. NegosyoDepot has not checked them. Agree on the scope, price and timeline in writing before any work starts. Payments happen directly between you and the professional. This is not legal, tax or financial advice from NegosyoDepot; for big decisions, get independent advice.";

  /** Trust in plain words, only from what FLAME PH sent. Never "Verified". */
  const trustLabels = (x) => {
    if (x.example) return [];
    const b = x.badge || null;
    const since = b?.memberSince && /^\d{4}-\d{2}$/.test(b.memberSince) ? `${MONTHS[Number(b.memberSince.slice(5)) - 1]} ${b.memberSince.slice(0, 4)}` : "";
    const out = [since ? `FLAME PH member since ${since}` : "FLAME PH member", "Package reviewed before it was published"];
    if (b?.verified) out.push("Business documents reviewed by FLAME PH");
    if (b?.counted > 0) out.push(`${b.counted} completed ${b.counted === 1 ? "transaction" : "transactions"} recorded on FLAME PH`);
    if (b?.accredited) out.push("FLAME PH accredited partner");
    return out;
  };
  const trustList = (x) => { const t = trustLabels(x); return t.length ? `<ul class="nd-sl-trust" aria-label="What FLAME PH knows about this professional">${t.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>` : ""; };

  const days = (a, b) => {
    if (a == null && b == null) return "";
    if (a == null || b == null || Number(a) === Number(b)) { const n = Number(a ?? b); return `About ${n} ${n === 1 ? "day" : "days"}`; }
    return `${a} to ${b} days`;
  };
  const whereText = (s) => (s.delivery_mode === "online" ? "Online, anywhere in the Philippines" : s.nationwide ? `${s.delivery_mode === "on_site" ? "On-site" : "Online or on-site"}, anywhere in the Philippines` : `${s.delivery_mode === "on_site" ? "On-site in" : "Online, or on-site in"} ${(s.areas_psgc || []).map(areaName).join(", ")}`);
  const priceText = (s) => range(s.price_min_centavos, s.price_max_centavos);

  /** The package card. `s` is a listing_service_package row (or toDetail()). Every value is escaped. */
  const packageCard = (s, { heading = "What you get", headingLevel = 2 } = {}) => {
    const h = `h${headingLevel}`;
    const h2 = `h${headingLevel + 1}`;
    const row = (t, v) => `<div><dt>${t}</dt><dd>${v || notGiven}</dd></div>`;
    const list = (items) => (items?.length ? `<ul class="nd-sv-list">${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : `<p class="nd-fr-hint">${notGiven}</p>`);
    return `<section class="nd-fr-card nd-sv-card" aria-label="${esc(heading)}"><${h} class="nd-fr-card-title">${esc(heading)}</${h}>`
      + `<dl class="nd-fr-facts">`
      + row("Price range", esc(priceText(s)))
      + row("Timeline", esc(days(s.timeline_min_days, s.timeline_max_days)))
      + row("Where", s.delivery_mode ? esc(whereText(s)) : "")
      + row("First consult", s.free_consult ? "Free" : "Ask the professional")
      + `</dl>`
      + `<${h2} class="nd-fr-tiers-title">Scope</${h2}>${s.scope_summary ? `<p class="nd-sv-text">${esc(s.scope_summary)}</p>` : `<p class="nd-fr-hint">${notGiven}</p>`}`
      + `<${h2} class="nd-fr-tiers-title">What you receive</${h2}>${list(s.deliverables)}`
      + `<${h2} class="nd-fr-tiers-title">Not included</${h2}>${s.exclusions ? `<p class="nd-sv-text">${esc(s.exclusions)}</p>` : `<p class="nd-fr-hint">${notGiven}</p>`}`
      + `<${h2} class="nd-fr-tiers-title">What you need to provide</${h2}>${list(s.client_provides)}`
      + ((s.needs || []).length ? `<p class="nd-sv-needs">Helps with: ${(s.needs || []).map((n) => `<span>${esc(needTitle(n))}</span>`).join("")}</p>` : "")
      + `</section>`;
  };

  // =============================================================================================================
  // Packages from the server, and clearly marked examples
  // =============================================================================================================
  const sOf = (r) => (Array.isArray(r.listing_service_package) ? r.listing_service_package[0] : r.listing_service_package) || {};
  const fromBrowse = (r) => ({ id: r.id, title: r.title, org: r.organization_name, summary: r.summary, s: sOf(r), badge: r.badge || null, mine: !!r.mine, example: false });
  const ex = (id, title, org, summary, s) => ({ id, title, org, summary, s: { delivery_mode: "online", nationwide: false, areas_psgc: [], ...s }, example: true, badge: null });
  const EXAMPLES = [
    ex("example-books", "Example: bookkeeping clean-up before a sale", "Example Bookkeeping", "Made-up package to show how one looks. Gets 12 months of records ready for a buyer.",
      { service_kind: "Bookkeeper", service_category: "accounting_tax", needs: ["prepare_records"], scope_summary: "Sort 12 months of sales and expense records into a simple ledger, and prepare a one-page profit and loss summary a buyer can read.", deliverables: ["Monthly ledger for 12 months", "One-page profit and loss summary", "List of missing receipts"], exclusions: "Tax filing, audits, BIR penalties and valuing the business are not included.", price_min_centavos: 1500000, price_max_centavos: 2500000, timeline_min_days: 7, timeline_max_days: 14, client_provides: ["Sales notebooks, receipts or POS reports", "Bank or e-wallet statements", "Supplier invoices"], free_consult: true }),
    ex("example-manual", "Example: franchise operations manual", "Example Business Writers", "Made-up package. Turns how you run your store into a manual a franchisee can follow.",
      { service_kind: "Business consultant", service_category: "business_consulting", needs: ["operations_manual"], scope_summary: "Interview you and your staff, watch one full day of operations, and write the manual: opening and closing, recipes or service steps, cleaning, cash handling and staff roles.", deliverables: ["Operations manual (PDF and editable file)", "Daily checklists", "One revision round"], exclusions: "Franchise agreements and legal review are not included. Photos and printing are extra.", price_min_centavos: 4000000, price_max_centavos: 8000000, timeline_min_days: 21, timeline_max_days: 45, client_provides: ["One day of access to your store", "Recipes or service steps you use today", "Your brand logo and colors"], free_consult: false }),
    ex("example-lto", "Example: FDA LTO paperwork for a small food maker", "Example Food Safety Help", "Made-up package. Prepares the papers for an FDA License to Operate.",
      { service_kind: "Food safety consultant", service_category: "food_safety_testing", needs: ["fda_lto"], scope_summary: "Check your place against FDA requirements, list what to fix, and prepare the forms and documents for your LTO application. You file and pay the fees yourself.", deliverables: ["Checklist of what to fix", "Filled-in application forms", "Document folder ready to file"], exclusions: "FDA fees, renovations and lab tests are not included. The FDA decides on the license.", price_min_centavos: 1000000, price_max_centavos: 2000000, timeline_min_days: 14, timeline_max_days: 30, client_provides: ["Business registration papers", "Floor plan of your production area", "List of products"], delivery_mode: "either", areas_psgc: ["1300000000", "0400000000"], free_consult: true }),
  ];
  let data = { loaded: false, configured: true, rows: [] };
  const load = async () => {
    if (data.loaded) return data;
    const { body } = await api("/api/services/browse");
    data = { loaded: true, configured: body?.configured !== false, rows: Array.isArray(body?.listings) ? body.listings.map(fromBrowse) : [] };
    return data;
  };
  const withExamples = () => new URLSearchParams(query()).get("examples") === "1";
  const pool = () => [...data.rows, ...(withExamples() ? EXAMPLES : [])];
  const byId = (id) => pool().find((x) => x.id === id) || EXAMPLES.find((x) => x.id === id) || null;

  // =============================================================================================================
  // #/services: find a professional
  // =============================================================================================================
  /** Pure filter: words, journey step, category, online, area code. */
  const matches = (x, flt) => {
    const s = x.s;
    if (flt.q) {
      const hay = [x.title, x.org, x.summary, s.service_kind, s.scope_summary, ...(s.deliverables || [])].filter(Boolean).join(" ").toLowerCase();
      if (!flt.q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w))) return false;
    }
    if (flt.need && !(s.needs || []).includes(flt.need)) return false;
    if (flt.category && s.service_category !== flt.category) return false;
    if (flt.online && s.delivery_mode === "on_site") return false;
    if (flt.area && s.delivery_mode === "on_site" && !s.nationwide) {
      const codes = s.areas_psgc || [];
      const region = P.regionOf(flt.area);
      if (!(codes.includes(flt.area) || codes.includes(region) || (P.isRegion(flt.area) && codes.some((c) => P.regionOf(c) === flt.area)))) return false;
    }
    return true;
  };
  const filtersFrom = (q) => {
    const p = new URLSearchParams(q);
    const area = p.get("area") || "";
    const pick = (list, v) => (list.some(([id]) => id === v) ? v : "");
    return { q: (p.get("q") || "").slice(0, 80), need: pick(NEEDS, p.get("need")), category: pick(CATEGORIES, p.get("category")), online: p.get("online") === "1", area: /^[0-9]{10}$/.test(area) ? area : "" };
  };
  const toQuery = (flt) => {
    const p = new URLSearchParams();
    if (flt.q) p.set("q", flt.q);
    if (flt.need) p.set("need", flt.need);
    if (flt.category) p.set("category", flt.category);
    if (flt.online) p.set("online", "1");
    if (flt.area) p.set("area", flt.area);
    if (withExamples()) p.set("examples", "1");
    const s = p.toString();
    return s ? `?${s}` : "";
  };
  const activeCount = (flt) => [flt.q, flt.need, flt.category, flt.online ? "x" : "", flt.area].filter(Boolean).length;
  const areaOptions = (selected = "") => P.regions.map(([rc, rn]) => {
    const provs = P.provinces.filter(([c]) => P.regionOf(c) === rc);
    return `<optgroup label="${esc(rn)}"><option value="${rc}"${selected === rc ? " selected" : ""}>All of ${esc(rn)}</option>${provs.map(([c, n]) => `<option value="${c}"${selected === c ? " selected" : ""}>${esc(n)}</option>`).join("")}</optgroup>`;
  }).join("");
  const options = (list, v, first) => `<option value="">${first}</option>${list.map(([id, l]) => `<option value="${id}"${v === id ? " selected" : ""}>${esc(l)}</option>`).join("")}`;

  const exampleFlag = (x) => (x.example ? `<p class="nd-example-flag">Example, not a real professional</p>` : "");
  const card = (x, { need = "", compact = false } = {}) => {
    const t = trustLabels(x).filter((l) => /documents reviewed|accredited/.test(l));
    const href = `#/services/${encodeURIComponent(x.id)}${need ? `?need=${need}` : withExamples() && x.example ? "?examples=1" : ""}`;
    const h = compact ? "h4" : "h2";
    return `<li><article class="nd-fb-card nd-sv-pkg" data-id="${esc(x.id)}" aria-labelledby="sv-${esc(x.id)}${compact ? "-s" : ""}">${exampleFlag(x)}`
      + `<${h} class="nd-fb-card-title" id="sv-${esc(x.id)}${compact ? "-s" : ""}"><a href="${href}"${compact ? "" : ` data-nd-sv-open="${esc(x.id)}"`}>${esc(x.title)}</a></${h}>`
      + `<p class="nd-fb-meta">${esc(x.org || x.s.service_kind || "")}${x.s.service_kind && x.org ? ` · ${esc(x.s.service_kind)}` : ""}</p>`
      + `<dl class="nd-fb-quick"><div><dt>Price</dt><dd>${esc(priceText(x.s)) || "Ask"}</dd></div><div><dt>Timeline</dt><dd>${esc(days(x.s.timeline_min_days, x.s.timeline_max_days)) || "Ask"}</dd></div><div><dt>First consult</dt><dd>${x.s.free_consult ? "Free" : "Ask"}</dd></div></dl>`
      + (t.length ? `<p class="nd-fb-formats">${t.map((l) => `<span>${esc(l)}</span>`).join("")}</p>` : "")
      + `</article></li>`;
  };
  const filterForm = (flt, idp) => `<form class="nd-fb-filters" data-nd-sv-filters>`
    + `<div class="nd-fr-field"><label for="${idp}-need">Help with</label><select id="${idp}-need" name="need">${options(NEEDS.map(([id, t]) => [id, t]), flt.need, "Any step")}</select></div>`
    + `<div class="nd-fr-field"><label for="${idp}-cat">Kind of service</label><select id="${idp}-cat" name="category">${options(CATEGORIES, flt.category, "All kinds")}</select></div>`
    + `<div class="nd-fr-field"><label for="${idp}-q">Words</label><input id="${idp}-q" name="q" type="search" value="${esc(flt.q)}" placeholder="For example: bookkeeping" autocomplete="off"></div>`
    + `<div class="nd-fr-field"><label for="${idp}-area">Your area (for on-site work)</label><select id="${idp}-area" name="area"><option value="">Anywhere</option>${areaOptions(flt.area)}</select></div>`
    + `<label class="nd-fr-check"><input type="checkbox" name="online" value="1"${flt.online ? " checked" : ""}><span>Can be done online</span></label>`
    + `<div class="nd-fb-filter-actions"><button type="submit" class="nd-fr-btn">Show results</button><button type="button" class="nd-fr-link" data-nd-sv-clear>Clear filters</button></div></form>`;

  let flt = null;
  const browsePage = (q) => {
    flt = filtersFrom(q);
    return pageHead("Find a professional", "Get help · Discover", flt.need ? needTitle(flt.need) : "Find a professional", "Fixed-scope packages from accountants, lawyers, designers, food safety and IT professionals. Each one says what is included, what is not, the price range, the timeline and what you need to provide.")
      + `<section class="section nd-fr-wrap"><div class="container">`
      + `<div class="nd-fb-layout"><aside class="nd-fb-side" aria-label="Filters">${filterForm(flt, "svw")}</aside>`
      + `<div class="nd-fb-main"><div data-nd-sv-results aria-live="polite"><p class="nd-fr-hint">Loading packages…</p></div>`
      + `<div class="nd-fr-actions nd-fb-bar"><button type="button" class="nd-fr-btn nd-fr-btn-soft nd-fb-filter-btn" data-nd-sv-open-filters aria-haspopup="dialog">Filters<span>${activeCount(flt) ? ` (${activeCount(flt)})` : ""}</span></button><a class="nd-fr-btn" href="#/consults?view=sent">My consults</a></div></div>`
      + `<aside class="nd-fb-detail" aria-label="Package details" aria-live="polite"><p class="nd-fr-empty">Choose a package to see its scope here.</p></aside></div>`
      + `<p class="nd-fr-link-row"><a class="nd-fr-link" href="#/pro">Are you a professional? Publish a package</a></p>`
      + `<p class="nd-fr-advice">${esc(ADVICE)}</p></div></section>`
      + `<dialog class="nd-sheet nd-fb-sheet" data-nd-sv-sheet aria-labelledby="svSheetTitle"><div class="nd-sheet-handle" aria-hidden="true"></div><div class="nd-sheet-head"><h2 id="svSheetTitle">Filters</h2><button class="nd-icon-btn" type="button" data-nd-sv-close aria-label="Close filters"><span aria-hidden="true">✕</span></button></div>${filterForm(flt, "svs")}</dialog>`;
  };
  const renderResults = () => {
    const box = document.querySelector("[data-nd-sv-results]");
    if (!box) return;
    const rows = pool().filter((x) => matches(x, flt));
    if (!pool().length) {
      box.innerHTML = `<div class="nd-fr-note"><p><strong>No service packages yet.</strong> ${data.configured ? "Professionals are preparing their packages. Each one is reviewed before it shows here." : "Service packages open when NegosyoDepot's database is switched on."}</p><p>You can look at examples to see how packages work. They are made up and marked as examples.</p><a class="nd-fr-btn nd-fr-btn-soft" href="#/services?examples=1${flt.need ? `&need=${flt.need}` : ""}">Show examples</a><a class="nd-fr-link" href="#/pro">Are you a professional? Publish a package</a></div>`;
      return;
    }
    box.innerHTML = `<p class="nd-fb-count">${rows.length} ${rows.length === 1 ? "package" : "packages"}${activeCount(flt) ? " match your filters" : ""}${withExamples() ? ` · <a class="nd-fr-link" href="#/services${toQuery(flt).replace(/[?&]examples=1/, "").replace(/^&/, "?")}">Hide examples</a>` : ""}</p>`
      + (rows.length ? `<ul class="nd-fb-list">${rows.map((x) => card(x)).join("")}</ul>` : `<div class="nd-fr-empty"><p>No package matches these filters.</p><button type="button" class="nd-fr-link" data-nd-sv-clear>Clear filters</button></div>`);
  };

  // ---- One package ----
  const actions = (x, sticky, need = "") => {
    if (x.mine) return `<div class="nd-fr-note"><p>This is your own package.</p><a class="nd-fr-link" href="#/pro/package?id=${encodeURIComponent(x.id)}">Edit my package</a></div>`;
    const main = `<button type="button" class="nd-fr-btn" data-nd-sv-ask="${esc(x.id)}" data-need="${esc(need)}" aria-haspopup="dialog">Request a consult</button>`;
    return sticky ? `<div class="nd-fr-actions">${main}</div>` : `<div class="nd-fb-ask-row">${main}</div>`;
  };
  const detailBody = (x, h = 2, withTitle = true) => `${exampleFlag(x)}${withTitle ? `<h${h} class="nd-fb-detail-title" tabindex="-1">${esc(x.title)}</h${h}>` : ""}`
    + `<p class="nd-fb-meta">${esc(x.org || "")}${x.org && x.s.service_kind ? " · " : ""}${esc(x.s.service_kind || "")}${x.s.service_category ? ` · ${esc(label(CATEGORIES, x.s.service_category))}` : ""}</p>`
    + (x.summary ? `<p>${esc(x.summary)}</p>` : "")
    + trustList(x)
    + packageCard(x.s, { heading: "What you get", headingLevel: h + 1 })
    + `<p class="nd-fr-advice">${esc(ADVICE)}</p>`;
  const detailPage = (id) => {
    const need = filtersFrom(query()).need;
    setTimeout(async () => {
      await load();
      const x = byId(id);
      const box = document.querySelector("[data-nd-sv-page]");
      if (!box) return;
      if (!x) { box.innerHTML = `<div class="nd-fr-note"><p>This package is not listed right now.</p><a class="nd-fr-link" href="#/services">See all packages</a></div>`; return; }
      box.innerHTML = detailBody(x, 2, false) + actions(x, true, need) + dialog();
      const h1 = document.querySelector("#main h1");
      if (h1) h1.textContent = x.title;
    }, 0);
    return pageHead(`<a href="#/services">Find a professional</a>`, "Get help · Qualify", "Service package", "")
      + `<section class="section nd-fr-wrap nd-fb-page"><div class="container nd-fr-narrow"><div data-nd-sv-page><p class="nd-fr-hint">Loading…</p></div></div></section>`;
  };

  // ---- Request a consult ----
  const dialog = () => `<dialog class="nd-sheet nd-fb-sheet" data-nd-sv-dialog aria-labelledby="svAskTitle"><div class="nd-sheet-handle" aria-hidden="true"></div><div class="nd-sheet-head"><h2 id="svAskTitle">Request a consult</h2><button class="nd-icon-btn" type="button" data-nd-sv-close aria-label="Close"><span aria-hidden="true">✕</span></button></div><div data-nd-sv-dialog-body></div></dialog>`;
  const askForm = (x, need) => {
    if (x.example) return `<div class="nd-fr-note"><p><strong>This is an example, not a real professional.</strong> Consult requests work on real packages.</p></div>`;
    if (!signedIn()) return signInPrompt("request a consult");
    const n = need && (x.s.needs || []).includes(need) ? need : (x.s.needs || [])[0] || "";
    return `<form class="nd-fr-form" data-nd-sv-ask-form data-id="${esc(x.id)}" data-need="${esc(n)}">`
      + `<p class="nd-fr-hint">To <strong>${esc(x.org || x.title)}</strong> about "${esc(x.title)}". This opens a private conversation. Only you and the professional see it.</p>`
      + `<div class="nd-fr-field"><label for="svAskAbout">What do you need?</label><p class="nd-fr-hint" id="svAskAboutHint">A sentence or two about your business and what you want done.</p><textarea id="svAskAbout" name="about" rows="4" maxlength="1000" required aria-describedby="svAskAboutHint">${esc(needAsk(n))}</textarea></div>`
      + `<div class="nd-fr-field"><label for="svAskMode">How would you like to meet?</label><select id="svAskMode" name="mode">${MODES.map(([id, l]) => `<option value="${id}"${(x.s.delivery_mode || "either") === id ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></div>`
      + `<div class="nd-fr-field"><label for="svAskArea">Your area (optional)</label><select id="svAskArea" name="areaCode"><option value="">Not needed</option>${areaOptions(flt?.area || "")}</select></div>`
      + `<div class="nd-fr-field"><label for="svAskContact">How to reach you (optional)</label><p class="nd-fr-hint" id="svAskContactHint">For example your Messenger name. Never share passwords or bank details.</p><input id="svAskContact" name="contact" maxlength="200" aria-describedby="svAskContactHint" autocomplete="off"></div>`
      + `<p class="nd-fr-saved" data-nd-sv-ask-msg role="status" aria-live="polite"></p>`
      + `<button type="submit" class="nd-fr-btn">Send consult request</button></form>`;
  };
  const openDialog = (x, need, opener) => {
    let dlg = document.querySelector("[data-nd-sv-dialog]");
    if (!dlg) { document.querySelector("#main").insertAdjacentHTML("beforeend", dialog()); dlg = document.querySelector("[data-nd-sv-dialog]"); }
    dlg.querySelector("[data-nd-sv-dialog-body]").innerHTML = askForm(x, need);
    dlg._opener = opener;
    dlg.showModal();
    (dlg.querySelector("textarea, input, select, a.nd-fr-btn") || dlg.querySelector("[data-nd-sv-close]")).focus();
  };

  // =============================================================================================================
  // Packages inside other journeys
  // =============================================================================================================
  /** Up to 3 published packages for each journey step in `needs`. Filled in after the page shows. */
  const slot = (needs, { title = "Get help with this step" } = {}) => {
    const list = needs.filter((n) => NEEDS.some(([id]) => id === n)).slice(0, 2);
    if (!list.length) return "";
    return `<section class="section nd-sv-slot-wrap"><div class="container"><section class="nd-sv-slot" aria-labelledby="svSlot-${list[0]}">`
      + `<h2 class="nd-sv-slot-title" id="svSlot-${list[0]}">${esc(title)}</h2>`
      + `<p class="nd-fr-hint">Fixed-scope packages from professionals on NegosyoDepot. You agree on the work and pay them directly.</p>`
      + list.map((n) => `<div class="nd-sv-slot-need" data-nd-sv-slot="${n}"><h3>${esc(needTitle(n))}</h3><div data-nd-sv-slot-list><p class="nd-fr-hint">Loading…</p></div><a class="nd-fr-link" href="#/services?need=${n}">See all for "${esc(needTitle(n))}"</a></div>`).join("")
      + `</section></div></section>`;
  };
  const slotCache = {};
  const fillSlots = async () => {
    const boxes = [...document.querySelectorAll("[data-nd-sv-slot]")];
    await Promise.all(boxes.map(async (box) => {
      const need = box.dataset.ndSvSlot;
      if (!slotCache[need]) slotCache[need] = api(`/api/services/browse?need=${need}&limit=3`).then(({ body }) => ({ configured: body?.configured !== false, rows: Array.isArray(body?.listings) ? body.listings.map(fromBrowse).filter((x) => !x.mine).slice(0, 3) : null }));
      const res = await slotCache[need];
      const target = box.querySelector("[data-nd-sv-slot-list]");
      if (!target || !document.contains(target)) return;
      target.innerHTML = res.rows?.length
        ? `<ul class="nd-sv-slot-list">${res.rows.map((x) => card(x, { need, compact: true })).join("")}</ul>`
        : `<p class="nd-fr-hint">No professional has published a package for this yet. <a href="#/pro/package?need=${need}">Are you one? Publish yours.</a></p>`;
    }));
  };

  // =============================================================================================================
  // #/pro and #/pro/package: the professional's own packages
  // =============================================================================================================
  const blank = (need = "") => ({ id: null, status: "draft", draft: { needs: need ? [need] : [], areas: [], mode: "online" }, savedAt: null });
  let form = null;
  const loadForm = () => { const s = read(DRAFT_KEY, null); return s && typeof s === "object" && s.draft ? { ...blank(), ...s } : blank(); };
  const keepForm = () => { form.savedAt = new Date().toISOString(); write(DRAFT_KEY, form); };
  const toCentavos = (v) => { const n = typeof v === "string" && v.trim() ? Number(v.replace(/[₱,\s]/g, "")) : typeof v === "number" ? v : NaN; return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null; };
  const int = (v, min, max) => { const n = typeof v === "string" && v.trim() ? Number(v.replace(/,/g, "")) : typeof v === "number" ? v : NaN; return Number.isInteger(n) && n >= min && n <= max ? n : null; };
  const OVERPROMISE = /(guarantee[ds]?|assured|sure|siguradong)\s*(fda\s*|lto\s*|bir\s*|dti\s*|sec\s*|permit\s*|license\s*|licence\s*)*(approv|pass|release)|(100\s*(%|percent)|one hundred percent)\s*(customer\s*|client\s*)?(satisf|approv)|satisfaction\s*(is\s*)?(guarantee|assured)|money\s*back\s*guarantee/i;

  /** The form's draft in the database's shape (same rules as lib/services.ts), for the preview and the checklist. */
  const toDetail = (d) => {
    const lo = toCentavos(d.priceMin);
    const hi = toCentavos(d.priceMax);
    const tMin = int(d.timelineMin, 1, 365);
    const tMax = int(d.timelineMax, 1, 365);
    const mode = MODES.some(([id]) => id === d.mode) ? d.mode : "either";
    return {
      service_kind: (d.serviceKind || "").trim(), service_category: d.category || null, scope_summary: (d.scope || "").trim(),
      deliverables: lines(d.deliverables), exclusions: (d.exclusions || "").trim() || null, needs: (d.needs || []).slice(0, 4),
      price_min_centavos: lo ?? hi, price_max_centavos: hi, timeline_min_days: tMin, timeline_max_days: tMax ?? tMin,
      client_provides: lines(d.clientProvides), delivery_mode: mode, nationwide: d.nationwide === true,
      areas_psgc: d.nationwide || mode === "online" ? [] : (d.areas || []).map((a) => a.code), free_consult: d.freeConsult === true,
    };
  };
  const missing = (s, extra = "") => [
    !s.service_category && "service category", !s.deliverables.length && "what you deliver", !s.exclusions && "what is not included",
    s.price_min_centavos == null && "price range", s.timeline_max_days == null && "timeline", !s.client_provides.length && "what the client must provide",
    !s.needs.length && "journey steps", s.delivery_mode !== "online" && !s.nationwide && !s.areas_psgc.length && "where you work",
    OVERPROMISE.test([extra, s.scope_summary, s.exclusions, ...s.deliverables].join(" ")) && "no promise of an approval or 100% satisfaction",
  ].filter(Boolean);
  const BASICS = 8;

  /** A row from /api/services/packages back into the form's draft. */
  const fromRow = (l) => {
    const s = sOf(l);
    const pesos = (c) => (c == null ? "" : String(Number(c) / 100));
    return {
      id: l.id, status: l.status, savedAt: l.updated_at,
      draft: {
        title: l.title || "", summary: l.summary || "", serviceKind: s.service_kind || "", category: s.service_category || "",
        scope: s.scope_summary || "", deliverables: (s.deliverables || []).join("\n"), exclusions: s.exclusions || "",
        priceMin: pesos(s.price_min_centavos), priceMax: pesos(s.price_max_centavos), timelineMin: s.timeline_min_days ?? "", timelineMax: s.timeline_max_days ?? "",
        clientProvides: (s.client_provides || []).join("\n"), needs: s.needs || [], mode: s.delivery_mode || "either", nationwide: !!s.nationwide,
        areas: (s.areas_psgc || []).map((code) => ({ code, name: areaName(code) })), freeConsult: !!s.free_consult,
        business: l.organization_ref ? { id: l.organization_ref, name: l.organization_name } : null,
      },
      review: (l.listing_reviews || []).slice().sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)))[0] || null,
    };
  };

  const fid = (name) => `sv-${name.replace(/\W/g, "-")}`;
  const field = (name, lab, { hint = "", inputmode, rows = 0, prefix = "", placeholder = "", maxlength = 0 } = {}) => {
    const v = form.draft[name] ?? "";
    const id = fid(name);
    const by = hint ? ` aria-describedby="${id}-hint"` : "";
    const max = maxlength ? ` maxlength="${maxlength}"` : "";
    const control = rows
      ? `<textarea id="${id}" name="${name}" rows="${rows}"${by}${max} placeholder="${esc(placeholder)}">${esc(v)}</textarea>`
      : `<input id="${id}" name="${name}" value="${esc(v)}"${inputmode ? ` inputmode="${inputmode}"` : ""}${by}${max} placeholder="${esc(placeholder)}" autocomplete="off">`;
    return `<div class="nd-fr-field"><label for="${id}">${lab}</label>${hint ? `<p class="nd-fr-hint" id="${id}-hint">${hint}</p>` : ""}${prefix ? `<div class="nd-fr-prefix"><span aria-hidden="true">${prefix}</span>${control}</div>` : control}</div>`;
  };
  const select = (name, lab, list, hint = "") => {
    const id = fid(name);
    return `<div class="nd-fr-field"><label for="${id}">${lab}</label>${hint ? `<p class="nd-fr-hint" id="${id}-hint">${hint}</p>` : ""}<select id="${id}" name="${name}"${hint ? ` aria-describedby="${id}-hint"` : ""}>${options(list, form.draft[name] || "", "Choose one")}</select></div>`;
  };
  const section = (n, title, body) => `<section class="nd-sp-section" aria-labelledby="sv-sec-${n}"><h2 id="sv-sec-${n}" class="nd-sp-section-title"><span class="nd-fr-step-n" aria-hidden="true">${n}</span>${title}</h2>${body}</section>`;
  const checklist = () => {
    const gaps = missing(toDetail(form.draft), `${form.draft.title || ""} ${form.draft.summary || ""}`);
    const done = BASICS - gaps.filter((g) => !/^no promise/.test(g)).length;
    return gaps.length
      ? `<div class="nd-fr-note" role="status"><p><strong>${done} of ${BASICS} basics done.</strong> Still needed before review: ${gaps.map(esc).join(", ")}.</p></div>`
      : `<div class="nd-fr-note nd-fr-note-ok" role="status"><p><strong>All ${BASICS} basics are done.</strong> Send it for review. A reviewer checks it before members see it.</p></div>`;
  };
  const statusBox = () => {
    if (!form.id) return "";
    const note = form.review?.status === "changes_requested" && form.review.decision_note ? `<p class="nd-fr-hint">Reviewer asked: ${esc(form.review.decision_note)}</p>` : "";
    return `<div class="nd-fr-note" role="status"><p>Status: <span class="nd-fr-status nd-fr-status-${esc(form.status)}">${esc(LISTING_STATUS[form.status] || form.status)}</span></p>${note}`
      + (form.status === "published" ? `<a class="nd-fr-link" href="#/services/${encodeURIComponent(form.id)}">See how members see it</a>` : "")
      + (form.status !== "draft" ? `<p class="nd-fr-hint">To change it, move it back to draft. It will need a new review.</p><button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-sv-edit>Move back to draft</button>` : "") + `</div>`;
  };
  const areaChips = () => (form.draft.areas || []).length
    ? `<ul class="nd-sp-chips" aria-label="Areas you chose">${form.draft.areas.map((a, i) => `<li><span>${esc(a.name || areaName(a.code))}</span><button type="button" class="nd-sp-chip-x" data-nd-sv-remove-area="${i}" aria-label="Remove ${esc(a.name || areaName(a.code))}">✕</button></li>`).join("")}</ul>`
    : `<p class="nd-fr-hint">No areas yet.</p>`;

  const formBody = () => {
    const d = form.draft;
    const locked = form.status !== "draft";
    const needs = d.needs || [];
    return statusBox() + `<div data-nd-sv-check>${checklist()}</div>`
      + `<form class="nd-fr-form" data-nd-sv-form novalidate><fieldset class="nd-fr-body"${locked ? " disabled" : ""}><legend class="sr-only">Your service package</legend>`
      + section(1, "About the package", `<div data-nd-sv-flame>${signedIn() ? `<p class="nd-fr-hint">Looking for your service offers on FLAME PH…</p>` : ""}</div>`
        + field("title", "Package name", { hint: "Say the result, for example \"Bookkeeping clean-up before a sale\" or \"FDA LTO paperwork for a small food maker\".", maxlength: 120 })
        + field("serviceKind", "What you do", { hint: "For example: Accountant (CPA), Lawyer, Graphic designer, Food safety consultant.", maxlength: 80 })
        + select("category", "Kind of service", CATEGORIES)
        + field("summary", "Short description (optional)", { rows: 2, hint: "Who it is for, in one or two sentences.", maxlength: 600 }))
      + section(2, "Scope", field("scope", "What the package covers", { rows: 4, hint: "The steps you will do, in plain words. Never promise an approval from a government office or \"100% satisfaction\".", maxlength: 1500 })
        + field("deliverables", "What the client receives", { rows: 3, hint: "One per line. For example: Monthly ledger for 12 months.", maxlength: 4000 })
        + field("exclusions", "What is not included", { rows: 3, hint: "For example: government fees, audits, printing, extra revisions.", maxlength: 1500 }))
      + section(3, "Price and timeline", `<fieldset class="nd-fr-pair"><legend>Price range for the whole package</legend><p class="nd-fr-hint">In pesos. Write one number in "From" if the price is fixed.</p><div class="nd-fr-pair-row">${field("priceMin", "From", { inputmode: "decimal", prefix: "₱", placeholder: "15000" })}${field("priceMax", "Up to", { inputmode: "decimal", prefix: "₱", placeholder: "25000" })}</div></fieldset>`
        + `<fieldset class="nd-fr-pair"><legend>How long it takes, in days</legend><p class="nd-fr-hint">From the day the client gives you what you need.</p><div class="nd-fr-pair-row">${field("timelineMin", "Shortest", { inputmode: "numeric", placeholder: "7" })}${field("timelineMax", "Longest", { inputmode: "numeric", placeholder: "14" })}</div></fieldset>`
        + `<label class="nd-fr-check"><input type="checkbox" name="freeConsult"${d.freeConsult ? " checked" : ""}><span>The first consult is free</span></label>`)
      + section(4, "What the client must provide", field("clientProvides", "Documents, access or information you need", { rows: 3, hint: "One per line. For example: Sales receipts or POS reports.", maxlength: 4000 }))
      + section(5, "Where it helps, and where you work", `<fieldset class="nd-sv-needs-pick"><legend>Show it in these journey steps</legend><p class="nd-fr-hint">Pick up to 4. Members see your package at that step.</p>${NEEDS.map(([id, t, who]) => `<label class="nd-fr-check"><input type="checkbox" name="needs" value="${id}"${needs.includes(id) ? " checked" : ""}><span>${esc(t)} <small>${esc(who)}</small></span></label>`).join("")}</fieldset>`
        + select("mode", "How you work", MODES)
        + `<div class="nd-sv-where"${(d.mode || "either") === "online" ? " hidden" : ""}><label class="nd-fr-check"><input type="checkbox" name="nationwide"${d.nationwide ? " checked" : ""}><span>I go anywhere in the Philippines</span></label>`
        + `<div class="nd-sp-areas"${d.nationwide ? " hidden" : ""}><div class="nd-fr-field"><label for="sv-area-pick">Add a region or province</label><div class="nd-sp-add-row"><select id="sv-area-pick"><option value="">Choose an area</option>${areaOptions()}</select><button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-sv-add-area>Add</button></div></div>${areaChips()}</div></div>`)
      + `</fieldset><p class="nd-fr-saved" data-nd-sv-saved aria-live="polite">${form.savedAt ? "Saved on this device." : ""}</p>`
      + `<div data-nd-sv-server role="status" aria-live="polite"></div>`
      + (locked ? "" : `<div class="nd-fr-actions"><button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-sv-save>Save draft</button><button type="button" class="nd-fr-btn" data-nd-sv-submit>Send for review</button></div>`)
      + `</form>`
      + `<details class="nd-sp-preview"><summary>Preview: how members will see it</summary>${packageCard(toDetail(form.draft), { heading: d.title || "Your package", headingLevel: 3 })}</details>`;
  };
  const rerender = () => {
    const root = document.querySelector("[data-nd-sv-root]");
    if (!root) return;
    const y = window.scrollY;
    root.innerHTML = formBody();
    showFlame();
    window.scrollTo(0, y);
  };

  const packagePage = (q) => {
    const p = new URLSearchParams(q);
    const need = filtersFrom(q).need;
    form = loadForm();
    if (p.get("new") === "1" || (p.get("id") && p.get("id") !== form.id) || (!form.id && need && !(form.draft.needs || []).length && !form.draft.title)) form = blank(need);
    if (p.get("new") === "1") keepForm();
    setTimeout(() => { showFlame(); hydratePackage(isId(p.get("id")) ? p.get("id") : null); }, 0);
    return pageHead(`<a href="#/pro">My service packages</a>`, "Offer professional services · Qualify", form.id ? "Edit your service package" : "Publish a service package", "A fixed scope helps members say yes: what is included, what is not, the price range, the timeline and what they must provide. Everything you type is saved on this device as you go.")
      + `<section class="section nd-fr-wrap"><div class="container nd-fr-narrow">${signedIn() ? "" : signInPrompt("fill in from FLAME PH and send your package for review")}<div data-nd-sv-root>${formBody()}</div>`
      + `<p class="nd-fr-advice">Members pay you directly. NegosyoDepot never holds money and does not check your licence in this step. Show your PRC or other licence to clients who ask.</p></div></section>`;
  };

  // FLAME PH service offers (accredited service providers): pick a package to fill in the form.
  let flameOffers = null;
  const showFlame = () => {
    const box = document.querySelector("[data-nd-sv-flame]");
    if (!box) return;
    const pkgs = (flameOffers || []).flatMap((o) => o.packages.map((p) => ({ o, p })));
    if (!pkgs.length) { box.innerHTML = ""; return; }
    box.innerHTML = `<fieldset class="nd-fr-flame"><legend>Fill in from your FLAME PH service offer</legend><p class="nd-fr-hint">FLAME PH selected these packages from your accredited service offer. Choose one to fill in the fields below. You can change anything after. Nothing is copied to NegosyoDepot until you save.</p><div class="nd-fr-flame-list">${pkgs.map(({ o, p }, i) => `<button type="button" class="nd-fr-flame-pick" data-nd-sv-flame-pick="${i}"><strong>${esc(p.name)}</strong><span>${esc(o.title || label(CATEGORIES, o.category) || "")}</span></button>`).join("")}</div></fieldset>`;
  };
  /** Same mapping as draftFromFlame() in lib/services.ts. */
  const pickFlame = ({ o, p }) => {
    const per = p.rateBasis === "package";
    const low = per ? p.memberRate : p.memberRate * p.minUnits;
    const high = p.normalRate != null ? (per ? p.normalRate : p.normalRate * p.minUnits) : null;
    const d = form.draft;
    Object.assign(d, {
      title: p.name.slice(0, 120), serviceKind: (o.profession || d.serviceKind || "").slice(0, 80), category: o.category || d.category,
      summary: d.summary || p.description || "", scope: p.scope.slice(0, 1500),
      deliverables: (p.milestones.length ? p.milestones : p.acceptanceCriteria ? [p.acceptanceCriteria] : []).join("\n"),
      exclusions: p.exclusions || d.exclusions || "", priceMin: low ? String(Math.round(low)) : "", priceMax: high && high > low ? String(Math.round(high)) : "",
      timelineMax: p.durationDays ? String(Math.min(p.durationDays, 365)) : d.timelineMax,
      mode: o.serviceMode === "onsite" ? "on_site" : o.serviceMode === "remote" ? "online" : "either",
      freeConsult: o.freeTrial === "free_consultation" || o.freeTrial === "both",
    });
    keepForm();
    rerender();
    say(`Filled in from ${p.name}`);
  };
  const hydratePackage = async (wantId) => {
    if (!signedIn()) return;
    const [offers, mine] = await Promise.all([api("/api/services/flame-offers"), api("/api/services/packages")]);
    flameOffers = Array.isArray(offers.body?.offers) ? offers.body.offers : [];
    const rows = Array.isArray(mine.body?.listings) ? mine.body.listings : [];
    const row = rows.find((r) => r.id === (wantId || form.id));
    if (row) {
      const local = form.id === row.id && form.status === "draft" && row.status === "draft" && form.savedAt && form.savedAt > row.updated_at;
      if (!local) { form = { ...blank(), ...fromRow(row) }; write(DRAFT_KEY, form); } else form.review = fromRow(row).review;
    }
    rerender();
  };

  const readForm = (el) => {
    const d = form.draft;
    d.needs = [...el.querySelectorAll('input[name="needs"]:checked')].map((c) => c.value).slice(0, 4);
    el.querySelectorAll("input[name], select[name], textarea[name]").forEach((c) => {
      if (c.name === "needs") return;
      d[c.name] = c.type === "checkbox" ? c.checked : c.value;
    });
  };
  const sendPackage = async (action) => {
    const box = document.querySelector("[data-nd-sv-server]");
    if (!signedIn()) { box.innerHTML = signInPrompt("save your package on NegosyoDepot"); return; }
    box.innerHTML = `<p class="nd-fr-hint">${action === "submit" ? "Sending for review…" : "Saving…"}</p>`;
    const { status, body } = await api("/api/services/packages", { method: "POST", body: JSON.stringify({ id: form.id, draft: form.draft, action }) });
    if (body?.configured === false) { box.innerHTML = `<div class="nd-fr-note"><p>Saved on this device. Service packages open when NegosyoDepot's database is switched on.</p></div>`; return; }
    if (status === 200 && body?.id) {
      form.id = body.id;
      form.status = body.status || "draft";
      keepForm();
      rerender();
      const msg = document.querySelector("[data-nd-sv-server]");
      if (msg) msg.innerHTML = action === "submit" ? `<div class="nd-fr-note nd-fr-note-ok"><p><strong>Sent for review.</strong> A reviewer checks your package before members see it.</p></div>` : `<div class="nd-fr-note nd-fr-note-ok"><p>Draft saved.${body.missing?.length ? ` Still needed before review: ${body.missing.map(esc).join(", ")}.` : ""}</p></div>`;
      say(action === "submit" ? "Sent for review" : "Draft saved");
      return;
    }
    const errs = [body?.error, ...(body?.errors || [])].filter(Boolean);
    box.innerHTML = `<div class="nd-fr-note nd-fr-note-warn" role="alert"><p>${esc(errs.join(" ") || "Could not save. Please try again.")}</p></div>`;
  };

  const proPage = () => {
    setTimeout(async () => {
      const box = document.querySelector("[data-nd-sv-mine]");
      if (!box || !signedIn()) return;
      const [{ body }, inbox] = await Promise.all([api("/api/services/packages"), api("/api/services/consults?view=inbox")]);
      if (!document.contains(box)) return;
      if (body?.configured === false) { box.innerHTML = `<div class="nd-fr-note"><p>Your draft is saved on this device. Service packages open when NegosyoDepot's database is switched on.</p></div>`; return; }
      const rows = Array.isArray(body?.listings) ? body.listings : null;
      if (!rows) { box.innerHTML = `<div class="nd-fr-note nd-fr-note-warn" role="alert"><p>${esc(body?.error || "Could not load your packages. Please try again.")}</p></div>`; return; }
      const consults = Array.isArray(inbox.body?.consults) ? inbox.body.consults : [];
      const waiting = consults.filter((c) => c.status === "open").length;
      write(CONSULT_KEY, { ...read(CONSULT_KEY, {}), inboxOpen: waiting, published: rows.filter((r) => r.status === "published").length, at: new Date().toISOString() });
      box.innerHTML = (waiting ? `<div class="nd-fr-note nd-fr-note-ok"><p><strong>${waiting} ${waiting === 1 ? "member is" : "members are"} waiting for your answer.</strong></p><a class="nd-fr-btn" href="#/consults">Open consult requests</a></div>` : "")
        + (rows.length
          ? `<ul class="nd-fb-inq">${rows.map((l) => `<li><article class="nd-fr-lead-detail" aria-labelledby="svm-${esc(l.id)}"><h2 id="svm-${esc(l.id)}">${esc(l.title)}</h2><p><span class="nd-fr-status nd-fr-status-${esc(l.status)}">${esc(LISTING_STATUS[l.status] || l.status)}</span> · ${esc(priceText(sOf(l)))}</p><p class="nd-fr-link-row"><a class="nd-fr-link" href="#/pro/package?id=${encodeURIComponent(l.id)}">Edit</a>${l.status === "published" ? `<a class="nd-fr-link" href="#/services/${encodeURIComponent(l.id)}">See it as members do</a>` : ""}</p></article></li>`).join("")}</ul>`
          : `<div class="nd-fr-note"><p>You have no packages on NegosyoDepot yet.</p></div>`);
    }, 0);
    return pageHead("My service packages", "Offer professional services · Discover", "My service packages", "Publish fixed-scope packages. Members see them in the journey step where they need help, and ask you for a consult.")
      + `<section class="section nd-fr-wrap"><div class="container nd-fr-narrow">${signedIn() ? "" : signInPrompt("publish service packages")}`
      + `<div data-nd-sv-mine>${signedIn() ? `<p class="nd-fr-hint">Loading…</p>` : ""}</div>`
      + `<div class="nd-fr-actions"><a class="nd-fr-btn nd-fr-btn-soft" href="#/consults">Consult requests</a><a class="nd-fr-btn" href="#/pro/package?new=1">Publish a package</a></div>`
      + `<p class="nd-fr-advice">Accredited by FLAME PH? Your accredited service offer can fill in the package for you. Accreditation itself happens on flameph.org; NegosyoDepot only shows the label FLAME PH sends.</p></div></section>`;
  };

  // =============================================================================================================
  // #/consults and #/consults/<id>: requests and private threads
  // =============================================================================================================
  const viewOf = () => (new URLSearchParams(query()).get("view") === "sent" ? "sent" : "inbox");
  const consultFacts = (c, view) => `<dl class="nd-fr-facts nd-fr-facts-tight">`
    + `<div><dt>Package</dt><dd>${esc(c.listing_title)}</dd></div>`
    + (c.need ? `<div><dt>Journey step</dt><dd>${esc(needTitle(c.need))}</dd></div>` : "")
    + `<div><dt>Asked</dt><dd>${esc(day(c.created_at))}</dd></div>`
    + `<div><dt>Meet</dt><dd>${esc(label(MODES, c.preferred_mode))}${c.area_psgc ? `, ${esc(areaName(c.area_psgc))}` : ""}</dd></div>`
    + (view === "inbox" && c.contact_note ? `<div><dt>How to reach the member</dt><dd>${esc(c.contact_note)}</dd></div>` : "")
    + `<div><dt>Status</dt><dd><span class="nd-fr-status nd-sv-status-${esc(c.status)}">${esc(CONSULT_STATUS[c.status] || c.status)}</span></dd></div></dl>`;
  const consultItem = (view) => (c) => `<li><article class="nd-fr-lead-detail" aria-labelledby="svc-${esc(c.id)}"><h2 id="svc-${esc(c.id)}"><a href="#/consults/${encodeURIComponent(c.id)}?view=${view}">${esc(c.listing_title)}</a></h2>${consultFacts(c, view)}`
    + `<p class="nd-fr-hint">${Number(c.message_count) || 0} ${Number(c.message_count) === 1 ? "message" : "messages"}</p></article></li>`;
  const consultsPage = () => {
    const view = viewOf();
    setTimeout(async () => {
      const box = document.querySelector("[data-nd-sv-consults]");
      if (!box || !signedIn()) return;
      const { body } = await api(`/api/services/consults?view=${view}`);
      if (!document.contains(box)) return;
      if (body?.configured === false) { box.innerHTML = `<div class="nd-fr-note"><p>Consult requests open when NegosyoDepot's database is switched on.</p></div>`; return; }
      const rows = Array.isArray(body?.consults) ? body.consults : null;
      if (!rows) { box.innerHTML = `<div class="nd-fr-note nd-fr-note-warn" role="alert"><p>${esc(body?.error || "Could not load your consults. Please try again.")}</p></div>`; return; }
      write(CONSULT_KEY, { ...read(CONSULT_KEY, {}), ...(view === "inbox" ? { inboxOpen: rows.filter((c) => c.status === "open").length } : { sentLive: rows.filter((c) => ["open", "talking", "agreed"].includes(c.status)).length }), at: new Date().toISOString() });
      box.innerHTML = rows.length
        ? `<ul class="nd-fb-inq">${rows.map(consultItem(view)).join("")}</ul>`
        : view === "inbox"
          ? `<div class="nd-fr-note"><p>No consult requests yet. Members can ask once your package is published.</p><a class="nd-fr-btn" href="#/pro">My service packages</a></div>`
          : `<div class="nd-fr-note"><p>You have not asked a professional yet.</p><a class="nd-fr-btn" href="#/services">Find a professional</a></div>`;
    }, 0);
    const tab = (v, l) => `<a class="nd-sp-tab" href="#/consults${v === "sent" ? "?view=sent" : ""}"${view === v ? ' aria-current="page"' : ""}>${l}</a>`;
    return pageHead(`<a href="#/services">Professionals</a> / Consults`, view === "inbox" ? "Offer professional services · Connect" : "Get help · Connect", "Consult requests", "Each consult is a private conversation between a member and a professional.")
      + `<section class="section nd-fr-wrap"><div class="container nd-fr-narrow"><nav class="nd-sp-tabs" aria-label="Consults">${tab("inbox", "Received")}${tab("sent", "Sent")}</nav>`
      + `<div data-nd-sv-consults>${signedIn() ? `<p class="nd-fr-hint">Loading…</p>` : signInPrompt("see your consults")}</div>`
      + `<p class="nd-fr-advice">Agree on the scope, price and timeline in writing. Payments happen directly between the member and the professional. NegosyoDepot never holds money.</p></div></section>`;
  };

  // Chat words and Translate (FLAME PH Chat, Phase 6, public/chat-language.js): the other side's messages get a Translate button.
  const cw = (key, en) => (window.NDChat ? window.NDChat.t(key) : en);
  const thread = (msgs, mine) => (msgs.length
    ? `<ol class="nd-rq-thread">${msgs.map((m) => `<li class="${m.author_side === mine ? "is-mine" : ""}"><p class="nd-rq-who">${m.author_side === mine ? esc(cw("chat.you", "You")) : m.author_side === "client" ? "Member" : "Professional"} · ${esc(day(m.created_at))}</p><p>${esc(m.body)}</p>${m.author_side === mine ? "" : (window.NDScam ? window.NDScam.note(m.body) : "") + (window.NDChat ? window.NDChat.translateButton("consult", m.id) : "")}</li>`).join("")}</ol>`
    : `<p class="nd-fr-hint">${esc(cw("chat.no_messages_yet", "No messages yet."))}</p>`);
  let current = null;
  const threadPage = (id) => {
    const view = viewOf();
    const mine = view === "inbox" ? "provider" : "client";
    const load1 = async () => {
      const box = document.querySelector("[data-nd-sv-thread]");
      if (!box || !signedIn()) return;
      const [list, msgs] = await Promise.all([api(`/api/services/consults?view=${view}`), api(`/api/services/messages?consult=${encodeURIComponent(id)}`), window.NDChat?.ready]);
      if (!document.contains(box)) return;
      if (list.body?.configured === false) { box.innerHTML = `<div class="nd-fr-note"><p>Consults open when NegosyoDepot's database is switched on.</p></div>`; return; }
      const c = (Array.isArray(list.body?.consults) ? list.body.consults : []).find((x) => x.id === id);
      if (!c) { box.innerHTML = `<div class="nd-fr-note"><p>This consult could not be found.</p><a class="nd-fr-link" href="#/consults${view === "sent" ? "?view=sent" : ""}">Back to consults</a></div>`; return; }
      current = { c, view };
      const live = !["declined", "closed"].includes(c.status);
      const h1 = document.querySelector("#main h1");
      if (h1) h1.textContent = c.listing_title;
      box.innerHTML = consultFacts(c, view)
        + `<section aria-labelledby="sv-th-h"><h2 id="sv-th-h" class="nd-rq-h">Conversation</h2>`
        + (window.NDChat ? window.NDChat.picker() : "")
        + `<ol class="nd-rq-thread"><li class="${mine === "client" ? "is-mine" : ""}"><p class="nd-rq-who">${mine === "client" ? esc(cw("chat.you", "You")) : "Member"} · ${esc(day(c.created_at))}</p><p>${esc(c.about)}</p></li></ol>`
        + (Array.isArray(msgs.body?.messages) ? thread(msgs.body.messages, mine) : `<p class="nd-fr-hint">${esc(msgs.body?.error || "Could not load the messages.")}</p>`)
        + (live ? `<form class="nd-fr-form" data-nd-sv-msg-form><div class="nd-fr-field"><label for="svMsg">${esc(cw("chat.your_message", "Your message"))}</label><textarea id="svMsg" name="body" rows="3" maxlength="1000" required></textarea></div><p class="nd-fr-saved" data-nd-sv-msg role="status" aria-live="polite"></p><button type="submit" class="nd-fr-btn">${esc(cw("chat.send", "Send"))}</button></form>` : `<p class="nd-fr-note">This consult is ${esc((CONSULT_STATUS[c.status] || c.status).toLowerCase())}. Ask again from the package if you still need help.</p>`)
        + `</section>`
        + (live ? `<div class="nd-sv-thread-actions">${view === "inbox" && ["open", "talking"].includes(c.status) ? `<button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-sv-status="agreed">We agreed to go ahead</button><button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-sv-status="declined">Decline</button>` : ""}<button type="button" class="nd-fr-link" data-nd-sv-status="closed">${c.status === "agreed" ? "Mark the work as done and close" : "Close this consult"}</button></div>` : "")
        + `<p class="nd-fr-link-row"><a class="nd-fr-link" href="#/services/${encodeURIComponent(c.listing_id)}">See the package</a><a class="nd-fr-link" href="#/consults${view === "sent" ? "?view=sent" : ""}">All consults</a></p>`;
    };
    setTimeout(load1, 0);
    return pageHead(`<a href="#/consults${view === "sent" ? "?view=sent" : ""}">Consults</a>`, view === "inbox" ? "Offer professional services · Deal" : "Get help · Deal", "Consult", "Only you and the other member see this conversation. Agree on the work and the price in writing; pay each other directly.")
      + `<section class="section nd-fr-wrap"><div class="container nd-fr-narrow"><div data-nd-sv-thread>${signedIn() ? `<p class="nd-fr-hint">Loading…</p>` : signInPrompt("see this consult")}</div>`
      + `<p class="nd-fr-advice">${esc(ADVICE)}</p></div></section>`;
  };

  // ---- Routing, and the packages inside other journeys ----
  const SLOTS = [
    [(p) => p === "/sell", ["prepare_records", "review_contract"]],
    [(p) => p.startsWith("/deal-room/"), ["prepare_records", "review_contract"]],
    [(p) => p === "/franchisor" || p === "/franchisor/listing", ["operations_manual", "review_contract"]],
    [(p) => p.startsWith("/franchise/listing/"), ["review_contract"]],
    [(p) => p === "/supplier", () => (["food-and-beverage", "coffee-and-tea", "health-and-beauty", ""].includes(read("nd_supplier_profile_v1", null)?.draft?.category || "") ? ["fda_lto", "packaging_design"] : ["packaging_design"])],
  ];
  const slotFor = (path) => { const hit = SLOTS.find(([test]) => test(path)); if (!hit) return ""; setTimeout(fillSlots, 0); return slot(typeof hit[1] === "function" ? hit[1]() : hit[1]); };

  const previousInfoPage = infoPage;
  window.infoPage = function servicesOrInfoPage(path) {
    if (path === "/services") { setTimeout(async () => { await load(); renderResults(); }, 0); return browsePage(query()); }
    if (path.startsWith("/services/")) return detailPage(decodeURIComponent(path.split("/")[2] || ""));
    if (path === "/pro") return proPage();
    if (path === "/pro/package") return packagePage(query());
    if (path === "/consults") return consultsPage();
    if (path.startsWith("/consults/")) return threadPage(decodeURIComponent(path.split("/")[2] || ""));
    return previousInfoPage(path) + slotFor(path);
  };
  // The newbie journey's business finder and the grow page get their steps too.
  if (typeof finder === "function") { const prev = finder; window.finder = function finderWithServices() { setTimeout(fillSlots, 0); return prev() + slot(["register_business"], { title: "Get help before you start" }); }; }
  if (typeof grow === "function") { const prev = grow; window.grow = function growWithServices() { setTimeout(fillSlots, 0); return prev() + slot(["marketing_launch", "it_setup"], { title: "Get help to grow" }); }; }

  // ---- Events ----
  let saveTimer = null;
  document.addEventListener("input", (e) => {
    const f = e.target.closest?.("[data-nd-sv-form]");
    if (!f || !form) return;
    readForm(f);
    if (e.target.name === "needs" && form.draft.needs.length >= 4) f.querySelectorAll('input[name="needs"]:not(:checked)').forEach((c) => { c.disabled = true; });
    else if (e.target.name === "needs") f.querySelectorAll('input[name="needs"]').forEach((c) => { c.disabled = false; });
    if (e.target.name === "mode") { const w = f.querySelector(".nd-sv-where"); if (w) w.hidden = e.target.value === "online"; }
    if (e.target.name === "nationwide") { const a = f.querySelector(".nd-sp-areas"); if (a) a.hidden = e.target.checked; }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      keepForm();
      const s = document.querySelector("[data-nd-sv-saved]"); if (s) s.textContent = "Saved on this device.";
      const c = document.querySelector("[data-nd-sv-check]"); if (c) c.innerHTML = checklist();
      const pv = document.querySelector(".nd-sp-preview"); if (pv) pv.innerHTML = `<summary>Preview: how members will see it</summary>${packageCard(toDetail(form.draft), { heading: form.draft.title || "Your package", headingLevel: 3 })}`;
    }, 300);
  });
  document.addEventListener("change", (e) => {
    if (e.target.closest?.("[data-nd-sv-form]") && (e.target.tagName === "SELECT" || e.target.type === "checkbox")) e.target.dispatchEvent(new Event("input", { bubbles: true }));
  });

  // After sending a message the page is drawn again. Keep the conversation on screen: bring the write box back to the middle
  // of the screen, with the newest messages just above it, instead of leaving the screen down at the footer (owner, 22 Dec 2026).
  const keepChatInView = (oldForm) => {
    const started = Date.now();
    const look = () => {
      const f = document.querySelector("[data-nd-sv-msg-form]");
      if (f && f !== oldForm && document.contains(f)) { f.scrollIntoView({ block: "center" }); return; }
      if (Date.now() - started < 5000) setTimeout(look, 100);
    };
    setTimeout(look, 50);
  };

  document.addEventListener("submit", async (e) => {
    if (e.target.closest?.("[data-nd-sv-form]")) { e.preventDefault(); return; }
    const ff = e.target.closest?.("[data-nd-sv-filters]");
    if (ff) {
      e.preventDefault();
      const d = new FormData(ff);
      const next = { q: String(d.get("q") || "").trim().slice(0, 80), need: String(d.get("need") || ""), category: String(d.get("category") || ""), online: d.get("online") === "1", area: String(d.get("area") || "") };
      ff.closest("dialog")?.close();
      location.hash = `/services${toQuery(next)}`;
      return;
    }
    const af = e.target.closest?.("[data-nd-sv-ask-form]");
    if (af) {
      e.preventDefault();
      const d = new FormData(af);
      const msg = af.querySelector("[data-nd-sv-ask-msg]");
      const code = String(d.get("areaCode") || "");
      const about = String(d.get("about") || "").trim();
      if (about.length < 10) { msg.textContent = "Tell the professional what you need in a sentence or two."; af.querySelector("#svAskAbout").focus(); return; }
      msg.textContent = "Sending…";
      const { status, body } = await api("/api/services/consults", { method: "POST", body: JSON.stringify({ listingId: af.dataset.id, need: af.dataset.need || undefined, about, mode: d.get("mode"), areaCode: code || undefined, areaName: code ? areaName(code) : undefined, contact: d.get("contact") }) });
      if (status === 201) {
        const id = body?.consult?.id;
        af.outerHTML = `<div class="nd-fr-note nd-fr-note-ok" role="status"><p><strong>Sent.</strong> The professional answers in your private conversation. Do not pay before the scope, price and timeline are in writing.</p>${id ? `<a class="nd-fr-btn" href="#/consults/${encodeURIComponent(id)}?view=sent">Open the conversation</a>` : ""}</div>`;
        write(CONSULT_KEY, { ...read(CONSULT_KEY, {}), sentLive: (Number(read(CONSULT_KEY, {})?.sentLive) || 0) + 1 });
        say("Consult request sent");
      } else msg.textContent = body?.configured === false ? "Consults open when NegosyoDepot's database is switched on." : body?.error || (body?.errors || []).join(" ") || "Could not send. Please try again.";
      return;
    }
    const mf = e.target.closest?.("[data-nd-sv-msg-form]");
    if (mf && current) {
      e.preventDefault();
      const msg = mf.querySelector("[data-nd-sv-msg]");
      const text = String(new FormData(mf).get("body") || "").trim();
      if (!text) { msg.textContent = "Write a message first."; return; }
      msg.textContent = "Sending…";
      const { status, body } = await api("/api/services/messages", { method: "POST", body: JSON.stringify({ consultId: current.c.id, body: text }) });
      if (status === 201) { say("Sent"); window.NDChatSound?.play("sent"); keepChatInView(mf); if (typeof page === "function") page(); }
      else msg.textContent = body?.error || (body?.errors || []).join(" ") || "Could not send. Please try again.";
    }
  });

  document.addEventListener("click", async (e) => {
    const t = e.target;
    // Package form
    if (t.closest?.("[data-nd-sv-add-area]") && form) {
      const sel = document.getElementById("sv-area-pick");
      const code = sel?.value;
      if (!code) { say("Choose an area first"); sel?.focus(); return; }
      const list = form.draft.areas || [];
      if (!list.some((a) => a.code === code)) form.draft.areas = [...list, { code, name: areaName(code) }].slice(0, 100);
      keepForm(); rerender();
      document.getElementById("sv-area-pick")?.focus();
      say(`Added ${areaName(code)}`);
      return;
    }
    const rmA = t.closest?.("[data-nd-sv-remove-area]");
    if (rmA && form) { form.draft.areas = (form.draft.areas || []).filter((_, i) => i !== Number(rmA.dataset.ndSvRemoveArea)); keepForm(); rerender(); document.getElementById("sv-area-pick")?.focus(); return; }
    const fp = t.closest?.("[data-nd-sv-flame-pick]");
    if (fp && flameOffers) { const all = flameOffers.flatMap((o) => o.packages.map((p) => ({ o, p }))); const hit = all[Number(fp.dataset.ndSvFlamePick)]; if (hit) pickFlame(hit); return; }
    if (t.closest?.("[data-nd-sv-save]")) { const f = document.querySelector("[data-nd-sv-form]"); if (f) readForm(f); keepForm(); sendPackage("save"); return; }
    if (t.closest?.("[data-nd-sv-submit]")) {
      const f = document.querySelector("[data-nd-sv-form]"); if (f) readForm(f); keepForm();
      const gaps = missing(toDetail(form.draft), `${form.draft.title || ""} ${form.draft.summary || ""}`);
      if (gaps.length) { document.querySelector("[data-nd-sv-server]").innerHTML = `<div class="nd-fr-note nd-fr-note-warn" role="alert"><p>Finish these first: ${gaps.map(esc).join(", ")}.</p></div>`; return; }
      sendPackage("submit");
      return;
    }
    if (t.closest?.("[data-nd-sv-edit]")) {
      const { status, body } = await api("/api/services/packages", { method: "POST", body: JSON.stringify({ id: form.id, action: "edit" }) });
      if (status === 200) { form.status = "draft"; keepForm(); rerender(); say("Moved back to draft"); }
      else { const box = document.querySelector("[data-nd-sv-server]"); if (box) box.innerHTML = `<div class="nd-fr-note nd-fr-note-warn" role="alert"><p>${esc(body?.error || "Could not change it. Please try again.")}</p></div>`; }
      return;
    }
    // Consult status
    const st = t.closest?.("[data-nd-sv-status]");
    if (st && current) {
      const { status, body } = await api("/api/services/consults", { method: "PATCH", body: JSON.stringify({ id: current.c.id, status: st.dataset.ndSvStatus }) });
      if (status === 200) { say(st.dataset.ndSvStatus === "agreed" ? "Marked as agreed" : st.dataset.ndSvStatus === "declined" ? "Consult declined" : "Consult closed"); if (typeof page === "function") page(); }
      else { const m = document.querySelector("[data-nd-sv-msg]") || st; m.insertAdjacentHTML?.("afterend", `<p class="nd-fr-note nd-fr-note-warn" role="alert">${esc(body?.error || "Could not change it. Please try again.")}</p>`); }
      return;
    }
    // Members
    const open = t.closest?.("[data-nd-sv-open]");
    if (open && window.matchMedia("(min-width:600px)").matches) {
      const x = byId(open.dataset.ndSvOpen);
      const pane = document.querySelector(".nd-fb-detail");
      if (x && pane) {
        e.preventDefault();
        pane.innerHTML = detailBody(x, 2) + actions(x, false, flt?.need || "");
        document.querySelectorAll(".nd-fb-card").forEach((c) => c.toggleAttribute("aria-current", c.dataset.id === x.id));
        pane.querySelector(".nd-fb-detail-title").focus({ preventScroll: true });
      }
      return;
    }
    const ask = t.closest?.("[data-nd-sv-ask]");
    if (ask) { const x = byId(ask.dataset.ndSvAsk); if (x) openDialog(x, ask.dataset.need, ask); return; }
    if (t.closest?.("[data-nd-sv-open-filters]")) { const d = document.querySelector("[data-nd-sv-sheet]"); d._opener = t.closest("button"); d.showModal(); d.querySelector("input, select")?.focus(); return; }
    if (t.closest?.("[data-nd-sv-clear]")) { t.closest("dialog")?.close(); location.hash = `/services${withExamples() ? "?examples=1" : ""}`; return; }
    const dlg = t.closest?.("dialog[data-nd-sv-sheet], dialog[data-nd-sv-dialog]");
    if (dlg && (t === dlg || t.closest("[data-nd-sv-close]"))) dlg.close();
  });
  document.addEventListener("close", (e) => {
    if (e.target.matches?.("dialog[data-nd-sv-sheet], dialog[data-nd-sv-dialog]") && e.target._opener && document.contains(e.target._opener)) e.target._opener.focus();
  }, true);

  window.NDServices = { NEEDS, CATEGORIES, trustLabels, matches, filtersFrom, toQuery, toDetail, missing, packageCard, slot, fillSlots, EXAMPLES };
})();
