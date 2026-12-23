/*
 * Buying requirements and structured quotes (journey 6: wholesaler, distributor, bulk buyer; and journey 5 for the
 * supplier's side). Uses window.NDFranchise (labels, money, page head, server calls), window.NDPsgc (areas) and
 * window.NDSupplier (trust labels, group order link).
 *   #/requirements/new         Post a buying requirement: product, specifications, quantity, target price (optional),
 *                              delivery area and date, sample needed, and who sees it (all matching suppliers, or only
 *                              invited ones). ?invite=<supplier> pre-picks a supplier; ?reorder=<requirement> copies
 *                              a past accepted requirement and invites the same supplier.
 *   #/requirements             The buyer's requirements and how many quotes came in.
 *   #/requirements/<id>        Buyer: quotes side by side (cards on phones, a table from 1024px), questions, sample
 *                              requests, accept one, group order, reorder. Supplier: the requirement and their quote.
 *   #/supplier/requirements    Requirements that match the supplier's profile (category and delivery area) or that
 *                              invited them.
 * Payments happen directly between members. NegosyoDepot never holds money and gives no legal or tax advice.
 */
(() => {
  const F = window.NDFranchise;
  if (!F || typeof infoPage !== "function") return;
  const { esc, label, read, write, api, signInPrompt, pageHead, CATEGORIES } = F;
  const P = window.NDPsgc || { regions: [], provinces: [], name: () => "", regionOf: () => null, isRegion: () => false };
  const S = window.NDSupplier || {};
  const DRAFT_KEY = "nd_requirement_draft_v1";
  const BUYER_KEY = "nd_requirements_v1";
  const SUPPLIER_KEY = "nd_requirements_inbox_v1";
  const signedIn = () => window.NegosyoDepotAuth?.signedIn === true;
  const say = (text) => { if (typeof toast === "function") toast(text); };
  const query = () => new URLSearchParams(location.hash.split("?").slice(1).join("?"));
  const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const pad = (n) => String(n).padStart(2, "0");
  const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => isoDay(new Date());
  const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return isoDay(d); };
  const day = (v) => (v ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00` : v).toLocaleDateString("en-PH", { year: "numeric", month: "short", day: "numeric" }) : "");
  const qty = (n) => (n == null || n === "" ? "" : Number(n).toLocaleString("en-PH", { maximumFractionDigits: 2 }));
  const money = (c) => (c == null || c === "" ? "" : `₱${(Number(c) / 100).toLocaleString("en-PH", { minimumFractionDigits: Number(c) % 100 ? 2 : 0, maximumFractionDigits: 2 })}`);
  const areaName = (code) => P.name(code) || code || "";
  const ADVICE = "Suppliers wrote these quotes. NegosyoDepot has not checked them. Ask for the final price, delivery and payment terms in writing before you pay. Payments happen directly between you and the supplier. Get independent advice for large orders.";

  const REQ_STATUS = { open: "Taking quotes", awarded: "Quote accepted", closed: "Closed" };
  const QUOTE_STATUS = { submitted: "Waiting for the buyer", accepted: "Accepted", not_chosen: "Not chosen", withdrawn: "Withdrawn" };

  // ---- Shared bits ----
  const areaOptions = (selected = "") => P.regions.map(([rc, rn]) => {
    const provs = P.provinces.filter(([c]) => P.regionOf(c) === rc);
    return `<optgroup label="${esc(rn)}"><option value="${rc}"${selected === rc ? " selected" : ""}>All of ${esc(rn)}</option>${provs.map(([c, n]) => `<option value="${c}"${selected === c ? " selected" : ""}>${esc(n)}</option>`).join("")}</optgroup>`;
  }).join("");
  const tiersOf = (t) => (Array.isArray(t) ? t : []).filter((x) => x && x.min_qty != null).slice().sort((a, b) => a.min_qty - b.min_qty);
  /** Same rule as lib/requirements.ts tierFor(): the highest tier the quantity reaches, or the first tier. */
  const tierFor = (tiers, n) => { const list = tiersOf(tiers); if (!list.length) return null; return [...list].reverse().find((t) => Number(n) >= t.min_qty) || list[0]; };
  const priceFor = (q, req) => { const t = tierFor(q.tiers, req?.quantity); return t ? Number(t.unit_price_centavos) : null; };
  const expired = (q) => q.valid_until && q.valid_until < today();
  const leadText = (d) => (d == null ? "" : Number(d) === 0 ? "Ready stock" : `About ${d} ${Number(d) === 1 ? "day" : "days"}`);
  const trust = (q) => (typeof S.trustLabels === "function" ? S.trustLabels({ badge: q.badge || null }) : []);
  const groupUrl = (p) => (typeof S.groupUrl === "function" ? S.groupUrl(p) : "https://www.flameph.org/group-order/new?from=negosyodepot");
  const wholeOrNull = (n) => { const v = Math.round(Number(n)); return Number.isFinite(v) && v > 0 ? v : null; };
  const groupLink = (req, q) => groupUrl({ product: req.product, quantity: wholeOrNull(req.quantity), unit: req.unit, minQty: q ? wholeOrNull(q.min_order_qty) : null, price: q ? priceFor(q, req) : null });
  const statusPill = (text, kind) => `<span class="nd-fr-status nd-rq-status-${esc(kind)}">${esc(text)}</span>`;
  const notReady = (body) => body?.configured === false;
  const offMsg = (what) => `<div class="nd-fr-note"><p>${what} open when NegosyoDepot's database is switched on.</p></div>`;
  const errBox = (body, fallback) => `<div class="nd-fr-note nd-fr-note-warn" role="alert"><p>${esc(body?.error || (body?.errors || []).join(" ") || fallback)}</p></div>`;

  const requirementFacts = (r, { forSupplier = false } = {}) => `<dl class="nd-fr-facts nd-fr-facts-tight">`
    + `<div><dt>Quantity</dt><dd>${qty(r.quantity)} ${esc(r.unit || "units")}</dd></div>`
    + `<div><dt>Category</dt><dd>${esc(label(CATEGORIES, r.category))}</dd></div>`
    + `<div><dt>Deliver to</dt><dd>${esc(r.delivery_area || areaName(r.delivery_psgc))}</dd></div>`
    + `<div><dt>Needed by</dt><dd>${esc(day(r.needed_by))}</dd></div>`
    + `<div><dt>Target price per unit</dt><dd>${r.target_unit_price_centavos != null ? money(r.target_unit_price_centavos) : "Not given"}</dd></div>`
    + `<div><dt>Sample first</dt><dd>${r.sample_needed ? "Yes, the buyer wants a sample" : "Not needed"}</dd></div>`
    + (forSupplier ? "" : `<div><dt>Who can see it</dt><dd>${r.visibility === "invited" ? `Only suppliers you invited (${(r.invited_listing_ids || []).length})` : "All matching suppliers"}</dd></div>`)
    + `</dl>`
    + (r.specs ? `<h3 class="nd-fr-tiers-title">Specifications</h3><p class="nd-rq-specs">${esc(r.specs)}</p>` : "");

  // =============================================================================================================
  // #/requirements/new: post a requirement
  // =============================================================================================================
  const blankDraft = () => ({ product: "", category: "", specs: "", quantity: "", unit: "", targetPrice: "", deliveryCode: "", neededBy: "", sampleNeeded: "no", visibility: "open", invited: [], reorderOf: null });
  let draft = null;
  let suppliers = null;
  const loadDraft = () => { const d = read(DRAFT_KEY, null); return d && typeof d === "object" ? { ...blankDraft(), ...d } : blankDraft(); };
  const keepDraft = () => write(DRAFT_KEY, draft);

  const fld = (name, lab, { hint = "", type = "text", inputmode = "", rows = 0, prefix = "", placeholder = "", min = "", required = false } = {}) => {
    const id = `rq-${name}`;
    const v = draft[name] ?? "";
    const desc = hint ? ` aria-describedby="${id}-hint"` : "";
    const req = required ? " required" : "";
    const control = rows
      ? `<textarea id="${id}" name="${name}" rows="${rows}"${desc} placeholder="${esc(placeholder)}" maxlength="2000">${esc(v)}</textarea>`
      : `<input id="${id}" name="${name}" type="${type}" value="${esc(v)}"${inputmode ? ` inputmode="${inputmode}"` : ""}${min ? ` min="${min}"` : ""}${desc}${req} placeholder="${esc(placeholder)}" autocomplete="off">`;
    return `<div class="nd-fr-field"><label for="${id}">${lab}</label>${hint ? `<p class="nd-fr-hint" id="${id}-hint">${hint}</p>` : ""}${prefix ? `<div class="nd-fr-prefix"><span aria-hidden="true">${prefix}</span>${control}</div>` : control}</div>`;
  };
  const radios = (name, legend, options) => `<fieldset class="nd-rq-choice"><legend>${legend}</legend>${options.map(([v, l, h]) => `<label class="nd-fr-check"><input type="radio" name="${name}" value="${v}"${draft[name] === v ? " checked" : ""}><span>${esc(l)}${h ? `<small>${esc(h)}</small>` : ""}</span></label>`).join("")}</fieldset>`;

  const reachText = () => {
    if (draft.visibility === "invited") return `Only the suppliers you tick below will see it.`;
    const cat = draft.category ? label(CATEGORIES, draft.category) : "your category";
    const area = draft.deliveryCode ? areaName(draft.deliveryCode) : "your delivery area";
    return `Suppliers in <strong>${esc(cat)}</strong> who deliver to <strong>${esc(area)}</strong> will see it and can send a quote.`;
  };
  const supplierPicker = () => {
    if (draft.visibility !== "invited") return "";
    if (!suppliers) return `<p class="nd-fr-hint">Loading suppliers…</p>`;
    const list = suppliers.filter((s) => !s.mine && (!draft.category || s.category === draft.category || draft.invited.includes(s.id)));
    if (!list.length) return `<div class="nd-fr-note"><p>No published suppliers ${draft.category ? "in this category " : ""}yet. Make it open to all matching suppliers, or <a href="#/suppliers">look for suppliers</a>.</p></div>`;
    return `<fieldset class="nd-rq-invite"><legend>Invite suppliers (up to 10)</legend><ul>${list.slice(0, 50).map((s) => `<li><label class="nd-fr-check"><input type="checkbox" name="invited" value="${esc(s.id)}"${draft.invited.includes(s.id) ? " checked" : ""}><span>${esc(s.organization_name || s.title)}<small>${esc((s.area_name || "") + (s.category ? ` · ${label(CATEGORIES, s.category)}` : ""))}</small></span></label></li>`).join("")}</ul></fieldset>`;
  };
  const formBody = () => `<form class="nd-fr-form" data-nd-rq-form novalidate>`
    + (draft.reorderOf ? `<div class="nd-fr-note nd-fr-note-ok"><p><strong>Reorder.</strong> We copied your past requirement and invited the same supplier. Check the quantity and date.</p></div>` : "")
    + `<section class="nd-sp-section" aria-labelledby="rq-sec-1"><h2 id="rq-sec-1" class="nd-sp-section-title"><span class="nd-fr-step-n" aria-hidden="true">1</span>What you need</h2>`
    + fld("product", "Product", { hint: "For example: dried mango, kraft boxes, bottled water.", required: true })
    + `<div class="nd-fr-field"><label for="rq-category">Category</label><select id="rq-category" name="category" required><option value="">Choose one</option>${CATEGORIES.map(([v, l]) => `<option value="${v}"${draft.category === v ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></div>`
    + fld("specs", "Specifications (optional)", { rows: 4, hint: "Size, weight, packaging, own label, quality, how often you will order.", placeholder: "100 g resealable pouch, own label" })
    + `<div class="nd-fr-pair-row">${fld("quantity", "Quantity", { inputmode: "decimal", required: true })}${fld("unit", "Unit", { placeholder: "packs" })}</div>`
    + fld("targetPrice", "Target price per unit (optional)", { inputmode: "decimal", prefix: "₱", hint: "Leave it empty if you are not sure. Suppliers still quote." })
    + `</section>`
    + `<section class="nd-sp-section" aria-labelledby="rq-sec-2"><h2 id="rq-sec-2" class="nd-sp-section-title"><span class="nd-fr-step-n" aria-hidden="true">2</span>Delivery</h2>`
    + `<div class="nd-fr-field"><label for="rq-deliveryCode">Deliver to</label><p class="nd-fr-hint" id="rq-deliveryCode-hint">Pick your province, or a whole region.</p><select id="rq-deliveryCode" name="deliveryCode" aria-describedby="rq-deliveryCode-hint" required><option value="">Choose an area</option>${areaOptions(draft.deliveryCode)}</select></div>`
    + fld("neededBy", "Needed by", { type: "date", min: today(), required: true })
    + radios("sampleNeeded", "Do you need a sample first?", [["yes", "Yes, I want a sample first"], ["no", "No sample needed"]])
    + `</section>`
    + `<section class="nd-sp-section" aria-labelledby="rq-sec-3"><h2 id="rq-sec-3" class="nd-sp-section-title"><span class="nd-fr-step-n" aria-hidden="true">3</span>Who can see it</h2>`
    + radios("visibility", "Who can send you a quote?", [["open", "All matching suppliers", "Suppliers in your category who deliver to your area."], ["invited", "Only suppliers I invite", "Pick up to 10 suppliers."]])
    + `<p class="nd-rq-reach" data-nd-rq-reach>${reachText()}</p><div data-nd-rq-pick>${supplierPicker()}</div>`
    + `<p class="nd-fr-hint">Suppliers see what you need, not your name. You talk with each supplier under their quote.</p></section>`
    + `<p class="nd-fr-saved" data-nd-rq-saved aria-live="polite"></p><div data-nd-rq-server role="status" aria-live="polite"></div>`
    + `<div class="nd-fr-actions"><button type="submit" class="nd-fr-btn">Post requirement</button></div></form>`;

  const newPage = () => {
    draft = loadDraft();
    const q = query();
    const invite = q.get("invite");
    const reorder = q.get("reorder");
    if (invite && ID.test(invite)) { draft.visibility = "invited"; if (!draft.invited.includes(invite)) draft.invited = [...draft.invited, invite].slice(0, 10); }
    if (!reorder) draft.reorderOf = null;
    setTimeout(async () => {
      if (reorder && ID.test(reorder) && signedIn()) await prefillReorder(reorder);
      if (draft.visibility === "invited") await loadSuppliers();
    }, 0);
    return pageHead(`<a href="#/requirements">Buying requirements</a> / New`, "Buy in bulk · Discover", "Post a buying requirement", "Tell suppliers what you need. Matching suppliers send a quote with prices by quantity, minimum order, lead time and delivery terms.")
      + `<section class="section nd-fr-wrap"><div class="container nd-fr-narrow">${signedIn() ? "" : signInPrompt("post a buying requirement")}<div data-nd-rq-root>${formBody()}</div>`
      + `<p class="nd-fr-advice">NegosyoDepot never holds money. You pay the supplier directly once you agree on the terms in writing.</p></div></section>`;
  };
  const rerenderForm = (focusName) => {
    const root = document.querySelector("[data-nd-rq-root]");
    if (!root) return;
    const y = window.scrollY;
    root.innerHTML = formBody();
    window.scrollTo(0, y);
    if (focusName) root.querySelector(`[name="${focusName}"]${focusName === "visibility" || focusName === "sampleNeeded" ? ":checked" : ""}`)?.focus();
  };
  const loadSuppliers = async () => {
    if (suppliers) return;
    const { body } = await api("/api/supplier/browse");
    suppliers = Array.isArray(body?.listings) ? body.listings : [];
    const pick = document.querySelector("[data-nd-rq-pick]");
    if (pick) pick.innerHTML = supplierPicker();
  };
  const prefillReorder = async (id) => {
    const [{ body: rb }, { body: qb }] = await Promise.all([api(`/api/requirements?id=${id}`), api(`/api/requirements/quotes?requirement=${id}`)]);
    const r = rb?.requirement;
    const accepted = (qb?.quotes || []).find((q) => q.status === "accepted");
    if (!r || rb.side !== "buyer") return;
    draft = { ...blankDraft(), product: r.product || "", category: r.category || "", specs: r.specs || "", quantity: String(r.quantity ?? ""), unit: r.unit || "",
      targetPrice: r.target_unit_price_centavos != null ? String(Number(r.target_unit_price_centavos) / 100) : "", deliveryCode: r.delivery_psgc || "",
      sampleNeeded: "no", visibility: accepted ? "invited" : "open", invited: accepted ? [accepted.listing_id] : [], reorderOf: r.status === "awarded" ? r.id : null };
    keepDraft();
    rerenderForm();
  };
  const readDraft = (f) => {
    const d = new FormData(f);
    for (const k of ["product", "category", "specs", "quantity", "unit", "targetPrice", "deliveryCode", "neededBy"]) draft[k] = String(d.get(k) ?? "");
    draft.sampleNeeded = d.get("sampleNeeded") === "yes" ? "yes" : "no";
    draft.visibility = d.get("visibility") === "invited" ? "invited" : "open";
    if (f.querySelector("[name=invited]")) draft.invited = d.getAll("invited").map(String).filter((x) => ID.test(x)).slice(0, 10);
  };
  const postRequirement = async (f) => {
    readDraft(f);
    keepDraft();
    const box = f.querySelector("[data-nd-rq-server]");
    const gaps = [!draft.product.trim() && "the product", !draft.category && "a category", !String(draft.quantity).trim() && "the quantity", !draft.deliveryCode && "where to deliver", !draft.neededBy && "the date you need it by", draft.visibility === "invited" && !draft.invited.length && "at least one supplier to invite"].filter(Boolean);
    if (gaps.length) { box.innerHTML = `<div class="nd-fr-note nd-fr-note-warn" role="alert"><p>Add ${gaps.join(", ")} first.</p></div>`; return; }
    if (!signedIn()) { box.innerHTML = signInPrompt("post your requirement. Your answers stay saved on this device"); return; }
    box.innerHTML = `<p class="nd-fr-hint">Posting…</p>`;
    const { status, body } = await api("/api/requirements", { method: "POST", body: JSON.stringify({ ...draft, deliveryArea: areaName(draft.deliveryCode) }) });
    if (notReady(body)) { box.innerHTML = `<div class="nd-fr-note"><p>Saved on this device. Buying requirements open when NegosyoDepot's database is switched on.</p></div>`; return; }
    if (status === 201 && body?.requirement?.id) {
      write(DRAFT_KEY, null);
      say("Requirement posted");
      location.hash = `/requirements/${body.requirement.id}`;
      return;
    }
    box.innerHTML = errBox(body, "Could not post. Please try again.");
  };

  // =============================================================================================================
  // #/requirements and #/supplier/requirements: lists for each side
  // =============================================================================================================
  const tabs = (current) => `<nav class="nd-sp-tabs" aria-label="Buying requirements"><a class="nd-sp-tab" href="#/requirements"${current === "buyer" ? ' aria-current="page"' : ""}>I'm buying</a><a class="nd-sp-tab" href="#/supplier/requirements"${current === "supplier" ? ' aria-current="page"' : ""}>For my supplier profile</a></nav>`;
  const buyerItem = (r) => `<li><article class="nd-fb-card" aria-labelledby="rql-${esc(r.id)}"><h2 class="nd-fb-card-title" id="rql-${esc(r.id)}"><a href="#/requirements/${esc(r.id)}">${esc(r.product)}</a></h2>`
    + `<p class="nd-fb-meta">${qty(r.quantity)} ${esc(r.unit || "units")} · ${esc(r.delivery_area || areaName(r.delivery_psgc))} · needed by ${esc(day(r.needed_by))}</p>`
    + `<p class="nd-rq-row">${statusPill(REQ_STATUS[r.status] || r.status, r.status)}<span>${Number(r.quote_count) || 0} ${Number(r.quote_count) === 1 ? "quote" : "quotes"}</span>${r.reorder_of ? `<span>Reorder</span>` : ""}</p>`
    + `<p class="nd-rq-row"><a class="nd-fr-link" href="#/requirements/${esc(r.id)}">${r.status === "open" && r.quote_count > 0 ? "Compare quotes" : "See details"}</a>${r.status === "awarded" ? `<a class="nd-fr-link" href="#/requirements/new?reorder=${esc(r.id)}">Reorder</a>` : ""}</p></article></li>`;
  const buyerList = () => {
    setTimeout(async () => {
      const box = document.querySelector("[data-nd-rq-list]");
      if (!box || !signedIn()) return;
      const { body } = await api("/api/requirements?view=mine");
      if (!document.contains(box)) return;
      if (notReady(body)) { box.innerHTML = offMsg("Buying requirements"); return; }
      const rows = Array.isArray(body?.requirements) ? body.requirements : null;
      if (!rows) { box.innerHTML = errBox(body, "Could not load your requirements. Please try again."); return; }
      const open = rows.filter((r) => r.status === "open");
      write(BUYER_KEY, { open: open.length, quotes: open.reduce((n, r) => n + (Number(r.quote_count) || 0), 0), awarded: rows.filter((r) => r.status === "awarded").length, at: new Date().toISOString() });
      box.innerHTML = rows.length ? `<ul class="nd-fb-list">${rows.map(buyerItem).join("")}</ul>` : `<div class="nd-fr-note"><p>You have not posted a buying requirement yet. Say what you need and matching suppliers will quote.</p></div>`;
    }, 0);
    return pageHead("Buying requirements", "Buy in bulk · Connect", "My buying requirements", "See the quotes suppliers sent you, compare them side by side, and accept one.")
      + `<section class="section nd-fr-wrap"><div class="container nd-fr-narrow">${tabs("buyer")}<div data-nd-rq-list>${signedIn() ? `<p class="nd-fr-hint">Loading…</p>` : signInPrompt("see your buying requirements")}</div>`
      + `<div class="nd-fr-actions"><a class="nd-fr-btn" href="#/requirements/new">Post a buying requirement</a></div>`
      + `<p class="nd-fr-link-row"><a class="nd-fr-link" href="#/suppliers">Find suppliers</a></p></div></section>`;
  };

  const supplierItem = (r) => {
    const st = r.my_quote_status ? statusPill(QUOTE_STATUS[r.my_quote_status] || r.my_quote_status, `q-${r.my_quote_status}`) : r.status === "open" ? statusPill("New, no quote yet", "new") : statusPill(REQ_STATUS[r.status] || r.status, r.status);
    return `<li><article class="nd-fb-card" aria-labelledby="rqs-${esc(r.id)}"><h2 class="nd-fb-card-title" id="rqs-${esc(r.id)}"><a href="#/requirements/${esc(r.id)}">${esc(r.product)}</a></h2>`
      + `<p class="nd-fb-meta">${qty(r.quantity)} ${esc(r.unit || "units")} · ${esc(r.delivery_area || areaName(r.delivery_psgc))} · needed by ${esc(day(r.needed_by))}</p>`
      + `<p class="nd-rq-row">${st}${r.invited ? `<span>You were invited</span>` : ""}${r.sample_needed ? `<span>Wants a sample</span>` : ""}${r.target_unit_price_centavos != null ? `<span>Target ${money(r.target_unit_price_centavos)} per unit</span>` : ""}</p>`
      + `<p class="nd-rq-row"><a class="nd-fr-link" href="#/requirements/${esc(r.id)}">${!r.my_quote_id && r.status === "open" ? "Send a quote" : "See details"}</a></p></article></li>`;
  };
  const supplierList = () => {
    setTimeout(async () => {
      const box = document.querySelector("[data-nd-rq-list]");
      if (!box || !signedIn()) return;
      const { body } = await api("/api/requirements?view=for-me");
      if (!document.contains(box)) return;
      if (notReady(body)) { box.innerHTML = offMsg("Buying requirements"); return; }
      const rows = Array.isArray(body?.requirements) ? body.requirements : null;
      if (!rows) { box.innerHTML = errBox(body, "Could not load requirements. Please try again."); return; }
      write(SUPPLIER_KEY, { waiting: rows.filter((r) => r.status === "open" && !r.my_quote_id).length, at: new Date().toISOString() });
      box.innerHTML = rows.length ? `<ul class="nd-fb-list">${rows.map(supplierItem).join("")}</ul>`
        : `<div class="nd-fr-note"><p>No buying requirements match your profile yet. You see requirements in your category for areas you deliver to, and any you are invited to. Your profile must be published first.</p><a class="nd-fr-link" href="#/supplier">Open my supplier profile</a></div>`;
    }, 0);
    return pageHead(`<a href="#/suppliers">Suppliers</a> / Requirements`, "Supply or manufacture · Connect", "Buying requirements for you", "Buyers posted these. They match your category and delivery areas, or they invited you. Send a quote with your prices by quantity.")
      + `<section class="section nd-fr-wrap"><div class="container nd-fr-narrow">${tabs("supplier")}<div data-nd-rq-list>${signedIn() ? `<p class="nd-fr-hint">Loading…</p>` : signInPrompt("see buying requirements for your profile")}</div>`
      + `<p class="nd-fr-link-row"><a class="nd-fr-link" href="#/supplier/requests">Quote and sample requests</a></p>`
      + `<p class="nd-fr-advice">Payments happen directly between you and the buyer. NegosyoDepot never holds money.</p></div></section>`;
  };

  // =============================================================================================================
  // #/requirements/<id>: buyer compares quotes; supplier sends a quote
  // =============================================================================================================
  let cur = null; // { req, side, quotes }

  const tierList = (q) => { const t = tiersOf(q.tiers); return `<ul class="nd-rq-tiers">${t.map((x, i) => `<li>${qty(x.min_qty)}${t[i + 1] ? ` to ${qty(t[i + 1].min_qty - 1)}` : " or more"}: <strong>${money(x.unit_price_centavos)}</strong></li>`).join("")}</ul>`; };
  const vsTarget = (q, req) => {
    const p = priceFor(q, req);
    if (p == null || req.target_unit_price_centavos == null) return "";
    const diff = p - Number(req.target_unit_price_centavos);
    return diff === 0 ? "Same as your target" : diff < 0 ? `${money(-diff)} below your target` : `${money(diff)} above your target`;
  };
  const lowestId = (quotes, req) => {
    const live = quotes.filter((q) => ["submitted", "accepted"].includes(q.status) && !expired(q));
    if (live.length < 2) return null;
    return live.reduce((a, b) => (priceFor(b, req) < priceFor(a, req) ? b : a)).id;
  };
  const quoteActions = (q, req, compact) => {
    const out = [];
    const canAccept = req.status === "open" && q.status === "submitted" && !expired(q);
    if (canAccept) out.push(`<button type="button" class="nd-fr-btn" data-nd-rq-accept="${esc(q.id)}" aria-haspopup="dialog">Accept quote</button>`);
    if (q.status !== "withdrawn") out.push(`<button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-rq-ask="${esc(q.id)}" aria-haspopup="dialog">Ask a question</button>`);
    if (q.sample_policy && q.sample_policy !== "none" && ["submitted", "accepted"].includes(q.status)) out.push(`<button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-rq-sample="${esc(q.id)}">Request a sample</button>`);
    if (["submitted", "accepted"].includes(q.status)) out.push(`<a class="nd-fr-link" rel="noopener" href="${esc(groupLink(req, q))}">Group order at this price</a>`);
    if (q.status === "accepted") out.push(`<a class="nd-fr-btn" href="#/requirements/new?reorder=${esc(req.id)}">Reorder</a>`);
    return `<div class="nd-rq-actions${compact ? " nd-rq-actions-compact" : ""}">${out.join("")}</div><p class="nd-fr-saved" data-nd-rq-msg="${esc(q.id)}" role="status" aria-live="polite"></p>`;
  };
  const quoteCard = (q, req, low, withActions = true) => {
    const p = priceFor(q, req);
    const t = trust(q);
    const vs = vsTarget(q, req);
    return `<li><article class="nd-fr-card nd-rq-quote${q.status === "accepted" ? " is-accepted" : ""}" aria-labelledby="rqq-${esc(q.id)}">`
      + `<h3 id="rqq-${esc(q.id)}" class="nd-rq-quote-title">${esc(q.supplier_name)}</h3>`
      + `<p class="nd-rq-row">${statusPill(expired(q) && q.status === "submitted" ? "Expired" : QUOTE_STATUS[q.status] || q.status, expired(q) && q.status === "submitted" ? "expired" : `q-${q.status}`)}${low === q.id ? `<span class="nd-rq-best">Lowest price</span>` : ""}</p>`
      + `<p class="nd-rq-price"><strong>${p != null ? money(p) : "No price"}</strong> per ${esc((q.unit || req.unit || "unit").replace(/s$/, ""))} for ${qty(req.quantity)}${vs ? `<span>${esc(vs)}</span>` : ""}</p>`
      + `<dl class="nd-fr-facts nd-fr-facts-tight">`
      + (p != null ? `<div><dt>Estimated total</dt><dd>${money(Math.round(p * Number(req.quantity)))}</dd></div>` : "")
      + `<div><dt>Minimum order</dt><dd>${qty(q.min_order_qty)} ${esc(q.unit || req.unit || "units")}</dd></div>`
      + `<div><dt>Lead time</dt><dd>${esc(leadText(q.lead_time_days))}</dd></div>`
      + `<div><dt>Delivery terms</dt><dd>${esc(q.delivery_terms)}</dd></div>`
      + `<div><dt>Good until</dt><dd>${esc(day(q.valid_until))}${expired(q) ? " (expired)" : ""}</dd></div>`
      + `<div><dt>Price by quantity</dt><dd>${tierList(q)}</dd></div></dl>`
      + (q.note ? `<p class="nd-rq-note">${esc(q.note)}</p>` : "")
      + (t.length ? `<ul class="nd-sl-trust" aria-label="What FLAME PH knows about this supplier">${t.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "")
      + (withActions ? quoteActions(q, req, false) : "")
      + `</article></li>`;
  };
  /** From 1024px: one column per quote, one row per detail. Same facts as the cards. */
  const quoteTable = (quotes, req, low) => {
    const cell = (fn) => quotes.map((q) => `<td>${fn(q)}</td>`).join("");
    const row = (th, fn) => `<tr><th scope="row">${th}</th>${cell(fn)}</tr>`;
    return `<div class="nd-rq-table-wrap"><table class="nd-rq-table"><caption class="sr-only">Quotes side by side</caption><thead><tr><td></td>${quotes.map((q) => `<th scope="col">${esc(q.supplier_name)}${low === q.id ? `<span class="nd-rq-best">Lowest price</span>` : ""}</th>`).join("")}</tr></thead><tbody>`
      + row("Status", (q) => statusPill(expired(q) && q.status === "submitted" ? "Expired" : QUOTE_STATUS[q.status] || q.status, expired(q) && q.status === "submitted" ? "expired" : `q-${q.status}`))
      + row(`Price per unit for ${qty(req.quantity)}`, (q) => { const p = priceFor(q, req); const vs = vsTarget(q, req); return `<strong>${p != null ? money(p) : "No price"}</strong>${vs ? `<br><small>${esc(vs)}</small>` : ""}`; })
      + row("Estimated total", (q) => { const p = priceFor(q, req); return p != null ? money(Math.round(p * Number(req.quantity))) : ""; })
      + row("Minimum order", (q) => `${qty(q.min_order_qty)} ${esc(q.unit || req.unit || "units")}`)
      + row("Lead time", (q) => esc(leadText(q.lead_time_days)))
      + row("Delivery terms", (q) => esc(q.delivery_terms))
      + row("Good until", (q) => `${esc(day(q.valid_until))}${expired(q) ? " (expired)" : ""}`)
      + row("Price by quantity", (q) => tierList(q))
      + row("Notes", (q) => (q.note ? esc(q.note) : ""))
      + row("About the supplier", (q) => { const t = trust(q); return t.length ? `<ul class="nd-rq-trust-small">${t.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""; })
      + row("Actions", (q) => quoteActions(q, req, true))
      + `</tbody></table></div>`;
  };

  const buyerView = () => {
    const { req, quotes } = cur;
    const shown = quotes.filter((q) => q.status !== "withdrawn");
    const low = lowestId(shown, req);
    const accepted = shown.find((q) => q.status === "accepted");
    const best = accepted || shown.find((q) => q.id === low) || shown.find((q) => q.status === "submitted") || null;
    const head = req.status === "awarded" ? `<div class="nd-fr-note nd-fr-note-ok"><p><strong>You accepted ${esc(accepted?.supplier_name || "a quote")}.</strong> Confirm the order, delivery and payment terms with them in writing. Use Reorder when you need more.</p></div>`
      : req.status === "closed" ? `<div class="nd-fr-note"><p>You closed this requirement.</p></div>`
      : shown.length ? `<p class="nd-fb-count">${shown.length} ${shown.length === 1 ? "quote" : "quotes"}. Check the price for your quantity, the minimum order and the delivery terms.</p>`
      : `<div class="nd-fr-note"><p><strong>No quotes yet.</strong> ${req.visibility === "invited" ? "The suppliers you invited can see it now." : "Matching suppliers can see it now."} Quotes usually come in within a few days.</p></div>`;
    const sticky = req.status === "open"
      ? (shown.length ? `<a class="nd-fr-btn" rel="noopener" href="${esc(groupLink(req, best))}">Turn into a group order</a>` : `<a class="nd-fr-btn" href="#/suppliers">Find suppliers to invite</a>`)
      : req.status === "awarded" ? `<a class="nd-fr-btn" href="#/requirements/new?reorder=${esc(req.id)}">Reorder</a>` : `<a class="nd-fr-btn" href="#/requirements/new">Post a new requirement</a>`;
    return `<div class="nd-rq-layout"><aside class="nd-rq-summary" aria-label="Your requirement"><section class="nd-fr-card"><h2 class="nd-fr-card-title">Your requirement</h2><p>${statusPill(REQ_STATUS[req.status] || req.status, req.status)}</p>${requirementFacts(req)}`
      + (req.status === "open" ? `<button type="button" class="nd-fr-link" data-nd-rq-close aria-haspopup="dialog">Close this requirement</button>` : "")
      + `</section><section class="nd-rq-tips" aria-labelledby="rq-tips"><h2 id="rq-tips" class="nd-fr-tiers-title">Before you accept</h2><ul><li>Ask for a sample if quality matters.</li><li>Check the minimum order and who pays for delivery.</li><li>Get the final terms in writing.</li><li>Group orders on flameph.org help you reach a supplier's minimum order with other members.</li></ul></section></aside>`
      + `<div class="nd-rq-main"><h2 class="nd-rq-h">Quotes</h2>${head}`
      + (shown.length ? `<ul class="nd-rq-cards">${shown.map((q) => quoteCard(q, req, low)).join("")}</ul>${quoteTable(shown, req, low)}` : "")
      + `<p class="nd-fr-advice">${esc(ADVICE)}</p></div></div>`
      + `<div class="nd-fr-actions">${sticky}</div>`;
  };

  // Supplier side: the requirement, and the supplier's quote form or quote.
  let profileTiers = null;
  const quoteForm = (q) => {
    const req = cur.req;
    const t = tiersOf(q?.tiers || profileTiers?.tiers || []);
    const rows = [0, 1, 2].map((i) => `<fieldset class="nd-sp-row"><legend>Price tier ${i + 1}${i ? " (optional)" : ""}</legend><div class="nd-fr-pair-row">`
      + `<div class="nd-fr-field"><label for="rqf-min-${i}">From this many units</label><input id="rqf-min-${i}" name="minQty" inputmode="numeric" value="${t[i] ? esc(t[i].min_qty) : ""}" autocomplete="off"></div>`
      + `<div class="nd-fr-field"><label for="rqf-price-${i}">Price per unit</label><div class="nd-fr-prefix"><span aria-hidden="true">₱</span><input id="rqf-price-${i}" name="price" inputmode="decimal" value="${t[i] ? esc(Number(t[i].unit_price_centavos) / 100) : ""}" autocomplete="off"></div></div></div></fieldset>`).join("");
    const v = (k, d) => esc(q?.[k] ?? d ?? "");
    return `<form class="nd-fr-form" data-nd-rq-quote="${esc(q?.id || "")}" novalidate><h2 class="nd-rq-h">${q ? "Change your quote" : "Send your quote"}</h2>`
      + `<p class="nd-fr-hint">The buyer needs ${qty(req.quantity)} ${esc(req.unit || "units")}. Give a price for that quantity and, if you like, lower prices for bigger orders.</p>`
      + `<div class="nd-fr-pair-row"><div class="nd-fr-field"><label for="rqf-unit">Unit</label><input id="rqf-unit" name="unit" value="${v("unit", req.unit || profileTiers?.unit)}" maxlength="30" autocomplete="off"></div>`
      + `<div class="nd-fr-field"><label for="rqf-moq">Minimum order</label><input id="rqf-moq" name="minOrderQty" inputmode="decimal" value="${v("min_order_qty", profileTiers?.moq)}" autocomplete="off"></div></div>`
      + rows
      + `<div class="nd-fr-pair-row"><div class="nd-fr-field"><label for="rqf-lead">Lead time in days</label><p class="nd-fr-hint" id="rqf-lead-hint">0 for ready stock.</p><input id="rqf-lead" name="leadTimeDays" inputmode="numeric" aria-describedby="rqf-lead-hint" value="${v("lead_time_days", profileTiers?.lead)}" autocomplete="off"></div>`
      + `<div class="nd-fr-field"><label for="rqf-valid">Quote good until</label><p class="nd-fr-hint" id="rqf-valid-hint">After this date the buyer cannot accept it.</p><input id="rqf-valid" name="validUntil" type="date" min="${today()}" aria-describedby="rqf-valid-hint" value="${v("valid_until", inDays(14))}"></div></div>`
      + `<div class="nd-fr-field"><label for="rqf-terms">Delivery terms</label><p class="nd-fr-hint" id="rqf-terms-hint">For example: delivered to Iloilo City, buyer pays the courier, 50% down payment.</p><textarea id="rqf-terms" name="deliveryTerms" rows="3" maxlength="500" aria-describedby="rqf-terms-hint">${v("delivery_terms")}</textarea></div>`
      + `<div class="nd-fr-field"><label for="rqf-note">Notes for the buyer (optional)</label><textarea id="rqf-note" name="note" rows="3" maxlength="1000">${v("note")}</textarea></div>`
      + `<div data-nd-rq-quote-msg role="status" aria-live="polite"></div>`
      + `<div class="nd-fr-actions"><button type="submit" class="nd-fr-btn">${q ? "Save changes" : "Send quote"}</button>${q ? `<button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-rq-withdraw="${esc(q.id)}">Withdraw quote</button>` : ""}</div></form>`;
  };
  // Chat words and Translate (FLAME PH Chat, Phase 6, public/chat-language.js): the other side's messages get a Translate button.
  const cw = (key, en) => (window.NDChat ? window.NDChat.t(key) : en);
  const thread = (msgs, mine) => (msgs.length
    ? `<ol class="nd-rq-thread">${msgs.map((m) => `<li class="${m.author_side === mine ? "is-mine" : ""}"><p class="nd-rq-who">${m.author_side === mine ? esc(cw("chat.you", "You")) : m.author_side === "buyer" ? "Buyer" : "Supplier"} · ${esc(day(m.created_at))}</p><p>${esc(m.body)}</p>${m.author_side === mine ? "" : (window.NDScam ? window.NDScam.note(m.body) : "") + (window.NDChat ? window.NDChat.translateButton("quote", m.id) : "")}</li>`).join("")}</ol>`
    : `<p class="nd-fr-hint">No questions yet.</p>`);
  const askForm = (quoteId, idp) => `<form class="nd-fr-form" data-nd-rq-ask-form="${esc(quoteId)}"><div class="nd-fr-field"><label for="${idp}">${esc(cw("chat.your_message", "Your message"))}</label><p class="nd-fr-hint" id="${idp}-hint">Never share passwords or bank log-ins.</p><textarea id="${idp}" name="body" rows="3" maxlength="1000" aria-describedby="${idp}-hint"></textarea></div><p class="nd-fr-saved" data-nd-rq-ask-msg role="status" aria-live="polite"></p><button type="submit" class="nd-fr-btn nd-fr-btn-soft">${esc(cw("chat.send", "Send"))}</button></form>`;

  const supplierView = () => {
    const { req, quotes } = cur;
    const q = quotes[0] || null;
    let main;
    if (!q && req.status !== "open") main = `<div class="nd-fr-note"><p>This requirement is no longer taking quotes.</p></div>`;
    else if (!q) main = quoteForm(null);
    else {
      const card = `<ul class="nd-rq-cards nd-rq-cards-always">${quoteCard(q, req, null, false)}</ul>`;
      const note = q.status === "accepted" ? `<div class="nd-fr-note nd-fr-note-ok"><p><strong>The buyer accepted your quote.</strong> Confirm the order, delivery and payment terms with them in writing below.</p></div>`
        : q.status === "not_chosen" ? `<div class="nd-fr-note"><p>The buyer chose another quote or closed the requirement. Thank you for quoting.</p></div>`
        : q.status === "withdrawn" ? `<div class="nd-fr-note"><p>You withdrew this quote.</p></div>` : "";
      main = `<h2 class="nd-rq-h">Your quote</h2>${note}${card}`
        + (q.status === "submitted" && req.status === "open" ? `<details class="nd-sp-preview"><summary>Change or withdraw your quote</summary>${quoteForm(q)}</details>` : "")
        + (q.status !== "withdrawn" ? `<section class="nd-rq-qa" aria-labelledby="rq-qa"><h2 id="rq-qa" class="nd-rq-h">Questions and answers</h2><div data-nd-rq-thread="${esc(q.id)}"><p class="nd-fr-hint">Loading…</p></div>${askForm(q.id, "rq-qa-body")}</section>` : "");
    }
    return `<div class="nd-rq-layout"><aside class="nd-rq-summary" aria-label="What the buyer needs"><section class="nd-fr-card"><h2 class="nd-fr-card-title">What the buyer needs</h2>`
      + `<p class="nd-rq-row">${statusPill(REQ_STATUS[req.status] || req.status, req.status)}${req.invited ? `<span>You were invited</span>` : ""}</p>${requirementFacts(req, { forSupplier: true })}</section></aside>`
      + `<div class="nd-rq-main">${main}<p class="nd-fr-advice">Payments happen directly between you and the buyer. NegosyoDepot never holds money. Put the final terms in writing.</p></div></div>`;
  };

  const detailPage = (id) => {
    cur = null;
    setTimeout(() => loadDetail(id), 0);
    return pageHead(`<a href="#/requirements">Buying requirements</a>`, "Buy in bulk · Deal", "Buying requirement", "")
      + `<section class="section nd-fr-wrap"><div class="container"><div data-nd-rq-detail>${signedIn() ? `<p class="nd-fr-hint">Loading…</p>` : signInPrompt("see this buying requirement")}</div></div></section>`;
  };
  const loadDetail = async (id) => {
    const box = document.querySelector("[data-nd-rq-detail]");
    if (!box || !signedIn()) return;
    if (!ID.test(id)) { box.innerHTML = `<div class="nd-fr-note"><p>This requirement could not be found.</p><a class="nd-fr-link" href="#/requirements">See my buying requirements</a></div>`; return; }
    const [{ body: rb }, { body: qb }] = await Promise.all([api(`/api/requirements?id=${id}`), api(`/api/requirements/quotes?requirement=${id}`)]);
    if (!document.contains(box)) return;
    if (notReady(rb)) { box.innerHTML = offMsg("Buying requirements"); return; }
    if (!rb?.requirement) { box.innerHTML = `<div class="nd-fr-note"><p>${esc(rb?.error || "This requirement could not be found.")}</p><a class="nd-fr-link" href="#/requirements">See my buying requirements</a></div>`; return; }
    cur = { req: rb.requirement, side: rb.side, quotes: Array.isArray(qb?.quotes) ? qb.quotes : [] };
    const h1 = document.querySelector("#main h1");
    if (h1) h1.textContent = cur.req.product;
    const kicker = document.querySelector("#main .section-kicker");
    if (kicker) kicker.textContent = cur.side === "buyer" ? "Buy in bulk · Deal" : "Supply or manufacture · Deal";
    if (cur.side === "supplier" && !cur.quotes.length && cur.req.status === "open" && !profileTiers) {
      const { body } = await api("/api/supplier/profile");
      const l = (body?.listings || []).find((x) => x.id === cur.req.listing_id) || (body?.listings || [])[0];
      const s = l ? (Array.isArray(l.listing_supplier_capability) ? l.listing_supplier_capability[0] : l.listing_supplier_capability) || {} : {};
      profileTiers = { tiers: s.moq_price_tiers || [], moq: s.min_order_qty ?? "", lead: s.lead_time_days ?? "", unit: s.min_order_unit || "" };
    }
    box.innerHTML = cur.side === "buyer" ? buyerView() : supplierView();
    if (cur.side === "supplier" && cur.quotes[0]) loadThread(cur.quotes[0].id, "supplier");
  };
  const loadThread = async (quoteId, mine) => {
    const box = document.querySelector(`[data-nd-rq-thread="${quoteId}"]`);
    if (!box) return;
    const { body } = await api(`/api/requirements/messages?quote=${quoteId}`);
    if (document.contains(box)) box.innerHTML = Array.isArray(body?.messages) ? thread(body.messages, mine) : errBox(body, "Could not load the messages.");
  };

  // ---- Dialogs: ask a question (buyer), accept, close ----
  const dialog = () => {
    let d = document.querySelector("[data-nd-rq-dialog]");
    if (!d) {
      document.querySelector("#main").insertAdjacentHTML("beforeend", `<dialog class="nd-sheet nd-fb-sheet" data-nd-rq-dialog aria-labelledby="rqDlgTitle"><div class="nd-sheet-handle" aria-hidden="true"></div><div class="nd-sheet-head"><h2 id="rqDlgTitle">Ask a question</h2><button class="nd-icon-btn" type="button" data-nd-rq-x aria-label="Close"><span aria-hidden="true">✕</span></button></div><div data-nd-rq-dialog-body></div></dialog>`);
      d = document.querySelector("[data-nd-rq-dialog]");
    }
    return d;
  };
  const openDialog = (title, html, opener) => {
    const d = dialog();
    d.querySelector("#rqDlgTitle").textContent = title;
    d.querySelector("[data-nd-rq-dialog-body]").innerHTML = html;
    d._opener = opener;
    d.showModal();
    (d.querySelector("textarea, [data-nd-rq-yes]") || d.querySelector("[data-nd-rq-x]")).focus();
    return d;
  };

  // ---- Events ----
  document.addEventListener("input", (e) => {
    const f = e.target.closest?.("[data-nd-rq-form]");
    if (!f || !draft) return;
    readDraft(f);
    keepDraft();
    const s = f.querySelector("[data-nd-rq-saved]"); if (s) s.textContent = "Saved on this device.";
    if (["category", "deliveryCode", "visibility"].includes(e.target.name)) {
      const r = f.querySelector("[data-nd-rq-reach]"); if (r) r.innerHTML = reachText();
      const p = f.querySelector("[data-nd-rq-pick]"); if (p) p.innerHTML = supplierPicker();
      if (e.target.name === "visibility" && draft.visibility === "invited") loadSuppliers();
    }
  });
  document.addEventListener("change", (e) => {
    if (e.target.closest?.("[data-nd-rq-form]") && (e.target.tagName === "SELECT" || e.target.type === "radio" || e.target.type === "checkbox")) e.target.dispatchEvent(new Event("input", { bubbles: true }));
  });

  document.addEventListener("submit", async (e) => {
    const f = e.target.closest?.("[data-nd-rq-form]");
    if (f) { e.preventDefault(); await postRequirement(f); return; }
    const qf = e.target.closest?.("[data-nd-rq-quote]");
    if (qf && cur) {
      e.preventDefault();
      const d = new FormData(qf);
      const mins = d.getAll("minQty"), prices = d.getAll("price");
      const payload = { requirementId: cur.req.id, listingId: cur.req.listing_id, tiers: mins.map((m, i) => ({ minQty: m, price: prices[i] })), minOrderQty: d.get("minOrderQty"), unit: d.get("unit"), leadTimeDays: d.get("leadTimeDays"), deliveryTerms: d.get("deliveryTerms"), validUntil: d.get("validUntil"), note: d.get("note") };
      const id = qf.dataset.ndRqQuote;
      const msg = qf.querySelector("[data-nd-rq-quote-msg]");
      msg.innerHTML = `<p class="nd-fr-hint">Sending…</p>`;
      const { status, body } = await api("/api/requirements/quotes", { method: id ? "PATCH" : "POST", body: JSON.stringify(id ? { id, ...payload } : payload) });
      if (status === 201 || status === 200) { say(id ? "Quote changed" : "Quote sent to the buyer"); loadDetail(cur.req.id); return; }
      msg.innerHTML = errBox(body, "Could not send the quote. Please try again.");
      return;
    }
    const af = e.target.closest?.("[data-nd-rq-ask-form]");
    if (af && cur) {
      e.preventDefault();
      const quoteId = af.dataset.ndRqAskForm;
      const text = String(new FormData(af).get("body") || "").trim();
      const msg = af.querySelector("[data-nd-rq-ask-msg]");
      if (!text) { msg.textContent = "Write your message first."; af.querySelector("textarea").focus(); return; }
      msg.textContent = "Sending…";
      const { status, body } = await api("/api/requirements/messages", { method: "POST", body: JSON.stringify({ quoteId, body: text }) });
      if (status === 201) { af.reset(); msg.textContent = "Sent."; window.NDChatSound?.play("sent"); loadThread(quoteId, cur.side); return; }
      msg.textContent = body?.error || (body?.errors || []).join(" ") || "Could not send. Please try again.";
    }
  });

  document.addEventListener("click", async (e) => {
    const t = e.target;
    if (!cur) {
      const x = t.closest?.("dialog[data-nd-rq-dialog]");
      if (x && (t === x || t.closest("[data-nd-rq-x]"))) x.close();
      return;
    }
    const byId = (id) => cur.quotes.find((q) => q.id === id);
    const ask = t.closest?.("[data-nd-rq-ask]");
    if (ask) {
      const q = byId(ask.dataset.ndRqAsk);
      if (!q) return;
      openDialog(`Questions for ${q.supplier_name}`, `<p class="nd-fr-hint">Only you and this supplier see these messages.</p><div data-nd-rq-thread="${esc(q.id)}"><p class="nd-fr-hint">Loading…</p></div>${askForm(q.id, "rq-dlg-body")}`, ask);
      loadThread(q.id, "buyer");
      return;
    }
    const acc = t.closest?.("[data-nd-rq-accept]");
    if (acc) {
      const q = byId(acc.dataset.ndRqAccept);
      if (!q) return;
      const others = cur.quotes.filter((x) => x.id !== q.id && x.status === "submitted").length;
      openDialog("Accept this quote?", `<p>You are accepting <strong>${esc(q.supplier_name)}</strong>'s quote at <strong>${money(priceFor(q, cur.req))}</strong> per unit.${others ? ` The other ${others === 1 ? "quote" : `${others} quotes`} will be marked "not chosen".` : ""} This cannot be undone.</p><p class="nd-fr-hint">Accepting is not a payment. Confirm the order and pay the supplier directly once the terms are in writing.</p><p class="nd-fr-saved" data-nd-rq-dlg-msg role="status" aria-live="polite"></p><div class="nd-rq-actions"><button type="button" class="nd-fr-btn" data-nd-rq-yes="accept" data-id="${esc(q.id)}">Yes, accept</button><button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-rq-x>Cancel</button></div>`, acc);
      return;
    }
    if (t.closest?.("[data-nd-rq-close]")) {
      openDialog("Close this requirement?", `<p>Suppliers can no longer send quotes. Open quotes are marked "not chosen". This cannot be undone.</p><p class="nd-fr-saved" data-nd-rq-dlg-msg role="status" aria-live="polite"></p><div class="nd-rq-actions"><button type="button" class="nd-fr-btn" data-nd-rq-yes="close">Yes, close it</button><button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-rq-x>Cancel</button></div>`, t.closest("[data-nd-rq-close]"));
      return;
    }
    const yes = t.closest?.("[data-nd-rq-yes]");
    if (yes) {
      const msg = yes.closest("dialog").querySelector("[data-nd-rq-dlg-msg]");
      msg.textContent = "Saving…";
      const r = yes.dataset.ndRqYes === "accept"
        ? await api("/api/requirements/quotes", { method: "PATCH", body: JSON.stringify({ id: yes.dataset.id, action: "accept" }) })
        : await api("/api/requirements", { method: "PATCH", body: JSON.stringify({ id: cur.req.id, action: "close" }) });
      if (r.status === 200) { yes.closest("dialog").close(); say(yes.dataset.ndRqYes === "accept" ? "Quote accepted" : "Requirement closed"); loadDetail(cur.req.id); }
      else msg.textContent = r.body?.error || (r.body?.errors || []).join(" ") || "Could not save. Please try again.";
      return;
    }
    const smp = t.closest?.("[data-nd-rq-sample]");
    if (smp) {
      const q = byId(smp.dataset.ndRqSample);
      const msg = document.querySelectorAll(`[data-nd-rq-msg="${q?.id}"]`);
      if (!q) return;
      const r = cur.req;
      smp.disabled = true;
      const { status, body } = await api("/api/supplier/requests", { method: "POST", body: JSON.stringify({ listingId: q.listing_id, kind: "sample", product: r.product, unit: r.unit, deliveryCode: r.delivery_psgc, deliveryArea: r.delivery_area || areaName(r.delivery_psgc), message: `Sample for my buying requirement: ${qty(r.quantity)} ${r.unit || "units"}.${r.specs ? ` ${r.specs}` : ""}`.slice(0, 1000) }) });
      smp.disabled = false;
      const text = status === 201 ? `Sample requested. The supplier answers in <a href="#/supplier/requests?view=sent">your sent requests</a>.` : esc(body?.error || (body?.errors || []).join(" ") || "Could not ask for a sample. Please try again.");
      msg.forEach((m) => { m.innerHTML = text; });
      if (status === 201) say("Sample requested");
      return;
    }
    const wd = t.closest?.("[data-nd-rq-withdraw]");
    if (wd) {
      const { status, body } = await api("/api/requirements/quotes", { method: "PATCH", body: JSON.stringify({ id: wd.dataset.ndRqWithdraw, action: "withdraw" }) });
      if (status === 200) { say("Quote withdrawn"); loadDetail(cur.req.id); }
      else { const m = wd.closest("form")?.querySelector("[data-nd-rq-quote-msg]"); if (m) m.innerHTML = errBox(body, "Could not withdraw. Please try again."); }
      return;
    }
    const x = t.closest?.("dialog[data-nd-rq-dialog]");
    if (x && (t === x || t.closest("[data-nd-rq-x]"))) x.close();
  });
  document.addEventListener("close", (e) => {
    if (e.target.matches?.("dialog[data-nd-rq-dialog]") && e.target._opener && document.contains(e.target._opener)) e.target._opener.focus();
  }, true);

  // ---- Routing ----
  const previousInfoPage = infoPage;
  window.infoPage = function requirementsOrInfoPage(path) {
    if (path === "/requirements/new") return newPage();
    if (path === "/requirements") return buyerList();
    if (path === "/supplier/requirements") return supplierList();
    if (path.startsWith("/requirements/")) return detailPage(decodeURIComponent(path.split("/")[2] || ""));
    return previousInfoPage(path);
  };

  window.NDRequirements = { tierFor, priceFor, lowestId, vsTarget, groupLink };
})();
