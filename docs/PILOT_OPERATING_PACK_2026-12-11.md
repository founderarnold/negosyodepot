# Controlled pilot operating pack

Prepared: 2026-12-11  
Status: **owner go-ahead received — separate signoffs and hosted checks still required**
Launch boundary: controlled allowlist pilot only; nationwide launch prohibited

## Owner inputs received 2026-12-14

- Proposed service area: Metro Manila, CALABARZON, and cities and municipalities in Central Luzon. Exact enabled locations and operating capacity still need to be listed before launch. Access remains invite-only by named participant and enabled location.
- Eligible business categories: all types and industries. This is an eligibility rule, not approval of any specific business. Every participating MSME and partner still needs a named authorization record.
- Invitation roster: **empty by owner instruction**. No MSME or partner may be invited, allowlisted, or enabled until the owner approves that invitation individually. The broad eligibility rule does not approve anyone.
- Application review roles: founder and super admin. Assign reachable named people and a backup before opening applications.
- Support role: admin. Assign a named primary and backup, coverage hours, and an escalation contact.
- Pilot decision roles supplied: founder, super admin, and admin. These role labels do not establish the separate named Accounting, Legal, Security, Privacy, Operations, and Product approvals required by the release gate.
- Named roles supplied later: **Mark Tomon is the admin and incident contact**; **Arnold is the founder and super admin**; **Angelo is the backup support person**. Arnold is assigned to Accounting and Legal review; Angelo is assigned to Security and Privacy review. Full names, reachable private contact methods, and coverage hours still need verification where absent.
- On 2026-12-17, the owner instructed the team to approve the controlled release and continue its backup, preview, and safety checks. This is recorded as owner intent to proceed through the gates; it is not evidence that Accounting, Legal, Security, Privacy, or the exact deployment passed their separate checks.
- Retention choice supplied later: **90 days**. Treat this as the proposed maximum for ordinary pilot records, subject to Privacy, Legal, and Accounting review for mandatory longer retention or documented holds.
- Vercel and Supabase access: dashboard visibility was verified on 2026-12-14. Vercel lists all three web projects. One Supabase account holds the FLAME PH and MarketplacePH projects; a second holds `Negosyo Depot Web App Dev v1`. The owner authorized that second project for synthetic pilot testing on 2026-12-17. The signed-in Chrome account now reaches the second project, while the in-app browser and local Supabase CLI still use a different account. The project remains unconnected to Vercel and has no verified hosted backup or restore. A read-only SQL query on 2026-12-17 counted zero auth users, storage objects, public base tables, and migration-history tables.
- On 2026-12-18, a manual three-file database export of the approved synthetic-test project was saved locally and checksum verified. A fresh local practice restore of its empty schema/data passed after omitting one platform-managed role-setting line in a scratch copy. This is not a verified production backup or full hosted recovery. The project remains unconnected to Vercel and has no pilot schema.
- The owner later confirmed that Arnold approved Accounting and Legal and Angelo approved Security and Privacy for this exact pilot release. These are owner-reported approvals; no separate reviewer attestations or PR reviews have been received. Final promotion still requires passing hosted checks and a release record tied to the exact deployed commits.

This pack completes the decisions that engineering can responsibly propose. It does not invent a person's consent, create an email mailbox, or grant access to Vercel, Supabase, Namecheap, GitHub, or a third-party staging service.

## Named pilot roles and approval state

| Responsibility | Person supplied by owner | Current evidence |
| --- | --- | --- |
| Founder, super admin, owner release decision | Arnold | Owner instructed continuation and approval of a controlled release on 2026-12-17; final promotion remains conditional on release checks |
| Admin, support primary, incident contact | Mark Tomon | Role assignment received; private contact route and coverage not verified |
| Support backup, Security, Privacy reviewer | Angelo | Owner reports Security and Privacy approved; full name, private contact route, and independent reviewer records not verified |
| Accounting and Legal reviewer | Arnold | Owner reports Accounting and Legal approved; independent reviewer records not verified |
| Operations and Product approver | Pending named assignment | No separate signoff recorded |

