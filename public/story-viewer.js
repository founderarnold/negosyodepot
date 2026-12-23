/*
 * FLAME Stories viewer (owner, 22 Dec 2026): stories open full screen like Facebook's, on every FLAME PH site.
 *
 * ONE FILE, NO FRAMEWORK, NO IMPORTS, so the same viewer runs on flameph.org (React), MarketplacePH and Manager's Pizza
 * (Next.js) and NegosyoDepot (plain HTML). The canonical copy is flameph-web2/src/lib/story-viewer.js; the other sites
 * keep an exact copy. Change it here first, then copy it over, so the four sites look and behave the same.
 *
 *   window.FlameStoryViewer.open({
 *     groups: [{ key, name, avatar, profileUrl, own, items: [{ id, postId, picture, video, caption, postedAt, url,
 *               sound: { title, url } | null, mine: "like" | "love" | "helpful" | null }] }],
 *     group: 0, item: 0,           // where to start
 *     mode: "flame" | "partner",   // flame: react and reply right here; partner: hand over to flameph.org
 *     react(item, kind) -> Promise<boolean>, reply(item, text) -> Promise<boolean>,   (flame mode)
 *     handoff(item, text) -> url   (partner mode: where Reply and the reactions take the visitor, on flameph.org)
 *     (partner mode WITH react and reply (owner, 23 Dec 2026): the other site sends them to flameph.org server-to-server,
 *      so the member reacts and replies right there, the same as on flameph.org, and never leaves the site.)
 *     react/reply may answer true (done), false (not saved) or a short sentence to show instead (e.g. "Sign in to reply").
 *     sentLabel(name) -> text shown after a reply is sent (default "Sent to <name> in Messages").
 *     addUrl, onSeen(item), onClose(), signedIn,
 *   })
 *   (also: say: a reply to put in the box, ready to send)
 *   window.FlameStoryViewer.close()   (closes without calling onClose, for a page that is going away)
 *   window.FlameStoryViewer.seen(id) -> boolean   (this device has opened that story; for the grey ring in the row)
 *
 * What it does: tap the right side for the next story, the left side for the one before, press and hold to pause,
 * swipe down to close, swipe sideways for the next or previous member, arrow keys, Space and Esc on a laptop.
 * Photos show for 6 seconds (8 with a long caption), videos for their length (up to 60 seconds). A story's background
 * sound plays while it shows; the speaker button mutes every story and the choice is remembered on this device.
 * The bottom bar: FLAME PH's three reactions (Like, Love, Helpful), quick replies for business ("Interested!",
 * "How much?") and a reply box that sends a chat message to the member. The story pauses while the member types.
 */
