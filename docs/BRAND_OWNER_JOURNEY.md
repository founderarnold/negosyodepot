# MSME Brand Owner journey

Status: local/staging implementation only. Nothing in this package changes production.

## User journey

The signed-in route is `#/fulfillmentbymsmes/brands` (with the existing direct-path redirect preserved). It provides:

1. A read-only preview of authorized FLAME PH profile projections.
2. A five-step progressive NegosyoDepot application with saved draft, reference number, review, submission, and status tracking.
3. Private readiness-evidence upload for PDF, JPEG, PNG, and WebP files up to 10 MB.
4. A MarketplacePH handoff that reads authorized catalog/SKU projections and never recreates retail catalog or consumer-order ownership.
5. Brand-to-hub proposals and a dashboard for proposals, reservations, shipments, handoffs, receipts/discrepancies, thresholds, fees, external-payment records, versioned documents, and messages.

Submission sets the application to `submitted`. It never grants `approved_for_pilot` or `accredited`; those remain reviewer-controlled states.

## Ownership and safety boundaries

- FLAME PH owns identity and master-profile fields. They are previewed as read-only.
- MarketplacePH owns listing/SKU identity, descriptions, images, commercial price, publication state, and sellable-stock versions.
- NegosyoDepot owns the fulfillment application, hub proposal, reservation/custody workflow, shipments, operational inventory ledger, fees, external-payment declarations/confirmations, documents, and messages.
- A proposal creates no reservation. A hub organization must explicitly accept it; acceptance creates only `pending_source_acceptance`, still subject to the projected MarketplacePH inventory version.
- Browser roles cannot write draft pointers, proposals, reservations, ledger entries, or confirmations directly. Mutations pass through authenticated, same-origin server routes.
- Evidence remains in the private bucket and is exposed only through authorized metadata paths.

## Additive data changes

Migration `202611290002_brand_owner_journey.sql` adds the normalized draft pointer, missing brand-readiness fields, immutable source/price/inventory snapshots, hub response states, and proposal idempotency. The matching rollback is `202611290002_brand_owner_journey_rollback.sql`.

## Local verification

- `npm run test:brand-owner` — responsive 390/1280 px UI, accessibility, confirmation timing, FLAME preview, non-approval wording, and Marketplace snapshots.
- `npm run test:brand-owner-api-local` — real local API/database flow through draft, submit, proposal, hub acceptance, and delayed reservation.
- `npm run test:db-local` — migration reset, structural protections, RLS isolation, and blocked browser writes.
- `npm run test:routes` — preserved public route contract.
- `npm run build` — optimized production compilation and type validation.

Use synthetic data only. Apply the migration only to the isolated staging project after its backup is confirmed. Roll back application code first, then run the matching rollback migration if no staging records depend on the added fields or draft table.
