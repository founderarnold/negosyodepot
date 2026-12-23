/*
 * Home top like flameph.org's (owner, 20 Dec 2026): "What's your next move?" with the member's picture and a photo
 * button, then a Stories row. Stories are FLAME PH member posts whose authors ticked "Also show on NegosyoDepot.com"
 * when posting on flameph.org; FLAME PH keeps them and sends only the picture, name, one-line caption and link
 * (GET https://www.flameph.org/api/ecosystem/stories?site=negosyodepot, public, cached). Create story opens
 * flameph.org's New Post with NegosyoDepot already ticked. No NegosyoDepot database.
 * Full screen since 22 Dec 2026 (owner: "like Facebook's"): a tap opens public/story-viewer.js, an exact copy of
 * flameph-web2/src/lib/story-viewer.js, so all FLAME PH sites look and work the same. Each member can have several
 * stories (`items`), with FLAME PH's background sounds.
 * Since 23 Dec 2026 (owner: stories must work like flameph.org's, with no flameph.org screen popping up) a heart or a
 * reply goes to this site's server (POST /api/stories), which sends it to flameph.org's server; the member stays here.
 * A slow answer from FLAME PH is waited for longer (6 s) and tried once more, so the row isn't left empty.
 * Loaded after journey.js (wraps home) and nav-shell.js (wraps layout). Rollback: remove it from the bundle list.
 */
(() => {
  const SITE = "negosyodepot";
  const API = `https://www.flameph.org/api/ecosystem/stories?site=${SITE}`;
  const CREATE = `https://www.flameph.org/new-post?share=${SITE}&story=1#post-photos`;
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

  const viewerApi = () => window.FlameStoryViewer || null;
  const seenAll = (g) => Boolean(viewerApi()?.allSeen(g.items.map((it) => it.id)));
  const card = (g, i) => {
    const s = g.items[g.items.length - 1];
    const pic = safeUrl(s.picture), vid = safeUrl(s.video), av = safeUrl(g.avatar);
    const media = pic ? `<img src="${esc(pic)}" alt="" loading="lazy" decoding="async">`
      : vid ? `<video src="${esc(vid)}#t=0.5" muted playsinline preload="metadata" aria-hidden="true"></video>` : "";
    const face = av ? `<img src="${esc(av)}" alt="" decoding="async">` : `<span>${esc((g.name || "F").slice(0, 1).toUpperCase())}</span>`;
    const n = g.items.length, seen = seenAll(g);
    const label = `Story from ${esc(g.name)}, ${n} ${n === 1 ? "story" : "stories"}${seen ? ", seen" : ""}`;
    return `<li><button class="nd-story${seen ? " nd-story-seen" : ""}" type="button" data-nd-story="${i}" aria-label="${label}">${media}<span class="nd-story-shade" aria-hidden="true"></span><span class="nd-story-face" aria-hidden="true">${face}</span>${n > 1 ? `<span class="nd-story-count" aria-hidden="true">${n}</span>` : ""}${s.sound ? `<span class="nd-story-note" aria-hidden="true">\u266A</span>` : ""}<span class="nd-story-name" aria-hidden="true">${esc(g.name)}</span></button></li>`;
  };

  // One member's stories from the answer: `items` (several, since 22 Dec 2026) or the single story older answers had.
  const okItem = (it) => it && (safeUrl(it.picture) || safeUrl(it.video)) && safeUrl(it.url);
  const toGroup = (s) => {
    const raw = Array.isArray(s.items) && s.items.length ? s.items : [s];
    const items = raw.filter(okItem).slice(0, 10).map((it, n) => ({
      id: String(it.id || `${s.id}:${n}`), picture: safeUrl(it.picture), video: safeUrl(it.video), caption: String(it.caption || ""),
      postedAt: it.postedAt || s.postedAt, url: safeUrl(it.url), storyUrl: safeUrl(it.storyUrl),
      sound: it.sound && safeUrl(it.sound.url) && /^https:\/\/www\.flameph\.org\//.test(it.sound.url) ? { title: String(it.sound.title || "Story sound"), url: it.sound.url } : null,
      mine: null,
    }));
    return { key: String(s.id), name: String(s.name || "FLAME PH member"), avatar: safeUrl(s.avatar), profileUrl: null, own: false, items };
  };

  let stories = [];
  const fill = (list, items) => {
    stories = (Array.isArray(items) ? items : []).filter((s) => s && typeof s === "object").map(toGroup).filter((g) => g.items.length).slice(0, 12);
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
    const once = async () => {
      const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 6000);
      try {
        const r = await fetch(API, { credentials: "omit", signal: controller.signal });
        if (!r.ok) return null;
        const body = await r.json();
        return Array.isArray(body.stories) ? body.stories : [];
      } catch { return null; } finally { clearTimeout(timer); }
    };
    // A failed read (slow phone network, FLAME PH starting up) is tried once more and never kept as "no stories".
    const got = (await once()) ?? (await new Promise((ok) => setTimeout(ok, 1200)).then(once));
    if (got) { try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), stories: got })); } catch {} }
    return got || [];
  };

  // A heart or a reply, saved right here: this site's server sends it to flameph.org's server (23 Dec 2026).
  const SAY = {
    signin: "Please sign in with your FLAME PH account to react or reply.",
    failed: "Not sent. Please check your connection and try again.",
    blocked: "You can't react or reply to this member.",
    slow_down: "You're replying very fast. Please wait a few minutes.",
    words: "Your reply has words FLAME PH doesn't allow. Please change it.",
    not_found: "This story is no longer available.",
    off: "Story replies are paused for now. Please try again later.",
  };
  const postOf = (it) => String(it.id || "").split(":")[0];
  const act = async (body) => {
    try {
      const r = await fetch("/api/stories", { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin", body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      return j.result === "ok" ? true : SAY[j.result] || SAY.failed;
    } catch { return SAY.failed; }
  };
  const react = (it, kind) => act(kind ? { action: "react", post: postOf(it), kind } : { action: "unreact", post: postOf(it) });
  const reply = (it, text) => act({ action: "reply", post: postOf(it), text });
  const open = (i) => {
    const v = viewerApi();
    if (!v || !stories[i]) return;
    const g = stories[i];
    const first = Math.max(0, g.items.findIndex((it) => !v.seen(it.id)));
    v.open({
      groups: stories, group: i, item: first, mode: "partner", react, reply, addUrl: CREATE,
      sentLabel: (name) => `Sent to ${name} in FLAME PH Messages`,
      onClose: () => { const list = document.querySelector("[data-nd-stories]"); if (list) markSeen(list); },
    });
  };
  const markSeen = (list) => list.querySelectorAll("[data-nd-story]").forEach((b) => {
    const g = stories[Number(b.dataset.ndStory)];
    if (g && seenAll(g)) b.classList.add("nd-story-seen");
  });

  document.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-nd-story]");
    if (b) open(Number(b.dataset.ndStory));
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
