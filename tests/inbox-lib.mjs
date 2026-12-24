// Checks the Inbox rules (lib/inbox.ts) without a network: filters, labels, and the FLAME PH alert, which must never
// carry the message itself. Also checks that every route that writes a conversation sends the alerts afterwards.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const js = stripTypeScriptTypes(readFileSync(new URL("../lib/inbox.ts", import.meta.url), "utf8"));
const I = await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
const ID = "22222222-2222-4222-8222-222222222222";
const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "33333333-3333-4333-8333-333333333333";

// ---- Filters ----
const t = (kind, extra = {}) => ({ thread_kind: kind, thread_id: ID, side: "buying", unread: 0, has_offer: false, last_at: "2026-12-20T00:00:00Z", ...extra });
assert.equal(I.matches(t("franchise_lead"), "inquiries", "all"), true);
assert.equal(I.matches(t("service_consult"), "inquiries", "all"), true, "consults count as inquiries");
assert.equal(I.matches(t("supplier_request"), "rfqs", "all"), true);
assert.equal(I.matches(t("requirement_quote"), "quotes", "all"), true);
assert.equal(I.matches(t("deal_room", { has_offer: true }), "offers", "all"), true);
assert.equal(I.matches(t("deal_room"), "offers", "all"), false, "a deal room without an offer is not under Offers");
assert.equal(I.matches(t("deal_room"), "deals", "all"), true);
assert.equal(I.matches(t("deal_room"), "unread", "all"), false);
assert.equal(I.matches(t("deal_room", { unread: 2 }), "unread", "all"), true);
assert.equal(I.matches(t("deal_room"), "all", "selling"), false, "side filter");
assert.equal(I.matches(t("deal_room", { side: "selling" }), "all", "selling"), true);

// ---- Labels ----
for (const e of Object.keys(I.EVENTS)) assert.ok(I.eventLabel(e) && I.alertTitle(e), e);
assert.equal(I.eventLabel("stage_call"), "Moved to: Discovery call");
assert.equal(I.alertTitle("stage_signed"), "Update on your franchise inquiry");
assert.equal(I.eventLabel("unknown_thing"), "Update");
// The SQL triggers and the labels use the same event names.
const sql = readFileSync(new URL("../supabase/migrations/20261224000001_inbox.sql", import.meta.url), "utf8");
// Every event the database writes (literal names, plus the status-based ones) has a label.
const literal = [...sql.matchAll(/'([a-z]+(?:_[a-z]+)*)'(?:,\s*(?:new|r|q|c)\.(?:owner|buyer|client)_subject|,\s*r\.(?:owner|buyer)_subject)/g)].map((m) => m[1]).filter((e) => e !== "buying" && e !== "selling");
const prefixed = [...sql.matchAll(/'([a-z]+_)' \|\| new\.status/g)].map((m) => m[1]);
assert.ok(literal.length >= 10 && prefixed.length >= 4, "found the events in the migration");
for (const e of literal) assert.ok(I.EVENTS[e], `event ${e} from the database has a label`);
for (const [prefix, statuses] of [["deal_", ["approved", "declined"]], ["offer_", ["accepted", "declined"]], ["rfq_", ["answered", "declined"]], ["quote_", ["accepted", "not_chosen"]], ["consult_", ["agreed", "declined"]]])
  for (const st of statuses) assert.ok(I.EVENTS[prefix + st], `${prefix}${st} has a label`);

// ---- The FLAME PH alert ----
const a = I.alertFor({ id: 42, recipient: OTHER, event: "quote", thread_kind: "requirement_quote", thread_id: ID.toUpperCase(), title: "  Bulk   coffee beans " }, ME);
assert.deepEqual(a, {
  sub: OTHER, from: ME, ref: "nd-inbox-42", title: "New quote on your buying requirement",
  text: "On “Bulk coffee beans”. Open NegosyoDepot to read it.", path: `/#/inbox/requirement_quote/${ID}`,
});
assert.match(a.ref, /^[A-Za-z0-9:_-]{8,100}$/, "ref fits FLAME PH's rule");
assert.ok(a.path.length <= 80, "path fits FLAME PH's /go rule");
assert.equal(I.alertFor({ id: 1, recipient: OTHER, event: "offer", thread_kind: "deal_room", thread_id: ID, title: "Visit www.example.com now" }, ME).text,
  "Open NegosyoDepot to read it.", "a listing title that looks like a link is left out");
assert.equal(I.alertFor({ id: 1, recipient: OTHER, event: "offer", thread_kind: "nope", thread_id: "x", title: "" }, ME).path, "/#/inbox");
assert.ok(!("body" in a) && !("message" in a), "no message field");

assert.equal(I.alertOutcome("added"), "sent");
assert.equal(I.alertOutcome("duplicate"), "sent");
for (const r of ["invalid", "off", "unknown_member", "skipped", "limited"]) assert.equal(I.alertOutcome(r), "skipped", r);
for (const r of ["failed", undefined, null, "weird"]) assert.equal(I.alertOutcome(r), "failed", String(r));