The invitation roster is empty. Each future business invitation still requires individual owner approval. No role assignment in this table grants a production credential or constitutes a reviewer's signoff.

## Proposed pilot scope

- Geography: **Metro Manila, CALABARZON, and Central Luzon cities and municipalities**, per the 2026-12-14 owner input. Enable only the exact locations listed in the approved release record. The release record must show the owner's manual approval.
- Partner types: brand owner, fulfillment hub, logistics partner, and B2B provider.
- Access: exact FLAME PH immutable subjects, stored only as SHA-256 allowlist hashes.
- Records: synthetic records or records with express authorization attached to the restricted release record.
- Payments: external-payment records only. NegosyoDepot does not process or hold funds in this pilot.
- MarketplacePH remains authoritative for catalog publication, commercial price, and sellable inventory.

## Minimum pilot roster

Assign one real, reachable person to every row. One person may hold several roles only when the owner accepts the conflict and a backup is named.

| Slot | Minimum count | Scope | Assignment state |
| --- | ---: | --- | --- |
| Release owner | 1 | Final scope and promotion decision | required |
| Operations lead / incident commander | 1 | Daily pilot, queue ownership, incident command | required |
| Security lead | 1 | Security exceptions, incident escalation, key rotation | required |
| Privacy lead | 1 | consent, deletion, retention, data-subject requests | required |
| Accounting reviewer | 1 | external payment records, fees, reconciliation | required |
| Legal reviewer | 1 | terms, complaints, conduct, partner agreements | required |
| Product owner | 1 | acceptance criteria and pilot outcomes | required |
| Application reviewers | 2 | dual coverage for partner applications | required |
| Support primary | 1 | first response during operating hours | required |
| Support backup | 1 | absence and incident coverage | required |
| Approved MSMEs | 3–10 | expressly authorized pilot participants | required |
| Fulfillment hub | 1–2 | exact approved pilot service areas | required |
| Logistics partner | 1–2 | exact approved pilot lanes only | required |

Raw subject IDs, phone numbers, and personal email addresses belong in the restricted release record, never in Git. Each participant must have an approval state, role, organization, geography, authorization basis, immutable FLAME subject hash, start date, and removal date.

Current approved participant count: **0**. Keep the allowlist empty until individual approvals are documented. The minimum counts above are launch targets, not permission to create placeholder or automatic invitations.

## Contact plan to provision

Use role mailboxes so staff changes do not require code changes. These aliases are naming recommendations, not claims that the mailboxes already exist:

- `pilot-support@negosyodepot.com` — primary support queue
- `pilot-privacy@negosyodepot.com` — privacy and deletion requests
- `pilot-security@negosyodepot.com` — vulnerability and incident escalation
- `pilot-operations@negosyodepot.com` — operating queue and incident commander
- `pilot-accounting@negosyodepot.com` — fee/payment-record reconciliation
- `pilot-legal@negosyodepot.com` — legal and complaint escalation

Before approval, verify that each mailbox exists, has at least two authorized recipients where appropriate, supports multi-factor authentication, and has an absence/escalation rule. Store the verified addresses and phone escalation path privately.

## Proposed privacy and retention schedule

The owner proposed a 90-day maximum for ordinary pilot records. This schedule requires Privacy, Legal, and Accounting approval before use; a documented legal or accounting obligation may require a longer period:

| Data class | Proposed retention | Disposal / exception |
| --- | ---: | --- |
| Unsubmitted application drafts | 30 days after last activity | delete unless user resumes or legal hold applies |
| Rejected/withdrawn application evidence | 90 days after final decision | delete objects and retain minimal audit fact |
| Approved pilot application evidence | 90 days after offboarding | delete unless law/contract requires longer |
| Operational transaction records | 90 days after closure | extend only under documented accounting/legal basis |
| External payment declarations | 90 days after closure | no card/bank credentials; accounting/legal hold may extend |
| Security and access logs | 90 days | restrict access; incident hold may extend |
| Audit events | 90 days | append-only; minimize metadata; incident/legal hold may extend |
| Integration inbox/outbox payloads | 90 days after success | dead letters retained until resolved, then 90 days |
| Backups | 35 days rolling | encrypted provider deletion; legal hold documented separately |

