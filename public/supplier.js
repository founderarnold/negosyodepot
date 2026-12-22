/*
 * Supplier, manufacturer, toll and OEM maker journey (uses window.NDFranchise from franchise.js for the shared labels,
 * money, page head and server calls, and window.NDPsgc from psgc.js for delivery areas).
 *   #/supplier            The supplier's capability profile: one form, filled in from the FLAME PH business
 *                         (/api/franchise/my-businesses). Products, minimum order, price tiers by quantity, capacity
 *                         band, lead time, delivery areas (PSGC), certifications (always "Submitted, not yet reviewed")
 *                         and sample policy, plus a link to the supplier's MarketplacePH store. Saved on this device as
 *                         you type; "Send for review" sends it to the review queue (/api/supplier/profile).
 *   #/suppliers           Buyers find suppliers. Filters in a bottom sheet on phones; list and detail side by side
 *                         from 600px; filters, list and detail from 1024px.
 *   #/suppliers/<id>      One supplier: capability profile, FLAME PH trust labels in plain words, and the actions
 *                         Request a quote, Request a sample, Join a group order (flameph.org, pre-filled), and the
 *                         supplier's MarketplacePH store for retail products.
 *   #/supplier/requests   Quote and sample requests: received (the supplier answers) and sent (the buyer reads answers).
 * Trust labels come only from FLAME PH (/api/ecosystem/badges, through the server). "FLAME PH accredited partner" shows
 * only when FLAME PH says so. NegosyoDepot never grants accreditation, never handles money, and gives no legal advice.
 */
