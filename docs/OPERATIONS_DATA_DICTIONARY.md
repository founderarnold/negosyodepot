# Operations data dictionary

All IDs are immutable UUIDs unless explicitly labeled as an external text ID. Timestamps are timezone-aware. Public and private fields are separated.

| Domain | Tables | Ownership and important controls |
|---|---|---|
| Identity and consent | `ecosystem_identity_links`, `ecosystem_organization_links`, `profile_sync_consents`, `profile_sync_runs`, `profile_field_projections`, `field_sync_conflicts` | FLAME PH stable subject/org IDs; no email-only linking. Consent is versioned and append-oriented. Projection writes are server-only. |
| Applications and review | `fulfillment_applications`, capability tables, `application_evidence`, `application_review_assignments` | NegosyoDepot-owned. Review access requires an explicit active assignment and scope. Evidence bucket is private. |
| Catalog projection | `marketplace_catalog_projections`, `marketplace_catalog_private`, `marketplace_sku_links` | MarketplacePH IDs/versions are authoritative. Anonymous reads require published, approved, non-stale records. Private sync metadata is never public. |
| Fulfillment work | `fulfillment_transactions`, parties, assignments, status history, display requests, forwarding instructions | NegosyoDepot system of record for fulfillment operations. Party/assignee access is transaction-bound. |
| Stock operations | `custody_locations`, `inventory_reservations`, reservation history, `fulfillment_allocations`, `inventory_ledger`, `stock_thresholds` | Quantities are operational reservation/custody movements, not a second sellable-stock total. Ledger and histories are append-only. |
| Pricing and fees | `fee_schedules`, `fee_schedule_lines`, `transaction_fee_line_items` | Transaction lines snapshot the agreed schedule/version and amount; they do not change MarketplacePH commercial price authority. |
| Shipping | `shipments`, status history, `shipment_handoffs` | Tracks dispatch, custody handoff, proof references, and exceptions. Histories are append-only. |
| External payments | `payment_declarations`, confirmations, reconciliation | References and reconciles external payment declarations. No credentials, card data, wallet custody, or platform money movement. |
| Collaboration | `transaction_messages`, `transaction_notifications`, disputes and history | Transaction-linked only. Members can create bounded messages/disputes; server/review workflows manage status. |
| Documents | `fulfillment_documents`, `fulfillment_document_versions` | Versioned metadata points to private objects; access follows the transaction. |
| Integration | `integration_outbox`, `integration_inbox` | Idempotent event IDs, versions, retry counters, dead-letter state, and privacy-safe payload discipline. |

Exact columns, checks, foreign keys, indexes, policies, and grants are authoritative in the two migration files. The schema contains no fake production partner, accreditation, inventory, or payment data.
