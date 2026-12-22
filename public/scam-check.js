/*
 * Payment-scam warning for conversations (FLAME PH Chat, Phase 1; same rule as flameph.org src/lib/scam-check.ts).
 * The most common scam on MSME marketplaces is someone asking for payment outside the official record: a GCash or
 * Maya number, a bank account, "bayad muna", or a one-time code. When a message from the OTHER side looks like that,
 * a short warning shows under it. Nothing is blocked or reported; the member decides.
 *   window.NDScam.hint(text)  -> "secret" | "payment" | null
 *   window.NDScam.note(text)  -> warning HTML (or "") to put right after the message
 */
(() => {
  const MOBILE = /(?:^|[^\d])(?:\+?63|0)[\s-]?9\d{2}[\s-]?\d{3}[\s-]?\d{4}(?!\d)/;
  const LONG_NUMBER = /(?:^|[^\d])\d(?:[\s-]?\d){9,15}(?!\d)/;
  const MONEY_WORDS = /\b(g-?cash|maya|paymaya|gotyme|bdo|bpi|metrobank|landbank|unionbank|security\s?bank|palawan|cebuana|western\s?union|remit+ance|bank\s?(?:account|transfer|details)|account\s?(?:number|no\.?|name)|acct\.?\s?(?:no\.?|number))\b/i;
  const PAY_FIRST = /\b(bayad\s?muna|pay\s?first|pay\s?in\s?advance|advance\s?payment|full\s?payment\s?first|down\s?-?payment|reservation\s?fee|send\s?(?:the\s?)?payment|padala\s?(?:muna|na\s?lang)|deposit\s?(?:first|muna))\b/i;
  const SECRETS = /\b(otp|one[\s-]?time\s?(?:pin|password|code)|verification\s?code|pin\s?code|cvv)\b|\b(?:send|give|share|ibigay|ipadala|i-send|pasa)\b.{0,30}\bpassword\b/i;
  const TEXT = {
    payment: "Be careful: agree on payment only through the official quote, order or deal record on NegosyoDepot, and check who owns a GCash, Maya or bank account before you send money.",
    secret: "Never share a one-time code (OTP), PIN, CVV or password with anyone. NegosyoDepot and real businesses never ask for these.",
  };
  function hint(text) {
    const t = String(text || "").slice(0, 4000);
    if (!t) return null;
    if (SECRETS.test(t)) return "secret";
    if (PAY_FIRST.test(t)) return "payment";
    if (MONEY_WORDS.test(t) && (MOBILE.test(t) || LONG_NUMBER.test(t))) return "payment";
    return null;
  }
  const note = (text) => {
    const h = hint(text);
    return h ? `<p class="nd-scam-note" role="note"><span aria-hidden="true">⚠️</span> ${TEXT[h]}</p>` : "";
  };
  window.NDScam = { hint, note, TEXT };
})();