(() => {
  const F = window.NDFranchise;
  if (!F || typeof infoPage !== "function") return;
  const { esc, peso, label, read, write, api, signInPrompt, pageHead, CATEGORIES } = F;
  const P = window.NDPsgc || { regions: [], provinces: [], name: () => "", regionOf: () => null, isRegion: () => false };
  const DRAFT_KEY = "nd_supplier_profile_v1";
  const INBOX_KEY = "nd_supplier_inbox_v1";
  const signedIn = () => window.NegosyoDepotAuth?.signedIn === true;
  const say = (text) => { if (typeof toast === "function") toast(text); };
  const query = () => location.hash.split("?").slice(1).join("?");
  const day = (v) => (v ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00` : v).toLocaleDateString("en-PH", { year: "numeric", month: "short", day: "numeric" }) : "");
  const qty = (n) => (n == null || n === "" ? "" : Number(n).toLocaleString("en-PH", { maximumFractionDigits: 2 }));
  const unitPrice = (c) => (c == null ? "" : `₱${(Number(c) / 100).toLocaleString("en-PH", { minimumFractionDigits: Number(c) % 100 ? 2 : 0, maximumFractionDigits: 2 })}`);
  const notGiven = `<span class="nd-fr-missing">Not given yet</span>`;
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

  // ---- Labels ----
  const KINDS = [["manufacturer", "Manufacturer"], ["toll_manufacturer", "Toll manufacturer (makes products for your brand)"], ["oem", "OEM maker"], ["wholesaler", "Wholesaler"], ["distributor", "Distributor"], ["importer", "Importer"], ["other", "Other supplier"]];
  const KIND_SHORT = { toll_manufacturer: "Toll manufacturer" };
  const CAPACITY = [["under_1k", "Under 1,000 a month"], ["1k_10k", "1,000 to 10,000 a month"], ["10k_100k", "10,000 to 100,000 a month"], ["over_100k", "More than 100,000 a month"]];
  const SAMPLES = [["free", "Free samples"], ["paid", "Paid samples"], ["paid_credited", "Paid samples, deducted from your first order"], ["none", "No samples"]];
  const CERTS = [["fda_lto", "FDA License to Operate (LTO)"], ["fda_cpr", "FDA product registration (CPR)"], ["halal", "Halal certificate"], ["gmp", "GMP certificate"], ["haccp", "HACCP certificate"], ["iso", "ISO certificate"], ["bmbe", "BMBE certificate"], ["dti_ps", "DTI PS or ICC mark"], ["other", "Other certificate or permit"]];
  const REQ_STATUS = { open: "Waiting for the supplier", answered: "Answered", declined: "Declined", closed: "Closed" };
  const LISTING_STATUS = { draft: "Draft", in_review: "In review", published: "Published", paused: "Paused", closed: "Closed" };
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const kindName = (k) => KIND_SHORT[k] || label(KINDS, k);
  const areaName = (code) => P.name(code) || code;
  const ADVICE = "The supplier gave these details. NegosyoDepot has not checked them. Ask for a written quote and check permits and certificates yourself before you order. Payments happen directly between you and the supplier.";

  /** Trust in plain words, only from what FLAME PH sent. Never "Verified". */
  const trustLabels = (x) => {
    if (x.example) return [];
    const b = x.badge || null;
    const since = b?.memberSince && /^\d{4}-\d{2}$/.test(b.memberSince) ? `${MONTHS[Number(b.memberSince.slice(5)) - 1]} ${b.memberSince.slice(0, 4)}` : "";
    const out = [since ? `FLAME PH member since ${since}` : "FLAME PH member", "Profile reviewed before it was published"];
    if (b?.verified) out.push("Business documents reviewed by FLAME PH");
    if (b?.counted > 0) out.push(`${b.counted} completed ${b.counted === 1 ? "transaction" : "transactions"} recorded on FLAME PH`);
    if (b?.accredited) out.push("FLAME PH accredited partner");
    return out;
  };
  const trustList = (x) => { const t = trustLabels(x); return t.length ? `<ul class="nd-sl-trust" aria-label="What FLAME PH knows about this supplier">${t.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>` : ""; };

  const tiersOf = (s) => (Array.isArray(s.moq_price_tiers) ? s.moq_price_tiers : []).filter((t) => t && t.min_qty != null).slice().sort((a, b) => a.min_qty - b.min_qty);
  const unitOf = (s, t) => (t?.unit || s.min_order_unit || "units");
  const lowestPrice = (s) => { const t = tiersOf(s); return t.length ? t.reduce((m, x) => (Number(x.unit_price_centavos) < Number(m.unit_price_centavos) ? x : m)) : null; };
  const deliveryText = (s) => (s.delivery_nationwide ? "Anywhere in the Philippines" : (s.delivery_psgc || []).map(areaName).join(", "));
  const leadText = (d) => (d == null ? "" : Number(d) === 0 ? "Ready stock, ships right away" : `About ${d} ${Number(d) === 1 ? "day" : "days"}`);
  const certText = (c) => `${esc(c.kind === "other" ? c.label || "Other certificate" : label(CERTS, c.kind))}${c.ref ? ` · ${esc(c.ref)}` : ""}`;
  const storeUrl = (u) => (typeof u === "string" && /^https:\/\/(www\.)?marketplaceph\.com\//.test(u) ? u : "");

  /** The capability profile. `s` is a listing_supplier_capability row (or toDetail()). Every value is escaped. */
  const profileCard = (s, { heading = "Capability profile", headingLevel = 2 } = {}) => {
    const h = `h${headingLevel}`;
    const row = (t, v) => `<div><dt>${t}</dt><dd>${v || notGiven}</dd></div>`;
    const tiers = tiersOf(s);
    const certs = Array.isArray(s.certifications) ? s.certifications : [];
    return `<section class="nd-fr-card nd-sp-card" aria-label="${esc(heading)}"><${h} class="nd-fr-card-title">${esc(heading)}</${h}>`
      + `<dl class="nd-fr-facts">`
      + row("Makes or supplies", (s.product_lines || []).map(esc).join(", "))
      + row("Type of supplier", s.capability_kind ? esc(kindName(s.capability_kind)) : "")
      + row("Minimum order", s.min_order_qty != null ? `${qty(s.min_order_qty)} ${esc(s.min_order_unit || "units")}` : "")
      + row("Monthly capacity", s.capacity_band ? `${esc(label(CAPACITY, s.capacity_band))}${s.capacity_unit ? ` (${esc(s.capacity_unit)})` : ""}${s.monthly_capacity_note ? `<br>${esc(s.monthly_capacity_note)}` : ""}` : "")
      + row("Lead time", leadText(s.lead_time_days))
      + row("Delivers to", esc(deliveryText(s)))
      + row("Samples", s.sample_policy ? `${esc(label(SAMPLES, s.sample_policy))}${s.sample_note ? `<br>${esc(s.sample_note)}` : ""}` : "")
      + `</dl><h${headingLevel + 1} class="nd-fr-tiers-title">Price per unit by quantity</h${headingLevel + 1}>`
      + (tiers.length ? `<table class="nd-sp-tiers"><caption class="sr-only">Price per unit by quantity</caption><thead><tr><th scope="col">If you order</th><th scope="col">Price per unit</th></tr></thead><tbody>${tiers.map((t, i) => `<tr><td>${qty(t.min_qty)}${tiers[i + 1] ? ` to ${qty(tiers[i + 1].min_qty - 1)}` : " or more"} ${esc(unitOf(s, t))}</td><td>${unitPrice(t.unit_price_centavos)}</td></tr>`).join("")}</tbody></table>` : `<p>${notGiven}</p>`)
      + `<h${headingLevel + 1} class="nd-fr-tiers-title">Certificates and permits</h${headingLevel + 1}>`
      + (certs.length ? `<ul class="nd-sp-certs">${certs.map((c) => `<li><span>${certText(c)}</span><span class="nd-sp-cert-status">Submitted, not yet reviewed</span></li>`).join("")}</ul>` : `<p class="nd-fr-hint">None listed.</p>`)
      + `</section>`;
  };

  // =============================================================================================================
  // #/supplier: the supplier's own capability profile
  // =============================================================================================================
  const blank = () => ({ id: null, status: "draft", draft: { tiers: [{}, {}], certifications: [], deliveryAreas: [] }, savedAt: null });
  let form = null;
  const loadForm = () => { const s = read(DRAFT_KEY, null); return s && typeof s === "object" && s.draft ? { ...blank(), ...s } : blank(); };
  const keepForm = () => { form.savedAt = new Date().toISOString(); write(DRAFT_KEY, form); };
  const toCentavos = (v) => { const n = typeof v === "string" && v.trim() ? Number(v.replace(/[₱,\s]/g, "")) : typeof v === "number" ? v : NaN; return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null; };
  const int = (v, min, max) => { const n = typeof v === "string" && v.trim() ? Number(v.replace(/,/g, "")) : typeof v === "number" ? v : NaN; return Number.isInteger(n) && n >= min && n <= max ? n : null; };
  const productsOf = (v) => [...new Set(String(v || "").split(/[\n,]/).map((x) => x.trim().replace(/\s+/g, " ")).filter((x) => x.length >= 2))].slice(0, 30);

  /** The form's draft in the database's shape (same rules as lib/supplier.ts), for the preview and the checklist. */
  const toDetail = (d) => {
    const unit = (d.unit || "").trim() || null;
    const tiers = (d.tiers || []).map((t) => ({ min_qty: int(t?.minQty, 1, 100000000), unit_price_centavos: toCentavos(t?.price), unit })).filter((t) => t.min_qty !== null && t.unit_price_centavos !== null).sort((a, b) => a.min_qty - b.min_qty);
    const moq = int(d.minOrderQty, 1, 100000000);
    return {
      capability_kind: d.kind || "other", product_lines: productsOf(d.products), moq_price_tiers: tiers,
      min_order_qty: moq ?? tiers[0]?.min_qty ?? null, min_order_unit: unit, lead_time_days: int(d.leadTimeDays, 0, 365),
      capacity_band: d.capacity || null, capacity_unit: (d.capacityUnit || "").trim() || unit, monthly_capacity_note: (d.capacityNote || "").trim() || null,
      delivery_nationwide: d.nationwide === true, delivery_psgc: d.nationwide ? [] : (d.deliveryAreas || []).map((a) => a.code),
      certifications: (d.certifications || []).filter((c) => c?.kind).map((c) => ({ kind: c.kind, ref: (c.ref || "").trim() || null, label: c.kind === "other" ? (c.label || "").trim() || null : null })),
      sample_policy: d.samplePolicy || null, sample_note: (d.sampleNote || "").trim() || null, marketplaceph_url: storeUrl((d.marketplaceUrl || "").trim()) || null,
    };
  };
  const missing = (s) => [
    !s.product_lines.length && "products or capabilities", s.min_order_qty == null && "minimum order", !s.moq_price_tiers.length && "price tiers",
    !s.capacity_band && "monthly capacity", s.lead_time_days == null && "lead time", !s.delivery_nationwide && !s.delivery_psgc.length && "delivery areas",
    !s.sample_policy && "sample policy",
  ].filter(Boolean);

  /** A row from /api/supplier/profile back into the form's draft. */
  const fromRow = (l) => {
    const s = (Array.isArray(l.listing_supplier_capability) ? l.listing_supplier_capability[0] : l.listing_supplier_capability) || {};
    return {
      id: l.id, status: l.status, savedAt: l.updated_at,
      draft: {
        businessName: l.organization_name || "", title: l.title || "", category: l.category || "", summary: l.summary || "", kind: s.capability_kind || "",
        products: (s.product_lines || []).join(", "), unit: s.min_order_unit || "", minOrderQty: s.min_order_qty ?? "", leadTimeDays: s.lead_time_days ?? "",
        tiers: tiersOf(s).map((t) => ({ minQty: String(t.min_qty), price: String(Number(t.unit_price_centavos) / 100) })),
        capacity: s.capacity_band || "", capacityUnit: s.capacity_unit || "", capacityNote: s.monthly_capacity_note || "",
        nationwide: !!s.delivery_nationwide, deliveryAreas: (s.delivery_psgc || []).map((code) => ({ code, name: areaName(code) })),
        samplePolicy: s.sample_policy || "", sampleNote: s.sample_note || "", certifications: (s.certifications || []).map((c) => ({ kind: c.kind, ref: c.ref || "", label: c.label || "" })),
        marketplaceUrl: s.marketplaceph_url || "", business: l.organization_ref ? { id: l.organization_ref, name: l.organization_name } : null,
      },
      review: (l.listing_reviews || []).slice().sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)))[0] || null,
    };
  };

  const fid = (name) => `sp-${name.replace(/\W/g, "-")}`;
  const field = (name, lab, { hint = "", value, inputmode, rows = 0, prefix = "", placeholder = "", type = "text", list = "" } = {}) => {
    const v = value ?? form.draft[name] ?? "";
    const id = fid(name);
    const describedBy = hint ? ` aria-describedby="${id}-hint"` : "";
    const control = rows
      ? `<textarea id="${id}" name="${name}" rows="${rows}"${describedBy} placeholder="${esc(placeholder)}">${esc(v)}</textarea>`
      : `<input id="${id}" name="${name}" type="${type}" value="${esc(v)}"${inputmode ? ` inputmode="${inputmode}"` : ""}${list ? ` list="${list}"` : ""}${describedBy} placeholder="${esc(placeholder)}" autocomplete="off">`;
    return `<div class="nd-fr-field"><label for="${id}">${lab}</label>${hint ? `<p class="nd-fr-hint" id="${id}-hint">${hint}</p>` : ""}${prefix ? `<div class="nd-fr-prefix"><span aria-hidden="true">${prefix}</span>${control}</div>` : control}</div>`;
  };
  const select = (name, lab, options, hint = "", value) => {
    const id = fid(name);
    const v = value ?? form.draft[name];
    return `<div class="nd-fr-field"><label for="${id}">${lab}</label>${hint ? `<p class="nd-fr-hint" id="${id}-hint">${hint}</p>` : ""}<select id="${id}" name="${name}"${hint ? ` aria-describedby="${id}-hint"` : ""}><option value="">Choose one</option>${options.map(([o, l]) => `<option value="${esc(o)}"${v === o ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></div>`;
  };
  const areaOptions = (selected = "") => P.regions.map(([rc, rn]) => {
    const provs = P.provinces.filter(([c]) => P.regionOf(c) === rc);
    return `<optgroup label="${esc(rn)}"><option value="${rc}"${selected === rc ? " selected" : ""}>All of ${esc(rn)}</option>${provs.map(([c, n]) => `<option value="${c}"${selected === c ? " selected" : ""}>${esc(n)}</option>`).join("")}</optgroup>`;
  }).join("");

  const tierRows = () => (form.draft.tiers || []).map((t, i) => `<fieldset class="nd-sp-row" data-row="${i}"><legend>Price tier ${i + 1}</legend><div class="nd-fr-pair-row">`
    + field(`tiers.${i}.minQty`, "From this many units", { value: t?.minQty ?? "", inputmode: "numeric", placeholder: i === 0 ? "100" : "500" })
    + field(`tiers.${i}.price`, "Price per unit", { value: t?.price ?? "", inputmode: "decimal", prefix: "₱", placeholder: "0" })
    + `</div><button type="button" class="nd-fr-link" data-nd-sp-remove="tiers.${i}">Remove price tier ${i + 1}</button></fieldset>`).join("");
  const certRows = () => (form.draft.certifications || []).map((c, i) => `<fieldset class="nd-sp-row" data-row="${i}"><legend>Certificate ${i + 1}</legend>`
    + select(`certifications.${i}.kind`, "Kind", CERTS, "", c?.kind || "")
    + (c?.kind === "other" ? field(`certifications.${i}.label`, "Name of the certificate or permit", { value: c?.label || "" }) : "")
    + field(`certifications.${i}.ref`, "Number on the certificate (optional)", { value: c?.ref || "" })
    + `<button type="button" class="nd-fr-link" data-nd-sp-remove="certifications.${i}">Remove certificate ${i + 1}</button></fieldset>`).join("");
  const areaChips = () => (form.draft.deliveryAreas || []).length
    ? `<ul class="nd-sp-chips" aria-label="Delivery areas you chose">${form.draft.deliveryAreas.map((a, i) => `<li><span>${esc(a.name || areaName(a.code))}</span><button type="button" class="nd-sp-chip-x" data-nd-sp-remove="deliveryAreas.${i}" aria-label="Remove ${esc(a.name || areaName(a.code))}">✕</button></li>`).join("")}</ul>`
    : `<p class="nd-fr-hint">No areas yet.</p>`;

  const section = (n, title, body) => `<section class="nd-sp-section" aria-labelledby="sp-sec-${n}"><h2 id="sp-sec-${n}" class="nd-sp-section-title"><span class="nd-fr-step-n" aria-hidden="true">${n}</span>${title}</h2>${body}</section>`;
  const checklist = () => {
    const gaps = missing(toDetail(form.draft));
    return gaps.length
      ? `<div class="nd-fr-note" role="status"><p><strong>${7 - gaps.length} of 7 basics done.</strong> Still needed before review: ${gaps.map(esc).join(", ")}.</p></div>`
      : `<div class="nd-fr-note nd-fr-note-ok" role="status"><p><strong>All 7 basics are done.</strong> Send it for review. A reviewer checks it before buyers see it.</p></div>`;
  };
  const statusBox = () => {
    if (!form.id) return "";
    const note = form.review?.status === "changes_requested" && form.review.decision_note ? `<p class="nd-fr-hint">Reviewer asked: ${esc(form.review.decision_note)}</p>` : "";
    return `<div class="nd-fr-note" role="status"><p>Status: <span class="nd-fr-status nd-fr-status-${esc(form.status)}">${esc(LISTING_STATUS[form.status] || form.status)}</span></p>${note}`
      + (form.status === "published" ? `<a class="nd-fr-link" href="#/suppliers/${encodeURIComponent(form.id)}">See how buyers see it</a>` : "")
      + (form.status !== "draft" ? `<p class="nd-fr-hint">To change it, move it back to draft. It will need a new review.</p><button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-sp-edit>Move back to draft</button>` : "") + `</div>`;
  };

  const formBody = () => {
    const d = form.draft;
    const locked = form.status !== "draft";
    return statusBox() + `<div data-nd-sp-check>${checklist()}</div>`
      + `<form class="nd-fr-form" data-nd-sp-form novalidate><fieldset class="nd-fr-body"${locked ? " disabled" : ""}><legend class="sr-only">Your supplier profile</legend>`
      + section(1, "Your business", `<div data-nd-sp-flame>${signedIn() ? `<p class="nd-fr-hint">Looking for your businesses on FLAME PH…</p>` : ""}</div>`
        + field("businessName", "Business name", { hint: "The name buyers will see." })
        + select("kind", "What kind of supplier are you?", KINDS)
        + select("category", "Main category", CATEGORIES)
        + field("products", "Products or capabilities", { rows: 3, hint: "Separate each one with a comma. For example: dried mango, banana chips, private-label snacks." })
        + field("summary", "Short description (optional)", { rows: 3, hint: "What you make, for whom, and anything buyers should know. Up to 600 letters." }))
      + section(2, "Orders and prices", field("unit", "You sell by the", { hint: "For example: pcs, packs, kg, boxes.", placeholder: "pcs" })
        + field("minOrderQty", "Minimum order", { inputmode: "numeric", hint: "The smallest order you accept, in the unit above." })
        + `<fieldset class="nd-fr-pair"><legend>Price per unit by quantity</legend><p class="nd-fr-hint">Buyers who order more usually pay less per unit. Start the first tier at your minimum order.</p><div data-nd-sp-rows="tiers">${tierRows()}</div>${(d.tiers || []).length < 10 ? `<button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-sp-add="tiers">Add a price tier</button>` : ""}</fieldset>`
        + select("capacity", "How much can you make or supply each month?", CAPACITY)
        + field("capacityNote", "Capacity notes (optional)", { hint: "For example: up to 3,000 packs in December." })
        + field("leadTimeDays", "Lead time in days", { inputmode: "numeric", hint: "Days from a confirmed order to delivery or pick-up. Write 0 for ready stock." }))
      + section(3, "Delivery and samples", `<label class="nd-fr-check"><input type="checkbox" name="nationwide"${d.nationwide ? " checked" : ""}><span>I deliver anywhere in the Philippines</span></label>`
        + `<div class="nd-sp-areas"${d.nationwide ? " hidden" : ""}><div class="nd-fr-field"><label for="sp-area-pick">Add a region or province</label><p class="nd-fr-hint" id="sp-area-pick-hint">Uses the official PSGC list. Pick a whole region, or a province.</p><div class="nd-sp-add-row"><select id="sp-area-pick" aria-describedby="sp-area-pick-hint"><option value="">Choose an area</option>${areaOptions()}</select><button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-sp-add-area>Add</button></div></div><div data-nd-sp-areas>${areaChips()}</div></div>`
        + select("samplePolicy", "Do you send samples?", SAMPLES)
        + field("sampleNote", "Sample details (optional)", { hint: "For example: up to 2 packs, buyer pays the courier." }))
      + section(4, "Certificates and your store", `<p class="nd-fr-hint">Add permits and certificates you hold. Buyers see them as <strong>Submitted, not yet reviewed</strong>. Have the documents ready to show buyers who ask.</p><div data-nd-sp-rows="certifications">${certRows()}</div><button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-sp-add="certifications">Add a certificate</button>`
        + field("marketplaceUrl", "Your MarketplacePH store (optional)", { type: "url", inputmode: "url", hint: "For retail products. Paste your store address from MarketplacePH. Your retail items stay there.", placeholder: "https://www.marketplaceph.com/..." }))
      + `</fieldset><p class="nd-fr-saved" data-nd-sp-saved aria-live="polite">${form.savedAt ? "Saved on this device." : ""}</p>`
      + `<div data-nd-sp-server role="status" aria-live="polite"></div>`
      + (locked ? "" : `<div class="nd-fr-actions"><button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-sp-save>Save draft</button><button type="button" class="nd-fr-btn" data-nd-sp-submit>Send for review</button></div>`)
      + `</form>`
      + `<details class="nd-sp-preview"><summary>Preview: how buyers will see it</summary>${profileCard(toDetail(form.draft), { heading: d.businessName || "Your business", headingLevel: 3 })}</details>`;
  };

  const profilePage = () => {
    form = loadForm();
    return pageHead("My supplier profile", "Supply or manufacture · Discover", "Your supplier profile", "Show buyers what you make, your minimum order, prices by quantity and where you deliver. Everything you type is saved on this device as you go.")
      + `<section class="section nd-fr-wrap"><div class="container nd-fr-narrow">${signedIn() ? "" : signInPrompt("fill in from FLAME PH and send your profile for review")}<div data-nd-sp-root>${formBody()}</div>`
      + `<p class="nd-fr-link-row"><a class="nd-fr-link" href="#/supplier/requests">Quote and sample requests</a></p>`
      + `<p class="nd-fr-advice">Payments happen directly between you and the buyer. NegosyoDepot never holds money and does not review certificates in this step.</p></div></section>`;
  };
  const rerender = () => {
    const root = document.querySelector("[data-nd-sp-root]");
    if (!root) return;
    const y = window.scrollY;
    root.innerHTML = formBody();
    showFlame();
    window.scrollTo(0, y);
  };

  // FLAME PH businesses: pick one to fill in the name, category, description and area.
  let flameBusinesses = null;
  const SECTOR_TO_CATEGORY = [[/coffee|tea/i, "coffee-and-tea"], [/food|beverage|bake|snack|kitchen/i, "food-and-beverage"], [/beauty|wellness|health|cosmetic/i, "health-and-beauty"], [/agri|farm|fish/i, "agriculture"], [/logistic|delivery|courier/i, "logistics"], [/retail|store|shop|packag/i, "retail"], [/service/i, "services"]];
  const showFlame = () => {
    const box = document.querySelector("[data-nd-sp-flame]");
    if (!box) return;
    if (!flameBusinesses?.length) { box.innerHTML = signedIn() && flameBusinesses ? `<p class="nd-fr-hint">No businesses found on your FLAME PH profile. Type your details below, or <a href="https://www.flameph.org/workspace" rel="noopener">add your business on FLAME PH</a> first.</p>` : ""; return; }
    box.innerHTML = `<fieldset class="nd-fr-flame"><legend>Fill in from your FLAME PH business</legend><p class="nd-fr-hint">Choose one to fill in the fields below. You can change anything after. Nothing is copied to NegosyoDepot until you save.</p><div class="nd-fr-flame-list">${flameBusinesses.map((b, i) => `<button type="button" class="nd-fr-flame-pick${form.draft.business?.id === b.id ? " is-picked" : ""}" data-nd-sp-flame-pick="${i}" aria-pressed="${form.draft.business?.id === b.id}"><strong>${esc(b.name)}</strong><span>${esc([b.sector, b.city || b.province].filter(Boolean).join(" · "))}</span></button>`).join("")}</div></fieldset>`;
  };
  const provinceCode = (name) => { const n = String(name || "").trim().toLowerCase(); if (!n) return null; if (/metro manila|ncr/.test(n)) return "1300000000"; const p = P.provinces.find(([, pn]) => pn.toLowerCase() === n); return p ? p[0] : null; };
  const pickFlame = (b) => {
    const d = form.draft;
    d.business = { id: b.id, name: b.name };
    d.businessName = b.name || d.businessName;
    if (b.description && !d.summary) d.summary = b.description;
    if (b.sector && !d.category) d.category = (SECTOR_TO_CATEGORY.find(([re]) => re.test(b.sector)) || [null, "other"])[1];
    const code = provinceCode(b.province);
    if (code && !d.nationwide && !(d.deliveryAreas || []).some((a) => a.code === code)) d.deliveryAreas = [...(d.deliveryAreas || []), { code, name: areaName(code) }];
    keepForm();
    rerender();
    say(`Filled in from ${b.name}`);
  };
  const hydrateProfile = async () => {
    if (!signedIn()) return;
    const [biz, mine] = await Promise.all([api("/api/franchise/my-businesses"), api("/api/supplier/profile")]);
    flameBusinesses = Array.isArray(biz.body?.businesses) ? biz.body.businesses : [];
    const rows = Array.isArray(mine.body?.listings) ? mine.body.listings : [];
    if (rows.length && (!form.id || rows.some((r) => r.id === form.id))) {
      const row = rows.find((r) => r.id === form.id) || rows[0];
      const local = form.id === row.id && form.status === "draft" && row.status === "draft" && form.savedAt && form.savedAt > row.updated_at;
      if (!local) { form = { ...blank(), ...fromRow(row) }; write(DRAFT_KEY, form); }
      else { form.review = fromRow(row).review; }
    }
    rerender();
  };

  // Reads every named control into the draft. Names with dots ("tiers.0.price") go into the lists.
  const readForm = (el) => {
    const d = form.draft;
    el.querySelectorAll("input[name], select[name], textarea[name]").forEach((c) => {
      const v = c.type === "checkbox" ? c.checked : c.value;
      const parts = c.name.split(".");
      if (parts.length === 3) { const [k, i, f] = parts; d[k] = d[k] || []; d[k][Number(i)] = { ...(d[k][Number(i)] || {}), [f]: v }; }
      else d[c.name] = v;
    });
  };
  const sendProfile = async (action) => {
    const box = document.querySelector("[data-nd-sp-server]");
    if (!signedIn()) { box.innerHTML = signInPrompt("save your profile on NegosyoDepot"); return; }
    box.innerHTML = `<p class="nd-fr-hint">${action === "submit" ? "Sending for review…" : "Saving…"}</p>`;
    const { status, body } = await api("/api/supplier/profile", { method: "POST", body: JSON.stringify({ id: form.id, draft: form.draft, action }) });
    if (body?.configured === false) { box.innerHTML = `<div class="nd-fr-note"><p>Saved on this device. Supplier profiles open when NegosyoDepot's database is switched on.</p></div>`; return; }
    if (status === 200 && body?.id) {
      form.id = body.id;
      form.status = body.status || "draft";
      keepForm();
      rerender();
      const msg = document.querySelector("[data-nd-sp-server]");
      if (msg) msg.innerHTML = action === "submit" ? `<div class="nd-fr-note nd-fr-note-ok"><p><strong>Sent for review.</strong> A reviewer checks your profile before buyers see it.</p></div>` : `<div class="nd-fr-note nd-fr-note-ok"><p>Draft saved.${body.missing?.length ? ` Still needed before review: ${body.missing.map(esc).join(", ")}.` : ""}</p></div>`;
      say(action === "submit" ? "Sent for review" : "Draft saved");
      return;
    }
    const errs = [body?.error, ...(body?.errors || [])].filter(Boolean);
    box.innerHTML = `<div class="nd-fr-note nd-fr-note-warn" role="alert"><p>${esc(errs.join(" ") || "Could not save. Please try again.")}</p></div>`;
  };

  // =============================================================================================================
  // #/suppliers and #/suppliers/<id>: buyers
  // =============================================================================================================
  const sDetail = (r) => (Array.isArray(r.listing_supplier_capability) ? r.listing_supplier_capability[0] : r.listing_supplier_capability) || {};
  const ex = (id, title, org, category, summary, s) => ({ id, title, org, category, summary, s, example: true, badge: null });
  const tier = (min_qty, pesos, unit) => ({ min_qty, unit_price_centavos: Math.round(pesos * 100), unit });
  const EXAMPLES = [
    ex("example-mango", "Example dried fruit maker", "Example Foods", "food-and-beverage", "Made-up supplier to show how a profile looks. Dried mango and banana chips, plain or your own label.",
      { capability_kind: "toll_manufacturer", product_lines: ["Dried mango", "Banana chips", "Private-label snacks"], min_order_qty: 100, min_order_unit: "packs", moq_price_tiers: [tier(100, 45, "packs"), tier(500, 40, "packs"), tier(2000, 36, "packs")], capacity_band: "1k_10k", capacity_unit: "packs", lead_time_days: 7, delivery_psgc: ["0600000000", "1800000000", "0700000000"], sample_policy: "paid_credited", sample_note: "Up to 2 packs, deducted from your first order", certifications: [{ kind: "fda_lto", ref: "Example only" }] }),
    ex("example-boxes", "Example packaging distributor", "Example Pack Supply", "retail", "Made-up supplier. Kraft boxes, paper bags and cups for food businesses.",
      { capability_kind: "distributor", product_lines: ["Kraft pastry boxes", "Paper bags", "Paper cups"], min_order_qty: 500, min_order_unit: "pcs", moq_price_tiers: [tier(500, 9.5, "pcs"), tier(2000, 8, "pcs")], capacity_band: "10k_100k", lead_time_days: 3, delivery_nationwide: true, sample_policy: "free", certifications: [] }),
    ex("example-soap", "Example soap and lotion OEM maker", "Example Care Lab", "health-and-beauty", "Made-up supplier. Soap, lotion and shampoo made for your brand.",
      { capability_kind: "oem", product_lines: ["Bar soap", "Lotion", "Shampoo"], min_order_qty: 300, min_order_unit: "bottles", moq_price_tiers: [tier(300, 60, "bottles"), tier(1000, 52, "bottles")], capacity_band: "1k_10k", lead_time_days: 21, delivery_psgc: ["1300000000", "0400000000", "0300000000"], sample_policy: "paid", certifications: [{ kind: "fda_lto", ref: "Example only" }, { kind: "gmp" }] }),
  ];
  let data = { loaded: false, configured: true, rows: [] };
  const fromBrowse = (r) => ({ id: r.id, title: r.title, org: r.organization_name, category: r.category, summary: r.summary, s: sDetail(r), badge: r.badge || null, mine: !!r.mine, example: false });
  const load = async () => {
    if (data.loaded) return data;
    const { body } = await api("/api/supplier/browse");
    data = { loaded: true, configured: body?.configured !== false, rows: Array.isArray(body?.listings) ? body.listings.map(fromBrowse) : [] };
    return data;
  };
  const withExamples = () => new URLSearchParams(query()).get("examples") === "1";
  const pool = () => [...data.rows, ...(withExamples() ? EXAMPLES : [])];
  const byId = (id) => pool().find((x) => x.id === id) || EXAMPLES.find((x) => x.id === id) || null;

  /** Pure filter: words (products, name), delivery area code, supplier kind, samples. */
  const matches = (x, flt) => {
    const s = x.s;
    if (flt.q) {
      const hay = [x.title, x.org, x.summary, ...(s.product_lines || [])].filter(Boolean).join(" ").toLowerCase();
      if (!flt.q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w))) return false;
    }
    if (flt.kind && s.capability_kind !== flt.kind) return false;
    if (flt.samples && !["free", "paid", "paid_credited"].includes(s.sample_policy)) return false;
    if (flt.area && !s.delivery_nationwide) {
      const codes = s.delivery_psgc || [];
      const region = P.regionOf(flt.area);
      const hit = codes.includes(flt.area) || codes.includes(region) || (P.isRegion(flt.area) && codes.some((c) => P.regionOf(c) === flt.area));
      if (!hit) return false;
    }
    return true;
  };
  const filtersFrom = (q) => {
    const p = new URLSearchParams(q);
    const area = p.get("area") || "";
    return { q: (p.get("q") || "").slice(0, 80), area: /^[0-9]{10}$/.test(area) ? area : "", kind: KINDS.some(([v]) => v === p.get("kind")) ? p.get("kind") : "", samples: p.get("samples") === "1" };
  };
  const toQuery = (flt) => {
    const p = new URLSearchParams();
    if (flt.q) p.set("q", flt.q);
    if (flt.area) p.set("area", flt.area);
    if (flt.kind) p.set("kind", flt.kind);
    if (flt.samples) p.set("samples", "1");
    if (withExamples()) p.set("examples", "1");
    const s = p.toString();
    return s ? `?${s}` : "";
  };
  const activeCount = (flt) => [flt.q, flt.area, flt.kind, flt.samples ? "x" : ""].filter(Boolean).length;

  const exampleFlag = (x) => (x.example ? `<p class="nd-example-flag">Example, not a real supplier</p>` : "");
  const fromPrice = (s) => { const t = lowestPrice(s); return t ? `${unitPrice(t.unit_price_centavos)} per ${esc(unitOf(s, t).replace(/s$/, ""))} at ${qty(t.min_qty)}+` : ""; };
  const card = (x) => {
    const t = trustLabels(x).filter((l) => /documents reviewed|accredited/.test(l));
    return `<li><article class="nd-fb-card" data-id="${esc(x.id)}" aria-labelledby="sp-${esc(x.id)}">${exampleFlag(x)}`
      + `<h2 class="nd-fb-card-title" id="sp-${esc(x.id)}"><a href="#/suppliers/${encodeURIComponent(x.id)}" data-nd-sp-open="${esc(x.id)}">${esc(x.org || x.title)}</a></h2>`
      + `<p class="nd-fb-meta">${esc(kindName(x.s.capability_kind))} · ${esc((x.s.product_lines || []).slice(0, 3).join(", "))}</p>`
      + `<dl class="nd-fb-quick"><div><dt>Minimum order</dt><dd>${x.s.min_order_qty != null ? `${qty(x.s.min_order_qty)} ${esc(x.s.min_order_unit || "units")}` : "Not given"}</dd></div><div><dt>Price</dt><dd>${fromPrice(x.s) || "Ask for a quote"}</dd></div><div><dt>Lead time</dt><dd>${esc(leadText(x.s.lead_time_days)) || "Not given"}</dd></div></dl>`
      + `<p class="nd-fb-meta">Delivers to: ${esc(x.s.delivery_nationwide ? "Anywhere in the Philippines" : (x.s.delivery_psgc || []).slice(0, 3).map(areaName).join(", ") + ((x.s.delivery_psgc || []).length > 3 ? ` and ${(x.s.delivery_psgc || []).length - 3} more` : ""))}</p>`
      + (t.length ? `<p class="nd-fb-formats">${t.map((l) => `<span>${esc(l)}</span>`).join("")}</p>` : "")
      + `</article></li>`;
  };
  const filterForm = (flt, idp) => `<form class="nd-fb-filters" data-nd-sp-filters>`
    + `<div class="nd-fr-field"><label for="${idp}-q">Product or supplier</label><input id="${idp}-q" name="q" type="search" value="${esc(flt.q)}" placeholder="For example: kraft boxes" autocomplete="off"></div>`
    + `<div class="nd-fr-field"><label for="${idp}-area">Delivers to</label><select id="${idp}-area" name="area"><option value="">Anywhere</option>${areaOptions(flt.area)}</select></div>`
    + `<div class="nd-fr-field"><label for="${idp}-kind">Type of supplier</label><select id="${idp}-kind" name="kind"><option value="">All types</option>${KINDS.map(([v, l]) => `<option value="${v}"${flt.kind === v ? " selected" : ""}>${esc(KIND_SHORT[v] || l)}</option>`).join("")}</select></div>`
    + `<label class="nd-fr-check"><input type="checkbox" name="samples" value="1"${flt.samples ? " checked" : ""}><span>Sends samples</span></label>`
    + `<div class="nd-fb-filter-actions"><button type="submit" class="nd-fr-btn">Show results</button><button type="button" class="nd-fr-link" data-nd-sp-clear>Clear filters</button></div></form>`;

  let flt = null;
  const browsePage = (q) => {
    flt = filtersFrom(q);
    return pageHead("Find suppliers", "Buy in bulk · Discover", "Find suppliers and manufacturers", "See minimum orders, prices by quantity, lead times and where each supplier delivers. Ask for a quote or a sample.")
      + `<section class="section nd-fr-wrap"><div class="container">`
      + `<div class="nd-fb-layout"><aside class="nd-fb-side" aria-label="Filters">${filterForm(flt, "spw")}</aside>`
      + `<div class="nd-fb-main"><div data-nd-sp-results aria-live="polite"><p class="nd-fr-hint">Loading suppliers…</p></div>`
      + `<div class="nd-fr-actions nd-fb-bar"><button type="button" class="nd-fr-btn nd-fr-btn-soft nd-fb-filter-btn" data-nd-sp-open-filters aria-haspopup="dialog">Filters<span data-nd-sp-fcount>${activeCount(flt) ? ` (${activeCount(flt)})` : ""}</span></button><a class="nd-fr-btn" href="#/requirements/new">Post what you need</a></div></div>`
      + `<aside class="nd-fb-detail" aria-label="Supplier details" aria-live="polite"><p class="nd-fr-empty">Choose a supplier to see their capability profile here.</p></aside></div>`
      + `<p class="nd-fr-link-row"><a class="nd-fr-link" href="#/supplier/requests">Your quote and sample requests</a></p>`
      + `<p class="nd-fr-advice">${esc(ADVICE)}</p></div></section>`
      + `<dialog class="nd-sheet nd-fb-sheet" data-nd-sp-sheet aria-labelledby="spSheetTitle"><div class="nd-sheet-handle" aria-hidden="true"></div><div class="nd-sheet-head"><h2 id="spSheetTitle">Filters</h2><button class="nd-icon-btn" type="button" data-nd-sp-close aria-label="Close filters"><span aria-hidden="true">✕</span></button></div>${filterForm(flt, "sps")}</dialog>`;
  };
  const renderResults = () => {
    const box = document.querySelector("[data-nd-sp-results]");
    if (!box) return;
    const rows = pool().filter((x) => matches(x, flt));
    if (!pool().length) {
      box.innerHTML = `<div class="nd-fr-note"><p><strong>No supplier profiles yet.</strong> ${data.configured ? "Suppliers are preparing their profiles. Each one is reviewed before it shows here." : "Supplier profiles open when NegosyoDepot's database is switched on."}</p><p>You can look at examples to see how profiles work. They are made up and marked as examples.</p><a class="nd-fr-btn nd-fr-btn-soft" href="#/suppliers?examples=1">Show examples</a><a class="nd-fr-link" href="#/supplier">Are you a supplier? Build your profile</a></div>`;
      return;
    }
    box.innerHTML = `<p class="nd-fb-count">${rows.length} ${rows.length === 1 ? "supplier" : "suppliers"}${activeCount(flt) ? " match your filters" : ""}${withExamples() ? ` · <a class="nd-fr-link" href="#/suppliers${toQuery(flt).replace(/[?&]examples=1/, "").replace(/^&/, "?")}">Hide examples</a>` : ""}</p>`
      + (rows.length ? `<ul class="nd-fb-list">${rows.map(card).join("")}</ul>` : `<div class="nd-fr-empty"><p>No supplier matches these filters.</p><button type="button" class="nd-fr-link" data-nd-sp-clear>Clear filters</button></div>`);
  };

  const actions = (x, sticky) => {
    const s = x.s;
    const samples = ["free", "paid", "paid_credited"].includes(s.sample_policy);
    const store = storeUrl(s.marketplaceph_url);
    const main = `<button type="button" class="nd-fr-btn" data-nd-sp-ask="${esc(x.id)}" data-kind="quote" aria-haspopup="dialog">Request a quote</button>`;
    const more = (samples ? `<button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-sp-ask="${esc(x.id)}" data-kind="sample" aria-haspopup="dialog">Request a sample</button>` : "")
      + `<button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-sp-group="${esc(x.id)}" aria-haspopup="dialog">Join a group order</button>`;
    const invite = x.example ? "" : `<a class="nd-fr-link" href="#/requirements/new?invite=${encodeURIComponent(x.id)}">Post a buying requirement and invite this supplier</a>`;
    const links = store || invite ? `<p class="nd-fr-link-row">${invite}${store ? `<a class="nd-fr-link" href="${esc(store)}" rel="noopener">See retail products on MarketplacePH</a>` : ""}</p>` : "";
    if (x.mine) return `<div class="nd-fr-note"><p>This is your own profile.</p><a class="nd-fr-link" href="#/supplier">Edit my supplier profile</a></div>${links}`;
    return sticky
      ? `<div class="nd-sp-more">${more}</div>${links}<div class="nd-fr-actions">${main}</div>`
      : `<div class="nd-fb-ask-row">${main}${more}</div>${links}`;
  };
  const detailBody = (x, h = 2, withTitle = true) => `${exampleFlag(x)}${withTitle ? `<h${h} class="nd-fb-detail-title" tabindex="-1">${esc(x.org || x.title)}</h${h}>` : ""}`
    + `<p class="nd-fb-meta">${esc(x.title)} · ${esc(label(CATEGORIES, x.category))}</p>`
    + (x.summary ? `<p>${esc(x.summary)}</p>` : "")
    + trustList(x)
    + profileCard(x.s, { heading: "Capability profile", headingLevel: h + 1 })
    + `<p class="nd-fr-advice">${esc(ADVICE)}</p>`;
  const detailPage = (id) => {
    setTimeout(async () => {
      await load();
      const x = byId(id);
      const box = document.querySelector("[data-nd-sp-page]");
      if (!box) return;
      if (!x) { box.innerHTML = `<div class="nd-fr-note"><p>This supplier is not listed right now.</p><a class="nd-fr-link" href="#/suppliers">See all suppliers</a></div>`; return; }
      box.innerHTML = detailBody(x, 2, false) + actions(x, true) + dialogs();
      document.querySelector("#main h1").textContent = x.org || x.title;
    }, 0);
    return pageHead(`<a href="#/suppliers">Find suppliers</a>`, "Buy in bulk · Qualify", "Supplier profile", "")
      + `<section class="section nd-fr-wrap nd-fb-page"><div class="container nd-fr-narrow"><div data-nd-sp-page><p class="nd-fr-hint">Loading…</p></div></div></section>`;
  };

  // ---- Request a quote / a sample; join a group order ----
  const dialogs = () => `<dialog class="nd-sheet nd-fb-sheet" data-nd-sp-dialog aria-labelledby="spAskTitle"><div class="nd-sheet-handle" aria-hidden="true"></div><div class="nd-sheet-head"><h2 id="spAskTitle">Request a quote</h2><button class="nd-icon-btn" type="button" data-nd-sp-close aria-label="Close"><span aria-hidden="true">✕</span></button></div><div data-nd-sp-dialog-body></div></dialog>`;
  const productPick = (x, id) => {
    const lines = x.s.product_lines || [];
    return lines.length > 1
      ? `<div class="nd-fr-field"><label for="${id}">Product</label><select id="${id}" name="product">${lines.map((p) => `<option>${esc(p)}</option>`).join("")}</select></div>`
      : `<div class="nd-fr-field"><label for="${id}">Product</label><input id="${id}" name="product" value="${esc(lines[0] || "")}" maxlength="200" required autocomplete="off"></div>`;
  };
  const askForm = (x, kind) => {
    if (x.example) return `<div class="nd-fr-note"><p><strong>This is an example, not a real supplier.</strong> Quote and sample requests work on real profiles.</p></div>`;
    if (!signedIn()) return signInPrompt(kind === "quote" ? "ask for a quote" : "ask for a sample");
    const unit = x.s.min_order_unit || "";
    return `<form class="nd-fr-form" data-nd-sp-ask-form data-id="${esc(x.id)}" data-kind="${kind}">`
      + `<p class="nd-fr-hint">To <strong>${esc(x.org || x.title)}</strong>. The supplier sees what you write here and answers in "Quote and sample requests".</p>`
      + productPick(x, "spAskProduct")
      + `<div class="nd-fr-pair-row"><div class="nd-fr-field"><label for="spAskQty">${kind === "quote" ? "How many" : "How many samples (optional)"}</label><input id="spAskQty" name="quantity" inputmode="decimal" value="${kind === "quote" && x.s.min_order_qty ? esc(x.s.min_order_qty) : ""}" autocomplete="off"${kind === "quote" ? " required" : ""}></div>`
      + `<div class="nd-fr-field"><label for="spAskUnit">Unit</label><input id="spAskUnit" name="unit" value="${esc(unit)}" maxlength="30" autocomplete="off"></div></div>`
      + `<div class="nd-fr-pair-row"><div class="nd-fr-field"><label for="spAskBy">Needed by (optional)</label><input id="spAskBy" name="neededBy" type="date" min="${today()}"></div>`
      + `<div class="nd-fr-field"><label for="spAskArea">Deliver to</label><select id="spAskArea" name="deliveryCode"><option value="">Not sure yet</option>${areaOptions(flt?.area || "")}</select></div></div>`
      + `<div class="nd-fr-field"><label for="spAskMsg">Details (optional)</label><textarea id="spAskMsg" name="message" rows="3" maxlength="1000" placeholder="${kind === "quote" ? "Size, packaging, your own label, how often you will order…" : "What you want to check in the sample"}"></textarea></div>`
      + `<div class="nd-fr-field"><label for="spAskContact">How to reach you (optional)</label><p class="nd-fr-hint" id="spAskContactHint">For example your Messenger name. Never share passwords or bank details.</p><input id="spAskContact" name="contact" maxlength="200" aria-describedby="spAskContactHint" autocomplete="off"></div>`
      + `<p class="nd-fr-saved" data-nd-sp-ask-msg role="status" aria-live="polite"></p>`
      + `<button type="submit" class="nd-fr-btn">${kind === "quote" ? "Send quote request" : "Send sample request"}</button></form>`;
  };
  /** flameph.org group order form with the product and quantity filled in (same link as lib/supplier.ts). */
  const groupUrl = ({ product, quantity, unit, minQty, price }) => {
    const q = new URLSearchParams();
    if (product) q.set("title", String(product).slice(0, 80));
    if (Number.isInteger(quantity) && quantity > 0) q.set("quantity", String(Math.min(quantity, 10000)));
    if (unit) q.set("unit", String(unit).slice(0, 30));
    if (Number.isInteger(minQty) && minQty > 0) q.set("min_quantity", String(Math.min(minQty, 100000)));
    if (price != null && price >= 0) q.set("price", String(price / 100));
    q.set("from", "negosyodepot");
    return `https://www.flameph.org/group-order/new?${q}`;
  };
  const groupForm = (x) => {
    const s = x.s;
    const t = tiersOf(s)[0];
    return `<form class="nd-fr-form" data-nd-sp-group-form data-id="${esc(x.id)}">`
      + `<p class="nd-fr-hint">Buy together with other FLAME PH members to reach the minimum order${s.min_order_qty ? ` of ${qty(s.min_order_qty)} ${esc(s.min_order_unit || "units")}` : ""}. The group order opens on flameph.org with these details filled in. Each member pays the supplier directly.</p>`
      + productPick(x, "spGroupProduct")
      + `<div class="nd-fr-field"><label for="spGroupQty">Your own quantity</label><input id="spGroupQty" name="quantity" inputmode="numeric" value="1" autocomplete="off"></div>`
      + `<a class="nd-fr-btn" data-nd-sp-group-link rel="noopener" href="${esc(groupUrl({ product: (s.product_lines || [])[0], quantity: 1, unit: s.min_order_unit, minQty: s.min_order_qty, price: t?.unit_price_centavos }))}">Continue on flameph.org</a></form>`;
  };
  const openDialog = (x, kind, opener) => {
    let dlg = document.querySelector("[data-nd-sp-dialog]");
    if (!dlg) { document.querySelector("#main").insertAdjacentHTML("beforeend", dialogs()); dlg = document.querySelector("[data-nd-sp-dialog]"); }
    dlg.querySelector("#spAskTitle").textContent = kind === "group" ? "Join a group order" : kind === "quote" ? "Request a quote" : "Request a sample";
    dlg.querySelector("[data-nd-sp-dialog-body]").innerHTML = kind === "group" ? groupForm(x) : askForm(x, kind);
    dlg._opener = opener;
    dlg.showModal();
    (dlg.querySelector("input, select, textarea, a.nd-fr-btn") || dlg.querySelector("[data-nd-sp-close]")).focus();
  };

  // =============================================================================================================
  // #/supplier/requests: received (supplier) and sent (buyer)
  // =============================================================================================================
  const requestHead = (r) => `${r.kind === "sample" ? "Sample" : "Quote"}: ${esc(r.product)}${r.quantity != null ? `, ${qty(r.quantity)} ${esc(r.unit || "")}` : ""}`;
  const requestFacts = (r, mine) => `<dl class="nd-fr-facts nd-fr-facts-tight">`
    + `<div><dt>${mine ? "Supplier" : "For your profile"}</dt><dd>${esc(r.listing_title)}</dd></div>`
    + `<div><dt>Sent</dt><dd>${esc(day(r.created_at))}</dd></div>`
    + (r.needed_by ? `<div><dt>Needed by</dt><dd>${esc(day(r.needed_by))}</dd></div>` : "")
    + (r.delivery_psgc ? `<div><dt>Deliver to</dt><dd>${esc(areaName(r.delivery_psgc))}</dd></div>` : "")
    + (!mine && r.contact_note ? `<div><dt>How to reach the buyer</dt><dd>${esc(r.contact_note)}</dd></div>` : "")
    + `<div><dt>Status</dt><dd><span class="nd-fr-status nd-sp-status-${esc(r.status)}">${esc(REQ_STATUS[r.status] || r.status)}</span></dd></div></dl>`;
  const answerBlock = (r, mine) => (r.reply || r.quoted_unit_price_centavos != null
    ? `<div class="nd-fr-note nd-fr-note-ok"><p><strong>Supplier's answer${r.replied_at ? `, ${esc(day(r.replied_at))}` : ""}:</strong></p>${r.reply ? `<p class="nd-sp-reply">${esc(r.reply)}</p>${mine ? (window.NDScam ? window.NDScam.note(r.reply) : "") : ""}` : ""}${r.quoted_unit_price_centavos != null ? `<p>Price per unit: <strong>${unitPrice(r.quoted_unit_price_centavos)}</strong>${r.quote_valid_until ? `, good until ${esc(day(r.quote_valid_until))}` : ""}</p>` : ""}</div>`
    : "");
  const inboxItem = (r) => `<li><article class="nd-fr-lead-detail" aria-labelledby="spr-${esc(r.id)}"><h2 id="spr-${esc(r.id)}">${requestHead(r)}</h2>${requestFacts(r, false)}`
    + (r.message ? `<blockquote class="nd-fr-quote">${esc(r.message)}</blockquote>${window.NDScam ? window.NDScam.note(r.message) : ""}` : "")
    + answerBlock(r)
    + (["open", "answered"].includes(r.status) ? `<form class="nd-fr-form" data-nd-sp-answer="${esc(r.id)}"><div class="nd-fr-field"><label for="spa-${esc(r.id)}">${r.reply ? "Change your answer" : "Your answer"}</label><textarea id="spa-${esc(r.id)}" name="reply" rows="3" maxlength="2000" placeholder="Price, delivery and payment terms">${esc(r.reply || "")}</textarea></div>`
      + `<div class="nd-fr-pair-row"><div class="nd-fr-field"><label for="spp-${esc(r.id)}">Price per unit (optional)</label><div class="nd-fr-prefix"><span aria-hidden="true">₱</span><input id="spp-${esc(r.id)}" name="price" inputmode="decimal" value="${r.quoted_unit_price_centavos != null ? esc(Number(r.quoted_unit_price_centavos) / 100) : ""}" autocomplete="off"></div></div>`
      + `<div class="nd-fr-field"><label for="spv-${esc(r.id)}">Good until (optional)</label><input id="spv-${esc(r.id)}" name="validUntil" type="date" min="${today()}" value="${esc(r.quote_valid_until || "")}"></div></div>`
      + `<p class="nd-fr-saved" data-nd-sp-answer-msg role="status" aria-live="polite"></p>`
      + `<div class="nd-sp-answer-actions"><button type="submit" class="nd-fr-btn">Send answer</button><button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-sp-status="declined">Decline</button><button type="button" class="nd-fr-link" data-nd-sp-status="closed">Close request</button></div></form>` : "")
    + `</article></li>`;
  const sentItem = (r) => `<li><article class="nd-fr-lead-detail" aria-labelledby="sps-${esc(r.id)}"><h2 id="sps-${esc(r.id)}">${requestHead(r)}</h2>${requestFacts(r, true)}`
    + (r.message ? `<blockquote class="nd-fr-quote">${esc(r.message)}</blockquote>` : "")
    + (answerBlock(r, true) || `<p class="nd-fr-hint">No answer yet.</p>`)
    + `<a class="nd-fr-link" href="#/suppliers/${encodeURIComponent(r.listing_id)}">See the supplier</a></article></li>`;

  const requestsPage = () => {
    const view = new URLSearchParams(query()).get("view") === "sent" ? "sent" : "inbox";
    setTimeout(async () => {
      const box = document.querySelector("[data-nd-sp-requests]");
      if (!box || !signedIn()) return;
      const { body } = await api(`/api/supplier/requests?view=${view}`);
      if (!document.contains(box)) return;
      if (body?.configured === false) { box.innerHTML = `<div class="nd-fr-note"><p>Quote and sample requests open when NegosyoDepot's database is switched on.</p></div>`; return; }
      const rows = Array.isArray(body?.requests) ? body.requests : null;
      if (!rows) { box.innerHTML = `<div class="nd-fr-note nd-fr-note-warn" role="alert"><p>${esc(body?.error || "Could not load your requests. Please try again.")}</p></div>`; return; }
      if (view === "inbox") write(INBOX_KEY, { open: rows.filter((r) => r.status === "open").length, at: new Date().toISOString() });
      box.innerHTML = rows.length
        ? `<ul class="nd-fb-inq">${rows.map(view === "inbox" ? inboxItem : sentItem).join("")}</ul>`
        : view === "inbox"
          ? `<div class="nd-fr-note"><p>No requests yet. Buyers can ask for quotes and samples once your profile is published.</p><a class="nd-fr-btn" href="#/supplier">Open my supplier profile</a></div>`
          : `<div class="nd-fr-note"><p>You have not asked any supplier yet.</p><a class="nd-fr-btn" href="#/suppliers">Find suppliers</a></div>`;
    }, 0);
    const tab = (v, l) => `<a class="nd-sp-tab" href="#/supplier/requests${v === "sent" ? "?view=sent" : ""}"${view === v ? ' aria-current="page"' : ""}>${l}</a>`;
    return pageHead(`<a href="#/suppliers">Suppliers</a> / Requests`, view === "inbox" ? "Supply or manufacture · Connect" : "Buy in bulk · Connect", "Quote and sample requests", "Answer buyers with a price, or read suppliers' answers to your requests.")
      + `<section class="section nd-fr-wrap"><div class="container nd-fr-narrow"><nav class="nd-sp-tabs" aria-label="Requests">${tab("inbox", "Received")}${tab("sent", "Sent")}</nav>`
      + `<div data-nd-sp-requests>${signedIn() ? `<p class="nd-fr-hint">Loading…</p>` : signInPrompt("see your requests")}</div>`
      + `<p class="nd-fr-link-row"><a class="nd-fr-link" href="${view === "inbox" ? "#/supplier/requirements\">Buying requirements that match your profile" : "#/requirements\">My buying requirements and quotes"}</a></p>`
      + `<p class="nd-fr-advice">Payments happen directly between the buyer and the supplier. NegosyoDepot never holds money. Put the final price, delivery and payment terms in writing.</p></div></section>`;
  };

  // ---- Routing ----
  const previousInfoPage = infoPage;
  window.infoPage = function supplierOrInfoPage(path) {
    if (path === "/supplier") { setTimeout(() => { showFlame(); hydrateProfile(); }, 0); return profilePage(); }
    if (path === "/supplier/requests") return requestsPage();
    if (path === "/suppliers") { setTimeout(async () => { await load(); renderResults(); }, 0); return browsePage(query()); }
    if (path.startsWith("/suppliers/")) return detailPage(decodeURIComponent(path.split("/")[2] || ""));
    return previousInfoPage(path);
  };

  // ---- Events ----
  let saveTimer = null;
  document.addEventListener("input", (e) => {
    const f = e.target.closest?.("[data-nd-sp-form]");
    if (f && form) {
      readForm(f);
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        keepForm();
        const s = document.querySelector("[data-nd-sp-saved]"); if (s) s.textContent = "Saved on this device.";
        const c = document.querySelector("[data-nd-sp-check]"); if (c) c.innerHTML = checklist();
        const pv = document.querySelector(".nd-sp-preview"); if (pv) pv.innerHTML = `<summary>Preview: how buyers will see it</summary>${profileCard(toDetail(form.draft), { heading: form.draft.businessName || "Your business", headingLevel: 3 })}`;
      }, 300);
      if (e.target.name === "nationwide") { const a = document.querySelector(".nd-sp-areas"); if (a) a.hidden = e.target.checked; }
      if (/^certifications\.\d+\.kind$/.test(e.target.name)) { keepForm(); rerender(); document.getElementById(fid(e.target.name))?.focus(); }
      return;
    }
    const g = e.target.closest?.("[data-nd-sp-group-form]");
    if (g) {
      const x = byId(g.dataset.id);
      if (!x) return;
      const d = new FormData(g);
      const product = String(d.get("product") || "");
      const t = tiersOf(x.s)[0];
      const q = Number(String(d.get("quantity") || "").replace(/,/g, ""));
      g.querySelector("[data-nd-sp-group-link]").href = groupUrl({ product, quantity: Number.isInteger(q) && q > 0 ? q : null, unit: x.s.min_order_unit, minQty: x.s.min_order_qty, price: t?.unit_price_centavos });
    }
  });
  document.addEventListener("change", (e) => {
    if (e.target.closest?.("[data-nd-sp-form]") && e.target.tagName === "SELECT") e.target.dispatchEvent(new Event("input", { bubbles: true }));
    if (e.target.closest?.("[data-nd-sp-group-form]") && e.target.tagName === "SELECT") e.target.dispatchEvent(new Event("input", { bubbles: true }));
  });

  document.addEventListener("submit", async (e) => {
    if (e.target.closest?.("[data-nd-sp-form]")) { e.preventDefault(); return; }
    const ff = e.target.closest?.("[data-nd-sp-filters]");
    if (ff) {
      e.preventDefault();
      const d = new FormData(ff);
      const next = { q: String(d.get("q") || "").trim().slice(0, 80), area: String(d.get("area") || ""), kind: String(d.get("kind") || ""), samples: d.get("samples") === "1" };
      ff.closest("dialog")?.close();
      location.hash = `/suppliers${toQuery(next)}`;
      return;
    }
    const af = e.target.closest?.("[data-nd-sp-ask-form]");
    if (af) {
      e.preventDefault();
      const d = new FormData(af);
      const msg = af.querySelector("[data-nd-sp-ask-msg]");
      const code = String(d.get("deliveryCode") || "");
      const payload = { listingId: af.dataset.id, kind: af.dataset.kind, product: d.get("product"), quantity: d.get("quantity"), unit: d.get("unit"), neededBy: d.get("neededBy") || undefined, deliveryCode: code || undefined, deliveryArea: code ? areaName(code) : undefined, message: d.get("message"), contact: d.get("contact") };
      if (af.dataset.kind === "quote" && !String(payload.quantity || "").trim()) { msg.textContent = "Write how many you need."; af.querySelector("#spAskQty").focus(); return; }
      msg.textContent = "Sending…";
      const { status, body } = await api("/api/supplier/requests", { method: "POST", body: JSON.stringify(payload) });
      if (status === 201) {
        af.outerHTML = `<div class="nd-fr-note nd-fr-note-ok" role="status"><p><strong>Sent.</strong> The supplier will answer in <a href="#/supplier/requests?view=sent">your sent requests</a>. Do not pay before you have the price and terms in writing.</p></div>`;
        say("Sent to the supplier");
      } else msg.textContent = body?.configured === false ? "Requests open when NegosyoDepot's database is switched on." : body?.error || (body?.errors || []).join(" ") || "Could not send. Please try again.";
      return;
    }
    const an = e.target.closest?.("[data-nd-sp-answer]");
    if (an) { e.preventDefault(); await answer(an, null); }
  });
  const answer = async (fm, status) => {
    const d = new FormData(fm);
    const msg = fm.querySelector("[data-nd-sp-answer-msg]");
    const payload = { id: fm.dataset.ndSpAnswer, ...(status ? { status } : { reply: d.get("reply"), price: d.get("price"), validUntil: d.get("validUntil") || null, status: "answered" }) };
    if (!status && !String(payload.reply || "").trim() && !String(payload.price || "").trim()) { msg.textContent = "Write an answer or a price first."; fm.querySelector("textarea").focus(); return; }
    msg.textContent = "Sending…";
    const { status: code, body } = await api("/api/supplier/requests", { method: "PATCH", body: JSON.stringify(payload) });
    if (code === 200) { if (!status) window.NDChatSound?.play("sent"); say(status === "declined" ? "Request declined" : status === "closed" ? "Request closed" : "Answer sent"); if (typeof page === "function") page(); }
    else msg.textContent = body?.error || (body?.errors || []).join(" ") || "Could not send. Please try again.";
  };

  document.addEventListener("click", (e) => {
    const t = e.target;
    // Profile form
    const add = t.closest?.("[data-nd-sp-add]");
    if (add && form) {
      const k = add.dataset.ndSpAdd;
      form.draft[k] = [...(form.draft[k] || []), k === "certifications" ? { kind: "" } : {}].slice(0, k === "tiers" ? 10 : 20);
      keepForm(); rerender();
      const rows = document.querySelectorAll(`[data-nd-sp-rows="${k}"] .nd-sp-row`);
      rows[rows.length - 1]?.querySelector("input, select")?.focus();
      return;
    }
    const rm = t.closest?.("[data-nd-sp-remove]");
    if (rm && form) {
      const [k, i] = rm.dataset.ndSpRemove.split(".");
      form.draft[k] = (form.draft[k] || []).filter((_, n) => n !== Number(i));
      keepForm(); rerender();
      (document.querySelector(`[data-nd-sp-add="${k}"]`) || document.getElementById("sp-area-pick"))?.focus();
      return;
    }
    if (t.closest?.("[data-nd-sp-add-area]") && form) {
      const sel = document.getElementById("sp-area-pick");
      const code = sel?.value;
      if (!code) { say("Choose an area first"); sel?.focus(); return; }
      const list = form.draft.deliveryAreas || [];
      if (!list.some((a) => a.code === code)) form.draft.deliveryAreas = [...list, { code, name: areaName(code) }].slice(0, 100);
      keepForm(); rerender();
      document.getElementById("sp-area-pick")?.focus();
      say(`Added ${areaName(code)}`);
      return;
    }
    const pick = t.closest?.("[data-nd-sp-flame-pick]");
    if (pick && flameBusinesses) { const b = flameBusinesses[Number(pick.dataset.ndSpFlamePick)]; if (b) pickFlame(b); return; }
    if (t.closest?.("[data-nd-sp-save]")) { const f = document.querySelector("[data-nd-sp-form]"); if (f) readForm(f); keepForm(); sendProfile("save"); return; }
    if (t.closest?.("[data-nd-sp-submit]")) {
      const f = document.querySelector("[data-nd-sp-form]"); if (f) readForm(f); keepForm();
      const gaps = missing(toDetail(form.draft));
      if (gaps.length) { const box = document.querySelector("[data-nd-sp-server]"); box.innerHTML = `<div class="nd-fr-note nd-fr-note-warn" role="alert"><p>Finish these first: ${gaps.map(esc).join(", ")}.</p></div>`; return; }
      sendProfile("submit");
      return;
    }
    if (t.closest?.("[data-nd-sp-edit]")) {
      (async () => {
        const { status, body } = await api("/api/supplier/profile", { method: "POST", body: JSON.stringify({ id: form.id, action: "edit" }) });
        if (status === 200) { form.status = "draft"; keepForm(); rerender(); say("Moved back to draft"); }
        else { const box = document.querySelector("[data-nd-sp-server]"); if (box) box.innerHTML = `<div class="nd-fr-note nd-fr-note-warn" role="alert"><p>${esc(body?.error || "Could not change it. Please try again.")}</p></div>`; }
      })();
      return;
    }
    // Requests inbox
    const st = t.closest?.("[data-nd-sp-status]");
    if (st) { const fm = st.closest("[data-nd-sp-answer]"); if (fm) answer(fm, st.dataset.ndSpStatus); return; }
    // Buyers
    const open = t.closest?.("[data-nd-sp-open]");
    if (open && window.matchMedia("(min-width:600px)").matches) {
      const x = byId(open.dataset.ndSpOpen);
      const pane = document.querySelector(".nd-fb-detail");
      if (x && pane) {
        e.preventDefault();
        pane.innerHTML = detailBody(x, 2) + actions(x, false);
        document.querySelectorAll(".nd-fb-card").forEach((c) => c.toggleAttribute("aria-current", c.dataset.id === x.id));
        pane.querySelector(".nd-fb-detail-title").focus({ preventScroll: true });
      }
      return;
    }
    const ask = t.closest?.("[data-nd-sp-ask]");
    if (ask) { const x = byId(ask.dataset.ndSpAsk); if (x) openDialog(x, ask.dataset.kind, ask); return; }
    const grp = t.closest?.("[data-nd-sp-group]");
    if (grp) { const x = byId(grp.dataset.ndSpGroup); if (x) openDialog(x, "group", grp); return; }
    if (t.closest?.("[data-nd-sp-open-filters]")) { const d = document.querySelector("[data-nd-sp-sheet]"); d._opener = t.closest("button"); d.showModal(); d.querySelector("input, select")?.focus(); return; }
    if (t.closest?.("[data-nd-sp-clear]")) { t.closest("dialog")?.close(); location.hash = `/suppliers${withExamples() ? "?examples=1" : ""}`; return; }
    const dlg = t.closest?.("dialog[data-nd-sp-sheet], dialog[data-nd-sp-dialog]");
    if (dlg && (t === dlg || t.closest("[data-nd-sp-close]"))) dlg.close();
  });
  document.addEventListener("close", (e) => {
    if (e.target.matches?.("dialog[data-nd-sp-sheet], dialog[data-nd-sp-dialog]") && e.target._opener && document.contains(e.target._opener)) e.target._opener.focus();
  }, true);

  window.NDSupplier = { trustLabels, matches, filtersFrom, toQuery, toDetail, missing, groupUrl, EXAMPLES, profileCard };
})();
