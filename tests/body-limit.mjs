import assert from "node:assert/strict";
import { bodyWithinLimit, readJsonBodyLimited } from "../lib/fulfillment/body-limit.ts";

const valid = await readJsonBodyLimited(new Request("https://example.test", {
  method: "POST",
  body: JSON.stringify({ token: "test" }),
}), 64);
assert.deepEqual(valid, { ok: true, value: { token: "test" } });

const declared = await readJsonBodyLimited(new Request("https://example.test", {
  method: "POST",
  headers: { "content-length": "100" },
  body: "{}",
}), 8);
assert.deepEqual(declared, { ok: false, error: "request_too_large" });

const streamed = await readJsonBodyLimited(new Request("https://example.test", {
  method: "POST",
  duplex: "half",
  body: new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("12345"));
      controller.enqueue(new TextEncoder().encode("67890"));
    },
  }),
}), 8);
assert.deepEqual(streamed, { ok: false, error: "request_too_large" });

const malformed = await readJsonBodyLimited(new Request("https://example.test", {
  method: "POST",
  body: "{not-json}",
}), 64);
assert.deepEqual(malformed, { ok: false, error: "invalid_json" });

const bodyless = await bodyWithinLimit(new Request("https://example.test", { method: "POST" }), 8);
assert.equal(bodyless, true);
const ignoredLargeBody = await bodyWithinLimit(new Request("https://example.test", {
  method: "POST",
  body: "123456789",
}), 8);
assert.equal(ignoredLargeBody, false);

console.log("Body limit tests passed: valid, declared oversized, streamed oversized, and malformed requests.");