Deletion must include primary rows, private storage objects, derived projections where appropriate, and scheduled backup expiry. Audit events retain only safe references and the fact of deletion.

## Incident process

1. Support records the time, reporter, affected role, safe correlation ID, and observed behavior—never passwords, tokens, or raw evidence.
2. Operations assigns severity and becomes incident commander until the named commander accepts ownership.
3. Security is paged immediately for unauthorized access, secret exposure, signature/replay failure, malware, or allowlist bypass.
4. Privacy is paged for unauthorized personal-data access or loss; Legal determines notification obligations and timing.
5. Disable fulfillment and integration workers, preserve logs/audit evidence, and roll back the immutable deployment when a production gate fails.
6. Owner decides whether the pilot remains paused. Restart requires a new hybrid approval record tied to the corrected Git commit.

Suggested severity targets: Sev 1 acknowledge in 15 minutes and contain in 60; Sev 2 acknowledge in 30 minutes and contain in 4 hours; Sev 3 acknowledge within one business day. The owner must approve actual coverage hours and escalation numbers.

## Hybrid approval policy

Automatic approvals may attest only to source-control cleanliness, tests, additive migrations, preview smoke checks, and backup/restore evidence for the exact candidate SHA. Owner, Security, Privacy, Operations, Accounting, Legal, and Product approvals are always manual, named, dated, and evidence-linked. A failed automatic control blocks promotion; a passing automatic control never substitutes for a human approval.

## Credential provisioning matrix

| Credential | Provisioning action | Storage | State |
| --- | --- | --- | --- |
| FLAME ↔ Negosyo SSO secret | generate 32+ random bytes and set identically in both projects | Vercel encrypted env | account access required |
| FLAME ↔ Marketplace SSO secret | generate 32+ random bytes and set identically in both projects | Vercel encrypted env | account access required |
| Integration signing secret | generate 32+ random bytes and set in MarketplacePH and NegosyoDepot | Vercel encrypted env | account access required |
| Integration worker secrets | unique per application/environment | Vercel encrypted env | account access required |
| Rate-limit salts | unique per application/environment | Vercel encrypted env | account access required |
| Supabase URLs/public keys | obtain from each approved hosted project | Vercel env | hosted projects required |
| Supabase service-role keys | obtain/rotate in each hosted project; server-only | Vercel encrypted env | hosted projects required |
| Vercel/GitHub access | grant least-privilege deployment/review access | provider accounts | administrator required |
| Namecheap access | keep with DNS owner; use only if DNS change is approved | provider account + MFA | DNS owner required |

Never place real values in this document, Git, issues, screenshots, CI logs, or chat. After provisioning, record only secret names, owning system, rotation date, and verifier in the restricted release record.

## Approval checklist

- [ ] Owner approves the exact enabled cities/municipalities within Metro Manila, CALABARZON, and Central Luzon, and the named roster.
- [ ] Every MSME/partner provides express authorization and is allowlisted.
- [ ] Support aliases and escalation phones are tested.
- [ ] Privacy and Legal approve the retention schedule or replace it with an approved version.
- [ ] Accounting approves external-payment and fee reconciliation procedures.
- [ ] Security approves key custody, rotation, monitoring, and incident coverage.
- [ ] Hosted staging credentials are provisioned without entering source control.
- [ ] Automatic controls pass for the exact candidate Git SHA.
- [ ] Production backup identifier and successful isolated restore evidence are attached.
- [ ] Owner manually changes the release record to `approved` and authorizes the promotion window.
