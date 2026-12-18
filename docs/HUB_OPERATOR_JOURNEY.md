# Micro-Fulfillment Hub Operator journey

Status: local/staging implementation only. Production is unchanged.

## Private applicant journey

The existing `#/fulfillmentbymsmes/hubs` route now provides a six-step signed-in workflow that reuses authorized FLAME PH projections and the existing fulfillment application model. It captures facility control, exact private and public-safe locations, requested coverage, hours, private capacity bands, storage, equipment, staffing, receiving, quality checks, pick-pack, dispatch, inventory controls, returns, safety, exclusions, service commitments, escalation contacts, and pilot evidence.

Drafts are progressive and server-confirmed. Submission produces a private reference and the `submitted` status; it never grants approval. Applicant status exposes applicant-safe review notes and coverage history without exposing reviewer-private notes.

## Coverage lifecycle

Coverage uses append-only lifecycle events: `requested`, `reviewed`, `approved`, `temporarily_unavailable`, `suspended`, and `expired`. Selecting a city, municipality, province, region, multi-region, or national level creates only a request. Approved hub operators may pause and restore availability without erasing approval history. Reviewer decisions control approval, suspension, and expiry.

## Review and public profile

Only explicitly assigned reviewers can open private facility details, request one-minute signed evidence access, and record decisions. Approval creates a reviewed public capability profile containing only public-safe location, approved coverage, hours summary, storage and equipment summary, reviewed services, safety summary, exclusions, and current availability.

Public API responses never contain exact addresses, evidence paths or documents, private capacity bands, staffing details, escalation contacts, or reviewer-private notes.

## Product and operations boundary

After approval, the hub can request eligible MarketplacePH projection SKUs for display shelves, showroom use, or fulfillment stock. Each request records quantity, intended use, display/storage capacity, packaging/storage requirements, requested dates, proposed terms, immutable catalog/price/inventory versions, and a price snapshot.

No reservation is created until the brand owner accepts. Acceptance creates only `pending_source_acceptance`, still subject to MarketplacePH inventory authority. Hubs cannot alter product master data, commercial prices, publication state, or sellable stock.

The hub workspace exposes reservations, custody ledger events, critical-stock thresholds, inbound/outbound shipments and handoffs, receipt exceptions, fees, external-payment confirmations, reconciliation, documents, notifications, and messages. Approved hubs can record accepted receipts/exceptions, set thresholds, and message transaction parties through server-authorized routes.

## Security and verification

- New private and reviewer tables use RLS and no browser write grants.
- Product requests, review decisions, public publishing, thresholds, and ledger events are server-orchestrated.
- Evidence bytes remain in the private bucket; signed URLs expire after 60 seconds and access is audited.
- Inventory ledger rows are append-only; corrections require compensating events.
- `202611300001_hub_operator_journey.sql` is additive and has a matching rollback script.

Local verification commands:

- `npm run test:hub-operator`
- `npm run test:hub-operator-api-local`
- `npm run test:db-local`
- `npm run test:routes`
- `npm run build`

The local API test uses synthetic records and resets the local Supabase project when it finishes. It must never be pointed at a hosted or production project.
