# Controlled pilot release runbook

Date prepared: 2026-12-07  
Engineering update: 2026-12-11  
Production action taken: none  
Current decision: **PRODUCTION BLOCKED; ENGINEERING, HOSTED, AND MANUAL GATES REMAIN OPEN**

2026-12-17 update: the owner authorized continuing a controlled pilot release and selected `Negosyo Depot Web App Dev v1` for synthetic staging checks. Named role assignments are in the operating pack. A signed-in Chrome account reaches that project; its Free plan backup page says project backups are unavailable, and the project has no existing backup. Read-only SQL counted zero auth users, storage objects, public tables, and migration-history tables. The current local CLI account cannot reach that organization. A restorable backup and restore rehearsal have not begun. The owner go-ahead does not waive separate reviewer signoffs, exact candidate checks, or the empty invitation roster.

This runbook prepares Prompt 18 without treating preparation as approval. It does not authorize a nationwide release, a production migration, real partner data, payment processing, fund custody, DNS changes, or a manual production patch.

## Why the release is blocked

`docs/SECURITY_RESILIENCE_RELEASE_GATE_2026-12-07.md` blocks production while High risks remain unresolved or unaccepted. The owner supplied the regional pilot boundary and role preferences, but the repository has no completed approval record for exact enabled cities/municipalities, named partner scope, operating policy, named reviewers, support contacts, privacy/retention policy, incident process, or final release roster.

Do not proceed until both conditions are true:

1. Every High release-gate item is resolved and retested, or has a named, dated, owner-approved exception accepted by Security, Privacy, Operations, Accounting, Legal, and Product.
2. `config/pilot-release.json` passes `npm run release:pilot:validate -- --check-env` in the protected deployment environment.

The real config is intentionally ignored by Git because it may contain private operational contacts. Start from `config/pilot-release.example.json`. Store the approved copy in the restricted release record and inject it only into the protected release job.

## Pilot boundary

- `pilot.nationwide` must remain `false`.
- Geography must be a named city/municipality or province approved by the owner.
- Only the selected partner types may participate.
- Every pilot member, reviewer, and operator must be explicitly allowlisted.
- Use synthetic records or records with express authorization recorded outside the application.
- Keep online payment processing and platform custody disabled unless separately approved and tested.
- Public informational pages may remain visible; fulfillment APIs are limited to allowlisted FLAME PH subjects when `PILOT_ACCESS_MODE=allowlist`.

Generate an allowlist hash locally without committing the raw FLAME subject:

```powershell
npm run release:pilot:hash-subject -- "exact-flame-subject"
```

Add the resulting hashes to the approved config and the protected Vercel variable `PILOT_ALLOWED_SUBJECT_HASHES`. The validator requires the environment list to exactly match the approved config.

## Release record and approvals

The release manager completes and attaches all of the following before opening the production promotion window. The hybrid policy allows automatic evidence for the exact candidate SHA, but the seven business/control-owner approvals remain manual and named:

| Evidence | Required contents |
| --- | --- |
| Pilot scope | Geography, partner types, approved MSME roster, authorized-record basis |
| Operating policy | Version, document location, approver, approval date |
| Reviewer roster | Named reviewer, role/scope, private operational contact |
| Support roster | Primary, privacy, and security contacts with escalation coverage |
| Privacy and retention | Version, retention days by approved policy, deletion/legal-hold process |
| Incident process | Incident commander, escalation contact, severity and notification process |
| Final approvals | Owner, Security, Privacy, Operations, Accounting, Legal, Product |
| Release target | Candidate Git SHA, known-good rollback SHA, Vercel project and URL |
| Database evidence | Provider backup identifier, restore rehearsal, baseline counts, migration list |
| DNS evidence | Current records and TTLs, target, rollback target, verification plan, or “no change” |

The validator rejects placeholders, a nationwide scope, missing approvals, untested/non-additive migrations, an unrehearsed backup, an incomplete allowlist, and missing protected environment variables.

## Pre-deployment sequence

1. Freeze the candidate commit. Do not release from a dirty working tree.
2. Open a GitHub pull request from the candidate branch. Require the `Pilot release checks` workflow and review of every migration and rollback file.
3. Confirm Vercel created a preview for that exact commit. Record the preview URL and commit SHA.
4. In the preview environment, keep real production data disconnected. Use synthetic identities and records only.
5. Run all repository checks, local Supabase/RLS suites, browser routes, role/API suites, mobile quality, accessibility, and build checks serially from the clean candidate.
6. Validate the approved release record without printing values:

   ```powershell
   $env:PILOT_RELEASE_CONFIG = "config/pilot-release.json"
   npm run release:pilot:validate -- --check-env
   ```

7. Verify Vercel environment-variable names and scopes. Never copy values into tickets, logs, screenshots, or the repository. Confirm preview and production values are intentionally different where required.
8. Confirm `PILOT_ACCESS_MODE=allowlist`; compare the allowlist count and hashes with the signed release record.
9. Create a provider-supported production backup. Record its immutable identifier, start/end time, operator, project reference, database version, and retention. Restore it into a fresh authorized target and verify it before migration.
10. Record baseline row counts, policy count, applied migration IDs, storage object counts, and the latest safe audit-event timestamp. Do not export evidence contents or secrets.
11. Apply only migrations listed as `additive: true` and `tested: true` in the approved release config, through the normal migration workflow. Never paste ad hoc SQL into production.
12. Re-run baseline counts and migration checks. Stop if an unexpected count changes or any policy/grant differs.

