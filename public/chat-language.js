/* FLAME PH Chat, Phase 6: chat words in English, Taglish or Bisaya, the chat language picker, and the opt-in
   "Translate" button under someone else's message. Same behaviour as flameph.org, MarketplacePH and Manager's Pizza.
   - Words come from /api/chat/words (the shared chat word file, one language at a time, kept for the visit).
   - Translate: the first tap explains what is sent and asks. Nothing leaves the phone before the member says yes.
     The original message stays; the translation shows under it. The server keeps amounts, phone numbers,
     references and links out of what goes to Google, and refuses a translation that changed one. */
(function () {
  "use strict";
  var COOKIE = "chat_lang";
  var CONSENT = "flame_chat_translate_consent";
  var LANGS = ["en", "fil", "ceb"];
  var NAMES = { en: "English", tl: "Filipino", fil: "Filipino", ceb: "Bisaya", hil: "Hiligaynon", ilo: "Ilocano", war: "Waray" };
  var NOTE = { same: "chat.translate_same", unsafe: "chat.translate_unsafe", off: "chat.translate_off", limit: "chat.translate_limit", too_long: "chat.translate_too_long" };
  // English, so the screens read well before the word list arrives (and if it never does).
  var EN = {
    "chat.translate": "Translate", "chat.translate_label": "Translate this message", "chat.translating": "Translating…",
    "chat.translated_from": "Translated from {lang} by Google", "chat.translation_hide": "Hide translation",
    "chat.translate_failed": "Couldn't translate this message right now. The original is above.",
    "chat.consent_title": "Translate with Google?",
    "chat.consent_body": "To translate, {site} sends the words of this one message to Google Translate. Amounts, phone numbers, reference numbers, links and email addresses stay here and are not sent. Nothing else from this chat is sent.",
    "chat.consent_google": "Google says it does not use this text to train its translations. The original message stays as it is.",
    "chat.consent_once": "Translate this message", "chat.consent_always": "Always allow in business chats on this device", "chat.consent_cancel": "Not now",
    "chat.consent_forget": "Ask me before translating again", "chat.consent_forgotten": "We'll ask before translating again on this device.",
    "chat.lang_label": "Chat language", "chat.lang_en": "English", "chat.lang_fil": "Taglish", "chat.lang_ceb": "Bisaya",
    "chat.lang_hint": "Changes the words on chat screens and the language Translate uses. Your messages are sent exactly as you type them.",
    "chat.translate_note": "Translate works in business chats only. Personal chats are never sent to a translation service.",
    "chat.you": "You", "chat.send": "Send", "chat.your_message": "Your message", "chat.no_messages_yet": "No messages yet.", "chat.loading": "Loading…"
  };

  function readCookie() { var m = document.cookie.match(/(?:^|;\s*)chat_lang=(en|fil|ceb)\b/); return m ? m[1] : "en"; }
  var lang = readCookie();
  var words = null;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]; }); }
  function t(key, vars) {
    var s = (words && words[key]) || EN[key] || key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.split("{" + k + "}").join(String(vars[k])); });
    return s;
  }
  function load(l) {
    var keep = "nd_chat_words_" + l;
    try { var saved = sessionStorage.getItem(keep); if (saved) { words = JSON.parse(saved); return Promise.resolve(words); } } catch (e) { /* private mode */ }
    return fetch("/api/chat/words?lang=" + l).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (j && j.words) { words = j.words; try { sessionStorage.setItem(keep, JSON.stringify(j.words)); } catch (e) { /* full */ } }
      return words;
    }).catch(function () { return null; });
  }
  var ready = load(lang);
  function always() { try { return localStorage.getItem(CONSENT) === "always"; } catch (e) { return false; } }

  /** The button under someone else's message. kind: consult | quote | deal (the server knows which table). */
  function translateButton(kind, id) {
    if (!id) return "";
    return '<div class="nd-tr" data-nd-tr="' + esc(kind) + '" data-nd-tr-id="' + esc(id) + '"><p class="nd-tr-note" aria-live="polite"></p>'
      + '<button type="button" class="nd-tr-btn" data-nd-tr-go aria-label="' + esc(t("chat.translate_label")) + '"><span aria-hidden="true">🌐</span> ' + esc(t("chat.translate")) + "</button></div>";
  }

  /** English / Taglish / Bisaya, for the chat screens. */
  function picker() {
    return '<details class="nd-chat-lang"><summary><span><span aria-hidden="true">🌐</span> ' + esc(t("chat.lang_label")) + ": " + esc(t("chat.lang_" + lang)) + '</span><span aria-hidden="true">▾</span></summary>'
      + '<div class="nd-chat-lang-row" role="group" aria-label="' + esc(t("chat.lang_label")) + '">'
      + LANGS.map(function (l) { return '<button type="button" data-nd-chat-lang="' + l + '" aria-pressed="' + (l === lang) + '">' + esc(t("chat.lang_" + l)) + "</button>"; }).join("")
      + '</div><p class="nd-fr-hint">' + esc(t("chat.lang_hint")) + '</p><p class="nd-fr-hint">' + esc(t("chat.translate_note")) + "</p></details>";
  }

  function idle(box, noteKey) {
    box.innerHTML = '<p class="nd-tr-note" aria-live="polite"></p><button type="button" class="nd-tr-btn" data-nd-tr-go aria-label="' + esc(t("chat.translate_label")) + '"><span aria-hidden="true">🌐</span> ' + esc(t("chat.translate")) + "</button>";
    box.querySelector(".nd-tr-note").textContent = noteKey ? t(noteKey) : "";
  }
  function ask(box) {
    box.innerHTML = '<section class="nd-tr-box" role="dialog" aria-label="' + esc(t("chat.consent_title")) + '"><h3>' + esc(t("chat.consent_title")) + "</h3>"
      + "<p>" + esc(t("chat.consent_body", { site: "NegosyoDepot" })) + '</p><p class="nd-fr-hint">' + esc(t("chat.consent_google")) + "</p>"
      + '<button type="button" class="nd-fr-btn" data-nd-tr-once>' + esc(t("chat.consent_once")) + "</button>"
      + '<button type="button" class="nd-fr-btn nd-fr-btn-soft" data-nd-tr-always>' + esc(t("chat.consent_always")) + "</button>"
      + '<button type="button" class="nd-fr-link" data-nd-tr-cancel>' + esc(t("chat.consent_cancel")) + "</button></section>";
    var first = box.querySelector("button"); if (first) first.focus();
  }
  function run(box) {
    var btn = box.querySelector("[data-nd-tr-go]");
    if (btn) { btn.disabled = true; btn.textContent = t("chat.translating"); } else box.innerHTML = '<p class="nd-tr-note" aria-live="polite">' + esc(t("chat.translating")) + "</p>";
    fetch("/api/chat/translate", { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin",
      body: JSON.stringify({ kind: box.dataset.ndTr, id: box.dataset.ndTrId, target: lang, consent: true }) })
      .then(function (r) { return r.json().catch(function () { return null; }); })
      .then(function (j) {
        if (j && j.ok && j.same) return idle(box, NOTE.same);
        if (j && j.ok && typeof j.text === "string") {
          box.innerHTML = '<div class="nd-tr-box"><p class="nd-tr-from"></p><p class="nd-tr-text"></p><button type="button" class="nd-fr-link" data-nd-tr-hide>' + esc(t("chat.translation_hide")) + "</button>"
            + (always() ? '<button type="button" class="nd-fr-link" data-nd-tr-forget>' + esc(t("chat.consent_forget")) + "</button>" : "") + "</div>";
          box.querySelector(".nd-tr-from").textContent = t("chat.translated_from", { lang: NAMES[j.from] || String(j.from || "?").toUpperCase() });
          var p = box.querySelector(".nd-tr-text"); p.textContent = j.text; p.lang = lang === "fil" ? "fil" : lang;
          return;
        }
        idle(box, NOTE[j && j.code] || "chat.translate_failed");
      })
      .catch(function () { idle(box, "chat.translate_failed"); });
  }

  document.addEventListener("click", function (e) {
    var el = e.target.closest ? e.target : null;
    if (!el) return;
    var l = el.closest("[data-nd-chat-lang]");
    if (l) {
      lang = l.dataset.ndChatLang;
      document.cookie = COOKIE + "=" + lang + "; path=/; max-age=31536000; samesite=lax";
      ready = load(lang).then(function () { if (typeof window.page === "function") { var y = window.scrollY; window.page(); window.scrollTo(0, y); } });
      return;
    }
    var box = el.closest("[data-nd-tr]");
    if (!box) return;
    if (el.closest("[data-nd-tr-go]")) { if (always()) run(box); else ask(box); return; }
    if (el.closest("[data-nd-tr-once]")) { run(box); return; }
    if (el.closest("[data-nd-tr-always]")) { try { localStorage.setItem(CONSENT, "always"); } catch (x) { /* private mode */ } run(box); return; }
    if (el.closest("[data-nd-tr-cancel]") || el.closest("[data-nd-tr-hide]")) { idle(box); return; }
    if (el.closest("[data-nd-tr-forget]")) { try { localStorage.removeItem(CONSENT); } catch (x) { /* private mode */ } idle(box, "chat.consent_forgotten"); }
  });

  window.NDChat = { t: t, get lang() { return lang; }, get ready() { return ready; }, translateButton: translateButton, picker: picker };
})();
