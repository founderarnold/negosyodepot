// Owner 24 Dec 2026: write down every chat report to FLAME PH that fails, and why.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../lib/inbox-server.ts", import.meta.url), "utf8");
assert.ok(!/hubCall\("\/api\/ecosystem\/chat-threads"[^\n]*threads: (rows|addChatRows)/.test(src), "all chat reports go through sendChatRows");
assert.match(src, /if \(problem\) console\.error\(problem\)/);
const fn = src.slice(src.indexOf("export function chatReportProblem"));
assert.doesNotMatch(fn, /title|other|name/i, "the log line never has names or titles");
console.log("chat-report-failures: all checks passed");
