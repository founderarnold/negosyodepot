import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { marketplaceSignature, verifyMarketplaceSignature } from "../lib/integrations/marketplace.ts";

const before = process.env.INTEGRATION_EVENT_SIGNING_SECRET;
try {
  process.env.INTEGRATION_EVENT_SIGNING_SECRET = "synthetic-integration-signing-secret-32-bytes-minimum";
  const timestamp = String(Math.floor(Date.now() / 1000));
  const eventId = "marketplace-event-0001";
  const body = JSON.stringify({ type: "marketplace.catalog.upserted", aggregateId: "listing-001", aggregateVersion: 4 });
  const signature = marketplaceSignature(timestamp, eventId, body);
  assert.match(signature, /^[0-9a-f]{64}$/);
  assert.equal(verifyMarketplaceSignature(timestamp, eventId, body, signature), true);
  assert.equal(verifyMarketplaceSignature(timestamp, eventId, `${body} `, signature), false);
  assert.equal(verifyMarketplaceSignature(timestamp, `${eventId}-other`, body, signature), false);
  assert.equal(verifyMarketplaceSignature(String(Number(timestamp) - 301), eventId, body, signature), false);
  assert.equal(verifyMarketplaceSignature(timestamp, "short", body, signature), false);
  assert.equal(verifyMarketplaceSignature(timestamp, eventId, body, "not-a-signature"), false);

  const migration = readFileSync("supabase/migrations/202612070001_security_integration_reservations.sql", "utf8");
  assert.match(migration, /for update/i, "reservation decision must lock the authoritative row");
  assert.match(migration, /source_event_id/i, "reservation decision must retain a replay identifier");
  assert.match(migration, /revoke all on function public\.apply_marketplace_reservation_decision/i, "reservation decision must not be browser-callable");
  assert.match(migration, /revoke all on function public\.consume_security_rate_limit/i, "rate-limit counter must not be browser-callable");
  for (const route of [
    "app/api/fulfillment/identity/route.ts",
    "app/api/fulfillment/applications/route.ts",
    "app/api/fulfillment/brand-owner/route.ts",
    "app/api/fulfillment/hub-operator/route.ts",
    "app/api/fulfillment/logistics/route.ts",
    "app/api/fulfillment/b2b-directory/route.ts",
    "app/api/fulfillment/admin/route.ts",
    "app/api/profile-sync/route.ts",
    "app/api/business-acquisitions/route.ts",
  ]) {
    const source = readFileSync(route, "utf8");
    const post = source.slice(source.indexOf("export async function POST"));
    assert.match(post, /await enforceMutationRateLimit/, `${route} POST must enforce shared mutation throttling`);
  }
} finally {
  if (before === undefined) delete process.env.INTEGRATION_EVENT_SIGNING_SECRET;
  else process.env.INTEGRATION_EVENT_SIGNING_SECRET = before;
}

console.log("Security integration tests passed: signed-event tamper/replay-window checks, server-only reservation contracts, and mutation throttling coverage.");
