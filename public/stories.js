/*
 * Home top like flameph.org's (owner, 20 Dec 2026): "What's your next move?" with the member's picture and a photo
 * button, then a Stories row. Stories are FLAME PH member posts whose authors ticked "Also show on NegosyoDepot.com"
 * when posting on flameph.org; FLAME PH keeps them and sends only the picture, name, one-line caption and link
 * (GET https://www.flameph.org/api/ecosystem/stories?site=negosyodepot, public, cached). Create story opens
 * flameph.org's New Post with NegosyoDepot already ticked. No NegosyoDepot database.
 * Loaded after journey.js (wraps home) and nav-shell.js (wraps layout). Rollback: remove it from the bundle list.
 */
(() => {
  const SITE = "negosyodepot";
  const API = `https://www.flameph.org/api/ecosystem/stories?site=${SITE}`;
  const CREATE = `https://www.flameph.org/new-post?share=${SITE}#post-photos`;
  const CACHE_KEY = "nd_stories_v1", CACHE_MS = 120000;
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const safeUrl = (u) => (typeof u === "string" && /^https:\/\//.test(u) ? u : null);
  const auth = () => window.NegosyoDepotAuth || {};
  // The member's initial when signed in, otherwise a plain person shape.
  const initial = () => {
    const name = (auth().member?.name || "").trim();
    return name ? esc(name.slice(0, 1).toUpperCase()) : `<svg viewBox="0 0 24 24" width="60%" height="60%" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>`;
  };
  const photoIcon = `<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/></svg>`;

  const top = () => `<div class="nd-home-top" data-nd-home-top>`
    + `<section class="nd-composer" aria-label="Create a post">`
    + `<a class="nd-composer-me" href="#/me" aria-label="Your profile"><span class="nd-avatar" aria-hidden="true">${initial()}</span></a>`
    + `<button class="nd-composer-box" type="button" data-nd-open-create>What's your next move?</button>`
    + `<a class="nd-composer-photo" href="${CREATE}" aria-label="Post a photo story on FLAME PH">${photoIcon}</a>`
    + `</section>`
    + `<section class="nd-stories" aria-label="Stories from FLAME PH members">`
    + `<ul class="nd-stories-row" data-nd-stories aria-busy="true">`
    + `<li><a class="nd-story nd-story-create" href="${CREATE}"><span class="nd-story-me"><span class="nd-avatar nd-avatar-lg" aria-hidden="true">${initial()}</span></span><span class="nd-story-plus" aria-hidden="true">+</span><span class="nd-story-create-label">Create story</span></a></li>`
    + `<li class="nd-story-wait" aria-hidden="true"></li><li class="nd-story-wait" aria-hidden="true"></li>`
    + `</ul></section></div>`;

  if (typeof home === "function") {
    const previousHome = home;
    window.home = function storiesHome() { return top() + previousHome(); };
  }

  const card = (s, i) => {
    const pic = safeUrl(s.picture), vid = safeUrl(s.video), av = safeUrl(s.avatar);
    const media = pic ? `<img src="${esc(pic)}" alt="" loading="lazy" decoding="async">`
      : vid ? `<video src="${esc(vid)}#t=0.5" muted playsinline preload="metadata" aria-hidden="true"></video>` : "";
    const face = av ? `<img src="${esc(av)}" alt="" decoding="async">` : `<span>${esc((s.name || "F").slice(0, 1).toUpperCase())}</span>`;
    return `<li><button class="nd-story" type="button" data-nd-story="${i}" aria-label="Story from ${esc(s.name)}">${media}<span class="nd-story-shade" aria-hidden="true"></span><span class="nd-story-face" aria-hidden="true">${face}</span><span class="nd-story-name" aria-hidden="true">${esc(s.name)}</span></button></li>`;
  };

  let stories = [];
  const fill = (list, items) => {
    stories = (Array.isArray(items) ? items : []).filter((s) => s && (safeUrl(s.picture) || safeUrl(s.video)) && safeUrl(s.url)).slice(0, 12);
    list.querySelectorAll(".nd-story-wait, .nd-story-empty, li:not(:first-child)").forEach((li) => li.remove());
    list.insertAdjacentHTML("beforeend", stories.length ? stories.map(card).join("")
      : `<li class="nd-story-empty">Photo and video posts from FLAME PH members show here when they choose to share them. Be the first: tap Create story.</li>`);
    list.setAttribute("aria-busy", "false");
  };

  const load = async () => {
    try {
      const hit = JSON.parse(sessionStorage.getItem(CACHE_KEY) || "null");
      if (hit && Date.now() - hit.at < CACHE_MS) return hit.stories;
    } catch {}
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 2500);
    try {
      const r = await fetch(API, { credentials: "omit", signal: controller.signal });
      const body = r.ok ? await r.json() : { stories: [] };
      try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), stories: body.stories || [] })); } catch {}
      return body.stories || [];
    } catch { return []; } finally { clearTimeout(timer); }
  };

  const viewer = () => {
    let d = document.querySelector("dialog.nd-story-viewer");
    if (!d) {
      document.body.insertAdjacentHTML("beforeend", `<dialog class="nd-story-viewer" aria-labelledby="ndStoryWho"><div class="nd-story-viewer-media" data-media></div><div class="nd-story-viewer-text"><p class="nd-story-viewer-who" id="ndStoryWho"></p><p class="nd-story-viewer-caption" data-caption></p><p class="nd-story-viewer-note">Shared from FLAME PH by the member.</p><div class="nd-story-viewer-actions"><a class="nd-story-viewer-open" data-open rel="noopener">See the post on FLAME PH</a><button type="button" class="nd-story-viewer-close" data-close>Close</button></div></div></dialog>`);
      d = document.querySelector("dialog.nd-story-viewer");
      d.addEventListener("click", (e) => { if (e.target === d || e.target.closest("[data-close]")) d.close(); });
    }
    return d;
  };

  const open = (i, from) => {
    const s = stories[i];
    if (!s) return;
    const d = viewer();
    const media = d.querySelector("[data-media]");
    media.textContent = "";
    if (safeUrl(s.picture)) { const img = document.createElement("img"); img.src = s.picture; img.alt = s.caption ? `Photo: ${s.caption}` : `Photo from ${s.name}`; media.append(img); }
    else { const v = document.createElement("video"); v.src = s.video; v.controls = true; v.playsInline = true; v.preload = "metadata"; media.append(v); }
    d.querySelector("#ndStoryWho").textContent = s.name || "FLAME PH member";
    d.querySelector("[data-caption]").textContent = s.caption || "";
    d.querySelector("[data-open]").href = s.url;
    d._from = from;
    if (typeof d.showModal === "function") d.showModal(); else d.setAttribute("open", "");
    d.addEventListener("close", () => { media.querySelector("video")?.pause(); d._from?.focus(); }, { once: true });
  };

  document.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-nd-story]");
    if (b) open(Number(b.dataset.ndStory), b);
  });

  const hydrate = () => {
    const list = document.querySelector("[data-nd-stories][aria-busy='true']");
    if (list) load().then((items) => { if (list.isConnected) fill(list, items); });
  };
  if (typeof layout === "function") {
    const previousLayout = layout;
    window.layout = function storiesLayout(body) { previousLayout(body); hydrate(); };
  }
  window.NDStories = { API, CREATE, fill, hydrate };
})();
