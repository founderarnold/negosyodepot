/*
 * Welcome survey (#/welcome): a few questions, one per screen, so Home can suggest a goal and "Your next step" can
 * start in the right place. Every question can be skipped, and so can the whole survey. Answers are saved in the
 * member's NegosyoDepot profile (nd_member_profile_v1.survey, on this device until NegosyoDepot has a hosted database).
 * Questions FLAME PH already answers are not asked again: member type, industries and province come from the
 * FLAME PH sign-in (what the member gave in FLAME PH's welcome steps).
 * Signed-in members who have not answered or skipped it are sent here once per visit when they open Home.
 */
(() => {
  const J = window.NDJourney;
  if (!J || typeof infoPage !== "function") return;
  const PROFILE_KEY = "nd_member_profile_v1";
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const profile = () => { try { const p = JSON.parse(localStorage.getItem(PROFILE_KEY) || "{}"); return p && typeof p === "object" ? p : {}; } catch { return {}; } };
  const saveProfile = (next) => { try { localStorage.setItem(PROFILE_KEY, JSON.stringify(next)); return true; } catch { return false; } };
  const label = (id) => J.JOURNEYS.find((j) => j.id === id)?.label || id;

  // Who the member is. FLAME PH member types answer this question for signed-in members.
  const ROLES = [
    ["start", "I'm starting my first business", "Employed, or planning a negosyo"],
    ["owner", "I own a business", "An MSME that sells, buys or wants to grow"],
    ["supplier", "I make or supply products", "Manufacturer, toll or OEM maker, distributor"],
    ["services", "I offer professional services", "Accounting, legal, marketing, IT and more"],
    ["investor", "I invest in or fund businesses", "Investor, lender or funder"],
    ["exploring", "I'm just looking around", "See everything first"],
  ];
  const FROM_FLAME = { aspiring_entrepreneur: "start", business: "owner", manufacturer_supplier: "supplier", professional_expert: "services", investor_funder: "investor" };
  // Goals offered first for each role. "See all choices" shows the rest.
  const GOALS = {
    start: ["start", "franchise", "existing", "funding"],
    owner: ["supplier", "bulk", "seller", "franchisor", "funding", "fulfillment"],
    supplier: ["supplier", "bulk", "fulfillment", "franchisor"],
    services: ["services", "fulfillment"],
    investor: ["invest", "existing", "franchise"],
  };
  // Saved into the profile's own "I am here as" field when it is still empty.
  const PROFILE_TYPE = { start: "Aspiring entrepreneur", owner: "MSME owner", supplier: "Supplier or service provider", services: "Supplier or service provider", investor: "Investor or funder" };
  // Same industry names as FLAME PH's profile, so the two can be matched later.
  const INDUSTRIES = ["Food & beverage", "Retail / sari-sari", "Agriculture", "Manufacturing", "Services", "Beauty & wellness", "Crafts & fashion", "Technology", "Tourism", "Other"];
  const BUY_BUDGET = [["25000", "Up to ₱25,000"], ["50000", "₱25,000 to ₱50,000"], ["100000", "₱50,000 to ₱100,000"], ["500000", "₱100,000 to ₱500,000"], ["over", "More than ₱500,000"], ["unsure", "Not sure yet"]];
  const TICKET = [["250k", "Up to ₱250,000"], ["1m", "₱250,000 to ₱1 million"], ["5m", "₱1 million to ₱5 million"], ["over5m", "More than ₱5 million"], ["unsure", "It depends"]];
  const ownsBusiness = (a) => ["owner", "supplier", "services"].includes(a.role);
  const VISAYAS = ["Aklan", "Antique", "Biliran", "Bohol", "Capiz", "Cebu", "Eastern Samar", "Guimaras", "Iloilo", "Leyte", "Negros Occidental", "Negros Oriental", "Northern Samar", "Samar", "Siquijor", "Southern Leyte"];
  const MINDANAO = ["Agusan del Norte", "Agusan del Sur", "Basilan", "Bukidnon", "Camiguin", "Cotabato", "Davao de Oro", "Davao del Norte", "Davao del Sur", "Davao Occidental", "Davao Oriental", "Dinagat Islands", "Lanao del Norte", "Lanao del Sur", "Maguindanao del Norte", "Maguindanao del Sur", "Misamis Occidental", "Misamis Oriental", "Sarangani", "South Cotabato", "Sultan Kudarat", "Sulu", "Surigao del Norte", "Surigao del Sur", "Tawi-Tawi", "Zamboanga del Norte", "Zamboanga del Sur", "Zamboanga Sibugay"];
  /** Island group for a FLAME PH province (its own list: 82 provinces plus Metro Manila). */
  const regionOf = (province) => (!province ? null : province === "Metro Manila" ? "NCR" : VISAYAS.includes(province) ? "Visayas" : MINDANAO.includes(province) ? "Mindanao" : "Luzon");

  // Each question: id, when(answers) it is asked, the question, and its options [value, label, hint?].
  const QUESTIONS = [
    { id: "role", when: (a, known) => !known.role, title: () => "Which best describes you?", options: () => ROLES },
    { id: "journey", when: () => true,
      title: (a) => (a.role === "owner" ? "What do you want to do first: sell, supply or buy?" : "What do you want to do first?"),
      options: (a, all) => {
        const ids = all || !GOALS[a.role] ? J.JOURNEYS.map((j) => j.id) : GOALS[a.role];
        return ids.map((id) => { const j = J.JOURNEYS.find((x) => x.id === id); return [id, j.label, j.hint]; });
      } },
    { id: "funding", when: (a) => a.role !== "investor" && !["invest", "funding"].includes(a.journey),
      title: () => "Will you need funding for this?", options: () => [["now", "Yes, soon"], ["later", "Maybe later"], ["no", "No, I have what I need"]] },
    { id: "size", when: (a) => ownsBusiness(a),
      title: () => "How many people work in your business, including you?",
      options: () => [["1", "Just me"], ["2-9", "2 to 9 people"], ["10-99", "10 to 99 people"], ["100-199", "100 to 199 people"], ["200+", "200 or more"]] },
    { id: "industry", when: (a, known) => !known.industry,
      title: (a) => (ownsBusiness(a) ? "What industry is your business in?" : a.role === "investor" ? "Which industry do you fund most?" : "Which industry interests you most?"),
      options: () => INDUSTRIES.map((x) => [x, x]) },
    { id: "budget", when: (a) => ["start", "franchise", "existing", "invest"].includes(a.journey),
      title: (a) => (a.journey === "invest" ? "What ticket size do you usually fund?" : "How much can you put into a business?"),
      options: (a) => (a.journey === "invest" ? TICKET : BUY_BUDGET) },
    { id: "region", when: (a, known) => !known.region, title: () => "Where is your business, or where will it be?",
      options: () => [["NCR", "Metro Manila"], ["Luzon", "Luzon, outside Metro Manila"], ["Visayas", "Visayas"], ["Mindanao", "Mindanao"], ["Online", "Online or anywhere"]] },
    { id: "timeline", when: () => true, title: () => "When do you plan to act?",
      options: () => [["month", "Within a month"], ["quarter", "In 1 to 3 months"], ["half", "In 3 to 6 months"], ["exploring", "Just exploring for now"]] },
  ];

  /** Pure: what FLAME PH already told us, as survey answers. */
  const knownFrom = (member) => {
    if (!member) return {};
    const f = member.flame || {};
    return {
      role: FROM_FLAME[member.memberType] || null,
      industry: (f.industries || []).find((x) => INDUSTRIES.includes(x)) || null,
      region: regionOf(f.province),
      province: f.province || null,
    };
  };
  const known = () => (window.NegosyoDepotAuth?.signedIn ? knownFrom(window.NegosyoDepotAuth.member) : {});
  /** Pure: the questions asked for these answers, in order. */
  const asked = (answers, k = {}) => QUESTIONS.filter((q) => q.when(answers, k || {}));

  let state = null; // { answers, at (question id), all (show all goals) }
  const start = () => {
    const saved = profile().survey || {};
    const k = known();
    const answers = { ...saved.answers };
    ["role", "industry", "region"].forEach((key) => { if (k[key]) answers[key] = k[key]; });
    state = { answers, at: asked(answers, k)[0].id, all: false };
  };

  /** Turns answers into profile fields, without overwriting what the member already typed. */
  const toProfile = (p, answers, doneAt, k = {}) => {
    const next = { ...p, survey: { version: 1, answers, doneAt, budgetMax: /^\d+$/.test(answers.budget || "") ? Number(answers.budget) : 0 } };
    if (answers.journey && J.JOURNEYS.some((j) => j.id === answers.journey)) { next.journey = answers.journey; next.journeyChosenAt = doneAt; }
    if (!String(p.industry || "").trim() && answers.industry) next.industry = answers.industry;
    if (!String(p.memberType || "").trim() && PROFILE_TYPE[answers.role]) next.memberType = PROFILE_TYPE[answers.role];
    if (!String(p.location || "").trim() && k.province) next.location = k.province;
    return next;
  };

  const screen = () => {
    const k = known();
    const list = asked(state.answers, k);
    if (state.at === "done") return doneScreen();
    const i = Math.max(0, list.findIndex((q) => q.id === state.at));
    const q = list[i];
    const chosen = state.answers[q.id];
    const opts = q.options(state.answers, state.all);
    const showAllBtn = q.id === "journey" && !state.all && opts.length < J.JOURNEYS.length;
    const fromFlame = [k.role && ROLES.find((r) => r[0] === k.role)[1], k.industry, k.province].filter(Boolean);
    const flameNote = fromFlame.length && i === 0 ? `<p class="nd-survey-note">From your FLAME PH profile: ${esc(fromFlame.join(" · "))}. We won't ask these again. You can change them on flameph.org.</p>` : "";
    return `<p class="nd-survey-count">Question ${i + 1} of ${list.length}</p>`
      + `<ol class="nd-next-bar nd-survey-bar" aria-hidden="true">${list.map((_, k) => `<li${k <= i ? ' class="is-done"' : ""}></li>`).join("")}</ol>`
      + flameNote
      + `<form class="nd-survey-form" data-nd-survey-form data-q="${q.id}"><fieldset><legend><h1 tabindex="-1">${esc(q.title(state.answers))}</h1></legend>`
      + `<ul class="nd-survey-options">${opts.map(([value, text, hint]) => `<li><label class="nd-survey-option"><input type="radio" name="answer" value="${esc(value)}"${chosen === value ? " checked" : ""}><span><strong>${esc(text)}</strong>${hint ? `<small>${esc(hint)}</small>` : ""}</span></label></li>`).join("")}</ul>`
      + (showAllBtn ? `<button type="button" class="nd-survey-link" data-nd-survey-all>See all ${J.JOURNEYS.length} choices</button>` : "")
      + `</fieldset><p class="nd-survey-error" role="alert" data-nd-survey-error></p>`
      + `<div class="nd-survey-actions"><button type="submit" class="nd-survey-next">${i === list.length - 1 ? "Finish" : "Next"}</button>`
      + `<div class="nd-survey-minor">${i > 0 ? `<button type="button" class="nd-survey-link" data-nd-survey-back>Back</button>` : ""}<button type="button" class="nd-survey-link" data-nd-survey-skip>Skip this question</button><button type="button" class="nd-survey-link" data-nd-survey-later>Skip for now</button></div></div>`
      + `</form><p class="nd-survey-privacy">Your answers stay in your NegosyoDepot profile on this device. We use them only to suggest where to start.</p>`;
  };

  const doneScreen = () => {
    const s = J.nextStep();
    const goal = state.answers.journey ? `<p class="nd-survey-note">Your goal: <strong>${esc(label(state.answers.journey))}</strong>. You can change it on Home any time.</p>` : "";
    return `<h1 tabindex="-1">Thanks! Here is where to start.</h1>${goal}`
      + `<section class="nd-next nd-survey-result" aria-label="Your next step"><p class="nd-next-kicker">Your next step</p>`
      + (s.journey ? `<p class="nd-next-stage">Stage ${s.stageNumber} of ${J.STAGES.length}: ${esc(s.stage)}</p>` : "")
      + `<h2>${esc(s.title)}</h2><p>${esc(s.text)}</p><a class="nd-next-action" href="${s.href}">${esc(s.action)}</a></section>`
      + `<p><a class="nd-survey-link" href="#/">Go to Home</a></p>`;
  };

  const render = (root, focus = true) => {
    root.innerHTML = screen();
    if (focus) root.querySelector("h1")?.focus({ preventScroll: false });
  };

  const previousInfoPage = infoPage;
  window.infoPage = function surveyOrInfoPage(path) {
    if (path !== "/welcome") return previousInfoPage(path);
    start();
    return `<section class="nd-survey" data-nd-survey><div class="nd-survey-inner" data-nd-survey-root>${screen()}</div></section>`;
  };

  const go = (root, dir) => {
    const k = known();
    const list = asked(state.answers, k);
    const i = Math.max(0, list.findIndex((q) => q.id === state.at));
    if (dir < 0) { state.at = list[Math.max(0, i - 1)].id; state.all = false; render(root); return; }
    // Saves after every answer, so leaving half-way keeps what was answered.
    const p = profile();
    saveProfile({ ...p, survey: { ...(p.survey || {}), version: 1, answers: state.answers } });
    if (i >= list.length - 1) {
      saveProfile(toProfile(profile(), state.answers, new Date().toISOString(), k));
      state.at = "done";
      if (typeof toast === "function") toast("Saved to your NegosyoDepot profile");
    } else state.at = list[i + 1].id;
    state.all = false;
    render(root);
  };

  document.addEventListener("submit", (e) => {
    const form = e.target.closest?.("[data-nd-survey-form]");
    if (!form) return;
    e.preventDefault();
    const value = new FormData(form).get("answer");
    if (!value) { form.querySelector("[data-nd-survey-error]").textContent = "Choose an answer, or tap \"Skip this question\"."; return; }
    const changedRole = form.dataset.q === "role" && state.answers.role !== value;
    state.answers[form.dataset.q] = String(value);
    if (changedRole) delete state.answers.journey; // a different role offers different goals
    go(form.closest("[data-nd-survey-root]"), 1);
  });
  document.addEventListener("click", (e) => {
    const root = e.target.closest?.("[data-nd-survey-root]");
    if (!root || !state) return;
    if (e.target.closest("[data-nd-survey-back]")) go(root, -1);
    else if (e.target.closest("[data-nd-survey-skip]")) { delete state.answers[root.querySelector("[data-nd-survey-form]").dataset.q]; go(root, 1); }
    else if (e.target.closest("[data-nd-survey-all]")) { state.all = true; render(root, false); root.querySelector('input[name="answer"]')?.focus(); }
    else if (e.target.closest("[data-nd-survey-later]")) {
      const p = profile();
      saveProfile({ ...p, survey: { ...(p.survey || {}), version: 1, answers: state.answers, skippedAt: new Date().toISOString() } });
      location.hash = "/";
    }
  });

  // Signed-in members who have neither finished nor skipped the survey go to it once per visit when they open Home.
  const maybeSendToSurvey = () => {
    if (!window.NegosyoDepotAuth?.signedIn) return;
    if ((location.hash.slice(1).split("?")[0] || "/") !== "/") return;
    const s = profile().survey || {};
    if (s.doneAt || s.skippedAt || profile().journey) return;
    try { if (sessionStorage.getItem("nd_survey_offered")) return; sessionStorage.setItem("nd_survey_offered", "1"); } catch { return; }
    location.replace("#/welcome");
  };
  window.addEventListener("hashchange", maybeSendToSurvey);

  window.NDSurvey = { QUESTIONS, ROLES, FROM_FLAME, GOALS, asked, toProfile, knownFrom, regionOf };
})();