// ---- Every route that writes a conversation sends alerts afterwards ----
const routes = ["franchise/leads", "requirements", "requirements/quotes", "requirements/messages", "sale/rooms", "sale/rooms/[id]", "services/consults", "services/messages", "supplier/requests"];
for (const r of routes) {
  const src = readFileSync(new URL(`../app/api/${r}/route.ts`, import.meta.url), "utf8");
  const writers = (src.match(/export async function (POST|PATCH)/g) || []).length;
  assert.equal((src.match(/after\(\(\) => (?:Promise\.all\(\[)?sendInboxAlerts\(ctx\.cfg, ctx\.sub\)/g) || []).length, writers, `${r}: every POST/PATCH sends alerts`);
  assert.equal((src.match(/sendPointEvents\(ctx\.cfg, ctx\.sub\)/g) || []).length, writers, `${r}: every POST/PATCH sends point events`);
}
const server = readFileSync(new URL("../lib/inbox-server.ts", import.meta.url), "utf8");
assert.match(server, /^import "server-only";/, "alerts are sent from the server only");
assert.match(server, /hubCall<[^>]+>\("\/api\/ecosystem\/site-alerts", "site-alert", \{ alerts \}/);
assert.match(server, /\/rpc\/take_inbox_alerts/);
assert.match(server, /\/rpc\/finish_inbox_alerts/);

console.log("inbox-lib: all checks passed");

// ---- One inbox on FLAME PH (Phase 2): rows carry no message text and no names ----
{
  const own = I.ownChatRows([
    { thread_kind: "deal_room", thread_id: ID, side: "selling", title: "Kape stall www.x.com", unread: 3, last_at: "2026-12-20T00:00:00Z" },
    { thread_kind: "bogus", thread_id: ID, side: "buying", title: "x", unread: 1, last_at: "2026-12-20T00:00:00Z" },
  ], ME);
  assert.equal(own.length, 1, "unknown kinds are left out");
  assert.deepEqual(own[0], { sub: ME, ref: `deal_room:${ID}`, kind: "deal_room", title: "Deal room", path: `/#/inbox/deal_room/${ID}`, business: true, unread: 3, last_at: "2026-12-20T00:00:00.000Z" });
  const add = I.addChatRows([
    { recipient: OTHER, thread_kind: "supplier_request", thread_id: ID, title: "Coffee beans 10kg" },
    { recipient: OTHER, thread_kind: "supplier_request", thread_id: ID, title: "Coffee beans 10kg" },
    { recipient: ME, thread_kind: "supplier_request", thread_id: ID, title: "Coffee beans 10kg" },
  ], new Date("2026-12-22T00:00:00Z"));
  assert.equal(add.length, 2, "one row per member and conversation");
  assert.equal(add[0].unread, 2);
  assert.equal(add[0].add, true);
  assert.equal(add[0].title, "Coffee beans 10kg");
  for (const r of [...own, ...add]) assert.ok(!("body" in r) && !("other" in r), "no message text, no names");
  const route = readFileSync(new URL("../app/api/inbox/route.ts", import.meta.url), "utf8");
  assert.match(route, /after\(\(\) => syncOwnChats\(ctx\.cfg, ctx\.sub\)\)/, "marking read updates FLAME PH");
  const server = readFileSync(new URL("../lib/inbox-server.ts", import.meta.url), "utf8");
  // 24 Dec 2026: chat reports go through sendChatRows, which also logs any that did not arrive.
  assert.match(server, /sendChatRows\(addChatRows\(delivered\)\)/);
  assert.match(server, /hubCall<[^\n]*>\("\/api\/ecosystem\/chat-threads", "chat-thread", \{ threads: rows \}/);
}
console.log("one inbox rows: ok");

// Replying counts as reading (owner, 23 Dec 2026): the member's own action clears their unread here and on FLAME PH.
{
  const server = readFileSync(new URL("../lib/inbox-server.ts", import.meta.url), "utf8");
  const alerts = server.slice(server.indexOf("export async function sendInboxAlerts"), server.indexOf("type Own ="));
  assert.match(alerts, /await syncOwnChats\(cfg, sub\);/, "after this member acts, their own exact counts go to FLAME PH");
  assert.ok(alerts.indexOf("if (!rows.length) return;") < alerts.indexOf("await syncOwnChats(cfg, sub);"), "only when they really did something");
  const sql = readFileSync(new URL("../supabase/migrations/20261227000001_inbox_reply_counts_read.sql", import.meta.url), "utf8").replace(/--.*$/gm, "");
  assert.match(sql, /create or replace view public\.my_inbox\s+with \(security_invoker = true\)/);
  assert.match(sql, /greatest\(coalesce\(r\.read_at, '-infinity'::timestamptz\),\s+coalesce\(m\.mine_at, '-infinity'::timestamptz\)\)/);
  assert.doesNotMatch(sql, /disable row level security|drop |grant |revoke |delete from|alter table/i);
  const back = readFileSync(new URL("../supabase/rollbacks/20261227000001_inbox_reply_counts_read.rollback.sql", import.meta.url), "utf8");
  assert.doesNotMatch(back, /mine_at/);
}
console.log("replying counts as reading: ok");
