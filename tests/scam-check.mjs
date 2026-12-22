// FLAME PH Chat, Phase 1 (owner said yes 23 Dec 2026): a warning under messages from the other side that ask for
// payment outside the official record, or for a code. Same rule as flameph.org. Runs public/scam-check.js in a sandbox.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const ctx = { window: {} };
vm.runInNewContext(read("public/scam-check.js"), ctx);
const S = ctx.window.NDScam;

for (const t of ["Bayad muna po bago ko ipadala", "Need advance payment po", "GCash 0917 123 4567 po", "BDO account number 001234567890", "Reservation fee 5,000"])
  assert.equal(S.hint(t), "payment", t);
for (const t of ["Pakisend po yung OTP", "Ano yung CVV ng card mo?", "Give me your password para ma-setup ko"]) assert.equal(S.hint(t), "secret", t);
for (const t of ["Can you quote 300 pcs?", "Delivery to Laguna every Tuesday", "Call me at 0917 123 4567", "I forgot my password", "", null])
  assert.equal(S.hint(t), null, String(t));
assert.match(S.note("Bayad muna"), /class="nd-scam-note" role="note"/);
assert.equal(S.note("Hello"), "");

// Shown only under the OTHER side's words, in every conversation screen.
assert.match(read("public/requirements.js"), /m\.author_side === mine \? "" : \(window\.NDScam \? window\.NDScam\.note\(m\.body\)/);
assert.match(read("public/services.js"), /m\.author_side === mine \? "" : \(window\.NDScam \? window\.NDScam\.note\(m\.body\)/);
assert.match(read("public/franchise.js"), /window\.NDScam\.note\(l\.message\)/);
assert.match(read("public/franchise-buyer.js"), /window\.NDScam\.note\(l\.reply\)/);
assert.match(read("public/supplier.js"), /window\.NDScam\.note\(r\.message\)/);
assert.match(read("public/supplier.js"), /mine \? \(window\.NDScam \? window\.NDScam\.note\(r\.reply\)/);
assert.match(read("public/sale.js"), /q\.side === me \? "" : \(window\.NDScam/);
assert.match(read("public/sale.js"), /a\.side === me \? "" : \(window\.NDScam/);
assert.match(read("scripts/build-bundles.mjs"), /"scam-check\.js", "franchise\.js"/);
console.log("scam-check: ok");
