# Security, privacy, resilience, and recovery release gate

Date: 2026-12-07  
Branch: `codex/social-home-sso-audit`  
Test environment: isolated local Supabase project `negosyodepot-phase1`, synthetic identities and records only  
Production changes: none

## Decision

**BLOCK PRODUCTION RELEASE.** No critical issue was found, but the gate has unresolved high-severity issues and no accepted exceptions. The tested local controls are a useful foundation; they are not evidence that hosted staging, FLAME PH, or MarketplacePH integration is production-ready.

## Risk register

| ID | Severity | Risk and evidence | Owner | Required remediation / acceptance |
| --- | --- | --- | --- | --- |
| SR-01 | High | Evidence endpoints trust the browser-declared MIME type. `npm run test:security-upload` sent script text as `application/pdf`; the hub evidence API accepted it with HTTP 201. The same pattern exists in brand-owner, logistics, B2B, and payment-evidence routes. Private storage and signed URLs limit exposure but do not establish evidence integrity. | Backend + Security | Validate magic bytes and file structure, normalize safe filenames, quarantine uploads, scan/CDR before reviewer access, reject active/polyglot content, and repeat forged-file tests for every bucket. Payment evidence must not become confirmable before scanning. |
| SR-02 | High | End-to-end FLAME PH and MarketplacePH SSO could not be verified in isolated staging. NegosyoDepot validates state, nonce, issuer, audience, expiry, signature, safe redirects, and cookie flags, but the compatible hub token/status/logout/replay interfaces and immutable subject rollout across all three apps are not available in this environment. | FLAME PH Identity + MarketplacePH + NegosyoDepot | Provide isolated hub/client staging, one-time code replay records, immutable `(issuer, subject)` mappings, collision quarantine, coordinated logout/session tests, and an approved rollback window. |
| SR-03 | High | MarketplacePH catalog/outbox integration is a schema and synthetic projection only. Live version changes, unpublished products, image changes, post-acceptance price changes, duplicate events, retries, reconciliation, and cross-system outage recovery could not be executed end to end. | MarketplacePH Integration + Fulfillment Operations | Implement the approved signed server interface, inbox/outbox worker, replay store, retry/dead-letter policy, reconciliation operator, and synthetic outage harness before enabling catalog or stock events. |
| SR-04 | High | Reservation and oversell behavior is not proven. Ledger writes reject stale aggregate versions, but reservation creation does not demonstrate an atomic available-stock check across simultaneous requests. Split shipments, lost handoffs, returns, hub transfers, and compensating stock events are not covered end to end. | Inventory/Transactions Engineering | Add a database transaction or locked reservation function that checks authoritative available quantity and version atomically; add concurrent reservation, oversell, partial/damaged receipt, split/lost/return/transfer, and compensation tests. |
| SR-05 | High | Abuse controls are incomplete. Transaction commands have a 30-per-minute per-user limit, but sign-in, profile sync, applications, RFQs, inquiries, uploads, reviewer actions, and public endpoints have no demonstrated per-IP/per-account rate limits or deployed WAF/Turnstile policy. | Platform Security + Operations | Add endpoint-specific limits, upload quotas, login/OTP hub controls, bot challenges where justified, abuse telemetry, and operational override/runbook tests in hosted staging. |
| SR-06 | Medium | `auth/flame/notice`, fulfillment identity, and admin mutation routes do not use the shared request-size guard. The hub notice is signature-protected, and admin/identity are authenticated, but oversized bodies can still consume resources before rejection. | Backend | Add bounded content-length/body parsing and tests for 413 responses. |
| SR-07 | Medium | Payment mismatch, forged payment proof, manual versus webhook confirmation races, fee changes after acceptance, refunds, complaints, enforcement appeals, document corrections, and duplicate critical-stock notifications are modeled but not all have executable end-to-end workflows. | Finance Operations + Backend + Legal | Complete the operating/accounting/legal design gate and add scenario tests before enabling these operations. Online processing or platform custody remains separately blocked. |
| SR-08 | Medium | The backup restored only with the local Supabase platform-owner role. An ordinary `postgres` restore failed on managed `realtime`/Vault objects. The final platform-owner restore matched 101 public tables, 125 policies, and 9 migration records. | Database Operations | Document the authorized restore role, protect access to it, rehearse the equivalent supported hosted-project restore procedure, and record RTO/RPO and operator approval. |
| SR-09 | Medium | `docs/SECURITY.md` describes the site as a static prototype without server routes/uploads, which is now stale and could mislead release reviewers. | Security Documentation | Replace the old baseline with the current server/API/storage threat model and link this gate report. |
| SR-10 | Low | `npm audit` reports one low-severity transitive development-only `minimatch` advisory; production dependencies report zero advisories. | Developer Tooling | Apply and verify the available lockfile update without weakening pinned production dependencies. |

## Verified controls

### Authentication, session, redirect, and browser policy

