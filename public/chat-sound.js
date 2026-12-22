/*
 * Chat sounds (owner, 22 Dec 2026: "no notification sound in every chat message received and sent").
 * "Flame spark" plays when new messages arrive (the Inbox count goes up), a soft pop when you send one.
 * Both are FLAME PH's own sounds (made by flameph-web2 scripts/make-chat-sounds.py from sine waves; CC0,
 * no third-party licence). window.NDChatSound.play("message" | "sent"). Members can turn them off; kept on this device.
 * Phones only allow sound after the first tap, so the first tap or key press quietly unlocks them.
 */
(() => {
  const KEY = "nd_chat_sound";
  const FILES = { message: "/sounds/flame-message.mp3", sent: "/sounds/flame-sent.mp3" };
  const VOLUME = { message: 0.8, sent: 0.45 };
  const players = {};
  let unlocked = false;
  let lastAt = 0;
  const on = () => { try { return localStorage.getItem(KEY) !== "off"; } catch { return true; } };
  const player = (kind) => {
    if (typeof Audio === "undefined") return null;
    if (!players[kind]) { const a = new Audio(FILES[kind]); a.preload = "auto"; a.volume = VOLUME[kind]; players[kind] = a; }
    return players[kind];
  };
  const play = (kind) => {
    if (!on() || !FILES[kind]) return;
    const now = Date.now();
    if (kind === "message") {
      if (now - lastAt < 1500) return;
      lastAt = now;
      try { navigator.vibrate?.([60, 40, 60]); } catch { /* not allowed */ }
    }
    const a = player(kind);
    if (!a) return;
    try { a.currentTime = 0; } catch { /* not loaded yet */ }
    a.play().catch(() => {});
  };
  const toggleHtml = () => {
    const isOn = on();
    return `<button type="button" class="nd-fr-btn nd-fr-btn-soft nd-chat-sound" data-nd-chat-sound aria-pressed="${isOn}" title="${isOn ? "Turn chat sounds off" : "Turn chat sounds on"}"><span aria-hidden="true">${isOn ? "🔔" : "🔕"}</span> ${isOn ? "Sounds on" : "Sounds off"}</button>`;
  };
  const set = (value) => {
    try { localStorage.setItem(KEY, value ? "on" : "off"); } catch { /* private mode */ }
    document.querySelectorAll("[data-nd-chat-sound]").forEach((b) => { b.outerHTML = toggleHtml(); });
    if (value) play("message");
  };
  const unlock = () => {
    if (unlocked) return;
    unlocked = true;
    for (const kind of ["message", "sent"]) {
      const a = player(kind);
      if (!a) continue;
      a.muted = true;
      a.play().then(() => { a.pause(); a.currentTime = 0; a.muted = false; }).catch(() => { a.muted = false; });
    }
    window.removeEventListener("pointerdown", unlock, true);
    window.removeEventListener("keydown", unlock, true);
  };
  window.addEventListener("pointerdown", unlock, true);
  window.addEventListener("keydown", unlock, true);
  document.addEventListener("click", (e) => {
    if (e.target.closest?.("[data-nd-chat-sound]")) set(!on());
  });
  window.NDChatSound = { play, on, set, toggleHtml };
})();
