# Prompt 5 staging migration and rollback

Scope: local Supabase or an owner-approved isolated staging project only. Never target production.

## Apply and verify

1. Confirm the Supabase project reference and environment label are staging.
2. Create a custom-format database backup before applying the migration. The local pre-change backup is `backups/local-staging-pre-prompt5-20261129.dump`.
3. Apply `202611260001_fulfillment_foundation.sql`, then `202611290001_operations_contract.sql`.
4. Run `npm run test:db-local`, `npm run typecheck`, and the browser suites.
5. Use synthetic identities/catalog only. Do not seed claimed partners or accreditations.

## Roll back

Preferred recovery is restore into a fresh isolated staging database from the verified pre-change custom dump. For a schema-only reversal when operational rows may be discarded, run `supabase/rollbacks/202611290001_operations_contract_rollback.sql`, then rerun the foundation tests.

The rollback is destructive to Prompt 5 staging tables. Export any staging-only test evidence first. It does not delete foundation identity, application, audit, consent, inbox, or outbox records.

## Release gate

Production stays blocked until backups and restore are proven, hosted environment bindings are checked, privacy/owner review approves the consent contract, and the FLAME PH server profile endpoint passes SSO/security tests.
