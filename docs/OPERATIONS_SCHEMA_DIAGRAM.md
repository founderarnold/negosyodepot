# Staging operations schema

This is an additive NegosyoDepot schema. MarketplacePH remains authoritative for catalog identity, descriptions, images, price, publication, and sellable stock. NegosyoDepot records fulfillment reservations, custody, allocations, movements, and reconciliation. No independent sellable-stock total is created.

```mermaid
erDiagram
  AUTH_USERS ||--o{ ORGANIZATIONS : creates
  ORGANIZATIONS ||--o{ ORGANIZATION_MEMBERSHIPS : has
  AUTH_USERS ||--o| ECOSYSTEM_IDENTITY_LINKS : maps_stable_subject
  AUTH_USERS ||--o{ PROFILE_SYNC_CONSENTS : grants
  PROFILE_SYNC_CONSENTS ||--o{ PROFILE_SYNC_RUNS : authorizes
  PROFILE_SYNC_CONSENTS ||--o{ PROFILE_FIELD_PROJECTIONS : sources
  MARKETPLACE_CATALOG_PROJECTIONS ||--o{ MARKETPLACE_SKU_LINKS : contains
  FULFILLMENT_TRANSACTIONS ||--o{ FULFILLMENT_TRANSACTION_PARTIES : authorizes
  FULFILLMENT_TRANSACTIONS ||--o{ INVENTORY_RESERVATIONS : requests
  INVENTORY_RESERVATIONS ||--o{ FULFILLMENT_ALLOCATIONS : allocates
  CUSTODY_LOCATIONS ||--o{ INVENTORY_LEDGER : records
  FULFILLMENT_TRANSACTIONS ||--o{ SHIPMENTS : dispatches
  SHIPMENTS ||--o{ SHIPMENT_HANDOFFS : proves
  FULFILLMENT_TRANSACTIONS ||--o{ TRANSACTION_FEE_LINE_ITEMS : snapshots
  FULFILLMENT_TRANSACTIONS ||--o{ PAYMENT_DECLARATIONS : references_external_payment
  FULFILLMENT_TRANSACTIONS ||--o{ TRANSACTION_MESSAGES : discusses
  FULFILLMENT_TRANSACTIONS ||--o{ TRANSACTION_DISPUTES : disputes
  FULFILLMENT_TRANSACTIONS ||--o{ FULFILLMENT_DOCUMENTS : documents
```

Private catalog metadata, evidence objects, payment proof, and document objects are server/reviewer scoped. Append-only ledgers and status histories reject update and delete.
