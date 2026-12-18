# Business acquisition journeys

## Canonical paths

- `/buy-business` — browse moderated business-sale and pasalo opportunities, then send a private inquiry.
- `/sell-business` — prepare and submit an operating-business, asset, or share-sale listing.
- `/pasalo-business` — prepare or browse a pasalo/business-for-assumption listing.

The existing `/sell-business` path is preserved. Direct paths redirect into the existing hash-router shell. `/business-for-assumption`, `#/buy-a-business`, `#/sell-a-business`, and `#/pasalo` are compatibility aliases.

## Structured information and privacy

Private seller records capture the structured listing type, seller-authority category, broad location, reason category, assets/inclusions, exclusions, obligations summary, asking structure, transition support, and due-diligence status. The API rejects common contact, credential, government-ID, and account-secret patterns from public-capable fields.

`business_acquisition_public_profiles` is a separate reviewed projection. It intentionally contains no owner identity, direct contact, financial statements, account credentials, employee data, landlord documents, government IDs, private moderator notes, reports, or buyer identity.

Private document sharing is not implemented. The metadata table is locked to `disabled_pending_legal_privacy_review`, has no browser grant, and has no upload/download endpoint. It may be enabled only after approved legal/privacy review, retention and deletion rules, malware/file validation, purpose-specific access controls, signed short-lived access, and audit testing.

## Verification and moderation

Seller authority states are `self_attested`, `pending_review`, `reviewed`, `insufficient`, and `expired`. “Reviewed” means evidence was checked under the current process; it is not a guarantee of ownership, accuracy, value, obligations, profitability, transferability, or a completed transaction.

Listings remain private through draft, submission, review, changes, and approval. Only the separate `publish` moderation action creates the public projection. Pausing, rejection, or archival unpublishes it. Reports are private, category-bound, and reporter-scoped.

## Rollback

Use `supabase/rollbacks/202611300004_business_acquisition_journeys.rollback.sql` in staging/local only after exporting required audit, moderation, inquiry, report, and listing records. No production migration or deployment is part of this implementation.