- `npm run test:security-controls` passed:
  - signed session acceptance and tamper rejection;
  - issuer, audience, expiry, future-issued-token, stable-subject checks;
  - state and nonce binding;
  - external and protocol-relative redirect rejection;
  - short-lived site-call `jti`/expiry metadata;
  - Secure, HttpOnly, SameSite=Lax browser-bound SSO cookie;
  - invalid callback creates no session;
  - cross-site logout does not reach the hub;
  - CSP, HSTS, `nosniff`, frame denial, referrer policy, and permissions policy.
- Session refresh preserves the original seven-day expiry instead of extending it indefinitely.
- If the hub status endpoint is unavailable, the current code keeps an otherwise valid session and retries later. This availability choice needs explicit owner acceptance for the final threat model.

### Database, RLS, storage, authorization, and privacy

- `npm run test:db-contract` passed: 18 foundation RLS tables, private evidence storage, and no browser delete policy.
- `npm run test:db-local` passed all migrations, structural tests, grants, and behavioral RLS suites.
- Applicant/reviewer/API suites passed for brand owners, hubs, logistics, B2B, business acquisition, sync, and transactions.
- Verified outcomes include owner/outsider isolation, assigned-review scope, public/private field separation, signed evidence URLs, public redaction, role-scoped shipment legs, RFQ isolation, sensitive business-listing rejection, append-only/audited workflows, and least-privilege service access.
- All ordinary JSON mutations use same-origin checks. The signed hub-notice endpoint intentionally authenticates by server signature instead of browser Origin.
- A tracked-file credential-pattern scan found no matching secret material. `.env.local`, backup dumps, keys, and platform bindings are ignored; only environment-variable names were recorded.

### Consent, conflicts, replay, and audit

- Profile sync tests passed explicit consent, consent-version changes, withdrawal, eligible-field unpublishing, immutable FLAME-owned fields, optimistic conflicts, idempotency, duplicate handling, partial status, offline/authorization states, and privacy-safe audit summaries.
- Transaction tests passed command idempotency, idempotency conflicts, party isolation, design approval gates, explained miscellaneous fees, external-payment records, document generation, transaction messaging, conduct exceptions, atomic ledger version conflict, outbox creation, and outsider denial.
- Audit payloads reviewed in these workflows use field names/counts/statuses and references rather than raw evidence or reusable credentials.

### Catalog, inventory, fees, payments, documents, and messaging

Verified locally:

- published/fresh catalog filtering and immutable identifier/version/price snapshots;
- source acceptance before reservation in brand/hub journeys;
- stale ledger-version rejection and outbox event creation;
- receiving and damaged-condition data structures;
- explicit fee categories and rejection of unexplained miscellaneous charges;
- external payment declarations clearly state that NegosyoDepot did not process or hold funds;
- versioned fulfillment documents, transaction-linked messages, conduct reports, and private payment evidence access controls.

Not verified end to end and therefore blocked: live MarketplacePH changes/outages, simultaneous stock reservations, overselling, split/lost/return/transfer workflows, duplicate critical-stock notification suppression, payment webhook races/mismatches/refunds, forged-proof scanning, multi-version document correction, complaint investigation/appeal completion, and outage reconciliation.

## Recovery evidence

- Local custom-format database backup created at ignored path `backups/security-gate-20261207.dump` (881,936 bytes at test time).
- Restore into a fresh temporary database succeeded with the local Supabase platform-owner role.
- Source and restored databases matched 101 public tables, 125 public policies, and 9 migration records.
- The temporary restore database was dropped after verification; the source database was not replaced.
- Deployment rollback rehearsal passed by checking out prior known-good commit `63dfc04` into an isolated worktree, installing locked dependencies, and completing a production build. The rehearsal worktree was removed afterward.

## Dependency and secret handling

- Production dependency audit: 0 low/moderate/high/critical advisories.
- Full dependency audit: 1 low, 0 moderate, 0 high, 0 critical.
- No secret values were printed or added to the repository.
- Live keys were not rotated; no Vercel, DNS, hosted Supabase, FLAME PH, or MarketplacePH production setting changed.

## Required release order

1. Fix SR-01 and rerun `npm run test:security-upload` until it passes for every evidence route.
2. Provide isolated hosted staging for all three applications and clear SR-02 and SR-03.
3. Implement atomic reservation/oversell protection and the full inventory/outage matrix in SR-04.
4. Deploy and verify rate/bot controls from SR-05.
5. Complete payment, dispute, notification, document, and appeal workflows in SR-07.
6. Rehearse the supported hosted backup/restore path and record RTO/RPO.
7. Rerun the complete gate from a clean commit and obtain named Security, Privacy, Operations, Accounting, Legal, and Product approvals or explicit documented exceptions.

Until all High items are resolved or formally accepted, keep fulfillment/profile sync feature flags disabled in production and do not enable online payment processing or custody of funds.
