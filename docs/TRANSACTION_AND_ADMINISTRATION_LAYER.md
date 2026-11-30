# Fulfillment transaction and scoped administration layer

This local/staging implementation keeps MarketplacePH authoritative for editable catalog, retail orders, sellable stock, jobs, ordinary services, and rider booking. NegosyoDepot stores immutable source snapshots and owns fulfillment requests, party acceptance, reservations, custody events, fees, external-payment declarations, controlled documents, reconciliation, disputes, and transaction messages.

## Operating gates

Automated matching, inventory, fee, payment-confirmation, document, and dispute commands remain paused until the seven recorded design areas are approved: operating, accounting, fees, custody, payment confirmation, disputes, and legal. No approvals are seeded by migrations. Online payment processing and platform custody of funds are not implemented.

Inventory is append-only, version checked, and serialized per SKU/location. Corrections are compensating entries. Approved stock events are written to the MarketplacePH outbox; source catalog or stock masters are never edited by this workflow. Payment records retain a one-way reference hash and a short display suffix, not reusable credentials.

## Administration model

Reviewer access requires both a platform role and an active role/geography scope plus an assignment. Profile completeness, identity verification, organization verification, capability review, and program accreditation are independent decisions. Profile fields never grant reviewer roles or accreditation.

Reconciliation cases cover catalog sync, stock, shipments, fees, payment confirmation, document correction, complaints, and suspected circumvention. High-impact stock, fee, payment, refund, commission, or application-status changes require a reason, protected evidence references, conflict checking, and at least two independent approvers; the requester cannot approve their own proposal. Approval records do not themselves apply the proposed mutation.

Exports have an audit structure but no bulk-export UI. Any future export must be scoped, reason-coded, time-limited, and generated server-side.

## Rollback

Apply the matching rollback scripts in reverse order: `202611300006_scoped_administration.rollback.sql`, then `202611300005_transaction_layer.rollback.sql`. These are staging-only and must be preceded by a staging backup and restore check. Production remains unchanged.
