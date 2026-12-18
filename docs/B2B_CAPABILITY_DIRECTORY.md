# B2B capability directory

## Boundary

NegosyoDepot owns reviewed organization-level capability profiles, discovery, RFQs, application evidence, and review history. MarketplacePH remains authoritative for sellers, stores, product/listing identity, descriptions, images, current prices, publication state, sellable stock, consumer reviews, jobs, and orders.

`b2b_marketplace_links` stores external identifiers and synchronization metadata only. It is not an editable catalog. Product reuse, when needed for fulfillment, remains limited to `marketplace_catalog_projections`; stale or unavailable source data must fail closed and must not be replaced with fixtures or cached claims.

## Public versus private

Public directory responses come only from `b2b_public_capability_profiles` after assigned review. Public fields include profile type, capability summary, industries, engagement types, broad service area, MOQ/capacity band, lead-time band, and a safe credential disclosure. Exact commercial terms, application evidence, private reviewer notes, and RFQ details are excluded.

RFQs are visible only to the requester and the capability owner organization. Confidential terms are not public and are marked shared only after the requester explicitly chooses to share them.

## Legacy content gate

Existing supplier/service records must first be entered in `b2b_content_mappings`. Fixtures remain `is_fixture = true` and cannot be published. A source record must be mapped to a reviewed application and explicitly approved before a server-side migration can project it. This change does not auto-migrate existing browser fixtures or sample cards.

## Rollback

The reversible script is `supabase/rollbacks/202611300003_b2b_capability_directory.rollback.sql`. Before rollback, export the six new B2B tables and confirm that no active RFQ requires retention. The rollback does not touch the pre-existing application, organization, evidence, capability, MarketplacePH projection, or fulfillment-operation tables.
