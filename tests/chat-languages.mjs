// FLAME PH Chat, Phase 6: chat words in English, Taglish and Bisaya (MarketplacePH's word file, shared by the four
// sites), the chat language picker, and the opt-in Translate button (public/chat-language.js, app/api/chat/*).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { stripTypeScriptTypes } from "node:module";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const core = await import(`data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(read("lib/chat-translate.ts"))).toString("base64")}`);
const words = JSON.parse(read("lib/chat-words.json"));
const holes = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();

// ---- Words ----
const keys = Object.keys(words.en);
assert.ok(keys.length >= 180);
for (const l of ["fil", "ceb"]) assert.deepEqual(Object.keys(words[l]).sort(), [...keys].sort(), l);
for (const k of keys) for (const l of ["fil", "ceb"]) assert.equal(holes(words[l][k]), holes(words.en[k]), `${l} ${k}`);
assert.equal(words.en["chat.placeholder"], "Type a message", "MarketplacePH's own English");
assert.equal(words.ceb["chat.qr1"], "Naa pa ba ni?");

// ---- Translate keeps amounts, numbers, references and links ----
const msg = "Pila ang 3 ka kahon? ₱1,500.50 ra? GCash 0917 123 4567, ref ORD-2026-0042. https://negosyodepot.com/x sales@shop.ph";
const pieces = core.protectedRanges(msg).map(([a, b]) => msg.slice(a, b));
assert.deepEqual(pieces, ["3", "₱1,500.50", "0917 123 4567", "ORD-2026-0042", "https://negosyodepot.com/x", "sales@shop.ph"]);
const kept = core.keepSafe(msg);
assert.doesNotMatch(kept.text.replace(/\[\[\d+\]\]/g, ""), /\d/, "no digit leaves the site");
assert.equal(core.putBack(kept.text.replace("[[4]]", ""), kept.pieces), null, "a lost reference means no translation");
const google = (change) => async (_u, init) => new Response(JSON.stringify({ data: { translations: [{ translatedText: change(JSON.parse(init.body).q), detectedSourceLanguage: "ceb" }] } }));
const ok = await core.translateText(msg, "en", "k", { fetchImpl: google((h) => h.replace("Pila ang", "How much for")) });
assert.equal(ok.ok, true);
for (const p of pieces) assert.ok(ok.text.includes(p), p);
assert.deepEqual(await core.translateText(msg, "en", "k", { fetchImpl: google((h) => h.replace('<span translate="no" class="notranslate">[[2]]</span>', "1500")) }), { ok: false, code: "unsafe" });
assert.deepEqual(await core.translateText("Salamat", "en", undefined), { ok: false, code: "off" });

// ---- Server: read as the member (row level security), business conversations only, yes first ----
const route = read("app/api/chat/translate/route.ts");
assert.match(route, /context\(req, \{ member: true \}\)/);
assert.match(route, /if \(!ctx\.sub\) return/);
assert.match(route, /\{ subject: ctx\.sub \}/, "the database is asked as the member");
assert.doesNotMatch(route.replace(/^\/\/.*$/gm, ""), /service_role|SERVICE_ROLE|serviceKey/i);
assert.match(route, /b\.consent !== true/);
assert.match(route, /consult: "service_consult_messages",\n  quote: "requirement_messages",\n  deal: "deal_messages",/);
assert.match(read("app/api/chat/words/route.ts"), /isChatLang\(l\) \? l : "en"/);

// ---- Browser: asks before sending, keeps the original, shows Google's text as text (never as HTML) ----
const ui = read("public/chat-language.js");
assert.match(ui, /if \(el\.closest\("\[data-nd-tr-go\]"\)\) \{ if \(always\(\)\) run\(box\); else ask\(box\); return; \}/);
assert.match(ui, /p\.textContent = j\.text/);
assert.doesNotMatch(ui, /innerHTML = [^;]*j\.text/);
assert.match(read("public/chat-language.css"), /min-height:48px/);
for (const [f, kind] of [["public/services.js", "consult"], ["public/requirements.js", "quote"], ["public/sale.js", "deal"]]) {
  assert.ok(read(f).includes(`translateButton("${kind}"`), f);
}
const bundle = read("scripts/build-bundles.mjs");
assert.match(bundle, /"franchise-buyer\.js", "chat-language\.js", "sale\.js"/);
assert.match(bundle, /"chat-language\.css"/);

// ---- The same files as on the other three sites ----
const sha = (s) => createHash("sha256").update(s).digest("hex").slice(0, 12);
assert.equal(sha(read("lib/chat-words.json")), "fd80afe883ea");
assert.equal(sha(read("lib/chat-translate.ts")), "97b57241c432");
assert.match(read("lib/chat-translate.ts"), /The same file is in flameph-web2, marketplaceph, managerspizza and negosyodepot/);
console.log(`chat languages ok (words ${sha(read("lib/chat-words.json"))}, core ${sha(read("lib/chat-translate.ts"))})`);
