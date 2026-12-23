/*
 * Business sale and pasalo, from first look to deal room (uses window.NDFranchise from franchise.js for the shared
 * labels, money, page head and server calls).
 *   #/sell                 Seller step 1: preparation checklist (kept on this device) and the seller's teasers.
 *   #/sell/teaser          Seller step 2: anonymous teaser in five short steps. No name, address or financial records
 *                          in public: category, city or province, revenue band, years, reason and what is included.
 *   #/buy-business         Buyers browse teasers (filters in a bottom sheet below 1024px; list and detail from 600px).
 *   #/buy-business/<id>    One teaser, with "Request the deal room": sign in, accept the NDA in the app, introduce yourself.
 *   #/deal-rooms           Both sides: requests to approve or decline (seller) and the status of each request (buyer).
 *   #/deal-room/<id>       The deal room: shared checklist, private documents (10-minute links), questions and answers,
 *                          offers with amount and terms, and the timeline. Only the seller and an approved buyer.
 * No money moves through NegosyoDepot, and nothing here is legal, tax or investment advice.
 */
(() => {
  const F = window.NDFranchise;
  if (!F || typeof infoPage !== "function") return;
  const { esc, peso, label, read, write, api, signInPrompt, pageHead, CATEGORIES, TIMELINES } = F;
  const PREP_KEY = "nd_sale_prep_v1";
  const DRAFT_KEY = "nd_sale_teaser_v1";
  const SAVED_KEY = "nd_sale_saved";
  const REQUESTED_KEY = "nd_sale_requested";
  const ROOMS_KEY = "nd_sale_rooms_v1";
  const signedIn = () => window.NegosyoDepotAuth?.signedIn === true;
  const say = (text) => { if (typeof toast === "function") toast(text); };
  const list = (key) => { const v = read(key, []); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; };
  const query = () => location.hash.split("?").slice(1).join("?");
  const day = (v) => (v ? new Date(v).toLocaleDateString("en-PH", { year: "numeric", month: "short", day: "numeric" }) : "");
  const when = (v) => (v ? new Date(v).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");

  // ---- Labels ----
  const SALES_BANDS = [["under_50k", "Under ₱50,000 a month"], ["50k_200k", "₱50,000 to ₱200,000 a month"], ["200k_500k", "₱200,000 to ₱500,000 a month"], ["500k_1m", "₱500,000 to ₱1 million a month"], ["1m_3m", "₱1 million to ₱3 million a month"], ["over_3m", "Over ₱3 million a month"], ["not_shared", "Shared only in the deal room"]];
  const EMPLOYEES = [["none", "Owner only"], ["1-4", "1 to 4 staff"], ["5-9", "5 to 9 staff"], ["10-49", "10 to 49 staff"], ["50-99", "50 to 99 staff"], ["100+", "100 or more staff"]];
  const REASONS = [["retiring", "Retiring"], ["relocating", "Moving to another place"], ["new_venture", "Starting something new"], ["health_or_family", "Health or family reasons"], ["partner_exit", "A partner is leaving"], ["not_enough_time", "Not enough time to run it"], ["other", "Other reason"]];
  const BUDGETS = [["under_500k", "Under ₱500,000"], ["500k_1m", "₱500,000 to ₱1 million"], ["1m_3m", "₱1 million to ₱3 million"], ["3m_10m", "₱3 million to ₱10 million"], ["over_10m", "Over ₱10 million"], ["not_shared", "Prefer not to say"]];
  const INCLUDED = ["Equipment and tools", "Stocks and inventory", "Right to the location or lease", "Business name and brand", "Recipes, methods or manuals", "Social media pages and customer list", "Supplier contacts", "Staff willing to stay", "Training from the owner", "Vehicle"];
  const DOC_CATS = [["sales_records", "Sales records"], ["expenses", "Expenses"], ["tax", "Tax filings"], ["permits", "Permits and registration"], ["lease", "Lease"], ["equipment", "Equipment list"], ["staff", "Staff"], ["contracts", "Contracts"], ["debts", "Debts and loans"], ["photos", "Photos"], ["other", "Other"]];
  const STAGES = [["records", "Records"], ["visit", "Visit"], ["terms", "Terms"], ["agreement", "Agreement"], ["handover", "Handover"]];
  const STATUS = { requested: "Waiting for the seller", approved: "Open", declined: "Declined", withdrawn: "Withdrawn", closed: "Closed" };
  const LISTING_STATUS = { draft: "Draft", in_review: "In review", published: "Published", paused: "Paused", closed: "Closed" };
  const ADVICE = "The seller gave these details. NegosyoDepot has not checked them. Look at the records in the deal room, and get independent legal, tax and financial advice before you agree or pay anything.";

  /** Same checks as lib/sale.ts revealing(): words that would let people find the seller. */
  const revealing = (t = "") => [
    /(\+?63|\b0)9\d{2}[\s-]?\d{3}[\s-]?\d{4}\b/.test(t) || /\b\d{3}[\s-]\d{4}\b/.test(t) ? "a phone number" : "",
    /[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(t) ? "an email address" : "",
    /\bhttps?:\/\/|\bwww\.|\b(facebook|fb|instagram|tiktok|shopee|lazada)\.(com|me|ph)\b/i.test(t) ? "a website or social media link" : "",
    /\b\d{1,5}\s+[A-Z][\w.]*(\s+[A-Z][\w.]*)*\s+(St|Street|Ave|Avenue|Road|Rd|Blvd|Boulevard|Drive|Dr)\b\.?/.test(t) || /\b(blk|block|lot|purok)\s*\d+/i.test(t) ? "a street address" : "",
  ].filter(Boolean);
  const toCentavos = (v) => { const n = typeof v === "string" && v.trim() ? Number(v.replace(/[₱,\s]/g, "")) : NaN; return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null; };
  const years = (v) => { const n = typeof v === "string" && v.trim() ? Number(v) : typeof v === "number" ? v : NaN; return Number.isInteger(n) && n >= 0 && n <= 200 ? n : null; };

  /** The form's draft in the database's shape (same rules as lib/sale.ts), for the preview and the missing list. */
  const toTeaser = (d) => ({
    id: "preview", title: (d.title || "").trim() || "Your teaser title", summary: (d.summary || "").trim(), category: d.category || "other", area: (d.areaName || "").trim(),
    s: {
      industry: (d.industry || "").trim(), monthly_sales_band: d.salesBand || null, years_operating: years(d.yearsOperating), employees_band: d.employeesBand || null,
      reason_category: d.reason || null, included_assets: [...(d.included || []), ...((d.includedOther || "").trim() ? [d.includedOther.trim()] : [])],
      asking_price_min_centavos: toCentavos(d.askingMin), asking_price_max_centavos: toCentavos(d.askingMax),
    },
  });
  const teaserMissing = (x) => [
    !x.area ? "city or province" : "", !x.s.monthly_sales_band ? "revenue band" : "", x.s.years_operating == null ? "years operating" : "",
    !x.s.reason_category ? "reason for selling" : "", !(x.s.included_assets || []).length ? "what is included" : "",
  ].filter(Boolean);

  const asking = (s) => {
    const a = s.asking_price_min_centavos, b = s.asking_price_max_centavos;
    if (a == null && b == null) return "Talked about in the deal room";
    return a != null && b != null && Number(a) !== Number(b) ? `${peso(a)} to ${peso(b)}` : peso(a ?? b);
  };
  const yearsText = (n) => (n == null ? "" : Number(n) === 0 ? "Less than a year" : `${n} ${Number(n) === 1 ? "year" : "years"}`);
  const notGiven = `<span class="nd-fr-missing">Not given yet</span>`;
  const exampleFlag = (x) => (x.example ? `<p class="nd-example-flag">Example, not a real offer</p>` : "");
  const trustLine = (x) => (x.example ? "" : `<ul class="nd-sl-trust" aria-label="What we know about this listing"><li>Seller signed in with a FLAME PH account</li><li>Teaser reviewed before it was published</li><li>Seller's name and address hidden until the deal room</li></ul>`);

  /** The public teaser: never a name, address or records. Every value is escaped. */
  const teaserCard = (x, h = 2) => {
    const s = x.s || {};
    const row = (t, v) => `<div><dt>${t}</dt><dd>${v || notGiven}</dd></div>`;
    return `<section class="nd-fr-card nd-sl-card" aria-label="Teaser">${exampleFlag(x)}`
      + `<h${h} class="nd-fr-card-title">${esc(x.title)}</h${h}>`
      + `<p class="nd-fb-meta">${esc(label(CATEGORIES, x.category))} · ${esc(x.area || "City or province not given")}</p>`
      + (x.summary ? `<p>${esc(x.summary)}</p>` : "")
      + `<dl class="nd-fr-facts">`
      + row("Kind of business", esc(s.industry || ""))
      + row("Monthly sales", esc(label(SALES_BANDS, s.monthly_sales_band) || ""))
      + row("Years operating", yearsText(s.years_operating))
      + row("Staff", esc(label(EMPLOYEES, s.employees_band) || "") || "Not said")
      + row("Reason for selling", esc(label(REASONS, s.reason_category) || ""))
      + row("Asking price", esc(asking(s)))
      + `</dl><h${h + 1} class="nd-fr-tiers-title">What is included</h${h + 1}>`
      + ((s.included_assets || []).length ? `<ul class="nd-sl-included">${s.included_assets.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : `<p>${notGiven}</p>`)
      + trustLine(x)
      + `<p class="nd-fr-advice">${ADVICE}</p></section>`;
  };

  // ---- Shared form pieces (ids prefixed sl-) ----
  const field = (draft, name, lab, { hint = "", rows = 0, inputmode, prefix = "", placeholder = "", required = false, max } = {}) => {
    const id = `sl-${name}`;
    const v = draft[name] ?? "";
    const by = hint ? ` aria-describedby="${id}-hint"` : "";
    const control = rows
      ? `<textarea id="${id}" name="${name}" rows="${rows}"${by}${max ? ` maxlength="${max}"` : ""} placeholder="${esc(placeholder)}">${esc(v)}</textarea>`
      : `<input id="${id}" name="${name}" value="${esc(v)}"${inputmode ? ` inputmode="${inputmode}"` : ""}${by}${max ? ` maxlength="${max}"` : ""} placeholder="${esc(placeholder)}" autocomplete="off">`;
    return `<div class="nd-fr-field"><label for="${id}">${lab}${required ? ` <span class="nd-fr-req">(needed)</span>` : ""}</label>${hint ? `<p class="nd-fr-hint" id="${id}-hint">${hint}</p>` : ""}${prefix ? `<div class="nd-fr-prefix"><span aria-hidden="true">${prefix}</span>${control}</div>` : control}</div>`;
  };
  const select = (draft, name, lab, options, { hint = "", required = false, empty = "Choose one" } = {}) => {
    const id = `sl-${name}`;
    return `<div class="nd-fr-field"><label for="${id}">${lab}${required ? ` <span class="nd-fr-req">(needed)</span>` : ""}</label>${hint ? `<p class="nd-fr-hint" id="${id}-hint">${hint}</p>` : ""}<select id="${id}" name="${name}"${hint ? ` aria-describedby="${id}-hint"` : ""}><option value="">${empty}</option>${options.map(([v, l]) => `<option value="${esc(v)}"${draft[name] === v ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></div>`;
  };

  // =============================================================================================================
  // #/sell: preparation checklist
  // =============================================================================================================
  const PREP = [
    ["what", "Decide what you are selling", "The whole business, or a pasalo of the lease, stall, franchise slot or equipment."],
    ["records", "Gather 12 months of sales and expense records", "Notebooks, POS reports, bank statements or receipts. Buyers ask for these first, in the deal room."],
    ["permits", "Collect your permits and registration", "DTI or SEC registration, mayor's permit, BIR registration and any special licenses."],
    ["assets", "List the equipment and stocks that come with the sale", "Write what each item is and its condition. This becomes \"What is included\"."],
    ["lease", "Check if your lease can be transferred", "Ask the landlord in writing. A buyer can't take over a lease without the landlord's OK."],
    ["debts", "List debts, loans and unpaid bills tied to the business", "Decide which ones you will pay before the sale."],
    ["staff", "Decide what happens to your staff", "Who may stay with the new owner, and what you owe each person under the law. Ask DOLE or a lawyer if unsure."],
    ["value", "Get a value range", "An accountant or business broker can help. NegosyoDepot does not value businesses."],
    ["training", "Decide how long you will train the new owner", "Two weeks to a month is common for small businesses."],
    ["privacy", "Plan how to keep the sale private", "Staff, suppliers and customers can worry. Your teaser hides your name; buyers accept an NDA before they see more."],
  ];
  const prep = () => { const v = read(PREP_KEY, {}); return v && typeof v === "object" ? v : {}; };
  const prepDone = () => PREP.filter(([id]) => prep()[id]).length;

  const servicesBox = (where) => `<div class="nd-sl-services" data-nd-sl-services="${where}"></div>`;
  let services = null;
  const fillServices = async () => {
    const boxes = [...document.querySelectorAll("[data-nd-sl-services]")];
    if (!boxes.length) return;
    if (services === null) { const { body } = await api("/api/sale/services"); services = Array.isArray(body?.services) ? body.services : []; }
    const pkg = (x) => (Array.isArray(x.listing_service_package) ? x.listing_service_package[0] : x.listing_service_package) || {};
    const html = (id) => `<section class="nd-sl-help" aria-labelledby="${id}"><h3 id="${id}">Need help with records, value or contracts?</h3>`
      + (services.length
        ? `<p class="nd-fr-hint">Fixed-scope service packages listed by NegosyoDepot members. Compare the scope and price, and agree in writing before you pay.</p><ul class="nd-sl-help-list">${services.map((x) => { const p = pkg(x); return `<li><strong>${esc(x.title)}</strong><span>${esc(p.service_kind || "")}${p.price_centavos != null ? ` · ${p.price_is_starting ? "from " : ""}${peso(p.price_centavos)}` : ""}${p.turnaround_days != null ? ` · ${esc(p.turnaround_days)} days` : ""}</span>${p.scope_summary ? `<span>${esc(p.scope_summary)}</span>` : ""}</li>`; }).join("")}</ul>`
        : `<p class="nd-fr-hint">No bookkeeping, valuation or legal service packages are listed yet. An accountant can prepare your records and a lawyer can review the sale agreement.</p><a class="nd-fr-link" href="#/fulfillment/provider-register">Are you a professional? Offer a service package</a>`)
      + `</section>`;
    boxes.forEach((b, i) => { b.innerHTML = html(`slHelp-${b.dataset.ndSlServices}-${i}`); });
  };

  const prepPage = () => {
    const p = prep();
    const n = prepDone();
    const items = PREP.map(([id, title, hint], i) => `<li class="nd-sl-prep-item"><label class="nd-fr-check nd-sl-prep-check"><input type="checkbox" name="${id}"${p[id] ? " checked" : ""} aria-describedby="slp-${id}"><span><strong>${i + 1}. ${esc(title)}</strong></span></label><p class="nd-fr-hint" id="slp-${id}">${esc(hint)}</p>${id === "records" ? servicesBox("prep") : ""}</li>`).join("");
    setTimeout(() => { fillServices(); mineList(); }, 0);
    return pageHead("Sell my business", "Sell or pasalo · Step 1 of 3", "Get your business ready to sell", "Ten things buyers will ask about. Tick what you have done. Your ticks stay on this device.")
      + `<section class="section nd-fr-wrap"><div class="container nd-fr-narrow">`
      + `<p class="nd-sl-progress" data-nd-sl-progress aria-live="polite">${n} of ${PREP.length} done</p>`
      + `<form class="nd-fr-form" data-nd-sl-prep><ol class="nd-sl-prep">${items}</ol>`
      + `<div class="nd-fr-actions"><a class="nd-fr-btn" href="#/sell/teaser">Write my anonymous teaser</a></div></form>`
      + `<div data-nd-sl-mine></div>`
      + `<p class="nd-fr-link-row"><a class="nd-fr-link" href="#/deal-rooms">Buyer requests and deal rooms</a></p>`
      + `<p class="nd-fr-link-row"><a class="nd-fr-link" href="#/sell-business">Read the longer sell guide</a></p>`
      + `<p class="nd-fr-advice">Selling a business involves contracts, taxes and money. Get independent advice from a lawyer and an accountant before you sign or accept any payment. Payments happen directly between you and the buyer; NegosyoDepot never holds money.</p>`
      + `</div></section>`;
  };

  const mineList = async () => {
    const box = document.querySelector("[data-nd-sl-mine]");
    if (!box || !signedIn()) return;
    const { body } = await api("/api/sale/listings");
    if (!body?.listings?.length || !document.contains(box)) return;
    box.innerHTML = `<section class="nd-fr-mine"><h2>Your teasers</h2><ul>${body.listings.map((l) => {
      const review = (l.listing_reviews || []).slice().sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)))[0];
      const note = review?.status === "changes_requested" && review.decision_note ? `<p class="nd-fr-hint">Reviewer asked: ${esc(review.decision_note)}</p>` : "";
      return `<li><div><strong>${esc(l.title)}</strong><span class="nd-fr-status nd-fr-status-${esc(l.status)}">${esc(LISTING_STATUS[l.status] || l.status)}</span>${note}</div><a class="nd-fr-link" href="#/sell/teaser?id=${encodeURIComponent(l.id)}">Open</a></li>`;
    }).join("")}</ul></section>`;
  };

  // =============================================================================================================
  // #/sell/teaser: five short steps
  // =============================================================================================================
  const STEPS = [["business", "The business"], ["money", "Sales and price"], ["included", "Reason and what is included"], ["words", "Teaser words"], ["review", "Check and send"]];
  const blank = () => ({ id: null, status: "draft", step: 0, draft: { included: [] }, savedAt: null });
  let form = null;
  const loadForm = () => { const s = read(DRAFT_KEY, null); return s && typeof s === "object" && s.draft ? { ...blank(), ...s } : blank(); };
  const keepForm = () => { form.savedAt = new Date().toISOString(); write(DRAFT_KEY, form); };

  const stepBusiness = (d) => field(d, "industry", "Kind of business", { required: true, hint: "For example: bakery, laundry shop, sari-sari store, milk tea kiosk.", max: 80 })
    + select(d, "category", "Category", CATEGORIES)
    + field(d, "areaName", "City or province", { required: true, hint: "Only the city, municipality or province. Never the street, barangay or building.", placeholder: "For example: Iloilo City, Iloilo", max: 120 })
    + `<div class="nd-fr-pair-row">${field(d, "yearsOperating", "Years operating", { inputmode: "numeric", required: true, hint: "Write 0 if less than a year.", max: 3 })}${select(d, "employeesBand", "Staff", EMPLOYEES, { empty: "Not saying" })}</div>`;
  const stepMoney = (d) => select(d, "salesBand", "Monthly sales", SALES_BANDS, { required: true, hint: "A range only. Exact numbers and records go in the deal room, after a buyer accepts the NDA." })
    + `<fieldset class="nd-fr-pair"><legend>Asking price (optional)</legend><p class="nd-fr-hint">Shown to buyers. Leave it empty to talk about price in the deal room.</p><div class="nd-fr-pair-row">${field(d, "askingMin", "From", { inputmode: "numeric", prefix: "₱", placeholder: "0" })}${field(d, "askingMax", "Up to", { inputmode: "numeric", prefix: "₱", placeholder: "0" })}</div></fieldset>`
    + `<p class="nd-fr-advice">An accountant or business broker can help you set a fair price. NegosyoDepot does not value businesses.</p>`;
  const stepIncluded = (d) => select(d, "reason", "Main reason for selling", REASONS, { required: true, hint: "Buyers ask this first. A clear reason builds trust." })
    + `<fieldset class="nd-fr-pair"><legend>What is included <span class="nd-fr-req">(needed)</span></legend><div class="nd-fr-checks">${INCLUDED.map((s) => `<label class="nd-fr-check"><input type="checkbox" name="included" value="${esc(s)}"${(d.included || []).includes(s) ? " checked" : ""}><span>${esc(s)}</span></label>`).join("")}</div>${field(d, "includedOther", "Something else", { max: 80, placeholder: "For example: delivery motorbike" })}</fieldset>`;
  const stepWords = (d) => `<div class="nd-fr-note nd-fr-note-warn"><p><strong>Keep it anonymous.</strong> Do not write your business name, brand, street, phone number, email or social media pages. Buyers get those in the deal room, after you approve them.</p></div>`
    + field(d, "title", "Teaser title", { required: true, hint: "For example: Busy bakery near a school, Iloilo City.", max: 120 })
    + field(d, "summary", "Short description", { rows: 4, hint: "What makes it a good business: customers, location type, hours, growth ideas. Up to 600 letters.", max: 600 })
    + `<div data-nd-sl-reveal role="status" aria-live="polite"></div>`;
  const stepReview = () => {
    const x = toTeaser(form.draft);
    const gaps = teaserMissing(x);
    const leaks = [...new Set([form.draft.title, form.draft.summary, form.draft.areaName].flatMap((t) => revealing(t || "")))];
    const locked = form.status !== "draft";
    return `<p class="nd-fr-hint">This is exactly what buyers will see.</p>`
      + (leaks.length ? `<div class="nd-fr-note nd-fr-note-warn" role="alert"><p><strong>Remove ${esc(leaks.join(" and "))}</strong> from your teaser. It would let people find you.</p></div>` : "")
      + (gaps.length ? `<div class="nd-fr-note nd-fr-note-warn" role="status"><p><strong>Still missing:</strong> ${gaps.map(esc).join(", ")}.</p><p>You can save a draft now. To send it for review, fill these in.</p></div>` : `<div class="nd-fr-note nd-fr-note-ok" role="status"><p><strong>Your teaser is complete.</strong> A NegosyoDepot reviewer checks that it is anonymous before buyers see it.</p></div>`)
      + teaserCard(x, 3)
      + (locked ? `<div class="nd-fr-note" role="status"><p>This teaser is ${esc((LISTING_STATUS[form.status] || form.status).toLowerCase())}. To change it, move it back to draft. It will need a new review.</p><button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-sl-edit>Move back to draft</button></div>` : "")
      + `<div data-nd-sl-server role="status" aria-live="polite"></div>`;
  };
  const STEP_BODY = { business: stepBusiness, money: stepMoney, included: stepIncluded, words: stepWords, review: stepReview };

  const formBody = () => {
    const [key, name] = STEPS[form.step];
    const last = form.step === STEPS.length - 1;
    const locked = form.status !== "draft";
    const main = last ? (locked ? "" : `<button type="button" class="nd-fr-btn" data-nd-sl-submit>Send for review</button>`) : `<button type="submit" class="nd-fr-btn">Next: ${esc(STEPS[form.step + 1][1])}</button>`;
    return `<ol class="nd-fr-steps" aria-label="Steps">${STEPS.map(([, n], i) => `<li${i === form.step ? ' aria-current="step"' : ""}${i < form.step ? ' class="is-done"' : ""}><button type="button" data-nd-sl-goto="${i}"><span class="nd-fr-step-n">${i + 1}</span><span class="nd-fr-step-name">${esc(n)}</span></button></li>`).join("")}</ol>`
      + `<form class="nd-fr-form" data-nd-sl-form data-step="${key}" novalidate><h2 class="nd-fr-step-title" tabindex="-1">Step ${form.step + 1} of ${STEPS.length}: ${esc(name)}</h2>`
      + `<fieldset class="nd-fr-body"${locked ? " disabled" : ""}><legend class="sr-only">${esc(name)}</legend>${STEP_BODY[key](form.draft)}</fieldset>`
      + `<p class="nd-fr-saved" data-nd-sl-saved aria-live="polite">${form.savedAt ? "Saved on this device." : ""}</p>`
      + `<div class="nd-fr-actions">${form.step > 0 ? `<button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-sl-back>Back</button>` : ""}${last && !locked ? `<button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-sl-save-draft>Save draft</button>` : ""}${main}</div></form>`;
  };
  const rerenderForm = (focusTitle = true) => {
    const root = document.querySelector("[data-nd-sl-root]");
    if (!root) return;
    root.innerHTML = formBody();
    if (focusTitle) root.querySelector(".nd-fr-step-title")?.focus();
    showReveal();
  };
  const showReveal = () => {
    const box = document.querySelector("[data-nd-sl-reveal]");
    if (!box) return;
    const leaks = [...new Set([form.draft.title, form.draft.summary].flatMap((t) => revealing(t || "")))];
    box.innerHTML = leaks.length ? `<div class="nd-fr-note nd-fr-note-warn"><p>Remove ${esc(leaks.join(" and "))}. It would let people find you.</p></div>` : "";
  };

  const fromRow = (l) => {
    const s = (Array.isArray(l.listing_business_for_sale) ? l.listing_business_for_sale[0] : l.listing_business_for_sale) || {};
    const p = (c) => (c == null ? "" : String(Math.round(Number(c) / 100)));
    const preset = (s.included_assets || []).filter((i) => INCLUDED.includes(i));
    const other = (s.included_assets || []).filter((i) => !INCLUDED.includes(i)).join(", ");
    return { id: l.id, status: l.status, step: 0, savedAt: l.updated_at, draft: {
      industry: s.industry || "", category: l.category, areaName: l.area_name || "", yearsOperating: s.years_operating ?? "", employeesBand: s.employees_band || "",
      salesBand: s.monthly_sales_band || "", askingMin: p(s.asking_price_min_centavos), askingMax: p(s.asking_price_max_centavos), reason: s.reason_category || "",
      included: preset, includedOther: other, title: l.title, summary: l.summary || "",
    } };
  };
  const teaserPage = (q) => {
    const wanted = new URLSearchParams(q).get("id");
    form = loadForm();
    if (new URLSearchParams(q).get("new") === "1") form = blank();
    form.pendingId = wanted && wanted !== form.id ? wanted : null;
    setTimeout(async () => {
      showReveal();
      if (form?.pendingId && signedIn()) {
        const { body } = await api("/api/sale/listings");
        const l = (body?.listings || []).find((x) => x.id === form.pendingId);
        if (l) { form = fromRow(l); keepForm(); rerenderForm(false); }
      }
    }, 0);
    return pageHead(`<a href="#/sell">Sell my business</a> / Teaser`, "Sell or pasalo · Step 2 of 3", "Write your anonymous teaser", "Five short steps. Buyers see the kind of business, never your name. Everything you type is saved on this device as you go.")
      + `<section class="section nd-fr-wrap"><div class="container nd-fr-narrow">${signedIn() ? "" : signInPrompt("save your teaser and send it for review")}<div data-nd-sl-root>${formBody()}</div>`
      + `<p class="nd-fr-link-row"><a class="nd-fr-link" href="#/sell/teaser?new=1">Start a new teaser</a></p></div></section>`;
  };

  const serverMessage = (html) => { const box = document.querySelector("[data-nd-sl-server]"); if (box) box.innerHTML = html; };
  const sendTeaser = async (action) => {
    if (!signedIn()) { serverMessage(signInPrompt("send your teaser")); return; }
    serverMessage(`<p class="nd-fr-hint">${action === "submit" ? "Sending for review…" : "Saving…"}</p>`);
    const { status, body } = await api("/api/sale/listings", { method: "POST", body: JSON.stringify({ id: form.id, draft: form.draft, action }) });
    if (body?.configured === false) { keepForm(); serverMessage(`<div class="nd-fr-note"><p><strong>Saved on this device.</strong> Sending teasers for review opens when NegosyoDepot's database is switched on. Your draft will be here when it is.</p></div>`); return; }
    if (body?.id) form.id = body.id;
    if (status >= 200 && status < 300) {
      form.status = body.status || "draft";
      keepForm();
      if (action === "submit") { rerenderForm(false); serverMessage(`<div class="nd-fr-note nd-fr-note-ok"><p><strong>Sent for review.</strong> A reviewer checks that your teaser is anonymous and complete. Then buyers can ask for your deal room, and you approve each one.</p><a class="nd-fr-link" href="#/deal-rooms">See buyer requests</a></div>`); say("Sent for review"); }
      else { serverMessage(`<div class="nd-fr-note nd-fr-note-ok"><p><strong>Draft saved.</strong>${body.missing?.length ? ` Still missing: ${body.missing.map(esc).join(", ")}.` : ""}</p></div>`); say("Draft saved"); }
      return;
    }
    keepForm();
    const items = body?.errors?.length ? `<ul>${body.errors.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>` : `<p>${esc(body?.error || "Could not save. Your draft is still on this device. Please try again.")}</p>`;
    serverMessage(`<div class="nd-fr-note nd-fr-note-warn" role="alert">${items}</div>`);
  };

  // =============================================================================================================
  // #/buy-business and #/buy-business/<id>
  // =============================================================================================================
  const EXAMPLES = [
    { id: "example-bakery", title: "Example bakery near a school", category: "food-and-beverage", area: "Iloilo City, Iloilo", summary: "Made-up teaser to show how a business for sale looks here. Pandesal and cakes, busy mornings.",
      s: { industry: "Bakery", monthly_sales_band: "200k_500k", years_operating: 6, employees_band: "5-9", reason_category: "retiring", included_assets: ["Equipment and tools", "Recipes, methods or manuals", "Staff willing to stay", "Training from the owner"], asking_price_min_centavos: 100000000, asking_price_max_centavos: 150000000 } },
    { id: "example-laundry", title: "Example laundry shop pasalo", category: "laundry", area: "Quezon City, Metro Manila", summary: "Made-up teaser. Self-service and drop-off laundry with a lease that can be transferred.",
      s: { industry: "Laundry shop", monthly_sales_band: "50k_200k", years_operating: 3, employees_band: "1-4", reason_category: "relocating", included_assets: ["Equipment and tools", "Right to the location or lease", "Social media pages and customer list"], asking_price_min_centavos: null, asking_price_max_centavos: null } },
    { id: "example-store", title: "Example sari-sari store with loading station", category: "retail", area: "Davao City, Davao del Sur", summary: "Made-up teaser. Corner store in a residential area, open every day.",
      s: { industry: "Sari-sari store", monthly_sales_band: "under_50k", years_operating: 9, employees_band: "none", reason_category: "health_or_family", included_assets: ["Stocks and inventory", "Equipment and tools"], asking_price_min_centavos: 25000000, asking_price_max_centavos: 25000000 } },
  ].map((x) => ({ ...x, example: true }));
  const rowToTeaser = (r) => ({ id: r.id, title: r.title, summary: r.summary, category: r.category, area: r.area_name, s: (Array.isArray(r.listing_business_for_sale) ? r.listing_business_for_sale[0] : r.listing_business_for_sale) || {}, example: false });
  let data = { loaded: false, configured: true, rows: [] };
  const load = async () => {
    if (data.loaded) return data;
    const { body } = await api("/api/sale/browse");
    data = { loaded: true, configured: body?.configured !== false, rows: Array.isArray(body?.listings) ? body.listings.map(rowToTeaser) : [] };
    return data;
  };
  const withExamples = () => new URLSearchParams(query()).get("examples") === "1";
  const pool = () => [...data.rows, ...(withExamples() ? EXAMPLES : [])];
  const byId = (id) => pool().find((x) => x.id === id) || EXAMPLES.find((x) => x.id === id) || null;

  const PRICES = [["", "Any price"], ["500000", "Up to ₱500,000"], ["1000000", "Up to ₱1 million"], ["3000000", "Up to ₱3 million"], ["10000000", "Up to ₱10 million"]];
  const MIN_YEARS = [["", "Any"], ["1", "1 year or more"], ["3", "3 years or more"], ["5", "5 years or more"], ["10", "10 years or more"]];
  const filtersFrom = (q) => {
    const p = new URLSearchParams(q);
    const num = (k) => (/^\d+$/.test(p.get(k) || "") ? p.get(k) : "");
    return { price: num("max"), years: num("years"), area: (p.get("area") || "").slice(0, 80), category: p.get("cat") || "" };
  };
  const toQuery = (f, examples = withExamples()) => {
    const p = new URLSearchParams();
    if (f.price) p.set("max", f.price);
    if (f.years) p.set("years", f.years);
    if (f.area) p.set("area", f.area);
    if (f.category) p.set("cat", f.category);
    if (examples) p.set("examples", "1");
    const s = p.toString();
    return s ? `?${s}` : "";
  };
  /** Pure filter. A teaser without an asking price stays in price searches: the price is talked about in the deal room. */
  const matches = (x, f) => {
    if (f.category && x.category !== f.category) return false;
    if (f.years && !(Number(x.s.years_operating) >= Number(f.years))) return false;
    if (f.price) { const low = x.s.asking_price_min_centavos ?? x.s.asking_price_max_centavos; if (low != null && Number(low) > Number(f.price) * 100) return false; }
    if (f.area) { const q = f.area.trim().toLowerCase(); if (q && !String(x.area || "").toLowerCase().includes(q)) return false; }
    return true;
  };
  const activeCount = (f) => [f.price, f.years, f.area, f.category].filter(Boolean).length;

  const saveBtn = (x) => { const on = list(SAVED_KEY).includes(x.id); return `<button type="button" class="nd-fb-toggle" data-nd-sl-save="${esc(x.id)}" aria-pressed="${on}" aria-label="Save ${esc(x.title)}"><span aria-hidden="true">${on ? "♥" : "♡"}</span> ${on ? "Saved" : "Save"}</button>`; };
  const card = (x) => `<li><article class="nd-fb-card" data-id="${esc(x.id)}" aria-labelledby="sl-${esc(x.id)}">${exampleFlag(x)}`
    + `<h2 class="nd-fb-card-title" id="sl-${esc(x.id)}"><a href="#/buy-business/${encodeURIComponent(x.id)}" data-nd-sl-open="${esc(x.id)}">${esc(x.title)}</a></h2>`
    + `<p class="nd-fb-meta">${esc(x.s.industry || label(CATEGORIES, x.category))} · ${esc(x.area || "")}</p>`
    + `<dl class="nd-fb-quick"><div><dt>Monthly sales</dt><dd>${esc(label(SALES_BANDS, x.s.monthly_sales_band) || "Not given")}</dd></div><div><dt>Operating</dt><dd>${yearsText(x.s.years_operating) || "Not given"}</dd></div><div><dt>Asking price</dt><dd>${esc(asking(x.s))}</dd></div></dl>`
    + `<div class="nd-fb-card-actions">${saveBtn(x)}</div></article></li>`;
  const filterForm = (f, idp) => `<form class="nd-fb-filters" data-nd-sl-filters>`
    + `<div class="nd-fr-field"><label for="${idp}-max">Asking price</label><select id="${idp}-max" name="max">${PRICES.map(([v, l]) => `<option value="${v}"${f.price === v ? " selected" : ""}>${l}</option>`).join("")}</select></div>`
    + `<div class="nd-fr-field"><label for="${idp}-area">City or province</label><input id="${idp}-area" name="area" value="${esc(f.area)}" autocomplete="off"></div>`
    + `<div class="nd-fr-field"><label for="${idp}-cat">Category</label><select id="${idp}-cat" name="cat"><option value="">All categories</option>${CATEGORIES.map(([v, l]) => `<option value="${v}"${f.category === v ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></div>`
    + `<div class="nd-fr-field"><label for="${idp}-years">Years operating</label><select id="${idp}-years" name="years">${MIN_YEARS.map(([v, l]) => `<option value="${v}"${f.years === v ? " selected" : ""}>${l}</option>`).join("")}</select></div>`
    + `<div class="nd-fb-filter-actions"><button type="submit" class="nd-fr-btn">Show results</button><button type="button" class="nd-fr-link" data-nd-sl-clear>Clear filters</button></div></form>`;

  let flt = null;
  const browsePage = (q) => {
    flt = filtersFrom(q);
    setTimeout(async () => { await load(); renderResults(); }, 0);
    return pageHead("Businesses for sale", "Buy a business · Discover", "Businesses for sale", "Running businesses and pasalo offers. Teasers hide the seller's name. Accept a confidentiality promise to see the records in a deal room.")
      + `<section class="section nd-fr-wrap"><div class="container">`
      + `<div class="nd-fb-layout"><aside class="nd-fb-side" aria-label="Filters">${filterForm(flt, "slw")}</aside>`
      + `<div class="nd-fb-main"><div data-nd-sl-results aria-live="polite"><p class="nd-fr-hint">Loading businesses…</p></div>`
      + `<div class="nd-fr-actions nd-fb-bar nd-sl-bar"><button type="button" class="nd-fr-btn nd-fr-btn-soft nd-fb-filter-btn" data-nd-sl-open-filters aria-haspopup="dialog">Filters<span data-nd-sl-fcount>${activeCount(flt) ? ` (${activeCount(flt)})` : ""}</span></button></div></div>`
      + `<aside class="nd-fb-detail" aria-label="Business details" aria-live="polite"><p class="nd-fr-empty">Choose a business to see its teaser here.</p></aside></div>`
      + `<p class="nd-fr-link-row"><a class="nd-fr-link" href="#/deal-rooms">Your deal rooms</a></p>`
      + `<p class="nd-fr-advice">NegosyoDepot does not check sellers' figures or give legal, tax or investment advice. Payments happen directly between you and the seller. Get independent advice before you pay anything.</p>`
      + `</div></section>`
      + `<dialog class="nd-sheet nd-fb-sheet" data-nd-sl-sheet aria-labelledby="slSheetTitle"><div class="nd-sheet-handle" aria-hidden="true"></div><div class="nd-sheet-head"><h2 id="slSheetTitle">Filters</h2><button class="nd-icon-btn" type="button" data-nd-sl-close aria-label="Close filters"><span aria-hidden="true">✕</span></button></div>${filterForm(flt, "sls")}</dialog>`;
  };
  const renderResults = () => {
    const box = document.querySelector("[data-nd-sl-results]");
    if (!box) return;
    if (!pool().length) {
      box.innerHTML = `<div class="nd-fr-note"><p><strong>No businesses for sale yet.</strong> ${data.configured ? "Sellers are preparing their teasers. Each one is reviewed before it shows here." : "Businesses for sale open when NegosyoDepot's database is switched on."}</p><p>You can look at examples to see how teasers and deal room requests work. They are made up and marked as examples.</p><a class="nd-fr-btn nd-fr-btn-soft" href="#/buy-business${toQuery(flt, true)}">Show examples</a><a class="nd-fr-link" href="#/sell">Selling? Get your business ready</a></div>`;
      return;
    }
    const rows = pool().filter((x) => matches(x, flt));
    box.innerHTML = `<p class="nd-fb-count">${rows.length} ${rows.length === 1 ? "business" : "businesses"}${activeCount(flt) ? " match your filters" : ""}${withExamples() ? ` · <a class="nd-fr-link" href="#/buy-business${toQuery(flt, false)}">Hide examples</a>` : ""}</p>`
      + (rows.length ? `<ul class="nd-fb-list">${rows.map(card).join("")}</ul>` : `<div class="nd-fr-empty"><p>No business matches these filters.</p><button type="button" class="nd-fr-link" data-nd-sl-clear>Clear filters</button></div>`);
  };
  const askButton = (x, sticky) => {
    const asked = list(REQUESTED_KEY).includes(x.id);
    const btn = asked ? `<a class="nd-fr-btn nd-fr-btn-soft" href="#/deal-rooms">See your request</a>` : `<button type="button" class="nd-fr-btn" data-nd-sl-ask="${esc(x.id)}" aria-haspopup="dialog">Request the deal room</button>`;
    return `<div class="${sticky ? "nd-fr-actions" : "nd-fb-ask-row"}">${btn}</div>`;
  };
  const showDetail = (x) => {
    const pane = document.querySelector(".nd-fb-detail");
    if (!pane) return false;
    pane.innerHTML = `<h2 class="nd-fb-detail-title" tabindex="-1">${esc(x.title)}</h2><div class="nd-fb-card-actions">${saveBtn(x)}</div>${teaserCard({ ...x, title: "Teaser details" }, 3)}${askButton(x, false)}`;
    document.querySelectorAll(".nd-fb-card").forEach((c) => c.toggleAttribute("aria-current", c.dataset.id === x.id));
    pane.querySelector(".nd-fb-detail-title").focus({ preventScroll: true });
    return true;
  };
  const detailPage = (id) => {
    setTimeout(async () => {
      await load();
      const x = byId(id);
      const box = document.querySelector("[data-nd-sl-page]");
      if (!box) return;
      if (!x) { box.innerHTML = `<div class="nd-fr-note"><p>This business is not listed right now.</p><a class="nd-fr-link" href="#/buy-business">See all businesses for sale</a></div>`; return; }
      document.querySelector("#main h1").textContent = x.title;
      box.innerHTML = `<div class="nd-fb-card-actions">${saveBtn(x)}</div>${teaserCard({ ...x, title: "Teaser details" }, 2)}${askButton(x, true)}`;
    }, 0);
    return pageHead(`<a href="#/buy-business">Businesses for sale</a>`, "Buy a business · Qualify", "Business for sale", "")
      + `<section class="section nd-fr-wrap nd-fb-page"><div class="container nd-fr-narrow"><div data-nd-sl-page><p class="nd-fr-hint">Loading…</p></div></div></section>`;
  };

  // ---- Request the deal room: sign in, accept the NDA, introduce yourself ----
  let nda = null;
  const ndaDialog = () => `<dialog class="nd-sheet nd-fb-sheet nd-sl-nda" data-nd-sl-nda aria-labelledby="slNdaTitle"><div class="nd-sheet-handle" aria-hidden="true"></div><div class="nd-sheet-head"><h2 id="slNdaTitle">Request the deal room</h2><button class="nd-icon-btn" type="button" data-nd-sl-close aria-label="Close"><span aria-hidden="true">✕</span></button></div><div data-nd-sl-nda-body></div></dialog>`;
  const ndaForm = (x) => {
    if (x.example) return `<div class="nd-fr-note"><p><strong>This is an example, not a real offer.</strong> Deal room requests work on real listings.</p></div>`;
    if (!signedIn()) return signInPrompt("ask for the deal room");
    if (nda === false) return `<div class="nd-fr-note"><p>Deal room requests open when NegosyoDepot's database is switched on.</p></div>`;
    if (!nda) return `<p class="nd-fr-hint">Loading the confidentiality promise…</p>`;
    return `<form class="nd-fr-form" data-nd-sl-nda-form novalidate data-id="${esc(x.id)}" data-version="${esc(nda.version)}">`
      + `<p class="nd-fr-hint">The seller of <strong>${esc(x.title)}</strong> decides who can enter. Before you ask, read and accept this promise.</p>`
      + `<section class="nd-sl-nda-text" tabindex="0" aria-labelledby="slNdaTerms"><h3 id="slNdaTerms">${esc(nda.title)}</h3>${esc(nda.body).split("\n").map((l) => `<p>${l}</p>`).join("")}<p class="nd-fr-hint">Version ${esc(nda.version)}</p></section>`
      + `<div class="nd-fr-field"><label for="slIntro">Introduce yourself to the seller</label><p class="nd-fr-hint" id="slIntroHint">Who you are, why this business, and your experience. At least 20 letters. Do not share bank details.</p><textarea id="slIntro" name="intro" rows="4" maxlength="1000" aria-describedby="slIntroHint" required></textarea></div>`
      + `<div class="nd-fr-pair-row"><div class="nd-fr-field"><label for="slBudget">Your budget</label><select id="slBudget" name="budget"><option value="">Choose one</option>${BUDGETS.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select></div>`
      + `<div class="nd-fr-field"><label for="slWhen">When you want to buy</label><select id="slWhen" name="timeline"><option value="">Choose one</option>${TIMELINES.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select></div></div>`
      + `<label class="nd-fr-check nd-sl-accept"><input type="checkbox" name="accept" required><span>I have read this confidentiality promise and I accept it.</span></label>`
      + `<p class="nd-fr-saved" data-nd-sl-nda-msg role="status" aria-live="polite"></p>`
      + `<button type="submit" class="nd-fr-btn">Accept and ask the seller</button></form>`;
  };
  const openNda = async (x, opener) => {
    let dlg = document.querySelector("[data-nd-sl-nda]");
    if (!dlg) { document.querySelector("#main").insertAdjacentHTML("beforeend", ndaDialog()); dlg = document.querySelector("[data-nd-sl-nda]"); }
    const body = dlg.querySelector("[data-nd-sl-nda-body]");
    body.innerHTML = ndaForm(x);
    dlg._opener = opener;
    dlg.showModal();
    (dlg.querySelector("a.nd-fr-btn, .nd-sl-nda-text") || dlg.querySelector("[data-nd-sl-close]")).focus();
    if (!x.example && signedIn() && nda === null) {
      const { body: res } = await api("/api/sale/nda");
      nda = res?.configured === false ? false : res?.nda || false;
      if (dlg.open) { body.innerHTML = ndaForm(x); (dlg.querySelector(".nd-sl-nda-text") || dlg.querySelector("[data-nd-sl-close]")).focus(); }
    }
  };

  // =============================================================================================================
  // #/deal-rooms: both sides
  // =============================================================================================================
  const remember = (rooms) => {
    // What "Your next step" needs, kept on this device: no names, only counts.
    const n = (side, status) => rooms.filter((r) => r.side === side && r.status === status).length;
    write(ROOMS_KEY, { sellerWaiting: n("seller", "requested"), sellerOpen: n("seller", "approved"), buyerWaiting: n("buyer", "requested"), buyerOpen: n("buyer", "approved"), at: new Date().toISOString() });
    if (rooms.some((r) => r.side === "buyer")) write(REQUESTED_KEY, [...new Set([...list(REQUESTED_KEY), ...rooms.filter((r) => r.side === "buyer" && ["requested", "approved"].includes(r.status)).map((r) => r.listing_id)])]);
  };
  const statusChip = (s) => `<span class="nd-fr-status nd-sl-status-${esc(s)}">${esc(STATUS[s] || s)}</span>`;
  const sellerRequest = (r) => `<li><article class="nd-fr-lead-detail nd-sl-request" aria-labelledby="slr-${esc(r.id)}">`
    + `<h3 id="slr-${esc(r.id)}">${esc(r.listing?.title || "Your business")}</h3><p class="nd-fr-hint">Asked ${esc(day(r.created_at))} · ${statusChip(r.status)} · NDA accepted ${esc(day(r.nda_accepted_at))}</p>`
    + `<blockquote class="nd-fr-quote">${esc(r.intro)}</blockquote>`
    + `<dl class="nd-fr-facts nd-fr-facts-tight"><div><dt>Budget</dt><dd>${esc(label(BUDGETS, r.budget_band) || "Not said")}</dd></div><div><dt>When</dt><dd>${esc(label(TIMELINES, r.timeline) || "Not said")}</dd></div></dl>`
    + (r.status === "requested"
      ? `<form class="nd-fr-form" data-nd-sl-decide data-id="${esc(r.id)}"><div class="nd-fr-field"><label for="sld-${esc(r.id)}">Note to the buyer (optional)</label><textarea id="sld-${esc(r.id)}" name="note" rows="2" maxlength="500"></textarea></div><p class="nd-fr-saved" data-nd-sl-decide-msg role="status" aria-live="polite"></p><div class="nd-sl-decide-row"><button type="submit" class="nd-fr-btn nd-fr-btn-soft" value="declined">Decline</button><button type="submit" class="nd-fr-btn" value="approved">Approve and open the deal room</button></div></form>`
      : r.status === "approved" || r.status === "closed" ? `<a class="nd-fr-btn" href="#/deal-room/${encodeURIComponent(r.id)}">Open the deal room</a>` : "")
    + `</article></li>`;
  const buyerRequest = (r) => `<li><article class="nd-fr-lead-detail nd-sl-request" aria-labelledby="slb-${esc(r.id)}">`
    + `<h3 id="slb-${esc(r.id)}">${esc(r.listing?.title || "Business for sale")}</h3><p class="nd-fr-hint">Asked ${esc(day(r.created_at))} · ${statusChip(r.status)}</p>`
    + (r.decision_note ? `<div class="nd-fr-note"><p><strong>From the seller:</strong> ${esc(r.decision_note)}</p></div>` : "")
    + (r.status === "approved" ? `<a class="nd-fr-btn" href="#/deal-room/${encodeURIComponent(r.id)}">Open the deal room</a>` : r.status === "requested" ? `<p class="nd-fr-hint">The seller decides who can enter. You will see the answer here.</p><button type="button" class="nd-fr-link" data-nd-sl-withdraw="${esc(r.id)}">Withdraw my request</button>` : "")
    + `</article></li>`;
  const roomsPage = () => {
    setTimeout(async () => {
      const box = document.querySelector("[data-nd-sl-rooms]");
      if (!box || !signedIn()) return;
      const { body } = await api("/api/sale/rooms");
      if (!document.contains(box)) return;
      if (body?.configured === false) { box.innerHTML = `<div class="nd-fr-note"><p><strong>Deal rooms open when NegosyoDepot's database is switched on.</strong> Until then nobody can send or receive requests.</p></div>`; return; }
      if (!Array.isArray(body?.rooms)) { box.innerHTML = `<div class="nd-fr-note nd-fr-note-warn" role="alert"><p>${esc(body?.error || "Could not load your deal rooms. Please try again.")}</p></div>`; return; }
      remember(body.rooms);
      const order = { requested: 0, approved: 1, closed: 2, declined: 3, withdrawn: 4 };
      const sort = (a, b) => (order[a.status] - order[b.status]) || String(b.created_at).localeCompare(String(a.created_at));
      const mine = body.rooms.filter((r) => r.side === "seller").sort(sort);
      const asked = body.rooms.filter((r) => r.side === "buyer").sort(sort);
      const waiting = mine.filter((r) => r.status === "requested").length;
      box.innerHTML = `<section class="nd-sl-rooms-part" aria-labelledby="slSeller"><h2 id="slSeller">Requests to your business${waiting ? ` <span class="nd-fr-count">${waiting} waiting</span>` : ""}</h2>`
        + (mine.length ? `<p class="nd-fr-hint">Each buyer accepted the confidentiality promise. Approve only buyers you want to show your records to. You can close a deal room at any time.</p><ul class="nd-fb-inq">${mine.map(sellerRequest).join("")}</ul>` : `<p class="nd-fr-empty">No requests yet. Buyers can ask once your teaser is published.</p><a class="nd-fr-link" href="#/sell">Get your business ready to sell</a>`)
        + `</section><section class="nd-sl-rooms-part" aria-labelledby="slBuyer"><h2 id="slBuyer">Deal rooms you asked for</h2>`
        + (asked.length ? `<ul class="nd-fb-inq">${asked.map(buyerRequest).join("")}</ul>` : `<p class="nd-fr-empty">You have not asked for a deal room yet.</p><a class="nd-fr-link" href="#/buy-business">Browse businesses for sale</a>`)
        + `</section>`;
    }, 0);
    return pageHead("Deal rooms", "Sell or buy a business · Connect", "Your deal rooms", "Requests to your business, and the deal rooms you asked for.")
      + `<section class="section nd-fr-wrap"><div class="container nd-fr-narrow"><div data-nd-sl-rooms>${signedIn() ? `<p class="nd-fr-hint">Loading…</p>` : signInPrompt("see your deal rooms")}</div></div></section>`;
  };

  // =============================================================================================================
  // #/deal-room/<id>
  // =============================================================================================================
  const SECTIONS = [["checklist", "Checklist"], ["documents", "Documents"], ["questions", "Questions"], ["offers", "Offers"], ["timeline", "Timeline"]];
  let room = null; // { id, data, tab }
  const sideName = (side, me) => (side === me ? "You" : side === "seller" ? "The seller" : "The buyer");
  const EVENT = {
    requested: "accepted the NDA and asked for the deal room", approved: "approved the buyer", declined: "declined the request", withdrawn: "withdrew", closed: "closed the deal room",
    document_added: "shared a document", document_withdrawn: "withdrew a document", document_opened: "opened a document",
    item_added: "added a checklist item", item_ticked: "ticked", item_unticked: "unticked",
    question: "asked a question", answer: "answered a question",
    offer_made: "made an offer", offer_accepted: "accepted an offer", offer_declined: "declined an offer", offer_withdrawn: "withdrew an offer",
  };
  const eventLine = (e, me) => `<li><span class="nd-sl-ev-what"><strong>${esc(sideName(e.by_side, me))}</strong> ${esc(EVENT[e.kind] || e.kind)}${e.detail ? `: ${esc(e.detail)}` : ""}</span><time datetime="${esc(e.at)}">${esc(when(e.at))}</time></li>`;
  const fileSize = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
  const fileKind = (m) => ({ "application/pdf": "PDF", "image/jpeg": "Picture", "image/png": "Picture", "image/webp": "Picture", "text/csv": "Spreadsheet", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "Spreadsheet", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word file" })[m] || "File";

  /** The one thing to do next in this room, for this side (shown on top of the room). */
  const roomNext = (d) => {
    const me = d.room.side;
    const other = me === "seller" ? "buyer" : "seller";
    const mineDone = (i) => !!(me === "seller" ? i.seller_done_at : i.buyer_done_at);
    const accepted = d.offers.find((o) => o.status === "accepted");
    const open = d.offers.find((o) => o.status === "open");
    const answered = new Set(d.messages.filter((m) => m.kind === "answer").map((m) => m.reply_to));
    const unanswered = d.messages.filter((m) => m.kind === "question" && m.side === other && !answered.has(m.id));
    const docs = d.documents.filter((x) => !x.withdrawn_at);
    if (d.room.status !== "approved") return null;
    if (open && open.side === other) return ["offers", `Reply to the ${other}'s offer`, `${peso(open.amount_centavos)}. Accept, decline, or make a counter-offer.`, "See the offer"];
    if (unanswered.length) return ["questions", `Answer the ${other}'s question`, `${unanswered.length} ${unanswered.length === 1 ? "question is" : "questions are"} waiting for you.`, "Answer now"];
    if (me === "seller" && !docs.length) return ["documents", "Share your records", "Start with 12 months of sales and expenses, and your permits. Files open only for this buyer, through links that last 10 minutes.", "Share a document"];
    if (accepted) return ["checklist", "Finish the agreement and handover", "You agreed on a price in principle. It is not a contract yet: each side's own lawyer should review the sale agreement.", "Open the checklist"];
    const recordsLeft = d.items.filter((i) => i.stage === "records" && !mineDone(i));
    if (recordsLeft.length) return ["checklist", me === "seller" ? "Tick the records you have shared" : "Check the records and tick each one", `${recordsLeft.length} records ${recordsLeft.length === 1 ? "item is" : "items are"} not ticked by you yet.`, "Open the checklist"];
    if (me === "buyer" && !open) return ["offers", "Make an offer when you are ready", "Write the amount and how payment and handover will happen. Get independent advice first.", "Make an offer"];
    return ["checklist", "Keep the checklist moving", "An item is done when both of you have ticked it.", "Open the checklist"];
  };

  const checklistSection = (d) => {
    const me = d.room.side;
    const open = d.room.status === "approved";
    const box = (i, side) => { const on = !!(side === "seller" ? i.seller_done_at : i.buyer_done_at); return `<span class="nd-sl-tick ${on ? "is-on" : ""}"><span class="sr-only">${side === "seller" ? "Seller" : "Buyer"}: ${on ? "done" : "not yet"}</span><span aria-hidden="true">${on ? "✓" : ""}</span></span>`; };
    const groups = STAGES.map(([st, name]) => {
      const items = d.items.filter((i) => i.stage === st);
      if (!items.length) return "";
      return `<section class="nd-sl-stage" aria-labelledby="sls-${st}"><h3 id="sls-${st}">${esc(name)}</h3><ul class="nd-sl-items">${items.map((i) => {
        const mine = !!(me === "seller" ? i.seller_done_at : i.buyer_done_at);
        const both = !!(i.seller_done_at && i.buyer_done_at);
        return `<li class="${both ? "is-done" : ""}"><label class="nd-fr-check nd-sl-item"><input type="checkbox" data-nd-sl-tick="${esc(i.id)}"${mine ? " checked" : ""}${open ? "" : " disabled"}><span>${esc(i.title)}${i.added_by ? ` <span class="nd-fr-hint">(added by ${esc(sideName(i.added_by, me).toLowerCase())})</span>` : ""}</span></label><span class="nd-sl-ticks" aria-label="Who has ticked">${box(i, "seller")}<span aria-hidden="true">Seller</span>${box(i, "buyer")}<span aria-hidden="true">Buyer</span></span></li>`;
      }).join("")}</ul>${st === "records" ? servicesBox("room") : ""}</section>`;
    }).join("");
    const done = d.items.filter((i) => i.seller_done_at && i.buyer_done_at).length;
    return `<p class="nd-fr-hint">Tick your own box. An item is done when both of you have ticked it. ${done} of ${d.items.length} done.</p>${groups}`
      + (open ? `<details class="nd-sl-add"><summary>Add a checklist item</summary><form class="nd-fr-form" data-nd-sl-add-item><div class="nd-fr-field"><label for="slItem">What needs to be done</label><input id="slItem" name="title" maxlength="160" required autocomplete="off"></div><div class="nd-fr-field"><label for="slItemStage">Step</label><select id="slItemStage" name="stage">${STAGES.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select></div><button type="submit" class="nd-fr-btn nd-fr-btn-soft">Add item</button></form></details>` : "");
  };
  const documentsSection = (d) => {
    const me = d.room.side;
    const open = d.room.status === "approved";
    const rows = d.documents.map((x) => `<li class="nd-sl-doc${x.withdrawn_at ? " is-withdrawn" : ""}"><div><strong>${esc(x.title)}</strong><span class="nd-fr-hint">${esc(label(DOC_CATS, x.category))} · ${esc(fileKind(x.mime_type))}, ${esc(fileSize(x.size_bytes))} · shared by ${esc(sideName(x.shared_by, me).toLowerCase())} ${esc(day(x.created_at))}${x.withdrawn_at ? ` · withdrawn ${esc(day(x.withdrawn_at))}` : ""}</span></div>`
      + (x.withdrawn_at ? "" : `<div class="nd-sl-doc-actions"><button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-sl-open-doc="${esc(x.id)}">Open<span class="sr-only"> ${esc(x.title)}</span></button>${open && x.shared_by === me ? `<button type="button" class="nd-fr-link" data-nd-sl-withdraw-doc="${esc(x.id)}">Withdraw<span class="sr-only"> ${esc(x.title)}</span></button>` : ""}</div>`)
      + `</li>`).join("");
    return `<p class="nd-fr-hint">Private to the two of you. Each link works for 10 minutes. Opening a file shows on the timeline. Files are never deleted; the side that shared one can withdraw it.</p>`
      + (rows ? `<ul class="nd-sl-docs">${rows}</ul>` : `<p class="nd-fr-empty">${me === "seller" ? "Nothing shared yet. Start with your sales records and permits." : "Nothing shared yet. Ask the seller for their records in Questions."}</p>`)
      + (open ? `<form class="nd-fr-form nd-sl-upload" data-nd-sl-upload id="slUploadForm"><h3>Share a document</h3><div class="nd-fr-field"><label for="slDocFile">File</label><p class="nd-fr-hint" id="slDocFileHint">PDF, picture, spreadsheet or Word file, up to 4 MB.</p><input id="slDocFile" name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.csv,.xlsx,.docx" aria-describedby="slDocFileHint" required></div>`
        + `<div class="nd-fr-field"><label for="slDocTitle">Name</label><input id="slDocTitle" name="title" maxlength="120" placeholder="For example: Sales 2025 by month" autocomplete="off" required></div>`
        + `<div class="nd-fr-field"><label for="slDocCat">Kind</label><select id="slDocCat" name="category">${DOC_CATS.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select></div><p class="nd-fr-saved" data-nd-sl-upload-msg role="status" aria-live="polite"></p></form>` : "");
  };
  const questionsSection = (d) => {
    const me = d.room.side;
    const open = d.room.status === "approved";
    const answers = (q) => d.messages.filter((m) => m.reply_to === q.id);
    const qs = d.messages.filter((m) => m.kind === "question");
    return (qs.length ? `<ul class="nd-sl-qa">${qs.map((q) => `<li><article aria-labelledby="slq-${esc(q.id)}"><p class="nd-fr-hint" id="slq-${esc(q.id)}">${esc(sideName(q.side, me))} asked, ${esc(when(q.created_at))}</p><blockquote class="nd-fr-quote">${esc(q.body)}</blockquote>${q.side === me ? "" : (window.NDScam ? window.NDScam.note(q.body) : "") + (window.NDChat ? window.NDChat.translateButton("deal", q.id) : "")}`
      + answers(q).map((a) => `<div class="nd-sl-answer"><p class="nd-fr-hint">${esc(sideName(a.side, me))} answered, ${esc(when(a.created_at))}</p><p>${esc(a.body)}</p>${a.side === me ? "" : (window.NDScam ? window.NDScam.note(a.body) : "") + (window.NDChat ? window.NDChat.translateButton("deal", a.id) : "")}</div>`).join("")
      + (open && q.side !== me ? `<details class="nd-sl-add"><summary>Answer<span class="sr-only"> this question</span></summary><form class="nd-fr-form" data-nd-sl-answer data-id="${esc(q.id)}"><div class="nd-fr-field"><label for="sla-${esc(q.id)}">Your answer</label><textarea id="sla-${esc(q.id)}" name="body" rows="3" maxlength="2000" required></textarea></div><button type="submit" class="nd-fr-btn nd-fr-btn-soft">Send answer</button></form></details>` : "")
      + `</article></li>`).join("")}</ul>` : `<p class="nd-fr-empty">No questions yet.</p>`)
      + (open ? `<form class="nd-fr-form" data-nd-sl-ask-form id="slAskForm"><div class="nd-fr-field"><label for="slQ">Ask the ${me === "seller" ? "buyer" : "seller"} a question</label><textarea id="slQ" name="body" rows="3" maxlength="2000" required placeholder="${me === "seller" ? "For example: How will you pay, and when could you take over?" : "For example: Which months are slowest, and why?"}"></textarea></div><p class="nd-fr-saved" data-nd-sl-ask-msg role="status" aria-live="polite"></p></form>` : "");
  };
  const offersSection = (d) => {
    const me = d.room.side;
    const open = d.room.status === "approved";
    const OFFER = { open: "Open", accepted: "Accepted in principle", declined: "Declined", withdrawn: "Withdrawn", replaced: "Replaced by a newer offer" };
    const accepted = d.offers.some((o) => o.status === "accepted");
    const rows = d.offers.map((o) => `<li><article class="nd-sl-offer nd-sl-offer-${esc(o.status)}" aria-labelledby="slo-${esc(o.id)}"><h3 id="slo-${esc(o.id)}">${peso(o.amount_centavos)} <span class="nd-fr-status">${esc(OFFER[o.status] || o.status)}</span></h3>`
      + `<p class="nd-fr-hint">From ${esc(sideName(o.side, me).toLowerCase())}, ${esc(day(o.created_at))}${o.valid_until ? ` · valid until ${esc(day(o.valid_until))}` : ""}</p><p>${esc(o.terms)}</p>`
      + (o.response_note ? `<p class="nd-fr-hint">Reply: ${esc(o.response_note)}</p>` : "")
      + (open && o.status === "open" ? `<div class="nd-sl-decide-row">${o.side !== me ? `<button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-sl-respond="${esc(o.id)}" data-response="declined">Decline</button><button type="button" class="nd-fr-btn" data-nd-sl-respond="${esc(o.id)}" data-response="accepted">Accept in principle</button>` : `<button type="button" class="nd-fr-link" data-nd-sl-respond="${esc(o.id)}" data-response="withdrawn">Withdraw my offer</button>`}</div>` : "")
      + `</article></li>`).join("");
    return `<div class="nd-fr-note"><p>An accepted offer is an agreement in principle, not a contract. Put the final terms in a written sale agreement reviewed by each side's own lawyer. Payments happen directly between you; NegosyoDepot never holds money.</p></div>`
      + (rows ? `<ul class="nd-sl-offers">${rows}</ul>` : `<p class="nd-fr-empty">No offers yet.</p>`)
      + (open && !accepted ? `<form class="nd-fr-form nd-sl-offer-form" data-nd-sl-offer-form id="slOfferForm"><h3>${d.offers.some((o) => o.status === "open") ? "Make a counter-offer" : "Make an offer"}</h3>`
        + `<div class="nd-fr-field"><label for="slAmount">Amount</label><div class="nd-fr-prefix"><span aria-hidden="true">₱</span><input id="slAmount" name="amount" inputmode="numeric" required autocomplete="off"></div></div>`
        + `<div class="nd-fr-field"><label for="slTerms">Terms</label><p class="nd-fr-hint" id="slTermsHint">How and when payment happens, what is included, handover and training.</p><textarea id="slTerms" name="terms" rows="4" maxlength="2000" aria-describedby="slTermsHint" required></textarea></div>`
        + `<div class="nd-fr-field"><label for="slUntil">Valid until (optional)</label><input id="slUntil" name="validUntil" type="date"></div><p class="nd-fr-saved" data-nd-sl-offer-msg role="status" aria-live="polite"></p></form>` : "");
  };
  const timelineSection = (d) => (d.events.length ? `<ol class="nd-sl-timeline">${d.events.map((e) => eventLine(e, d.room.side)).join("")}</ol>` : `<p class="nd-fr-empty">Nothing yet.</p>`);
  const SECTION_BODY = { checklist: checklistSection, documents: documentsSection, questions: questionsSection, offers: offersSection, timeline: timelineSection };
  const MAIN_ACTION = {
    documents: ["slUploadForm", "Share this document"], questions: ["slAskForm", "Send question"], offers: ["slOfferForm", "Send offer"],
  };
  const counts = (d) => ({
    checklist: `${d.items.filter((i) => i.seller_done_at && i.buyer_done_at).length}/${d.items.length}`,
    documents: String(d.documents.filter((x) => !x.withdrawn_at).length),
    questions: String(d.messages.filter((m) => m.kind === "question").length),
    offers: String(d.offers.length), timeline: String(d.events.length),
  });

  const renderRoom = (focus) => {
    const box = document.querySelector("[data-nd-sl-room]");
    if (!box || !room?.data) return;
    const d = room.data;
    const r = d.room;
    const me = r.side;
    const l = r.listing || {};
    const lead = document.querySelector("[data-nd-sl-room-lead]");
    if (lead) lead.textContent = [l.title, l.area_name].filter(Boolean).join(", ");
    const nextCard = (title, text, action, attrs) => `<section class="nd-next nd-sl-next" aria-label="Your next step"><p class="nd-next-kicker">Your next step</p><h2>${esc(title)}</h2><p>${esc(text)}</p>${attrs.startsWith("#") ? `<a class="nd-next-action" href="${attrs}">${esc(action)}</a>` : `<button type="button" class="nd-next-action" ${attrs}>${esc(action)}</button>`}</section>`;
    if (r.status === "requested" || r.status === "declined" || r.status === "withdrawn") {
      box.innerHTML = (r.status === "requested"
        ? nextCard(me === "seller" ? "Approve or decline this buyer" : "Wait for the seller's answer", me === "seller" ? "Read the buyer's introduction, then decide in your deal rooms." : "The seller decides who can enter. You will see the answer in your deal rooms.", me === "seller" ? "See buyer requests" : "See my requests", "#/deal-rooms")
        : nextCard("This deal room is not open", r.decision_note ? `${STATUS[r.status]}. From the seller: ${r.decision_note}` : `${STATUS[r.status]}.`, "Back to your deal rooms", "#/deal-rooms"));
      return;
    }
    const tab = room.tab;
    const c = counts(d);
    const next = roomNext(d);
    const offer = d.offers.find((o) => o.status === "accepted") || d.offers.find((o) => o.status === "open");
    const action = r.status === "approved" ? MAIN_ACTION[tab] : null;
    box.innerHTML = (r.status === "closed" ? `<div class="nd-fr-note" role="status"><p><strong>This deal room is closed.</strong> ${me === "seller" ? "You can still read it. Nothing in it can change." : ""}</p></div>` : "")
      + (next ? nextCard(next[1], next[2], next[3], `data-nd-sl-tab="${next[0]}" data-nd-sl-go`) : r.status === "closed" ? nextCard("Look for your next opportunity", "This deal room is closed.", me === "seller" ? "Back to selling" : "Browse businesses for sale", me === "seller" ? "#/sell" : "#/buy-business") : "")
      + (me === "buyer" && d.offers.some((o) => o.status === "accepted") && d.items.some((i) => i.stage === "handover") && d.items.filter((i) => i.stage === "handover").every((i) => i.seller_done_at && i.buyer_done_at)
        ? `<div class="nd-fr-note nd-fr-note-ok"><p><strong>Handover done.</strong> Plan your first month as the new owner: permits, supplier, POS and your online store.</p><a class="nd-fr-btn" href="#/launch?start=1&from=sale">Start my launch checklist</a></div>` : "")
      + `<div class="nd-sl-room">`
      + `<div class="nd-sl-tabs" role="tablist" aria-label="Deal room sections">${SECTIONS.map(([k, n]) => `<button type="button" role="tab" id="slt-${k}" aria-controls="slp-${k}" aria-selected="${tab === k}" tabindex="${tab === k ? 0 : -1}" data-nd-sl-tab="${k}" class="nd-sl-tab nd-sl-tab-${k}">${esc(n)} <span class="nd-fr-count">${esc(c[k])}</span></button>`).join("")}</div>`
      + `<div class="nd-sl-panel" role="tabpanel" id="slp-${tab}" aria-labelledby="slt-${tab}"><h2 class="nd-sl-panel-title" tabindex="-1">${esc(SECTIONS.find(([k]) => k === tab)[1])}</h2>${SECTION_BODY[tab](d)}</div>`
      + `<aside class="nd-sl-context" aria-label="About this deal">`
      + `<section class="nd-sl-summary"><h2>About this deal</h2><dl class="nd-fr-facts nd-fr-facts-tight"><div><dt>Business</dt><dd>${esc(l.title || "")}${l.area_name ? `, ${esc(l.area_name)}` : ""}</dd></div><div><dt>You are</dt><dd>The ${esc(me)}</dd></div><div><dt>NDA</dt><dd>Accepted by the buyer ${esc(day(r.nda_accepted_at))}</dd></div><div><dt>Latest offer</dt><dd>${offer ? `${peso(offer.amount_centavos)} (${offer.status === "accepted" ? "accepted in principle" : "open"})` : "None yet"}</dd></div></dl>`
      + `${me === "seller" && r.status === "approved" ? `<button type="button" class="nd-fr-link" data-nd-sl-close-room>Close this deal room</button>` : ""}${me === "buyer" && r.status === "approved" ? `<button type="button" class="nd-fr-link" data-nd-sl-leave-room>Leave this deal room</button>` : ""}</section>`
      + `<section class="nd-sl-side-timeline" aria-labelledby="slTl" tabindex="0"><h2 id="slTl">Timeline</h2>${timelineSection({ ...d, events: d.events.slice(0, 12) })}</section></aside>`
      + (action ? `<div class="nd-fr-actions nd-sl-room-action"><button type="submit" form="${action[0]}" class="nd-fr-btn">${esc(action[1])}</button></div>` : "")
      + `</div>`
      + `<p class="nd-fr-advice">NegosyoDepot does not check documents, value businesses, or give legal, tax or investment advice. Payments happen directly between the buyer and the seller. Get independent advice before you sign or pay anything.</p>`;
    if (focus === "panel") box.querySelector(".nd-sl-panel-title")?.focus();
    if (focus === "tab") box.querySelector(`[data-nd-sl-tab="${tab}"][role="tab"]`)?.focus();
    if (tab === "checklist") fillServices();
  };
  const loadRoom = async (focus) => {
    const box = document.querySelector("[data-nd-sl-room]");
    if (!box || !room) return;
    const { status, body } = await api(`/api/sale/rooms/${encodeURIComponent(room.id)}`);
    if (!document.contains(box)) return;
    if (body?.configured === false) { box.innerHTML = `<div class="nd-fr-note"><p>Deal rooms open when NegosyoDepot's database is switched on.</p></div>`; return; }
    if (status !== 200 || !body?.room) { box.innerHTML = `<div class="nd-fr-note nd-fr-note-warn" role="alert"><p>${esc(body?.error || "Could not open this deal room. Please try again.")}</p><a class="nd-fr-link" href="#/deal-rooms">Back to your deal rooms</a></div>`; return; }
    room.data = body;
    renderRoom(focus);
  };
  const roomPage = (id) => {
    const tab = new URLSearchParams(query()).get("tab");
    room = { id, data: null, tab: SECTIONS.some(([k]) => k === tab) ? tab : "checklist" };
    if (signedIn()) setTimeout(() => loadRoom(), 0);
    return pageHead(`<a href="#/deal-rooms">Deal rooms</a>`, "Sell or buy a business · Deal", "Deal room", `<span data-nd-sl-room-lead></span>`)
      + `<section class="section nd-fr-wrap"><div class="container"><div data-nd-sl-room>${signedIn() ? `<p class="nd-fr-hint">Opening the deal room…</p>` : signInPrompt("open this deal room")}</div></div></section>`;
  };
  const roomAction = async (payload, msgBox) => {
    if (msgBox) msgBox.textContent = "Saving…";
    const { status, body } = await api(`/api/sale/rooms/${encodeURIComponent(room.id)}`, { method: "POST", body: JSON.stringify(payload) });
    if (status === 200 && body?.ok) { if (payload.action === "message") window.NDChatSound?.play("sent"); await loadRoom(); return true; }
    const text = body?.error || (body?.errors || []).join(" ") || "Could not save. Please try again.";
    if (msgBox) msgBox.textContent = text; else say(text);
    return false;
  };

  // =============================================================================================================
  // Routing and events
  // =============================================================================================================
  const previousInfoPage = infoPage;
  window.infoPage = function saleOrInfoPage(path) {
    if (path === "/sell") return prepPage();
    if (path === "/sell/teaser") return teaserPage(query());
    if (path === "/buy-business") return browsePage(query());
    if (path.startsWith("/buy-business/")) return detailPage(decodeURIComponent(path.split("/")[2] || ""));
    if (path === "/deal-rooms") return roomsPage();
    if (path.startsWith("/deal-room/")) return roomPage(decodeURIComponent(path.split("/")[2] || ""));
    return previousInfoPage(path);
  };

  document.addEventListener("input", (e) => {
    const el = e.target;
    const nf = el.closest?.("[data-nd-sl-nda-form]");
    if (nf) { nf.querySelector("[data-nd-sl-nda-msg]").textContent = ""; return; }
    const pf = el.closest?.("[data-nd-sl-prep]");
    if (pf && el.type === "checkbox") {
      write(PREP_KEY, { ...prep(), [el.name]: el.checked });
      const p = document.querySelector("[data-nd-sl-progress]");
      if (p) p.textContent = `${prepDone()} of ${PREP.length} done`;
      return;
    }
    const f = el.closest?.("[data-nd-sl-form]");
    if (f && form && el.name) {
      if (el.name === "included") form.draft.included = [...f.querySelectorAll('input[name="included"]:checked')].map((x) => x.value);
      else form.draft[el.name] = el.value;
      keepForm();
      const s = f.querySelector("[data-nd-sl-saved]");
      if (s) s.textContent = "Saved on this device.";
      if (el.name === "title" || el.name === "summary") showReveal();
    }
  });
  document.addEventListener("change", (e) => {
    if (e.target.closest?.("[data-nd-sl-form], [data-nd-sl-prep]") && (e.target.tagName === "SELECT" || e.target.type === "checkbox")) e.target.dispatchEvent(new Event("input", { bubbles: true }));
    const tick = e.target.closest?.("[data-nd-sl-tick]");
    if (tick && room) { tick.disabled = true; roomAction({ action: "tick", item: tick.dataset.ndSlTick, done: tick.checked }).then((ok) => { if (ok) { say(tick.checked ? "Ticked" : "Unticked"); document.querySelector(`[data-nd-sl-tick="${CSS.escape(tick.dataset.ndSlTick)}"]`)?.focus(); } else { tick.checked = !tick.checked; tick.disabled = false; } }); }
  });

  document.addEventListener("submit", async (e) => {
    const t = e.target;
    if (t.closest?.("[data-nd-sl-form]")) { e.preventDefault(); if (form.step < STEPS.length - 1) { form.step += 1; keepForm(); rerenderForm(); window.scrollTo(0, 0); } return; }
    if (t.closest?.("[data-nd-sl-prep]")) { e.preventDefault(); return; }
    const ff = t.closest?.("[data-nd-sl-filters]");
    if (ff) {
      e.preventDefault();
      const d = new FormData(ff);
      ff.closest("dialog")?.close();
      location.hash = `/buy-business${toQuery({ price: String(d.get("max") || ""), years: String(d.get("years") || ""), area: String(d.get("area") || "").trim().slice(0, 80), category: String(d.get("cat") || "") })}`;
      return;
    }
    const nf = t.closest?.("[data-nd-sl-nda-form]");
    if (nf) {
      e.preventDefault();
      const d = new FormData(nf);
      const msg = nf.querySelector("[data-nd-sl-nda-msg]");
      const intro = String(d.get("intro") || "").trim();
      if (!d.get("accept")) { msg.textContent = "Tick the box to accept the confidentiality promise first."; nf.querySelector('[name="accept"]').focus(); return; }
      if (intro.length < 20) { msg.textContent = "Introduce yourself in at least 20 letters so the seller can decide."; nf.querySelector("#slIntro").focus(); return; }
      msg.textContent = "Sending…";
      const { status, body } = await api("/api/sale/rooms", { method: "POST", body: JSON.stringify({ listingId: nf.dataset.id, ndaAccepted: true, ndaVersion: nf.dataset.version, intro, budget: d.get("budget") || undefined, timeline: d.get("timeline") || undefined }) });
      if (status === 201) {
        write(REQUESTED_KEY, [...new Set([...list(REQUESTED_KEY), nf.dataset.id])]);
        nf.outerHTML = `<div class="nd-fr-note nd-fr-note-ok" role="status"><p><strong>Sent.</strong> The seller decides who can enter. You will see the answer in <a href="#/deal-rooms">Your deal rooms</a>. Keep your promise: do not share what you see.</p></div>`;
        say("Request sent to the seller");
      } else msg.textContent = body?.error || (body?.errors || []).join(" ") || "Could not send. Please try again.";
      return;
    }
    const df = t.closest?.("[data-nd-sl-decide]");
    if (df) {
      e.preventDefault();
      const decision = e.submitter?.value === "approved" ? "approved" : "declined";
      const msg = df.querySelector("[data-nd-sl-decide-msg]");
      msg.textContent = "Saving…";
      const { status, body } = await api("/api/sale/rooms", { method: "PATCH", body: JSON.stringify({ id: df.dataset.id, decision, note: new FormData(df).get("note") || "" }) });
      if (status === 200) { say(decision === "approved" ? "Approved. The deal room is open." : "Declined"); if (typeof page === "function") page(); }
      else msg.textContent = body?.error || "Could not save. Please try again.";
      return;
    }
    if (!room) return;
    const af = t.closest?.("[data-nd-sl-ask-form]");
    if (af) { e.preventDefault(); const body = String(new FormData(af).get("body") || "").trim(); const msg = af.querySelector("[data-nd-sl-ask-msg]"); if (body.length < 2) { msg.textContent = "Write your question first."; return; } if (await roomAction({ action: "message", body }, msg)) say("Question sent"); return; }
    const an = t.closest?.("[data-nd-sl-answer]");
    if (an) { e.preventDefault(); const body = String(new FormData(an).get("body") || "").trim(); if (body.length < 2) return; if (await roomAction({ action: "message", body, replyTo: an.dataset.id })) say("Answer sent"); return; }
    const ai = t.closest?.("[data-nd-sl-add-item]");
    if (ai) { e.preventDefault(); const d = new FormData(ai); if (await roomAction({ action: "add_item", title: d.get("title"), stage: d.get("stage") })) say("Item added"); return; }
    const of = t.closest?.("[data-nd-sl-offer-form]");
    if (of) {
      e.preventDefault();
      const d = new FormData(of);
      const msg = of.querySelector("[data-nd-sl-offer-msg]");
      if (await roomAction({ action: "offer", amount: d.get("amount"), terms: d.get("terms"), validUntil: d.get("validUntil") || undefined }, msg)) say("Offer sent");
      return;
    }
    const uf = t.closest?.("[data-nd-sl-upload]");
    if (uf) {
      e.preventDefault();
      const msg = uf.querySelector("[data-nd-sl-upload-msg]");
      const file = uf.querySelector("#slDocFile").files?.[0];
      if (!file) { msg.textContent = "Choose a file to share."; uf.querySelector("#slDocFile").focus(); return; }
      if (file.size > 4 * 1024 * 1024) { msg.textContent = "This file is over 4 MB. Make it smaller first."; return; }
      const d = new FormData(uf);
      if (!String(d.get("title") || "").trim()) d.set("title", file.name.replace(/\.[^.]+$/, "").slice(0, 120));
      msg.textContent = "Sharing…";
      try {
        const r = await fetch(`/api/sale/rooms/${encodeURIComponent(room.id)}/documents`, { method: "POST", body: d, credentials: "same-origin" });
        const body = await r.json().catch(() => null);
        if (r.status === 201) { say("Document shared"); await loadRoom(); return; }
        msg.textContent = body?.error || (body?.errors || []).join(" ") || "Could not share. Please try again.";
      } catch { msg.textContent = "Could not share. Check your connection and try again."; }
    }
  });

  const setTab = (k, focus) => { if (!room) return; room.tab = k; history.replaceState(null, "", `#/deal-room/${encodeURIComponent(room.id)}?tab=${k}`); renderRoom(focus); };
  document.addEventListener("keydown", (e) => {
    const tabEl = e.target.closest?.('.nd-sl-tabs [role="tab"]');
    if (!tabEl || !["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const keys = SECTIONS.map(([k]) => k);
    const i = keys.indexOf(tabEl.dataset.ndSlTab);
    const next = e.key === "Home" ? 0 : e.key === "End" ? keys.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + keys.length) % keys.length;
    setTab(keys[next], "tab");
  });

  document.addEventListener("click", async (e) => {
    const t = e.target;
    if (t.closest?.("[data-nd-sl-back]")) { form.step = Math.max(0, form.step - 1); keepForm(); rerenderForm(); return; }
    const go = t.closest?.("[data-nd-sl-goto]");
    if (go) { form.step = Number(go.dataset.ndSlGoto); keepForm(); rerenderForm(); return; }
    if (t.closest?.("[data-nd-sl-save-draft]")) { sendTeaser("save"); return; }
    if (t.closest?.("[data-nd-sl-submit]")) {
      const x = toTeaser(form.draft);
      const gaps = teaserMissing(x);
      if (gaps.length) { serverMessage(`<div class="nd-fr-note nd-fr-note-warn" role="alert"><p>Finish the teaser first: ${gaps.map(esc).join(", ")}.</p></div>`); return; }
      sendTeaser("submit");
      return;
    }
    if (t.closest?.("[data-nd-sl-edit]")) {
      const { status, body } = await api("/api/sale/listings", { method: "POST", body: JSON.stringify({ id: form.id, action: "edit" }) });
      if (status === 200) { form.status = "draft"; keepForm(); rerenderForm(false); say("Moved back to draft"); }
      else serverMessage(`<div class="nd-fr-note nd-fr-note-warn" role="alert"><p>${esc(body?.error || "Could not change it. Please try again.")}</p></div>`);
      return;
    }
    if (t.closest?.(".nd-fb-toggle[data-nd-sl-save]")) return; // handled below
    const open = t.closest?.("[data-nd-sl-open]");
    if (open && window.matchMedia("(min-width:600px)").matches) { const x = byId(open.dataset.ndSlOpen); if (x && showDetail(x)) e.preventDefault(); return; }
    const ask = t.closest?.("[data-nd-sl-ask]");
    if (ask) { const x = byId(ask.dataset.ndSlAsk); if (x) openNda(x, ask); return; }
    if (t.closest?.("[data-nd-sl-open-filters]")) { const d = document.querySelector("[data-nd-sl-sheet]"); d._opener = t.closest("button"); d.showModal(); d.querySelector("select")?.focus(); return; }
    if (t.closest?.("[data-nd-sl-clear]")) { t.closest("dialog")?.close(); location.hash = `/buy-business${withExamples() ? "?examples=1" : ""}`; return; }
    const dlg = t.closest?.("dialog.nd-fb-sheet");
    if (dlg && (t === dlg || t.closest("[data-nd-sl-close]"))) { dlg.close(); return; }
    const wd = t.closest?.("[data-nd-sl-withdraw]");
    if (wd) { const { status, body } = await api("/api/sale/rooms", { method: "PATCH", body: JSON.stringify({ id: wd.dataset.ndSlWithdraw, decision: "withdrawn" }) }); if (status === 200) { say("Request withdrawn"); if (typeof page === "function") page(); } else say(body?.error || "Could not withdraw. Please try again."); return; }
    if (!room) return;
    const tb = t.closest?.("[data-nd-sl-tab]");
    if (tb) { setTab(tb.dataset.ndSlTab, tb.hasAttribute("data-nd-sl-go") ? "panel" : "tab"); return; }
    const od = t.closest?.("[data-nd-sl-open-doc]");
    if (od) {
      const win = window.open("", "_blank");
      if (win) win.opener = null;
      const { status, body } = await api(`/api/sale/rooms/${encodeURIComponent(room.id)}/documents?doc=${encodeURIComponent(od.dataset.ndSlOpenDoc)}`);
      if (status === 200 && body?.url && /^https:\/\//.test(body.url)) { if (win) win.location.href = body.url; else location.href = body.url; say("The link works for 10 minutes"); loadRoom(); }
      else { win?.close(); say(body?.error || "Could not open this document. Please try again."); }
      return;
    }
    const wdoc = t.closest?.("[data-nd-sl-withdraw-doc]");
    if (wdoc) { if (await roomAction({ action: "withdraw_document", document: wdoc.dataset.ndSlWithdrawDoc })) say("Document withdrawn"); return; }
    const rs = t.closest?.("[data-nd-sl-respond]");
    if (rs) { const r = rs.dataset.response; if (await roomAction({ action: "respond", offer: rs.dataset.ndSlRespond, response: r })) say(r === "accepted" ? "Accepted in principle" : r === "declined" ? "Offer declined" : "Offer withdrawn"); return; }
    const cr = t.closest?.("[data-nd-sl-close-room], [data-nd-sl-leave-room]");
    if (cr) {
      const decision = cr.hasAttribute("data-nd-sl-close-room") ? "closed" : "withdrawn";
      const { status, body } = await api("/api/sale/rooms", { method: "PATCH", body: JSON.stringify({ id: room.id, decision }) });
      if (status === 200) { say(decision === "closed" ? "Deal room closed" : "You left the deal room"); loadRoom(); } else say(body?.error || "Could not change it. Please try again.");
    }
  });
  // Save toggles on teasers.
  document.addEventListener("click", (e) => {
    const sv = e.target.closest?.(".nd-fb-toggle[data-nd-sl-save]");
    if (!sv) return;
    const id = sv.dataset.ndSlSave;
    const now = list(SAVED_KEY);
    const on = !now.includes(id);
    write(SAVED_KEY, on ? [...now, id] : now.filter((x) => x !== id));
    const x = byId(id);
    if (x) document.querySelectorAll(`.nd-fb-toggle[data-nd-sl-save="${CSS.escape(id)}"]`).forEach((b) => { b.outerHTML = saveBtn(x); });
    document.querySelector(`.nd-fb-toggle[data-nd-sl-save="${CSS.escape(id)}"]`)?.focus();
    say(on ? "Saved" : "Removed from saved");
  });
  document.addEventListener("close", (e) => {
    if (e.target.matches?.("dialog[data-nd-sl-sheet], dialog[data-nd-sl-nda]") && e.target._opener && document.contains(e.target._opener)) e.target._opener.focus();
  }, true);

  window.NDSale = { revealing, toTeaser, teaserMissing, matches, filtersFrom, roomNext, EXAMPLES, PREP };
})();
