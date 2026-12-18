# NegosyoDepot ecosystem reuse map

Prepared 2026-12-18 (Step 1 of the NegosyoDepot improvement plan). Read-only audit: no app code, database or Vercel setting was changed.

Sources read:

- `founderarnold/negosyodepot` `main` at `243abf0` and `codex/social-home-sso-audit` (draft PR #4) at `9d44703`.
- `founderarnold/flameph-web2` `main` at `a319bf0` (2026-12-18): `src/lib/member-shell.ts`, `src/lib/growth.ts`, `src/lib/ecosystem-sso.ts`, `src/app/api/ecosystem/*`, and migrations 0003, 0021, 0022, 0024, 0025, 0026, 0031-0039 and 0042.
- GitHub deployment records for the `negosyodepot` Vercel project, and the live page at https://www.negosyodepot.com.

## 1. What is deployed

| Item | Finding | Evidence |
| --- | --- | --- |
| Production branch | `main` | All six Vercel deployments marked "Production" on GitHub were made from `main` commits. Every deployment of `codex/social-home-sso-audit` is "Preview". |
| Production commit | `243abf0` (merge of PR #3, 2026-11-18) | Latest Production deployment `7888589054`, status success, 2026-11-18 15:59 UTC. The Vercel commit status on `main` is "Deployment has completed". |
| negosyodepot.com serves it | Yes | On 2026-12-18 the live home page loads `app-fulfillment.js?v=6`, `ecosystem-footer.js?v=1`, `redesign.js?v=14` and none of PR #4's scripts. `/api/fulfillment/status` (added by PR #4) returns 404. This matches `main`. |
| Latest preview of PR #4 | `9d44703`, https://negosyodepot-rllwpvvdi-founderarnold.vercel.app | Vercel Preview deployment, 2026-12-18 16:13 UTC. |

Note: the Vercel dashboard itself was not opened. The production-branch setting is inferred from the deployment records and the live page, which agree.

## 2. main compared with PR #4

`main` is an ancestor of `codex/social-home-sso-audit`. PR #4 is 50 commits ahead and 0 behind, so it merges without conflicts. It changes 215 files (+20,002 / -300). The other `codex/*` branches (`fulfillment-by-msmes-phase1`, `ia-simplification`, `franchise-navigation`) are fully contained in PR #4.

### 2.1 What PR #4 adds

| Area | What it adds | Main files |
| --- | --- | --- |
| Fulfillment by MSMEs | Entry page and four role journeys (brand owner, hub operator, logistics, B2B provider), private evidence uploads, scoped admin review | `public/fulfillment-by-msmes.js`, `public/*-journey.js`, `app/api/fulfillment/*`, `app/fulfillmentbymsmes/` |
| Business acquisition | Buy, sell and pasalo journeys with structured listings, inquiries and reports. Document sharing is hard-coded off | `public/business-acquisition.js`, `app/api/business-acquisitions/*`, `lib/business-acquisition.ts` |
| B2B capability directory | Reviewed-only supplier and provider profiles, private RFQ | `public/b2b-directory.js`, `app/api/fulfillment/b2b-directory/*` |
| Transaction workspace | NegosyoDepot transactions, handoffs, proofs, documents, payment evidence, messages, disputes | `public/transaction-workspace.js`, `app/api/fulfillment/transactions/*` (1,241 lines) |
| Profile sync | Consent-based copy of FLAME PH profile fields | `app/api/profile-sync`, `lib/profile-sync/*`, `public/profile-sync.js` |
| MarketplacePH integration | Signed inbound events, outbox, stock reservation and release | `app/api/integrations/marketplace/*`, `lib/integrations/marketplace.ts` |
| Home and navigation | Signed-in feed home ("Good day, name"), simpler menu, senior-friendly theme, new phone dock (Home, Find, Fulfillment, My Workspace, More), franchise buyer and seller guides, official branding | `public/home-experience.js`, `information-architecture.js`, `senior-friendly*.{js,css}`, `franchise-guides.js`, `official-branding.*` |
| Mobile quality | Accessibility and performance fixes, Lighthouse and Axe scripts | `public/mobile-quality.*`, `scripts/mobile-quality.mjs` |
| Database | 12 Supabase migrations (101 tables in the local rehearsal), each with RLS and SQL tests, 10 rollback files | `supabase/migrations/2026112*-2026120*`, `supabase/tests`, `supabase/rollbacks` |
| Security | Request body limits, rate limits, upload checks, CSP widened for MarketplacePH and Supabase images, a body limit on the FLAME badge notice route | `lib/fulfillment/body-limit.ts`, `rate-limit.ts`, `upload-validation.ts`, `next.config.ts` |
| Tests and release | 30 test files, pilot release gate, post-deploy smoke, CI workflow, live baseline capture | `tests/*`, `scripts/*`, `.github/workflows/pilot-release-checks.yml` |
| Docs | 5 ADRs (three-app ownership, SSO, profile sync, fulfillment system of record, MarketplacePH handoffs), runbooks, the Prompt 19 owner report (NO-GO) | `docs/` |

### 2.2 What is switched off

| Switch | Default | Effect |
| --- | --- | --- |
| `NEXT_PUBLIC_FULFILLMENT_ENABLED` | `false` | Identity, applications, brand owner, hub operator and logistics APIs answer 503 `fulfillment_disabled`. |
| `PILOT_ACCESS_MODE` + `PILOT_ALLOWED_SUBJECT_HASHES` | `disabled`, empty | In production every write and private read (`fulfillmentActor`) is refused unless allowlist mode has hashes. The roster is empty. |
| Supabase env (`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`) | not set in production | No NegosyoDepot database is connected. The status endpoint reports `databaseConfigured: false`. |
| `PROFILE_SYNC_ENABLED` / `PROFILE_SYNC_PROVIDER` | `false` / `disabled` | No FLAME PH profile endpoint is approved, so the code stops with `flame_profile_interface_not_approved`. |
| Business-acquisition document sharing | hard-coded `enabled: false` | Pending legal and privacy review. |
| `NEXT_PUBLIC_FLAME_ADS_ENABLED` | `false` | FLAME Ads stay off. |
| `INTEGRATION_*` secrets | not set | MarketplacePH events answer 503 `integration_not_configured`. |

Gap to note: the B2B directory, business-acquisition and transaction APIs do not check `NEXT_PUBLIC_FULFILLMENT_ENABLED`. They are kept off only by the pilot allowlist and the missing database. If someone later sets the Supabase variables and allowlist mode in production, those three turn on even with the fulfillment flag still `false`. Their `/public` read routes also call the database client without the flag and will error (500) while no database is set.

What a visitor would see if PR #4 were merged today: the new home, dock, menus, guides and journey pages are plain front-end and would go live. The forms behind them would answer "unavailable" because the APIs are off. This has not been checked on the preview at every width.

### 2.3 What is safe to keep

Test results on `9d44703` in this audit: typecheck passed; 12 of the 14 runnable suites passed (routes: 72 hash routes and 11 redirects at 5 widths; home; profile sync; brand owner; hub operator; B2B directory; business acquisition; transaction layer; branding; security integration; pilot release gate; DB contract: 18 RLS tables). `test:logistics` could not start its browser here and `test:security-controls` needs a production build server; both failures are environment issues, not test failures. Database suites need local Supabase and were not run.

| Keep (low risk, reuse in Steps 2-14) | Why |
| --- | --- |
| Route contract test (`tests/public-routes.mjs`, `public-route-manifest.mjs`) | Guards "keep every existing URL working". |
| Security helpers: `body-limit.ts`, `rate-limit.ts`, `upload-validation.ts`, the badge-notice body limit | Small, tested, no data. |
| SSO hardening doc and ADRs 0001-0005 | Match the three-app ownership rules. |
| Business-acquisition UI and schema (buy, sell, pasalo) | Journey 4 core; additive; RLS tested. Must reuse FLAME PH inbox and records (see section 4). |
| Franchise buyer and seller guides | Plain content, no data. |
| Mobile-quality fixes and scripts | Needed for the 360 px and 200% zoom rules. |

| Keep but rework before release | Why |
| --- | --- |
| B2B directory | Overlaps FLAME PH partner applications and Supplier Best Offer (0031, 0032). |
| Transaction workspace, payment evidence, disputes, messages | Duplicates FLAME PH requests, quotes, transaction records, disputes (0022) and messenger (0021). |
| Profile sync | Duplicates `/api/ecosystem/my-businesses`, which FLAME PH already serves. |
| Hub operator journey | FLAME PH already has a fulfillment hub sign-up dashboard (`/workspace/fulfillment-hub`). |
| New phone dock and signed-in feed home | Do not match the goal: the goal asks for Home, Explore, Create +, Inbox, Me and a "What do you want to do?" home. |
| Sample B2B posts on the home feed | Labelled "Sample", which is allowed, but should be clearly marked as examples or removed. |

| Leave switched off | Why |
| --- | --- |
| Fulfillment pilot, MarketplacePH reservations and outbox | Owner report 2026-12-19: NO-GO. Not part of Steps 2-14. |

## 3. FLAME PH features available to reuse

| FLAME PH feature | Where | How another site can use it today |
| --- | --- | --- |
| One-account SSO, logout everywhere, session check | 0025; `/sso/*`, `/api/sso/{establish-ticket,status,logout,token}` | Already used by NegosyoDepot `main` (`lib/sso.ts`, `hubCall`). |
| Trust badge (level Bronze to Platinum by counted records, vetted flag, member since) | 0025 `ecosystem_badges`; `POST /api/ecosystem/badges` | Signed server-to-server, max 50 members a call, consent 3 required, switch `badges` starts OFF. Already called by `main` `/api/me`. |
| Member's own businesses | 0039; `POST /api/ecosystem/my-businesses` | Signed server-to-server, purpose `business-share`, fixed public fields only, every call logged. Built for MarketplacePH; NegosyoDepot needs its own purpose or client entry. |
| Member types (business, aspiring_entrepreneur, professional_expert, manufacturer_supplier, community_leader, investor_funder) | 0026, 0042 `profiles.member_type` | **Not shared with other sites yet.** No API or SSO claim returns it. |
| Rewards points balance | 0003, 0022 `member_points()` | Computed from FLAME PH tables only (referrals 50, reviews 10, events 20, milestones 15, deals 10, counted records 20) minus redemptions. **There is no table or API for points from another site.** |
| Growth stages and milestones (Discover, Start, Build, Grow, Scale) | `src/lib/growth.ts`, 0003 `member_milestones` | Code and data on FLAME PH only. Not shared. |
| Inbox, direct messages, notifications | 0021 `conversations`, `direct_messages`, `member_notifications` | FLAME PH pages only (`/messages`, `/workspace/inbox`). No cross-site API. |
| Requests, quotes and two-sided transaction records, disputes | 0022 `service_requests`, `service_quotes`, `transaction_records` | FLAME PH pages only (`/requests`, `/records`). No cross-site API. Records feed the badge and points. |
| Group orders | 0024 on `deals` and `deal_participants` | FLAME PH pages only (`/group-order`). |
| Investor/funder registrations and investment holds | 0026 | FLAME PH only. Posts by investors are checked and held. |
| Partner accreditation: applications, Supplier and Service Best Offers, territories (PSGC), commission ledger (record only), samples and complaints, FLAME Signature manufacturing, contracts | 0031-0038; `/partner-us/*` | FLAME PH only. Accredited partners are not exposed to other sites. |
| Signed-in app shell | `src/lib/member-shell.ts` | Phone bar for members today is NegosyoDepot, MarketplacePH, Create, Workspace, Home (owner, 16 Dec 2026). Visitors: Home, Explore, Join Free, Free Tools, Menu. `/go/<site>` hands members to other sites. |

## 4. Feature-by-feature reuse map

Status: **Reuse now** = an API exists. **Link** = send the member to the FLAME PH page through `/go`. **Needs FLAME PH API** = a small server-to-server endpoint must be added in `flameph-web2` first (separate PR, owner merges). **Duplicate** = PR #4 or `main` builds its own copy today.

| NegosyoDepot feature (journey) | Reuse from FLAME PH | Status | Duplicated today |
| --- | --- | --- | --- |
| Sign in, sign out, session (all) | SSO, 0025 | Reuse now (`main`) | No. |
| Trust labels in plain words (all) | `ecosystem_badges`: level, counted records, `verified` (= business documents reviewed by FLAME PH), member since | Reuse now | `main` `auth.js` shows "· Verified"; replace with "Documents reviewed by FLAME PH". `main` sample listings show "Seller details reviewed" on made-up listings: must be removed or labelled as examples. |
| "Profile complete" and "identity checked" labels | Business completion (0011), profile onboarding (0016), account verification (0008) | Needs FLAME PH API (add fields to the badge answer) | No. |
| "FLAME PH accredited partner" label (journeys 5, 7) | `partner_profiles` and accreditation (0031) | Needs FLAME PH API (accredited flag and role in the badge answer) | PR #4 B2B directory runs its own review. |
| Home pre-selection by member type (all) | `profiles.member_type` (0026, 0042) | Needs FLAME PH API (add to badge answer or SSO claim) | No. |
| "Your next step" card (all) | Growth stage and milestones (`growth.ts`, 0003) | Needs FLAME PH API for stage; NegosyoDepot can compute deal-side steps itself | No. |
| Business profile prefill for listings, seller, supplier (3, 4, 5) | `/api/ecosystem/my-businesses` | Reuse now (add NegosyoDepot as an allowed client) | PR #4 profile sync copies profile fields with its own consent tables. |
| Inquiries, Q&A, messages between buyer and seller (2, 4, 5, 6) | Messenger and notifications (0021) | Link now; Needs FLAME PH API to start a conversation from NegosyoDepot | PR #4 transaction workspace has its own messages. |
| RFQ, quotes, compare quotes (5, 6) | Requests and quotes (0022) | Link now (`/requests/new`); Needs FLAME PH API to create a request with a NegosyoDepot reference | PR #4 B2B private RFQ. |
| Deal confirmation, deal records, disputes (2, 4, 5, 6) | Transaction records and disputes (0022) | Needs FLAME PH API (create a two-sided record from NegosyoDepot) | PR #4 transactions, payment evidence, disputes. |
| Group order, reorder (6) | Group orders (0024) | Link now (`/group-order/new`) | No. |
| Supplier MOQ tiers, samples (5) | Supplier Best Offer items (0032), samples (0035) | Link for accredited partners; NegosyoDepot keeps its own public capability listing | PR #4 B2B directory (partly). |
| Service packages inside journey steps (7) | Service Best Offer packages (0036) | Needs FLAME PH API (read accredited service packages) | No. |
| Toll and OEM makers (5) | FLAME Signature manufacturing (0037) | Link | No. |
| Master franchisor territory rights (3) | Territories with PSGC codes (0033) | Reuse the PSGC area tables idea; FLAME PH territories are for its own partners, not franchise rights. Keep franchise territories in NegosyoDepot. | No. |
| Investor mandate and matched opportunities (8) | Investor registration and holds (0026) | Needs FLAME PH API (investor flag); keep all investor safety holds | `main` Investor/Funder page is a static guide. |
| Rewards points (all) | `member_points()` | **Needs FLAME PH change**: a points-event table and signed endpoint (idempotent event id, cap, reversal), then add it to `member_points()` | No. |
| Notifications for new leads and offers (3, 4) | `member_notifications` (0021) | Needs FLAME PH API | No. |
| Business listings, franchises, packages, pasalo, deal room (2, 3, 4) | None | NegosyoDepot owns these (ADR 0001). Use PR #4 business-acquisition schema as the start. | No. |
| Retail products, checkout, jobs, riders | MarketplacePH | Link only | PR #4 MarketplacePH reservation path (off). |
| Fulfillment hub sign-up | FLAME PH `/workspace/fulfillment-hub` | Link | PR #4 hub operator journey. |
| Phone tab bar | `member-shell.ts` | Copy the style; see open question 1 | PR #4 and `main` each have their own dock. |

### Duplicates to resolve

1. PR #4 transaction workspace (transactions, messages, payment evidence, disputes) vs FLAME PH 0021 and 0022.
2. PR #4 profile sync vs FLAME PH `/api/ecosystem/my-businesses`.
3. PR #4 B2B directory review vs FLAME PH partner applications and Best Offers (0031, 0032).
4. PR #4 hub operator journey vs FLAME PH fulfillment hub sign-up.
5. NegosyoDepot `main` and PR #4 both define their own phone dock; neither matches FLAME PH.

## 5. Recommended base branch for Steps 2-14

**Recommendation: `main`.**

Reasons:

1. It is what Vercel deploys to negosyodepot.com, so every small PR goes live as soon as the owner merges it, and rollback is one Vercel promote.
2. PR #4 is 20,000 lines, still a draft, and its fulfillment pilot is NO-GO. Basing every step on it would tie each small change to an unreleased bundle.
3. Several PR #4 parts duplicate FLAME PH (section 4). Starting from `main` avoids shipping those copies.

How to use PR #4: keep it open as a parts bin. When a step needs a part, bring that part to `main` in its own small PR (for example the route contract test first, then the security helpers, then the business-acquisition schema with FLAME PH inbox and records wired in). Each such PR is additive and keeps the fulfillment flags off.

## 6. Open questions for the owner

1. Phone tab bar: the goal says "same order and style as flameph.org (Home, Explore, Create +, Inbox, Me)". flameph.org today shows members NegosyoDepot, MarketplacePH, Create, Workspace, Home, and visitors Home, Explore, Join Free, Free Tools, Menu. Which should NegosyoDepot copy?
2. FLAME PH APIs: may Steps 2-14 include small additive PRs in `flameph-web2` (member type, profile complete, accredited partner and points events in signed calls)? Without them, pre-selection, trust labels and points stay off.
3. PR #4: confirm it stays a draft parts bin and is not merged as a whole.
