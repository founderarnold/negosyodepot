# NegosyoDepot security baseline

NegosyoDepot is a Next.js application with server API routes for FLAME PH identity, fulfillment applications and transactions, evidence uploads, administration, profile sync, and MarketplacePH integration. The fulfillment backend is owned by NegosyoDepot and uses Supabase PostgreSQL, row-level security, and private storage. The public website can run while fulfillment is disabled.

The current release decision and unresolved risks are tracked in [the security and resilience release gate](SECURITY_RESILIENCE_RELEASE_GATE_2026-12-07.md). The [pilot release runbook](PILOT_RELEASE_RUNBOOK_2026-12-07.md) describes backups, migration, preview, promotion, smoke tests, and rollback. This baseline describes the controls to preserve; it does not approve a release.

## Identity and access

- FLAME PH is the identity provider. Validate issuer, audience, expiry, state, nonce, and exact redirect targets in the server-side sign-in flow. Keep SSO signing secrets site-specific and server-only.
- Enforce the hashed pilot-subject allowlist on every protected fulfillment path. Production fulfillment remains off unless the feature flag, database configuration, and allowlist are all valid.
- Authorize each application role on the server and in database policies. Never trust a browser-supplied role, organization, approval state, or subject ID.
- Restrict administration to assigned reviewers and record safe audit events for identity linking, application decisions, evidence access, and cross-app handoffs.

## Database, files, and privacy

- Apply versioned migrations from source control only after an independent backup and verified restore rehearsal. Review every migration for additive behavior and compare counts, grants, policies, and migration IDs before and after.
- Keep row-level security enabled on public tables. Browser clients receive only the publishable key; the service-role key stays on the server and must never use a NEXT_PUBLIC_ name.
- Store application and payment evidence privately. Validate file type, signature, size, and ownership before storage; issue short-lived signed URLs only to authorized users. Malware scanning and quarantine remain release-gate work.
- Use synthetic records or records with express authorization in staging and pilot checks. Approve retention, deletion, backup expiry, and incident holds before using personal records.
- MarketplacePH owns sellable stock and catalog publication. NegosyoDepot owns fulfillment reservations and custody records. Signed, versioned integration events and durable inbox/outbox records protect the handoff.

## Server routes and operations

- Validate request shape and authorization before database work. Keep mutations on POST or another appropriate mutation method, enforce origin and replay checks, and rate-limit high-risk writes using both immutable subject and client IP.
- Keep integration secrets, worker credentials, rate-limit salts, and database keys in protected environment settings. Never put values in Git, issues, chat, screenshots, or logs.
- Keep fulfillment, profile sync, and integration workers disabled until their exact hosted configuration and operator coverage pass the release gate. Online payment processing and fund custody are outside the approved pilot.
- Preserve HTTPS, HSTS, CSP, frame protection, strict referrer policy, and least-privilege permissions. Verify these and critical routes on the immutable preview before promotion.
- Monitor error rate, latency, authorization failures, rate-limit failures, integration retries/dead letters, upload rejections, database health, and audit continuity. Use the named incident process and immutable deployment rollback when a production check fails.

## Release rule

Automatic checks can attest to the exact Git commit, tests, migration review, preview checks, backup/restore, and production smoke results. The owner and named Security, Privacy, Operations, Accounting, Legal, and Product reviewers must approve the controlled pilot separately. A passing build or preview does not replace those approvals.