## GitHub and Vercel promotion

1. Merge only the reviewed GitHub pull request whose checks passed.
2. Let the GitHub-connected Vercel project build the exact merged commit. Do not upload a local build or edit deployed files.
3. Inspect the Vercel build log for the expected commit, framework, project, environment, and variable-name validation. Do not expose values.
4. Run preview checks against the deployment URL. The public smoke script expects the pilot feature and allowlist to be active, so use it only on the protected pilot candidate or production deployment:

   ```powershell
   npm run release:pilot:smoke -- "https://candidate.example"
   $env:ROUTE_TEST_URL = "https://candidate.example"
   npm run test:routes
   ```

5. Promote that immutable Vercel deployment through the protected production environment. Record the deployment ID, URL, Git SHA, operator, and time.
6. Do not widen the allowlist or geography during the release window.

## Namecheap DNS gate

DNS must not change merely because a deployment exists. If the current domain already points to the intended Vercel project, record “no change required.”

If a change is required, first record every current Namecheap host, type, value, TTL, redirect, mail record, and verification record. Record the Vercel target, the exact rollback values, the effective TTL, the change operator, and a verification plan covering both apex and `www`, IPv4/IPv6 resolution, HTTPS certificate, redirect behavior, and propagation. Make only the minimum approved record change. Do not remove unrelated mail or verification records.

## Post-deployment smoke matrix

Run public automated checks first, then role checks with synthetic or expressly authorized pilot identities. Record HTTP status and safe identifiers only.

| Area | Required result |
| --- | --- |
| Public and legacy routes | All route-contract pages render; intended legacy redirects land on their documented destination |
| TLS and headers | Valid HTTPS/certificate; HSTS, CSP, `nosniff`, frame denial present |
| Health | Fulfillment status is healthy, database configured, `pilotAccessMode=allowlist` |
| Sign-in and logout | FLAME PH redirect host is correct; callback, replay prevention, logout, session expiry work |
| Non-pilot identity | Sign-in may work, but identity linking/fulfillment API access is denied |
| Brand owner | Allowed identity can apply, upload valid evidence, and see only owned records |
| Hub operator | Allowed identity can apply and access only approved/owned work |
| Logistics partner | Allowed identity can apply and access only assigned legs and records |
| B2B provider | Allowed identity can apply/respond only within its authorized scope |
| Reviewer/admin | Named reviewer sees only assigned geography/role scope; every mutation is audited |
| Cross-app handoffs | Signed FLAME PH and MarketplacePH requests validate issuer/audience/signature/replay rules |
| Mobile/fold | 320–1600 px matrix, short landscape/fold, 200% zoom, no horizontal overflow |
| Accessibility | Keyboard path, focus, dialog behavior, landmarks, serious/critical axe findings: zero |
| Performance | Existing JS/CSS/image/LCP/CLS/interaction budgets pass |
| Database | Counts match the approved delta; migration IDs and RLS policies match; no unexpected records |
| Audit | Sign-in/linking, applications, reviews, evidence access, admin decisions, and handoffs emit safe audit events |

Authenticated role tests are not automated against production because the repository must not contain production sessions or passwords. The release manager records the authorized test identities and evidence in the restricted release record.

## Rollback trigger and execution

Rollback immediately if any production smoke check fails, unexpected data or policy changes appear, allowlist enforcement fails, an unauthorized identity gains access, a migration is partial, cross-app signatures/replay controls fail, or monitoring shows a material error spike.

1. Stop integration/outbox workers and set the fulfillment kill switch off through the protected Vercel environment.
2. Roll back to the recorded known-good immutable Vercel deployment/Git SHA. Do not patch production files or make an unreviewed hotfix.
3. If DNS changed, restore the exact recorded DNS values and verify apex, `www`, HTTPS, and redirects.
4. Preserve database, evidence metadata, audit events, integration inbox/outbox, and logs for investigation.
5. Use the provider-supported restore path only if the database requires restoration and the incident commander approves it. Prefer compensating records for append-only operational history.
6. Re-run public health checks and verify the kill switch and allowlist state.
7. Open an incident record with the failed check, timestamps, deployment and commit IDs, safe database deltas, rollback actions, impact, owner, and next decision. Do not retry production until the gate is approved again.

## Monitoring and closeout

During the owner-approved observation window, monitor Vercel errors/latency, Supabase health/connections, rate-limit failures, integration inbox/outbox failures and dead letters, upload rejections, authorization denials, and audit-event continuity. Alert only the named pilot contacts.

Close the release only after post-deployment evidence is attached, counts and audit events are reconciled, incident/support ownership is confirmed, and the owner explicitly accepts the controlled pilot. A successful pilot does not authorize a nationwide rollout.