(function (root) {
  "use strict";
  if (!root || root.FlameStoryViewer) return;
  var doc = root.document;

  var PHOTO_MS = 6000, LONG_MS = 8000, VIDEO_MAX_MS = 60000;
  var SEEN_KEY = "flame_story_seen_v1", MUTE_KEY = "flame_story_muted_v1";
  var REACTIONS = [
    { kind: "like", emoji: "\uD83D\uDC4D", label: "Like" },
    { kind: "love", emoji: "\u2764\uFE0F", label: "Love" },
    { kind: "helpful", emoji: "\uD83D\uDCA1", label: "Helpful" },
  ];
  var QUICK = ["Galing! \uD83D\uDD25", "Interested! \uD83D\uDE4B", "How much? \uD83D\uDCAC", "Congrats! \uD83C\uDF89", "Where is this? \uD83D\uDCCD"];

  var CSS = [
    ".fsv{position:fixed;inset:0;z-index:2147483000;width:100vw;height:100dvh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:#05070d;color:#fff;font:15px/1.35 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;overflow:hidden;-webkit-tap-highlight-color:transparent}",
    ".fsv::backdrop{background:#05070d}",
    ".fsv *{box-sizing:border-box}",
    // The host site's own styles (p, a, button colours) must not leak in: the same look on every FLAME PH site.
    ".fsv p{margin:0}.fsv .fsv-caption,.fsv .fsv-name,.fsv .fsv-sub,.fsv .fsv-who,.fsv .fsv-chip,.fsv .fsv-say input,.fsv .fsv-own a{color:#fff}.fsv .fsv-link,.fsv .fsv-toast{color:#0b1b3a}",
    ".fsv-bg{position:absolute;inset:-40px;background-size:cover;background-position:center;filter:blur(36px) saturate(1.3) brightness(.55);transform:scale(1.1);transition:background-image .3s}",
    ".fsv-bg:after{content:'';position:absolute;inset:0;background:radial-gradient(120% 80% at 50% 0%,rgba(255,106,0,.22),transparent 60%),radial-gradient(120% 80% at 50% 100%,rgba(0,59,149,.35),transparent 60%)}",
    ".fsv-wrap{position:relative;height:100%;display:flex;align-items:center;justify-content:center;gap:18px}",
    ".fsv-stage{position:relative;height:100%;width:100%;max-width:100vw;background:#000;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none}",
    "@media (min-width:640px){.fsv-stage{height:min(100dvh - 32px,900px);width:auto;aspect-ratio:9/16;border-radius:18px;box-shadow:0 20px 60px rgba(0,0,0,.6)}}",
    ".fsv-media{position:absolute;inset:0;display:flex;align-items:center;justify-content:center}",
    ".fsv-media img,.fsv-media video{width:100%;height:100%;object-fit:contain;pointer-events:none}",
    ".fsv-media .fsv-fill{position:absolute;inset:-30px;width:calc(100% + 60px);height:calc(100% + 60px);object-fit:cover;filter:blur(24px) brightness(.6);z-index:0}",
    ".fsv-media .fsv-main{position:relative;z-index:1}",
    ".fsv-shade{position:absolute;inset:0;pointer-events:none;background:linear-gradient(to bottom,rgba(0,0,0,.55),transparent 22%,transparent 62%,rgba(0,0,0,.78))}",
    ".fsv-top{position:absolute;left:0;right:0;top:0;padding:max(10px,env(safe-area-inset-top)) 10px 0;z-index:3}",
    ".fsv-bars{display:flex;gap:4px}",
    ".fsv-bar{flex:1;height:3px;border-radius:3px;background:rgba(255,255,255,.35);overflow:hidden}",
    ".fsv-bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#ffb000,#ff6a00);border-radius:3px}",
    ".fsv-bar.done i{width:100%}",
    ".fsv-head{display:flex;align-items:center;gap:10px;margin-top:10px}",
    ".fsv-who{display:flex;align-items:center;gap:10px;min-width:0;flex:1;color:#fff;text-decoration:none}",
    ".fsv-face{width:40px;height:40px;flex:none;border-radius:50%;padding:2px;background:conic-gradient(#ff6a00,#ffb000,#1e66f5,#ff6a00)}",
    ".fsv-face img,.fsv-face span{display:grid;place-items:center;width:100%;height:100%;border-radius:50%;object-fit:cover;background:#1e3a8a;font-weight:800;border:2px solid #000}",
    ".fsv-name{display:block;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 3px rgba(0,0,0,.6)}",
    ".fsv-sub{display:flex;align-items:center;gap:6px;font-size:12.5px;opacity:.9;white-space:nowrap;overflow:hidden}",
    ".fsv-note{display:inline-flex;align-items:center;gap:4px;max-width:150px;overflow:hidden;text-overflow:ellipsis;padding:1px 8px;border-radius:999px;background:rgba(255,255,255,.18)}",
    ".fsv-note b{display:inline-block;animation:fsv-note 1.2s ease-in-out infinite}",
    "@keyframes fsv-note{50%{transform:translateY(-2px) rotate(-8deg)}}",
    ".fsv-btn{display:grid;place-items:center;width:44px;height:44px;flex:none;border:0;border-radius:50%;background:rgba(0,0,0,.35);color:#fff;cursor:pointer;font:inherit}",
    ".fsv-btn:focus-visible,.fsv-chip:focus-visible,.fsv-react:focus-visible,.fsv-send:focus-visible,.fsv-arrow:focus-visible,.fsv-link:focus-visible{outline:3px solid #ffb000;outline-offset:2px}",
    ".fsv-btn svg{width:22px;height:22px}",
    ".fsv-tap{position:absolute;top:90px;bottom:150px;z-index:2;border:0;background:transparent;padding:0;cursor:pointer}",
    ".fsv-tap.prev{left:0;width:33%}.fsv-tap.next{right:0;width:67%}",
    ".fsv-text{position:absolute;left:0;right:0;bottom:var(--fsv-bottom,150px);z-index:3;padding:0 16px 10px;pointer-events:none}",
    ".fsv-caption{margin:0;font-size:16px;font-weight:600;text-shadow:0 1px 4px rgba(0,0,0,.8);display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}",
    ".fsv-link{pointer-events:auto;display:inline-flex;align-items:center;gap:6px;margin-top:8px;min-height:36px;padding:6px 14px;border-radius:999px;background:rgba(255,255,255,.92);color:#0b1b3a;font-weight:800;font-size:13.5px;text-decoration:none}",
    ".fsv-foot{position:absolute;left:0;right:0;bottom:0;z-index:4;padding:8px 10px max(10px,env(safe-area-inset-bottom))}",
    ".fsv-chips{display:flex;gap:8px;overflow-x:auto;padding:2px 2px 8px;scrollbar-width:none}",
    ".fsv-chips::-webkit-scrollbar{display:none}",
    ".fsv-chip:active{transform:scale(.96);background:rgba(255,255,255,.22)}",
    ".fsv-chip.is-sending{background:rgba(255,176,0,.35);border-color:#ffb000}",
    ".fsv-chip.is-sent{background:#fff;color:#0b1b3a;border-color:#fff}",
    ".fsv .fsv-chip.is-sent{color:#0b1b3a}",
    ".fsv-chip[aria-disabled=true]{cursor:default}",
    ".fsv-react,.fsv-send,.fsv-btn,.fsv-tap{touch-action:manipulation}",
    ".fsv-chip{flex:none;display:inline-flex;align-items:center;gap:6px;text-decoration:none;min-height:48px;padding:8px 16px;touch-action:manipulation;user-select:none;-webkit-user-select:none;border:1px solid rgba(255,255,255,.28);border-radius:999px;background:rgba(0,0,0,.45);color:#fff;font:inherit;font-weight:700;cursor:pointer;backdrop-filter:blur(8px)}",
    ".fsv-row{display:flex;align-items:center;gap:8px}",
    ".fsv-say{flex:1;min-width:0;display:flex;align-items:center;min-height:46px;border:1.5px solid rgba(255,255,255,.55);border-radius:999px;background:rgba(0,0,0,.35);padding:0 6px 0 16px}",
    ".fsv-say input{flex:1;min-width:0;height:44px;border:0;background:transparent;color:#fff;font:inherit;font-size:16px;outline:none}",
    ".fsv-say input::placeholder{color:rgba(255,255,255,.8)}",
    ".fsv-say a{flex:1;color:rgba(255,255,255,.85);text-decoration:none;line-height:44px}",
    ".fsv-send{display:none;place-items:center;width:38px;height:38px;border:0;border-radius:50%;background:linear-gradient(135deg,#ff6a00,#ffb000);color:#fff;cursor:pointer}",
    ".fsv-say.typing .fsv-send{display:grid}",
    ".fsv-react{display:grid;place-items:center;width:46px;height:46px;flex:none;border:0;border-radius:50%;background:rgba(255,255,255,.14);font-size:24px;line-height:1;cursor:pointer;transition:transform .15s;text-decoration:none}",
    ".fsv.is-typing .fsv-react,.fsv.is-typing .fsv-chips{display:none}",
    ".fsv-react[aria-pressed=true]{background:#fff;transform:scale(1.08);box-shadow:0 0 0 3px rgba(255,176,0,.75)}",
    ".fsv-react:active{transform:scale(1.25)}",
    ".fsv-own{display:flex;gap:8px;justify-content:center}",
    ".fsv-own a{display:inline-flex;align-items:center;gap:6px;min-height:46px;padding:0 18px;border-radius:999px;background:rgba(255,255,255,.16);color:#fff;font-weight:800;text-decoration:none}",
    ".fsv-own a.go{background:linear-gradient(135deg,#ff6a00,#ffb000)}",
    ".fsv-toast{position:absolute;left:50%;top:110px;z-index:6;max-width:92%;overflow:hidden;text-overflow:ellipsis;transform:translate(-50%,-10px);opacity:0;padding:10px 16px;border-radius:999px;background:rgba(255,255,255,.95);color:#0b1b3a;font-weight:800;white-space:nowrap;transition:.25s;pointer-events:none}",
    ".fsv-toast.on{opacity:1;transform:translate(-50%,0)}",
    ".fsv-fly{position:absolute;z-index:7;font-size:34px;pointer-events:none;animation:fsv-fly 1.1s ease-out forwards}",
    "@keyframes fsv-fly{0%{transform:translate(0,0) scale(.6);opacity:1}100%{transform:translate(var(--dx),-260px) scale(1.4);opacity:0}}",
    ".fsv-paused{position:absolute;left:50%;top:50%;z-index:5;transform:translate(-50%,-50%);display:none;width:72px;height:72px;border-radius:50%;background:rgba(0,0,0,.5);place-items:center}",
    ".fsv.is-paused:not(.is-typing):not(.is-sending) .fsv-paused{display:grid}",
    ".fsv-arrow{display:none;width:48px;height:48px;border:0;border-radius:50%;background:rgba(255,255,255,.9);color:#0b1b3a;cursor:pointer;place-items:center;flex:none}",
    "@media (min-width:640px){.fsv-arrow{display:grid}.fsv-arrow[hidden]{visibility:hidden;display:grid}.fsv-close-out{position:absolute;right:18px;top:18px;z-index:9}}",
    ".fsv-close-out{display:none}@media (min-width:640px){.fsv-close-out{display:grid}.fsv-head .fsv-x{display:none}}",
    ".fsv-wait{position:absolute;left:50%;top:50%;z-index:1;width:42px;height:42px;margin:-21px;border:4px solid rgba(255,255,255,.25);border-top-color:#ffb000;border-radius:50%;animation:fsv-spin .9s linear infinite}",
    "@keyframes fsv-spin{to{transform:rotate(360deg)}}",
    ".fsv-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}",
    "@media (prefers-reduced-motion:reduce){.fsv-fly,.fsv-note b,.fsv-wait{animation:none}.fsv-react,.fsv-toast{transition:none}}",
  ].join("\n");

  var ICON = {
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
    sound: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H3v6h3l5 4z" fill="currentColor"/><path d="M15.5 8.5a5 5 0 010 7M18.5 5.5a9 9 0 010 13"/></svg>',
    muted: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H3v6h3l5 4z" fill="currentColor"/><path d="M16 9l6 6M22 9l-6 6"/></svg>',
    send: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M3 20.5l18-8.5L3 3.5v6.6l12 1.9-12 1.9z"/></svg>',
    left: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
    right: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
  };

  function el(tag, cls, html) { var e = doc.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function safeUrl(u) { return typeof u === "string" && /^(https:\/\/|\/(?!\/))/.test(u) ? u : null; }
  function store(key, val) { try { if (val === undefined) return root.localStorage.getItem(key); root.localStorage.setItem(key, val); } catch { return null; } return null; }
  function seenList() { try { var v = JSON.parse(store(SEEN_KEY) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } }
  function markSeen(id) { var l = seenList(); if (l.indexOf(id) >= 0) return; l.push(id); store(SEEN_KEY, JSON.stringify(l.slice(-400))); }
  function ago(iso) {
    var t = Date.parse(iso); if (!t) return "";
    var m = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (m < 1) return "now"; if (m < 60) return m + "m"; var h = Math.round(m / 60); if (h < 24) return h + "h"; return Math.round(h / 24) + "d";
  }
  // A link to another website (flameph.org from a partner site) opens in a new tab, so the member keeps their place.
  function outward(a, url) {
    a.href = url;
    var other = /^https:\/\//.test(url) && url.indexOf(root.location.origin + "/") !== 0;
    if (other) { a.target = "_blank"; a.rel = "noopener"; } else { a.removeAttribute("target"); a.removeAttribute("rel"); }
    return a;
  }
  // Partner sites without react/reply still hand over to flameph.org (older copies of the page).
  function handsOver(o) { return o.mode === "partner" && typeof o.reply !== "function"; }
  function firstName(n) { return String(n || "").trim().split(/\s+/)[0] || "them"; }

  var S = null; // the open viewer's state

  function build() {
    if (!doc.getElementById("fsv-css")) { var st = el("style"); st.id = "fsv-css"; st.textContent = CSS; doc.head.appendChild(st); }
    var d = el("dialog", "fsv");
    d.setAttribute("aria-label", "Stories");
    d.innerHTML =
      '<div class="fsv-bg" aria-hidden="true"></div>' +
      '<button type="button" class="fsv-btn fsv-close-out" data-x aria-label="Close stories">' + ICON.x + '</button>' +
      '<div class="fsv-wrap">' +
      '<button type="button" class="fsv-arrow" data-prev-group aria-label="Previous member\'s stories">' + ICON.left + '</button>' +
      '<div class="fsv-stage">' +
      '<div class="fsv-media" aria-live="off"></div><div class="fsv-shade"></div>' +
      '<div class="fsv-paused" aria-hidden="true">' + ICON.play.replace("<svg", '<svg width="34" height="34"') + '</div>' +
      '<div class="fsv-top"><div class="fsv-bars"></div><div class="fsv-head">' +
      '<a class="fsv-who"><span class="fsv-face"></span><span style="min-width:0"><span class="fsv-name"></span><span class="fsv-sub"><span data-ago></span></span></span></a>' +
      '<button type="button" class="fsv-btn" data-pause aria-label="Pause">' + ICON.pause + '</button>' +
      '<button type="button" class="fsv-btn" data-mute aria-label="Mute sound">' + ICON.sound + '</button>' +
      '<button type="button" class="fsv-btn fsv-x" data-x aria-label="Close stories">' + ICON.x + '</button>' +
      '</div></div>' +
      '<button type="button" class="fsv-tap prev" data-prev aria-label="Previous story"></button>' +
      '<button type="button" class="fsv-tap next" data-next aria-label="Next story"></button>' +
      '<div class="fsv-text"><p class="fsv-caption"></p></div>' +
      '<div class="fsv-foot"></div>' +
      '<div class="fsv-toast" role="status" aria-live="polite"></div>' +
      '<p class="fsv-sr" aria-live="polite" data-where></p>' +
      '</div>' +
      '<button type="button" class="fsv-arrow" data-next-group aria-label="Next member\'s stories">' + ICON.right + '</button>' +
      '</div>';
    doc.body.appendChild(d);
    return d;
  }

  function q(sel) { return S.d.querySelector(sel); }
  function group() { return S.groups[S.g]; }
  function item() { return group().items[S.i]; }

  function toast(text, stay) {
    var t = q(".fsv-toast");
    t.textContent = text;
    t.classList.add("on");
    clearTimeout(S.toastT);
    // "Sending…" stays up until the answer comes back; the answer shows for a little over 2 seconds.
    if (!stay) S.toastT = setTimeout(function () { t.classList.remove("on"); }, 2200);
  }

  function fly(emoji, from) {
    if (root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var stage = q(".fsv-stage"), box = stage.getBoundingClientRect(), b = from.getBoundingClientRect();
    for (var k = 0; k < 6; k++) {
      var f = el("span", "fsv-fly", emoji);
      f.style.left = (b.left - box.left + b.width / 2 - 17) + "px";
      f.style.top = (b.top - box.top - 10) + "px";
      f.style.setProperty("--dx", (Math.random() * 120 - 60).toFixed(0) + "px");
      f.style.animationDelay = (k * 0.08) + "s";
      stage.appendChild(f);
      setTimeout(function (n) { return function () { n.remove(); }; }(f), 1500);
    }
  }

  // ---------- timing ----------
  function setPaused(why, on) {
    if (on) S.hold[why] = true; else delete S.hold[why];
    var paused = Object.keys(S.hold).length > 0;
    if (paused === S.paused) return;
    S.paused = paused;
    S.d.classList.toggle("is-paused", paused);
    var v = q(".fsv-media video.fsv-main");
    if (paused) {
      S.elapsed += performance.now() - S.started;
      if (v) v.pause();
      if (S.audio) S.audio.pause();
    } else {
      S.started = performance.now();
      if (v) { var p = v.play(); if (p && p.catch) p.catch(function () {}); }
      playSound();
    }
    var pb = q("[data-pause]");
    pb.innerHTML = S.hold.user ? ICON.play : ICON.pause;
    pb.setAttribute("aria-label", S.hold.user ? "Play" : "Pause");
  }

  function tick() {
    if (!S) return;
    S.raf = root.requestAnimationFrame(tick);
    if (S.paused || S.loading) return;
    var v = q(".fsv-media video.fsv-main");
    var dur = S.duration, done = S.elapsed + (performance.now() - S.started);
    if (v && v.duration && isFinite(v.duration)) { dur = Math.min(v.duration * 1000, VIDEO_MAX_MS); done = v.currentTime * 1000; }
    var pct = Math.min(1, done / dur);
    var bar = S.d.querySelectorAll(".fsv-bar i")[S.i];
    if (bar) bar.style.width = (pct * 100).toFixed(2) + "%";
    if (pct >= 1) next();
  }

  // ---------- sound ----------
  function playSound() {
    var it = item(), s = it && it.sound && safeUrl(it.sound.url);
    if (!S.audio) { S.audio = new Audio(); S.audio.loop = true; S.audio.preload = "auto"; }
    if (!s || S.muted || S.paused) { S.audio.pause(); return; }
    if (S.audio.dataset.src !== s) { S.audio.src = s; S.audio.dataset.src = s; S.audio.currentTime = 0; }
    S.audio.volume = 0.8;
    var p = S.audio.play(); if (p && p.catch) p.catch(function () {});
  }

  function setMuted(m) {
    S.muted = m;
    store(MUTE_KEY, m ? "1" : "0");
    var b = q("[data-mute]");
    b.innerHTML = m ? ICON.muted : ICON.sound;
    b.setAttribute("aria-label", m ? "Turn sound on" : "Mute sound");
    var v = q(".fsv-media video.fsv-main");
    if (v) v.muted = m || Boolean(item().sound);
    playSound();
  }

  // ---------- drawing ----------
  function drawGroup() {
    var g = group(), bars = q(".fsv-bars");
    bars.innerHTML = "";
    for (var k = 0; k < g.items.length; k++) bars.appendChild(el("span", "fsv-bar", "<i></i>"));
    var face = q(".fsv-face"), av = safeUrl(g.avatar);
    face.innerHTML = "";
    if (av) { var im = el("img"); im.src = av; im.alt = ""; face.appendChild(im); } else face.appendChild(el("span", "", "")).textContent = (g.name || "F").charAt(0).toUpperCase();
    q(".fsv-name").textContent = g.own ? "Your story" : (g.name || "FLAME PH member");
    var who = q(".fsv-who"), pu = safeUrl(g.profileUrl);
    if (pu) outward(who, pu); else who.removeAttribute("href");
    var pg = q("[data-prev-group]"), ng = q("[data-next-group]");
    pg.hidden = S.g === 0; ng.hidden = S.g >= S.groups.length - 1;
    drawFoot();
  }

  function drawFoot() {
    var g = group(), foot = q(".fsv-foot"), o = S.opts;
    var label = "Reply to " + firstName(g.name) + "\u2026";
    // The bar stays the same element from one member to the next (only the name changes), so a tap that lands
    // just as the viewer moves on is not lost on a button that was taken away (owner, 22 Dec 2026: "not clickable").
    var kind = g.own ? "own" : "other";
    var box0 = foot.querySelector(".fsv-say input");
    if (kind === "other" && S.footKind === "other" && !S.sending && box0 && !box0.value) {
      { box0.placeholder = label; box0.setAttribute("aria-label", label + (handsOver(o) ? " (opens FLAME PH)" : "")); }
      resetChips();
      return;
    }
    S.footKind = kind;
    foot.innerHTML = "";
    if (g.own) {
      var own = el("div", "fsv-own");
      var add = safeUrl(o.addUrl);
      if (add) { var a1 = el("a", "go", "+ Add to your story"); outward(a1, add); own.appendChild(a1); }
      var a2 = el("a", "", "See post"); a2.setAttribute("data-post", ""); own.appendChild(a2);
      foot.appendChild(own);
      return;
    }
    var chips = el("div", "fsv-chips");
    chips.setAttribute("role", "group"); chips.setAttribute("aria-label", "Quick replies");
    var over = handsOver(o);
    QUICK.forEach(function (t) {
      var c = el(over ? "a" : "button", "fsv-chip"); c.textContent = t;
      if (over) c.setAttribute("data-handoff", t); else { c.type = "button"; c.setAttribute("data-quick", t); }
      chips.appendChild(c);
    });
    foot.appendChild(chips);
    var row = el("div", "fsv-row");
    var say = el("form", "fsv-say");
    if (over) {
      var inp0 = el("input"); inp0.type = "text"; inp0.maxLength = 500; inp0.placeholder = label; inp0.setAttribute("aria-label", label + " (opens FLAME PH)"); inp0.autocomplete = "off"; inp0.enterKeyHint = "send";
      say.appendChild(inp0);
    } else {
      var inp = el("input"); inp.type = "text"; inp.maxLength = 500; inp.placeholder = label; inp.setAttribute("aria-label", label); inp.autocomplete = "off"; inp.enterKeyHint = "send";
      say.appendChild(inp);
    }
    var send = el("button", "fsv-send", ICON.send); send.type = "submit"; send.setAttribute("aria-label", "Send reply");
    say.appendChild(send);
    row.appendChild(say);
    REACTIONS.forEach(function (r) {
      var b = el(over ? "a" : "button", "fsv-react", r.emoji);
      b.setAttribute("data-react", r.kind);
      b.setAttribute("aria-label", r.label + (over ? " on FLAME PH" : ""));
      if (!over) { b.type = "button"; b.setAttribute("aria-pressed", "false"); }
      row.appendChild(b);
    });
    foot.appendChild(row);
  }

  function drawItem() {
    var it = item(), g = group(), media = q(".fsv-media");
    S.elapsed = 0; S.started = performance.now();
    var caption = String(it.caption || "");
    S.duration = caption.length > 90 ? LONG_MS : PHOTO_MS;
    var bars = S.d.querySelectorAll(".fsv-bar");
    for (var k = 0; k < bars.length; k++) { bars[k].classList.toggle("done", k < S.i); bars[k].firstChild.style.width = k < S.i ? "100%" : "0"; }
    media.innerHTML = "";
    var pic = safeUrl(it.picture), vid = safeUrl(it.video);
    q(".fsv-bg").style.backgroundImage = pic ? 'url("' + pic.replace(/"/g, "%22") + '")' : "none";
    S.loading = true;
    var wait = el("span", "fsv-wait"); media.appendChild(wait);
    var ready = function () { if (S && item() === it) { S.loading = false; S.started = performance.now(); wait.remove(); } };
    if (pic) {
      var fill = el("img", "fsv-fill"); fill.src = pic; fill.alt = ""; fill.setAttribute("aria-hidden", "true");
      var img = el("img", "fsv-main"); img.alt = caption ? "Photo: " + caption : "Photo from " + (g.name || "a member");
      img.onload = ready; img.onerror = ready; img.referrerPolicy = "no-referrer"; img.src = pic;
      media.appendChild(fill); media.appendChild(img);
      if (img.complete) ready();
    } else if (vid) {
      var v = el("video", "fsv-main"); v.playsInline = true; v.setAttribute("playsinline", ""); v.preload = "auto";
      v.muted = S.muted || Boolean(it.sound);
      v.oncanplay = function () { ready(); if (!S.paused) { var p = v.play(); if (p && p.catch) p.catch(function () { v.muted = true; v.play().catch(function () {}); }); } };
      v.onerror = ready; v.onended = function () { next(); };
      v.src = vid; v.setAttribute("aria-label", "Video from " + (g.name || "a member"));
      media.appendChild(v);
    } else ready();
    // Read the next picture ahead, so the next tap is instant.
    var nx = group().items[S.i + 1] || (S.groups[S.g + 1] && S.groups[S.g + 1].items[0]);
    if (nx && safeUrl(nx.picture)) { var pre = new Image(); pre.src = nx.picture; }

    q(".fsv-caption").textContent = caption;
    var text = q(".fsv-text");
    var old = text.querySelector(".fsv-link"); if (old) old.remove();
    var url = safeUrl(it.url);
    if (url && !g.own) { var l = el("a", "fsv-link", "See post \u203A"); outward(l, url); text.appendChild(l); }
    var seePost = q("[data-post]"); if (seePost && url) outward(seePost, url);
    var sub = q(".fsv-sub");
    sub.innerHTML = "";
    sub.appendChild(el("span", "", "")).textContent = ago(it.postedAt);
    if (it.sound && it.sound.title) { var n = el("span", "fsv-note", "<b aria-hidden=\"true\">\u266A</b> "); n.appendChild(doc.createTextNode(it.sound.title)); sub.appendChild(n); }
    q("[data-mute]").style.visibility = it.sound || vid ? "visible" : "hidden";
    q("[data-where]").textContent = (g.own ? "Your story" : "Story from " + (g.name || "a member")) + ", " + (S.i + 1) + " of " + g.items.length;
    drawReactions();
    var foot = q(".fsv-foot");
    text.style.setProperty("--fsv-bottom", (foot.offsetHeight || 140) + "px");
    playSound();
    markSeen(it.id);
    if (typeof S.opts.onSeen === "function") { try { S.opts.onSeen(it, g); } catch { /* the row only */ } }
    if (handsOver(S.opts)) {
      var links = S.d.querySelectorAll("[data-react]");
      for (var j = 0; j < links.length; j++) links[j].href = handoff(it, "");
      var chips = S.d.querySelectorAll("[data-handoff]");
      for (var c = 0; c < chips.length; c++) chips[c].href = handoff(it, chips[c].getAttribute("data-handoff"));
    }
  }

  function handoff(it, text) {
    var u = typeof S.opts.handoff === "function" ? S.opts.handoff(it, text) : null;
    return safeUrl(u) || safeUrl(it.url) || "#";
  }

  function drawReactions() {
    var it = item(), bs = S.d.querySelectorAll("button[data-react]");
    for (var k = 0; k < bs.length; k++) bs[k].setAttribute("aria-pressed", String(it.mine === bs[k].getAttribute("data-react")));
  }

  // ---------- moving ----------
  function show(g, i) {
    var changed = g !== S.g;
    S.g = g; S.i = i;
    if (changed || !S.drawn) { drawGroup(); S.drawn = true; }
    drawItem();
  }
  function next() {
    if (S.i < group().items.length - 1) return show(S.g, S.i + 1);
    if (S.g < S.groups.length - 1) return show(S.g + 1, 0);
    close();
  }
  function prev() {
    if (S.i > 0) return show(S.g, S.i - 1);
    if (S.g > 0) return show(S.g - 1, S.groups[S.g - 1].items.length - 1);
    show(S.g, 0);
  }
  function nextGroup() { if (S.g < S.groups.length - 1) show(S.g + 1, 0); else close(); }
  function prevGroup() { if (S.g > 0) show(S.g - 1, 0); else show(0, 0); }

  // ---------- actions ----------
  function react(kind, btn) {
    var it = item(), before = it.mine;
    it.mine = before === kind ? null : kind;
    drawReactions();
    if (it.mine) { var r = REACTIONS.filter(function (x) { return x.kind === kind; })[0]; fly(r.emoji, btn); }
    var fn = S.opts.react;
    if (typeof fn !== "function") return;
    Promise.resolve(fn(it, it.mine)).then(function (ok) {
      if (ok === true) return;
      it.mine = before; if (S && item() === it) drawReactions();
      if (S) toast(typeof ok === "string" && ok ? ok : "Not saved. Please check your connection.");
    }, function () { it.mine = before; if (S) { drawReactions(); toast("Not saved. Please check your connection."); } });
  }

  function resetChips() {
    var cs = S.d.querySelectorAll(".fsv-chip");
    for (var k = 0; k < cs.length; k++) {
      cs[k].classList.remove("is-sending", "is-sent"); cs[k].removeAttribute("aria-disabled");
      var t0 = cs[k].getAttribute("data-quick") || cs[k].getAttribute("data-handoff"); if (t0) cs[k].textContent = t0;
    }
  }

  function reply(text, input, chip) {
    text = String(text || "").trim().slice(0, 500);
    if (!text) return;
    var it = item(), g = group();
    if (handsOver(S.opts)) { root.location.href = handoff(it, text); return; }
    var fn = S.opts.reply;
    if (typeof fn !== "function") return;
    if (S.sending) return; // one reply at a time; a second tap while sending does nothing twice
    // The member sees the tap at once: the chip lights up and the story waits on this screen until the reply is sent.
    S.sending = true;
    S.d.classList.add("is-sending");
    setPaused("sending", true);
    if (chip) { chip.classList.add("is-sending"); chip.setAttribute("aria-disabled", "true"); chip.textContent = "Sending\u2026"; }
    var done = function (ok) {
      if (!S) return;
      S.sending = false;
      if (chip && chip.isConnected) {
        chip.classList.remove("is-sending");
        if (ok) { chip.classList.add("is-sent"); chip.textContent = "\u2713 Sent"; }
        else { chip.removeAttribute("aria-disabled"); chip.textContent = text; }
      }
      // A moment to see "Sent", then the story plays on.
      setTimeout(function () { if (S && !S.sending) { setPaused("sending", false); S.d.classList.remove("is-sending"); } }, ok ? 900 : 0);
    };
    if (input) {
      input.value = ""; input.closest(".fsv-say").classList.remove("typing"); input.blur();
      S.d.classList.remove("is-typing");
      var nb = S.d.querySelector("[data-next]"); if (nb) nb.focus({ preventScroll: true });
    }
    toast("Sending to " + firstName(g.name) + "\u2026", true);
    Promise.resolve(fn(it, text)).then(function (ok) {
      if (!S) return;
      done(ok === true);
      if (ok === true) {
        var sent = typeof S.opts.sentLabel === "function" ? S.opts.sentLabel(firstName(g.name)) : null;
        toast(typeof sent === "string" && sent ? sent : "Sent to " + firstName(g.name) + " in Messages"); setPaused("typing", false);
      }
      else { toast(typeof ok === "string" && ok ? ok : "Not sent. Please try again."); if (input) input.value = text; }
    }, function () { if (S) { done(false); toast("Not sent. Please try again."); if (input) input.value = text; } });
  }

  // ---------- events ----------
  function wire(d) {
    var downAt = 0, sx = 0, sy = 0, moved = false, holdT = 0, held = false;
    var stage = d.querySelector(".fsv-stage");

    stage.addEventListener("pointerdown", function (e) {
      if (e.target.closest(".fsv-foot,.fsv-top,.fsv-link")) return;
      downAt = Date.now(); sx = e.clientX; sy = e.clientY; moved = false; held = false;
      clearTimeout(holdT);
      holdT = setTimeout(function () { held = true; setPaused("hold", true); }, 220);
    });
    stage.addEventListener("pointermove", function (e) {
      if (!downAt) return;
      var dy = e.clientY - sy;
      if (Math.abs(e.clientX - sx) > 12 || Math.abs(dy) > 12) moved = true;
      if (dy > 0 && Math.abs(dy) > Math.abs(e.clientX - sx)) stage.style.transform = "translateY(" + Math.min(dy, 300) + "px) scale(" + (1 - Math.min(dy, 300) / 1500) + ")";
    });
    var up = function (e) {
      if (!downAt) return;
      clearTimeout(holdT);
      var dx = e.clientX - sx, dy = e.clientY - sy;
      downAt = 0; stage.style.transform = "";
      if (held) { setPaused("hold", false); e.preventDefault(); S.skipClick = true; return; }
      if (moved) {
        S.skipClick = true;
        if (dy > 90 && dy > Math.abs(dx)) close();
        else if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) { if (dx < 0) nextGroup(); else prevGroup(); }
      }
    };
    stage.addEventListener("pointerup", up);
    stage.addEventListener("pointercancel", function () { clearTimeout(holdT); downAt = 0; stage.style.transform = ""; setPaused("hold", false); });

    d.addEventListener("click", function (e) {
      var t = e.target;
      if (S.skipClick) { S.skipClick = false; if (t.closest("[data-prev],[data-next]")) return; }
      if (t.closest("[data-x]")) return close();
      if (t.closest("[data-next]")) return next();
      if (t.closest("[data-prev]")) return prev();
      if (t.closest("[data-next-group]")) return nextGroup();
      if (t.closest("[data-prev-group]")) return prevGroup();
      if (t.closest("[data-pause]")) return setPaused("user", !S.hold.user);
      if (t.closest("[data-mute]")) return setMuted(!S.muted);
      var r = t.closest("button[data-react]"); if (r) return react(r.getAttribute("data-react"), r);
      var qk = t.closest("[data-quick]"); if (qk) { e.preventDefault(); if (qk.getAttribute("aria-disabled") !== "true") reply(qk.getAttribute("data-quick"), null, qk); return; }
    });
    d.addEventListener("submit", function (e) {
      e.preventDefault();
      var input = e.target.querySelector("input");
      reply(input && input.value, input);
    });
    d.addEventListener("input", function (e) {
      var f = e.target.closest && e.target.closest(".fsv-say");
      if (f) f.classList.toggle("typing", e.target.value.trim().length > 0);
    });
    d.addEventListener("focusin", function (e) { if (e.target.matches && e.target.matches(".fsv-say input")) { setPaused("typing", true); d.classList.add("is-typing"); } });
    d.addEventListener("focusout", function (e) {
      if (e.target.matches && e.target.matches(".fsv-say input") && !e.target.value.trim()) { setPaused("typing", false); d.classList.remove("is-typing"); }
    });
    S.onKey = function (e) {
      if (!S) return;
      if (e.target.matches && e.target.matches("input")) { if (e.key === "Escape") { e.preventDefault(); e.target.value = ""; e.target.blur(); } return; }
      if (e.key === "ArrowRight") { e.preventDefault(); next(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); prev(); }
      else if (e.key === " " && !(e.target.closest && e.target.closest("button,a"))) { e.preventDefault(); setPaused("user", !S.hold.user); }
      else if (e.key === "m" || e.key === "M") setMuted(!S.muted);
      else if (e.key === "Escape") { e.preventDefault(); close(); }
    };
    // On the whole page: after a reply is sent the focus can leave the viewer, and the keys must still work.
    doc.addEventListener("keydown", S.onKey);
    d.addEventListener("cancel", function (e) { e.preventDefault(); close(); });
    S.onVis = function () { setPaused("hidden", doc.hidden); };
    doc.addEventListener("visibilitychange", S.onVis);
  }

  function close(silent) {
    if (!S) return;
    var s = S; S = null;
    root.cancelAnimationFrame(s.raf);
    clearTimeout(s.toastT);
    if (s.audio) { s.audio.pause(); s.audio.removeAttribute("src"); }
    var v = s.d.querySelector("video"); if (v) v.pause();
    doc.removeEventListener("visibilitychange", s.onVis);
    doc.removeEventListener("keydown", s.onKey);
    doc.documentElement.style.overflow = s.overflow;
    try { s.d.close(); } catch { /* already closed */ }
    s.d.remove();
    if (s.from && s.from.focus) { try { s.from.focus({ preventScroll: true }); } catch { /* gone */ } }
    if (silent !== true && typeof s.opts.onClose === "function") s.opts.onClose();
  }

  function open(opts) {
    if (S) close(true);
    var groups = (opts && opts.groups || []).filter(function (g) { return g && g.items && g.items.length; });
    if (!groups.length) return false;
    var g = Math.max(0, Math.min(groups.length - 1, opts.group | 0));
    var i = Math.max(0, Math.min(groups[g].items.length - 1, opts.item | 0));
    var d = build();
    S = { d: d, opts: opts, groups: groups, g: g, i: i, hold: {}, paused: false, elapsed: 0, started: performance.now(), duration: PHOTO_MS,
      muted: store(MUTE_KEY) === "1", from: doc.activeElement, overflow: doc.documentElement.style.overflow };
    doc.documentElement.style.overflow = "hidden";
    wire(d);
    if (typeof d.showModal === "function") d.showModal(); else d.setAttribute("open", "");
    setMuted(S.muted);
    show(g, i);
    var nb = d.querySelector("[data-next]"); if (nb) nb.focus({ preventScroll: true });
    // A reply typed on another FLAME PH site (or a quick reply picked there) arrives ready to send.
    var say = typeof opts.say === "string" ? opts.say.trim().slice(0, 500) : "";
    var box = say && d.querySelector(".fsv-say input");
    if (box) { box.value = say; box.closest(".fsv-say").classList.add("typing"); box.focus(); }
    S.raf = root.requestAnimationFrame(tick);
    return true;
  }

  root.FlameStoryViewer = {
    open: open,
    close: function (silent) { close(silent !== false); },
    isOpen: function () { return Boolean(S); },
    seen: function (id) { return seenList().indexOf(id) >= 0; },
    allSeen: function (ids) { var l = seenList(); return ids.length > 0 && ids.every(function (id) { return l.indexOf(id) >= 0; }); },
  };
})(typeof window !== "undefined" ? window : null);
