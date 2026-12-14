# Security, privacy, resilience, and recovery release gate

Originally prepared: 2026-12-07

Engineering re-test: 2026-12-11
Branch: `codex/social-home-sso-audit`  
Test environment: isolated local Supabase project `negosyodepot-phase1`, synthetic identities and records only  
Production changes: none

## Decision

**PRODUCTION BLOCKED — ENGINEERING AND HOSTED VERIFICATION INCOMPLETE.** Earlier completion language overstated the evidence. Source-pattern tests do not prove end-to-end outage recovery, and a sequential reservation test does not prove simultaneous concurrency behavior. Review on 2026-12-14 also found mutation throttles in seven GET/read handlers; these have been moved to their POST handlers and require behavioral regression testing. The FLAME PH and MarketplacePH Prompt 17 branches have since been reconciled with main, but FLAME PH still has local test failures and inventory release/expiry is unverified. The full cross-app outage matrix, scanning/quarantine integration, dependency advisory resolution, and hosted backup restore remain open. Production requires retested candidate commits, an approved roster and contacts, and named manual approvals.

### Hosted account check, 2026-12-14

- The owner signed in to Vercel. The `founderarnold` dashboard visibly lists the NegosyoDepot, FLAME PH, and MarketplacePH projects and recent pilot-branch preview deployments. This confirms dashboard visibility, not permission to promote or readiness of those previews.
- The owner signed in to Supabase. The `founderarnold's flamephecosystem` organization visibly lists two projects: `founderarnold's Project` and `marketplaceph`. The first project's Vercel integration explicitly names `flameph-web2`; the second is named for MarketplacePH. No NegosyoDepot database project was identified in this organization. Both project dashboards eventually reported Healthy; an initial MarketplacePH Unhealthy state appeared while its dashboard was still loading.
- NegosyoDepot's Vercel project has no environment-variable name matching `SUPABASE`, and its Shared tab has no linked variables. Its ignored local `.env.local` points to `127.0.0.1`, while the source requires `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` for the fulfillment backend. Thus the hosted NegosyoDepot backend has not been provisioned or connected. A separate authorized hosted project and protected environment configuration are prerequisites for a functional pilot preview; no live setting was changed during this check.
- Supabase's New Project page disables creation in the `founderarnold's flamephecosystem` organization because that account has reached its two-active-Free-project limit. The page offers a paid upgrade or pausing/transferring an existing project. Neither existing production project was paused, transferred, or deleted; no new project was created or purchased. This limit applies to that account's organizations and does not establish whether another existing project can be used.
- A second signed-in Supabase account was found in Chrome under `Federation of MSMEs Org`. It lists three projects, including `Negosyo Depot Web App Dev v1` in Sydney (`ap-southeast-2`). The other visible projects are `FLAME POS Production` and a paused `FLAME POS Staging`. This corrects the earlier assumption that no NegosyoDepot hosted project exists at all. The first organization's Free-plan limit does not by itself prove a paid upgrade is required for this existing project.
- After the owner approved resuming it for inspection, Supabase reported restoration complete and then Healthy. The project's overview showed no recorded migrations, no backups, and no GitHub repository connection. Its public Table Editor showed no tables or views. This is a usable hosted account foothold, not a verified pilot backend: Auth/Storage data and settings are not conclusively audited, no independent backup/restore was performed, and the project was not connected to Vercel or migrated. Supabase labels its main branch `PRODUCTION` despite the project name ending in `Dev v1`; treat the actual operating role as unapproved until verified.
- A follow-up read-only check found no Storage file buckets. Authentication's user list displayed “No users in your project” while its footer simultaneously displayed “Total: 10 users (estimated).” The discrepancy prevents a verified account count. No user, file, or setting was changed. Confirm the count from an authorized database-level read before classifying the project as empty or using it for staging.
- On this candidate branch, `test:db-contract`, `test:security-controls`, and `test:security-integration` passed after the hosted project resumed. These are local structural/source tests; they do not establish hosted migration safety or cross-app outage behavior. The local Supabase CLI is authenticated to the other account and cannot yet list this newly resumed project. No hosted schema change was attempted.
- The dedicated FLAME PH Prompt 17 worktree was clean at pushed commit `bb391fd`; type checking, lint, and all 82 tests passed on 2026-12-14. The dedicated MarketplacePH worktree was clean at pushed commit `513e497`; type checking and lint passed, and Vitest reported 54 passed with 106 skipped. NegosyoDepot was clean at pushed commit `bed0d97` when type checking, release-gate tests, and local security-control/integration tests passed; subsequent commits changed documentation only. These checks are source-level evidence for the named code; they do not replace preview, hosted outage, backup/restore, or role-based smoke evidence.
- A fresh fetch and read-only merge simulation on 2026-12-14 found FLAME PH's Prompt 17 branch 184 commits behind and 3 ahead of `origin/main`, with conflicts in SSO routes/library and the fulfillment/admin pages. MarketplacePH's Prompt 17 branch was 54 commits behind and 6 ahead, with conflicts in authentication, SSO, layout, translations, and generated database types. NegosyoDepot's candidate was 34 commits ahead with a clean merge simulation. No merge or rebase was performed. Resolve the two conflicts in dedicated worktrees and rerun checks on the merged results before treating the draft reviews or previews as release candidates.
- Draft review PRs opened on 2026-12-14: [FLAME PH #89](https://github.com/founderarnold/flameph-web2/pull/89), [MarketplacePH #29](https://github.com/founderarnold/marketplaceph/pull/29), and [NegosyoDepot #4](https://github.com/founderarnold/negosyodepot/pull/4). Each PR showed 2/2 GitHub checks successful and a Vercel `Ready` preview at inspection time. GitHub marked the first two as merge-conflicted and NegosyoDepot as mergeable. These status badges do not establish the required hosted cross-app, database, role, accessibility, performance, or backup/restore checks. No PR was merged or promoted.
- FLAME PH #89 was reconciled with current main at `3478153` and has a clean merge simulation. The current main SSO implementation was retained; the competing SSO migration was removed, and the pilot index migration was renumbered to `0051` after main added `0049` and `0050`. The effective PR diff is five files for fulfillment intake and filtering. Type checking and lint passed. The latest Windows worktree test run reported 533 passed and 11 failed of 548, including line-ending-sensitive source assertions, a Windows path issue, and hash/fixture expectations. CI and cross-app behavior still require review; the branch is not approved for release.
- MarketplacePH #29 was subsequently reconciled with current main at `fa76c8d` and pushed. Its effective PR diff is 13 files for subject-linked SSO and fulfillment integration; the newer main UX and sign-in flow were kept. Type checking and lint passed; Vitest reported 141 passed and 111 skipped. An isolated local Supabase instance applied the migrations and passed the reservation/security pgTAP test. The isolated setup needed location reference rows before a main-branch PSGC migration, so this is not evidence that a production migration is safe. A signed reservation request and decision path exists, but a cross-app reservation release/expiry and stock restoration path has not been verified. Do not enable live inventory reservations until that gap and hosted reconciliation are resolved.
- The NegosyoDepot branch preview returned HTTP 302 to `vercel.com` for the home page, all six sampled routes, health, unauthenticated API, and sign-in handoff. This is Vercel preview protection, so the app's actual headers, allowlist, health, and route behavior were not observable by the unauthenticated smoke script. The script was corrected to fail on redirects to unapproved hosts rather than count them as route passes. Provide an approved preview test access method and rerun against the exact deployment; do not treat the Vercel `Ready` badge as a smoke pass.
- NegosyoDepot PR #4's first GitHub verification job failed because `tests/security-controls.mjs` tried to read an ignored `.env.local` absent on GitHub runners. The next run passed its build but failed because Node 20 cannot import the test's TypeScript modules. The candidate workflow now supplies a CI-only synthetic SSO secret, builds before starting the server test, and uses Node 24, matching the local runtime. A local simulation with `CI=true` passed type checking, production build, security controls, integration, pilot gate, and route contract (72 hash routes, 11 redirects, 5 viewport widths). The GitHub check must turn green on the new commit before this is counted as resolved; synthetic CI settings are not deployment credentials.
- Both Supabase projects are on the Free plan. Each Scheduled backups page says the Free plan does not include project backups, and both overviews show no backups. No production backup or hosted restore rehearsal has been completed. Supabase documents a manual CLI `db dump` route for Free projects; this requires authorized database connection access, encrypted off-site storage, a fresh restore target, and verification. Its database dump does not itself copy Storage objects or project settings. None of these hosted steps has been completed, so migration and promotion remain blocked.
- The owner supplied pilot geography and role preferences; see the operating pack. Named participant authorization, named contacts, exact enabled locations, privacy/retention decisions, and manual approvals remain open.
- The owner explicitly chose an **empty invitation roster until each invitation is approved**. The sample release allowlist is empty, and the owner-approved participant count remains zero. No business or partner invitation is authorized by category eligibility alone.
- The owner named Mark Tomon as admin and founder Arnold as the designated owner approval signer, and proposed 90 days for ordinary pilot data retention. A designation is not an approval signature. The super admin, backup/incident contacts, named Accounting/Legal/Security/Privacy reviewers, and the retention exceptions/signoffs remain open.

The approval model is hybrid: source-control, tests, database migrations, preview smoke, and backup/restore are automatic controls for the exact Git SHA; Owner, Security, Privacy, Operations, Accounting, Legal, and Product approvals remain named manual sign-offs. Automatic checks cannot manufacture or replace human consent.

The 2026-12-11 read-only production baseline confirmed HTTPS and required security headers, but the existing live deployment returned HTTP 404 for the fulfillment, transactions, administration, acquisition, and health routes and had no pilot allowlist mode. No deployment was changed, so no rollback was appropriate; these failures confirm that the new candidate has not been promoted and production must remain blocked.

## Risk register

| ID | Severity | Risk and evidence | Owner | Required remediation / acceptance |
| --- | --- | --- | --- | --- |
| SR-01 | Remediated locally (was High) | All evidence routes now inspect content signatures/magic bytes in addition to declared MIME type, normalize filenames, retain hashes, and fail closed. The 2026-12-11 forged-PDF API test passed: script content declared as `application/pdf` was rejected. Malware scanning/CDR remains a hosted service dependency and evidence stays private until approved review. | Backend + Security | Configure the approved scanning/quarantine provider in staging/production and attach its hosted evidence before enabling real uploads. |
| SR-02 | Source changes reviewed; hosted verification pending (High) | FLAME PH main has a browser-bound single-use SSO flow; MarketplacePH's reconciled draft links by `(issuer, subject)` and quarantines email collisions; NegosyoDepot enforces state/nonce/issuer/audience/expiry/safe redirects. At `3478153`, FLAME PH typecheck and lint passed, but 11 of 548 Windows tests failed. At `fa76c8d`, MarketplacePH typecheck and lint passed and Vitest reported 141 passed, 111 skipped. No current hosted sign-in/outage matrix or production build evidence is attached. | FLAME PH Identity + MarketplacePH + NegosyoDepot | Triage FLAME PH test failures, provision site-specific secrets in isolated hosted staging, and run coordinated sign-in, replay, collision, logout, expiry, outage, and rollback tests against exact candidate SHAs. |
| SR-03 | Partial local verification; hosted verification pending (High) | Both candidate applications have signed timestamped events and private inbox/outbox paths. NegosyoDepot queues pending reservation requests through a trigger. MarketplacePH's current additive migration applied and its reservation/security pgTAP test passed in an isolated local database. Cross-app release/expiry and stock restoration remain unverified, as do hosted workers and monitoring. | MarketplacePH Integration + Fulfillment Operations | Complete and test release/expiry reconciliation, then run the outage matrix with actual preview URLs, monitoring, worker scheduling, and operator reconciliation. |
| SR-04 | Partial local verification (High) | MarketplacePH locks the authoritative listing row, verifies expected inventory version and available quantity, decrements once, records a separate fulfillment adjustment, and emits an accept/reject event. Its isolated database test accepted 4 of 5 units, rejected a competing request for 2, preserved quantity 1, verified replay, and cleanly rejected a missing listing. The test does not cover concurrent requests, release/expiry, or hosted reconciliation. | Inventory/Transactions Engineering | Test concurrency and release/expiry against isolated staging, then verify hosted reconciliation and keep fulfillment disabled on any count/version mismatch. |
| SR-05 | Remediated at application/database layer; hosted edge control pending (was High) | Private atomic hashed counters now protect identity linking, profile sync, application creation, brand, hub, logistics, B2B, acquisition, reviewer, evidence, payment-evidence, and transaction mutations. Limits combine immutable subject and client IP and fail closed when the counter is unavailable. FLAME PH already protects sign-up/OTP and high-risk public writes. | Platform Security + Operations | Configure and verify Vercel/edge bot and WAF policy, monitoring thresholds, mailbox alerts, and the approved operational override in hosted staging. |
| SR-06 | Medium | `auth/flame/notice`, fulfillment identity, and admin mutation routes do not use the shared request-size guard. The hub notice is signature-protected, and admin/identity are authenticated, but oversized bodies can still consume resources before rejection. | Backend | Add bounded content-length/body parsing and tests for 413 responses. |
| SR-07 | Medium | Payment mismatch, forged payment proof, manual versus webhook confirmation races, fee changes after acceptance, refunds, complaints, enforcement appeals, document corrections, and duplicate critical-stock notifications are modeled but not all have executable end-to-end workflows. | Finance Operations + Backend + Legal | Complete the operating/accounting/legal design gate and add scenario tests before enabling these operations. Online processing or platform custody remains separately blocked. |
| SR-08 | Medium | The backup restored only with the local Supabase platform-owner role. An ordinary `postgres` restore failed on managed `realtime`/Vault objects. The final platform-owner restore matched 101 public tables, 125 policies, and 9 migration records. | Database Operations | Document the authorized restore role, protect access to it, rehearse the equivalent supported hosted-project restore procedure, and record RTO/RPO and operator approval. |
| SR-09 | Resolved in source; review pending (was Medium) | `docs/SECURITY.md` now describes the current Next.js server routes, Supabase/RLS and private storage, SSO, integrations, pilot controls, and release gate. | Security Documentation | Security reviewer confirms the current baseline before pilot approval. |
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

Verified locally on 2026-12-11: signed/tamper event checks, private inbox/outbox controls, durable reservation requests, replay handling, stale-version refusal, locked stock reservation, oversell prevention, retry/dead-letter/reconciliation contracts, role-scoped split/lost/return/transfer structures, and forged-evidence rejection. Still blocked on hosted evidence: live cross-project outages, worker scheduling/alerts, malware-scanning service, payment webhook races/mismatches/refunds, multi-version document correction, complaint/appeal completion, and operator reconciliation under real provider failures.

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

1. Commit and push the three reviewed candidate branches and obtain immutable preview deployments for those exact SHAs.
2. Provision isolated hosted staging, site-specific secrets, integration endpoints, worker schedules, scanning, monitoring, and edge bot/WAF rules without exposing values.
3. Run the cross-app sign-in/outage/reconciliation matrix and preview smoke checks; attach automatic evidence to the candidate SHA.
4. Provision and verify the approved Metro Manila, CALABARZON, and Central Luzon city/municipality roster, MSME authorizations, role mailboxes, escalation coverage, and subject-hash allowlist.
5. Obtain the seven named manual approvals using `docs/PILOT_OPERATING_PACK_2026-12-11.md` and the approved retention/incident policies.
6. Create a provider-supported production backup, restore it to a fresh authorized target, and record counts/RTO/RPO.
7. Validate the final protected release record, then promote only the immutable reviewed Vercel deployment. Roll back immediately on any failed production check.

Until all High items are resolved or formally accepted, keep fulfillment/profile sync feature flags disabled in production and do not enable online payment processing or custody of funds.
