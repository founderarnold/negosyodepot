/*
 * Step 13: start from your budget (uses window.NDFranchise, NDFranchiseBuyer, NDServices and NDJourney).
 *   #/budget            Budget plan: 5 short screens, one question each (capital, city or province, hours a week,
 *                       interests, risk comfort). Every screen can be skipped.
 *   #/budget/results    Franchises whose packages fit the budget, with the total investment and the payback range
 *                       exactly as the franchisor gave it (or "not given"). Links to FLAME PH's business calculators
 *                       and to professional packages for registration and contract review.
 *   #/ready             Readiness checklist: registration, permits, capital, location, supplier, each with links to
 *                       FLAME PH workshops, Ka-FLAME AI and Funder Finder.
 *   #/launch            Launch checklist, started after a deal is done (a franchise lead marked "Signed", a business
 *                       sale handover ticked by both sides, or the member saying so): permits, supplier set-up,
 *                       FLAME PH's free POS, a MarketplacePH store, and the first 30 days.
 * Everything is saved in the member's NegosyoDepot profile on this device (nd_member_profile_v1: budget, readiness,
 * launch). No new server, no money handling, no figures of our own: totals and payback come from the listing.
 */
(() => {
  const F = window.NDFranchise;
  if (!F || typeof infoPage !== "function") return;
  const { esc, peso, range, label, api, pageHead, CATEGORIES } = F;
  const PROFILE_KEY = "nd_member_profile_v1";
  const FLAME = "https://www.flameph.org";
  const profile = () => { try { const p = JSON.parse(localStorage.getItem(PROFILE_KEY) || "{}"); return p && typeof p === "object" ? p : {}; } catch { return {}; } };
  const saveProfile = (patch) => { try { localStorage.setItem(PROFILE_KEY, JSON.stringify({ ...profile(), ...patch })); return true; } catch { return false; } };
  const say = (text) => { if (typeof toast === "function") toast(text); };
  const ext = (href, text, cls = "nd-fr-link") => `<a class="${cls}" href="${href}" target="_blank" rel="noopener">${text}<span class="sr-only"> (opens flameph.org in a new tab)</span></a>`;
  const query = () => new URLSearchParams(location.hash.split("?")[1] || "");

  // ---- The 5 questions ----
  const CAPITAL = [["50000", "Up to ₱50,000"], ["100000", "₱50,000 to ₱100,000"], ["250000", "₱100,000 to ₱250,000"], ["500000", "₱250,000 to ₱500,000"], ["1000000", "₱500,000 to ₱1 million"], ["3000000", "₱1 million to ₱3 million"], ["more", "More than ₱3 million"]];
  const HOURS = [["10", "Less than 10 hours", "Weekends or evenings only"], ["20", "10 to 20 hours", "A few hours most days"], ["40", "20 to 40 hours", "Part time, with someone else running it some days"], ["full", "40 hours or more", "I will run it full time"]];
  const RISK = [["low", "Low", "I want a brand with many outlets. I cannot afford to lose much."], ["medium", "Medium", "I can wait a while to earn back my money."], ["high", "Higher", "I am open to a newer brand or a longer payback."]];
  const STEPS = [
    { id: "capital", title: "How much capital can you put in?", hint: "Count only money you can use without borrowing for your daily needs." },
    { id: "place", title: "Where will your business be?", hint: "A city or province. We show franchises offered there, and ones offered anywhere in the Philippines." },
    { id: "hours", title: "How many hours a week can you give it?" },
    { id: "interests", title: "Which kinds of business interest you?", hint: "Pick as many as you like, or none to see all." },
    { id: "risk", title: "How much risk are you comfortable with?" },
  ];

  /** Pure: highest capital in centavos for these answers (null = no limit given or "more"). */
  const capitalMax = (a) => (/^\d+$/.test(a?.capital || "") ? Number(a.capital) * 100 : null);
  const starting = () => {
    const p = profile();
    const a = { ...(p.budget?.answers || {}) };
    // What the welcome survey or FLAME PH already told us, as a starting answer the member can change.
    if (!a.capital && /^\d+$/.test(String(p.survey?.budgetMax || ""))) { const hit = CAPITAL.find(([v]) => v !== "more" && Number(v) >= Number(p.survey.budgetMax)); if (hit) a.capital = hit[0]; }
    const prov = window.NegosyoDepotAuth?.signedIn ? window.NegosyoDepotAuth.member?.flame?.province : null;
    if (!a.place && !a.online && prov) a.place = prov;
    if (!Array.isArray(a.interests)) a.interests = [];
    return a;
  };

  let wiz = null; // { at, answers }
  const option = (type, name, value, text, hint, checked) => `<li><label class="nd-survey-option"><input type="${type}" name="${name}" value="${esc(value)}"${checked ? " checked" : ""}><span><strong>${esc(text)}</strong>${hint ? `<small>${esc(hint)}</small>` : ""}</span></label></li>`;
  const wizardScreen = () => {
    const i = wiz.at;
    const q = STEPS[i];
    const a = wiz.answers;
    let body = "";
    if (q.id === "capital") body = `<ul class="nd-survey-options">${CAPITAL.map(([v, t]) => option("radio", "capital", v, t, "", a.capital === v)).join("")}</ul>`;
    if (q.id === "place") {
      const provinces = (window.NDPsgc?.provinces || []).map(([, n]) => n);
      body = `<div class="nd-fr-field"><label for="ndBudgetPlace">City or province</label><input id="ndBudgetPlace" name="place" list="ndBudgetPlaces" value="${esc(a.place || "")}" autocomplete="off" placeholder="For example: Iloilo"><datalist id="ndBudgetPlaces">${["Metro Manila", ...provinces].map((n) => `<option value="${esc(n)}"></option>`).join("")}</datalist></div>`
        + `<ul class="nd-survey-options">${option("checkbox", "online", "1", "Anywhere is fine", "I can open where the franchisor has room", !!a.online)}</ul>`;
    }
    if (q.id === "hours") body = `<ul class="nd-survey-options">${HOURS.map(([v, t, h]) => option("radio", "hours", v, t, h, a.hours === v)).join("")}</ul>`;
    if (q.id === "interests") body = `<ul class="nd-survey-options nd-budget-grid">${CATEGORIES.map(([v, t]) => option("checkbox", "interests", v, t, "", a.interests.includes(v))).join("")}</ul>`;
    if (q.id === "risk") body = `<ul class="nd-survey-options">${RISK.map(([v, t, h]) => option("radio", "risk", v, t, h, a.risk === v)).join("")}</ul>`;
    return `<p class="nd-survey-count">Step ${i + 1} of ${STEPS.length}</p>`
      + `<ol class="nd-next-bar nd-survey-bar" aria-hidden="true">${STEPS.map((_, k) => `<li${k <= i ? ' class="is-done"' : ""}></li>`).join("")}</ol>`
      + `<form class="nd-survey-form" data-nd-budget-form data-q="${q.id}"><fieldset><legend><h1 tabindex="-1">${esc(q.title)}</h1></legend>`
      + (q.hint ? `<p class="nd-survey-note">${esc(q.hint)}</p>` : "") + body
      + `</fieldset><div class="nd-survey-actions"><button type="submit" class="nd-survey-next">${i === STEPS.length - 1 ? "Show my matches" : "Next"}</button>`
      + `<div class="nd-survey-minor">${i > 0 ? `<button type="button" class="nd-survey-link" data-nd-budget-back>Back</button>` : ""}<button type="button" class="nd-survey-link" data-nd-budget-skip>Skip this question</button></div></div></form>`
      + `<p class="nd-survey-privacy">Your answers stay in your NegosyoDepot profile on this device. We use them only to find franchises and packages that fit.</p>`;
  };
  const renderWizard = (root) => { root.innerHTML = wizardScreen(); root.querySelector("h1")?.focus(); };
  const readStep = (form) => {
    const d = new FormData(form);
    const q = form.dataset.q;
    if (q === "capital" || q === "hours" || q === "risk") { const v = d.get(q); if (v) wiz.answers[q] = String(v); }
    if (q === "place") { wiz.answers.place = String(d.get("place") || "").trim().slice(0, 80); wiz.answers.online = d.get("online") === "1"; }
    if (q === "interests") wiz.answers.interests = d.getAll("interests").map(String).filter((v) => CATEGORIES.some(([c]) => c === v));
  };
  const finishWizard = () => {
    saveProfile({ budget: { version: 1, answers: wiz.answers, doneAt: new Date().toISOString() } });
    say("Saved your budget plan");
    location.hash = "/budget/results";
  };

  // ---- Matching (pure) ----
  const fromRow = (r) => ({ id: r.id, title: r.title, org: r.organization_name, category: r.category, area: r.area_name, nationwide: r.area_level === "national", summary: r.summary, f: (Array.isArray(r.listing_franchise) ? r.listing_franchise[0] : r.listing_franchise) || {}, example: false });
  const startFrom = (x) => window.NDFranchiseBuyer?.startFrom(x) ?? x.f.total_investment_min_centavos ?? null;
  /** Franchises that fit the answers, best first. Each result: { x, tiers (packages within budget), notes }. */
  const matchFranchises = (rows, a = {}) => {
    const cap = capitalMax(a);
    const thisYear = new Date().getFullYear();
    const out = [];
    for (const x of rows) {
      const f = x.f || {};
      const start = startFrom(x);
      if (cap != null && (start == null || Number(start) > cap)) continue;
      if (a.interests?.length && !a.interests.includes(x.category)) continue;
      const place = String(a.place || "").trim().toLowerCase();
      if (place && !a.online && !x.nationwide) {
        const hay = [x.area, f.territory_note, ...(f.package_tiers || []).map((t) => t.territory_name)].filter(Boolean).join(" ").toLowerCase();
        if (!hay.includes(place)) continue;
      }
      const tiers = (f.package_tiers || []).filter((t) => cap == null || Number(t.investment_min_centavos) <= cap);
      const notes = [];
      const open = f.outlets_operating, closed = f.outlets_closed;
      if (open != null && closed != null && Number(closed) > 0) notes.push(`${closed} of ${Number(open) + Number(closed)} outlets have closed so far, by the franchisor's count. Ask why.`);
      if (a.risk === "low" && ((open != null && Number(open) < 5) || (f.year_started && thisYear - Number(f.year_started) < 3))) notes.push("A newer franchise with few outlets: there is less track record to learn from.");
      if (a.hours && a.hours !== "full" && f.requirements) notes.push(`The franchisor says who can apply: "${f.requirements}". Check it fits the hours you can give.`);
      if (cap != null && f.total_investment_max_centavos != null && Number(f.total_investment_max_centavos) > cap) notes.push("Some packages cost more than your budget. Only the ones that fit are listed.");
      out.push({ x, tiers, notes, start });
    }
    const outlets = (r) => Number(r.x.f.outlets_operating || 0);
    const closedShare = (r) => { const o = Number(r.x.f.outlets_operating || 0), c = Number(r.x.f.outlets_closed || 0); return o + c ? c / (o + c) : 1; };
    out.sort(a.risk === "low" ? (p, q) => closedShare(p) - closedShare(q) || outlets(q) - outlets(p) : (p, q) => Number(p.start ?? 0) - Number(q.start ?? 0));
    return out;
  };

  const resultCard = ({ x, tiers }, a) => {
    const f = x.f;
    const pb = F.payback ? F.payback(f) : "";
    const href = `#/franchise/listing/${encodeURIComponent(x.id)}${x.example ? "?examples=1" : ""}`;
    const r = matchFranchises([x], a)[0];
    return `<li><article class="nd-fb-card nd-budget-card" aria-labelledby="bm-${esc(x.id)}">${x.example ? `<p class="nd-example-flag">Example, not a real offer</p>` : ""}`
      + `<h3 class="nd-fb-card-title" id="bm-${esc(x.id)}"><a href="${href}">${esc(x.title)}</a></h3>`
      + `<p class="nd-fb-meta">${esc(label(CATEGORIES, x.category))} · ${esc(x.nationwide ? "Nationwide" : x.area || "Area not given")}</p>`
      + `<dl class="nd-fb-quick nd-budget-facts">`
      + `<div><dt>Total investment</dt><dd>${range(f.total_investment_min_centavos, f.total_investment_max_centavos) || "Not given"}</dd></div>`
      + `<div><dt>Payback, the franchisor's estimate</dt><dd>${pb ? esc(pb) : "Not given. Ask how long outlets take to earn back the investment."}${f.payback_note ? `<small>${esc(f.payback_note)}</small>` : ""}</dd></div>`
      + `<div><dt>Outlets</dt><dd>${f.outlets_operating ?? "?"} open, ${f.outlets_closed ?? "?"} closed</dd></div></dl>`
      + (tiers.length ? `<p class="nd-budget-sub">Packages within your budget</p><ul class="nd-budget-tiers">${tiers.map((t) => `<li><strong>${esc(t.name)}</strong> ${range(t.investment_min_centavos, t.investment_max_centavos)}</li>`).join("")}</ul>` : "")
      + (r?.notes.length ? `<ul class="nd-budget-notes">${r.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : "")
      + `<div class="nd-fb-card-actions"><a class="nd-fr-btn nd-fr-btn-soft" href="${href}">See the disclosure card</a></div></article></li>`;
  };

  const summary = (a) => {
    const bits = [
      CAPITAL.find(([v]) => v === a.capital)?.[1] || "Any budget",
      a.online ? "Anywhere" : a.place || "Any place",
      HOURS.find(([v]) => v === a.hours)?.[1]?.replace(/^./, (c) => c.toLowerCase()) ? `${HOURS.find(([v]) => v === a.hours)[1]} a week` : "",
      a.interests?.length ? a.interests.map((c) => label(CATEGORIES, c)).join(", ") : "All kinds",
      RISK.find(([v]) => v === a.risk) ? `${RISK.find(([v]) => v === a.risk)[1]} risk` : "",
    ].filter(Boolean);
    return `<p class="nd-survey-note nd-budget-summary"><strong>Your plan:</strong> ${bits.map(esc).join(" · ")}. <a class="nd-fr-link" href="#/budget">Change</a></p>`;
  };

  const resultsPage = () => {
    const a = profile().budget?.answers;
    const withExamples = query().get("examples") === "1";
    if (!a) {
      return pageHead(`<a href="#/budget">Budget plan</a> / Matches`, "Start my first business · Discover", "Your matches", "")
        + `<section class="section nd-fr-wrap"><div class="container nd-fr-narrow"><div class="nd-fr-note"><p>Answer 5 short questions first, so we know your budget.</p><a class="nd-fr-btn" href="#/budget">Plan my budget</a></div></div></section>`;
    }
    setTimeout(async () => {
      const box = document.querySelector("[data-nd-budget-results]");
      if (!box) return;
      const { body } = await api("/api/franchise/browse");
      if (!document.contains(box)) return;
      const rows = Array.isArray(body?.listings) ? body.listings.map(fromRow) : [];
      const pool = [...rows, ...(withExamples ? window.NDFranchiseBuyer?.EXAMPLES || [] : [])];
      const hits = matchFranchises(pool, a);
      box.innerHTML = hits.length
        ? `<p class="nd-fb-count">${hits.length} ${hits.length === 1 ? "franchise fits" : "franchises fit"} your plan${withExamples ? ` · <a class="nd-fr-link" href="#/budget/results">Hide examples</a>` : ""}</p><ul class="nd-fb-list nd-budget-list">${hits.map((h) => resultCard(h, a)).join("")}</ul>`
        : `<div class="nd-fr-note"><p><strong>No franchise fits all your answers yet.</strong> ${rows.length ? "Try a bigger budget, \"Anywhere is fine\", or fewer kinds of business." : "Franchisors are still preparing their listings. Each one is reviewed before it shows here."}</p>`
          + `<a class="nd-fr-btn nd-fr-btn-soft" href="#/budget">Change my answers</a>${withExamples ? "" : `<a class="nd-fr-link" href="#/budget/results?examples=1">Show made-up examples</a>`}<a class="nd-fr-link" href="#/franchise">Browse all franchises</a></div>`;
    }, 0);
    setTimeout(() => window.NDServices?.fillSlots?.(), 0);
    return pageHead(`<a href="#/budget">Budget plan</a> / Matches`, "Start my first business · Discover", "Your matches", "Franchises whose packages fit your budget. Totals and payback are the franchisor's own figures.")
      + `<section class="section nd-fr-wrap"><div class="container">${summary(a)}`
      + `<div data-nd-budget-results aria-live="polite"><p class="nd-fr-hint">Loading…</p></div>`
      + `<aside class="nd-budget-aside" aria-labelledby="ndBudgetCheck"><h2 id="ndBudgetCheck">Check the numbers yourself</h2><p>Payback is an estimate, never a promise. Put your own rent, sales and costs into FLAME PH's free business calculators before you decide.</p>${ext(`${FLAME}/business-calculators`, "Open the business calculators", "nd-fr-btn")}`
      + `<p class="nd-fr-advice">NegosyoDepot has not checked these figures. Get independent legal and financial advice before you pay anything. Payments happen directly between you and the franchisor.</p>`
      + `<a class="nd-fr-link" href="#/ready">Next: check if you are ready to start</a></aside></div></section>`
      + (window.NDServices?.slot ? window.NDServices.slot(["review_contract", "register_business"], { title: "Professional packages that help you start" }) : "");
  };

  // ---- Readiness checklist ----
  const ws = (text) => ext(`${FLAME}/workshops`, text);
  const ai = (text) => ext(`${FLAME}/bizconsult-ai`, text);
  const READY = [
    ["registration", "Business registration", "DTI for a sole owner, or SEC for a partnership or corporation, then your BIR registration.", () => [ws("Join a FLAME PH workshop on registering"), ai("Ask Ka-FLAME AI what to register"), `<a class="nd-fr-link" href="#/services?need=register_business">Find a professional to help</a>`]],
    ["permits", "Permits", "Barangay clearance, mayor's or business permit, and any permit your kind of business needs (for example FDA for food you make).", () => [ai("Ask Ka-FLAME AI which permits you need"), ws("Find a workshop"), `<a class="nd-fr-link" href="#/services?need=fda_lto">Help with an FDA LTO</a>`]],
    ["capital", "Capital", "The total investment and enough working capital for the first months, counted before you sign.", () => [`<a class="nd-fr-link" href="#/funder-finder">Open Funder Finder</a>`, ext(`${FLAME}/business-calculators`, "Use the business calculators"), ai("Ask Ka-FLAME AI to check your numbers")]],
    ["location", "Location", "A place you can rent or use, with foot traffic or customers that fit, and a lease you have read.", () => [ai("Ask Ka-FLAME AI how to check a location"), ws("Find a workshop")]],
    ["supplier", "Supplier", "Who supplies your stocks, at what price and minimum order. For a franchise, what you must buy from the franchisor.", () => [`<a class="nd-fr-link" href="#/suppliers">Find suppliers</a>`, `<a class="nd-fr-link" href="#/requirements/new">Post what you need to buy</a>`]],
  ];
  const ticks = (key) => { const v = profile()[key]; return v && typeof v === "object" ? v : {}; };
  const checklist = (key, items) => {
    const t = ticks(key);
    const done = items.filter(([id]) => t[id] === true).length;
    return `<p class="nd-budget-progress" data-nd-budget-count="${key}">${done} of ${items.length} done</p>`
      + `<ol class="nd-budget-check" data-nd-budget-check="${key}">${items.map(([id, title, text, links]) => `<li class="${t[id] === true ? "is-done" : ""}"><label class="nd-survey-option"><input type="checkbox" name="${esc(id)}"${t[id] === true ? " checked" : ""}><span><strong>${esc(title)}</strong><small>${esc(text)}</small></span></label><p class="nd-budget-links">${links().join("")}</p></li>`).join("")}</ol>`;
  };
  const readyPage = () => {
    setTimeout(() => window.NDServices?.fillSlots?.(), 0);
    return pageHead(`<a href="#/budget/results">Your matches</a> / Readiness`, "Start my first business · Qualify", "Are you ready to start?", "Five things to have in place before you sign or pay. Tick each one when it is done.")
      + `<section class="section nd-fr-wrap"><div class="container nd-fr-narrow">${checklist("readiness", READY)}`
      + `<p class="nd-fr-advice">These are general steps, not legal or tax advice. Rules differ by city: confirm with your city hall, and get independent advice where money is involved.</p></div></section>`
      + (window.NDServices?.slot ? window.NDServices.slot(["register_business"], { title: "Professional help with registration" }) : "");
  };

  // ---- Launch checklist ----
  const LAUNCH = [
    ["permits", "Permits in place", "Business permit and barangay clearance for the new address, and BIR registration with your receipts or invoices.", () => [ai("Ask Ka-FLAME AI for your permit list")]],
    ["supplier", "Supplier set-up", "Opening order placed, delivery days agreed, and who to call when stock runs low.", () => [`<a class="nd-fr-link" href="#/suppliers">Find suppliers</a>`, `<a class="nd-fr-link" href="#/requirements/new">Post a buying requirement</a>`]],
    ["pos", "FLAME PH free POS", "Record every sale, payment and stock from day one with FLAME PH's free point-of-sale.", () => [ext(`${FLAME}/pos`, "Set up FLAME PH POS")]],
    ["store", "MarketplacePH store", "Open a free MarketplacePH store so nearby customers can find and order from you.", () => [`<a class="nd-fr-link" href="https://www.marketplaceph.com/sell" target="_blank" rel="noopener">Open my MarketplacePH store<span class="sr-only"> (opens marketplaceph.com in a new tab)</span></a>`]],
    ["first30", "First 30 days", "Check sales and costs every week, ask early customers for feedback, and fix what slows you down.", () => [ext(`${FLAME}/business-calculators`, "Track your numbers"), ws("Join a FLAME PH workshop"), `<a class="nd-fr-link" href="#/services?need=marketing_launch">Help with launch marketing</a>`]],
  ];
  const FROM = { franchise: "your franchise agreement", sale: "your business purchase", self: "your deal" };
  /** Starts the launch checklist once; keeps ticks if it was already started. */
  const startLaunch = (from = "self", title = "") => {
    const cur = profile().launch;
    if (cur?.startedAt) return false;
    saveProfile({ launch: { startedAt: new Date().toISOString(), from: FROM[from] ? from : "self", title: String(title).slice(0, 120) }, launchTicks: {} });
    return true;
  };
  const launchPage = () => {
    const q = query();
    if (q.get("start") === "1") { if (startLaunch(q.get("from") || "self", q.get("title") || "")) say("Launch checklist started"); history.replaceState(null, "", "#/launch"); }
    const l = profile().launch;
    if (!l?.startedAt) {
      return pageHead(`<a href="#/me">Me</a> / Launch`, "Start my first business · Grow", "Launch checklist", "")
        + `<section class="section nd-fr-wrap"><div class="container nd-fr-narrow"><div class="nd-fr-note"><p><strong>Your launch checklist starts when your deal is done:</strong> when a franchisor marks your lead "Signed", or when you and the seller finish the handover in your deal room.</p><p>Already signed somewhere else?</p><button type="button" class="nd-fr-btn" data-nd-launch-start>My deal is done, start the checklist</button></div></div></section>`;
    }
    setTimeout(() => window.NDServices?.fillSlots?.(), 0);
    return pageHead(`<a href="#/me">Me</a> / Launch`, "Start my first business · Grow", "Launch checklist", `For ${esc(l.title || FROM[l.from] || FROM.self)}. Five things for a good first month.`)
      + `<section class="section nd-fr-wrap"><div class="container nd-fr-narrow">${checklist("launchTicks", LAUNCH)}`
      + `<p class="nd-fr-advice">General steps, not legal or tax advice. Payments to suppliers and partners happen directly between you and them.</p></div></section>`
      + (window.NDServices?.slot ? window.NDServices.slot(["it_setup", "marketing_launch"], { title: "Professional help for your launch" }) : "");
  };

  const previousInfoPage = infoPage;
  window.infoPage = function budgetOrInfoPage(path) {
    if (path === "/budget") {
      wiz = { at: 0, answers: starting() };
      return `<section class="nd-survey" data-nd-budget><div class="nd-survey-inner" data-nd-budget-root>${wizardScreen()}</div></section>`;
    }
    if (path === "/budget/results") return resultsPage();
    if (path === "/ready") return readyPage();
    if (path === "/launch") return launchPage();
    return previousInfoPage(path);
  };

  document.addEventListener("submit", (e) => {
    const form = e.target.closest?.("[data-nd-budget-form]");
    if (!form || !wiz) return;
    e.preventDefault();
    readStep(form);
    if (wiz.at >= STEPS.length - 1) finishWizard();
    else { wiz.at += 1; renderWizard(form.closest("[data-nd-budget-root]")); }
  });
  document.addEventListener("click", (e) => {
    const root = e.target.closest?.("[data-nd-budget-root]");
    if (root && wiz) {
      if (e.target.closest("[data-nd-budget-back]")) { wiz.at = Math.max(0, wiz.at - 1); renderWizard(root); return; }
      if (e.target.closest("[data-nd-budget-skip]")) { const q = STEPS[wiz.at].id; if (q === "interests") wiz.answers.interests = []; else if (q === "place") { wiz.answers.place = ""; wiz.answers.online = false; } else delete wiz.answers[q]; if (wiz.at >= STEPS.length - 1) finishWizard(); else { wiz.at += 1; renderWizard(root); } return; }
    }
    if (e.target.closest?.("[data-nd-launch-start]")) { startLaunch("self"); say("Launch checklist started"); if (typeof page === "function") page(); }
  });
  document.addEventListener("change", (e) => {
    const list = e.target.closest?.("[data-nd-budget-check]");
    if (!list || e.target.type !== "checkbox") return;
    const key = list.dataset.ndBudgetCheck;
    const next = { ...ticks(key), [e.target.name]: e.target.checked };
    saveProfile({ [key]: next });
    e.target.closest("li")?.classList.toggle("is-done", e.target.checked);
    const count = document.querySelector(`[data-nd-budget-count="${key}"]`);
    const total = list.querySelectorAll('input[type="checkbox"]').length;
    const done = Object.values(next).filter((v) => v === true).length;
    if (count) count.textContent = `${done} of ${total} done`;
    if (done === total) say(key === "readiness" ? "All five done. You are ready to start." : "Launch checklist complete. Well done!");
  });

  window.NDBudget = { CAPITAL, HOURS, RISK, STEPS, READY, LAUNCH, capitalMax, matchFranchises, startLaunch };
})();
