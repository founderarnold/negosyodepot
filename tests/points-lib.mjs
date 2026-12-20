// Checks the points rules (lib/points.ts) without a network: what goes to FLAME PH, what is kept of its answer, what
// reaches the browser, the invite link, and that every route that changes a conversation sends point events afterwards.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { stripTypeScriptTypes } from "node:module";

const js = stripTypeScriptTypes(readFileSync(new URL("../lib/points.ts", import.meta.url), "utf8"));
const P = await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
const SUB = "11111111-1111-4111-8111-111111111111";

// ---- Events sent to FLAME PH ----
assert.deepEqual(P.toPointEvent({ id: 1, event_type: "deal_confirmed", source_id: "do:x", idem_key: "nd:pt:deal:do:x:buyer", action: "earn", voids: null }, SUB),
  { key: "nd:pt:deal:do:x:buyer", sub: SUB, type: "deal_confirmed", source: "do:x" });
assert.deepEqual(P.toPointEvent({ id: 2, event_type: "deal_confirmed", source_id: "do:x", idem_key: "nd:pt:deal:do:x:buyer:void", action: "void", voids: "nd:pt:deal:do:x:buyer" }, SUB),
  { key: "nd:pt:deal:do:x:buyer", sub: SUB, void: true }, "a void names the key it takes back");

// ---- FLAME PH's answers ----
assert.deepEqual(P.pointOutcome("added", 20), { result: "added", points: 20 });
assert.deepEqual(P.pointOutcome("capped", 20), { result: "capped", points: 0 }, "only added events carry points");
assert.deepEqual(P.pointOutcome("weird", 20), { result: "failed", points: 0 }, "unknown answers are tried again");
assert.deepEqual(P.pointOutcome(undefined, undefined), { result: "failed", points: 0 }, "no answer is tried again");
assert.equal(P.pointOutcome("added", 999999).points, 1000);

// ---- What reaches the browser ----
const clean = P.cleanPoints({ found: true, balance: 245, earned: 265, fromSite: 75, code: "FP-000123", email: "x@example.com",
  level: { name: "Ka-FLAME Bronze", step: 2, of: 5, next: "Ka-FLAME Silver", toNext: 35, min: 100, nextMin: 300 } });
assert.equal(clean.balance, 245);
assert.equal(clean.level.progress, 83);
assert.equal(clean.invite, "https://www.negosyodepot.com/?ref=FP-000123");
assert.equal(clean.redeem, "https://www.flameph.org/account/rewards");
assert.equal("email" in clean, false, "nothing beyond the listed fields");
assert.equal(P.cleanPoints({ found: false }), null);
assert.equal(P.cleanPoints(null), null);
assert.equal(P.cleanPoints({ found: true, code: "<script>", level: {} }).invite, null, "odd member codes are dropped");
assert.equal(P.cleanPoints({ found: true, earned: 5000, level: { name: "Ka-FLAME Platinum", min: 1500, nextMin: null } }).level.progress, 100);

// ---- Invite links ----
assert.equal(P.validRef("fp-12"), true);
assert.equal(P.validRef("FP-12;drop"), false);
assert.equal(P.inviteLink("evil"), null);

// ---- Every route that sends inbox alerts also sends point events ----
const walk = (dir) => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const routes = walk("app/api").filter((f) => f.endsWith("route.ts"));
for (const f of routes) {
  const src = readFileSync(f, "utf8");
  const alerts = (src.match(/sendInboxAlerts\(ctx\.cfg, ctx\.sub\)/g) || []).length;
  const points = (src.match(/sendPointEvents\(ctx\.cfg, ctx\.sub\)/g) || []).length;
  assert.equal(points, alerts, `${f}: every after() that sends alerts also sends point events`);
}
const start = readFileSync("app/auth/flame/start/route.ts", "utf8");
assert.match(start, /validRef\(ref\)/, "only real member codes are passed to flameph.org's join page");
console.log("points-lib: ok");
