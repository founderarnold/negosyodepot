# NegosyoDepot release note — December 2026 (Steps 2–13)

Short version for the owner. Covers everything merged to `main` from PR #6 to PR #22, plus PR #23 (preview testing).
The live site (negosyodepot.com) already shows the merged code, because Vercel deploys `main` to Production.

## What changed

| Area | What members get | PR |
| --- | --- | --- |
| Navigation | New phone bar (Home, Explore, Create, Inbox, Me), drawer menu, works 320px to desktop | #6, #18 |
| Home and journey | "What do you want to do?", "Your next step", one-question welcome survey that skips what FLAME PH already knows | #7, #8, #9 |
| Listings | Real listings stored in Supabase with private photos and a review queue | #10 |
| Franchise | Franchisor readiness, 6-step listing with disclosure card, lead pipeline; buyer filters, save, compare, questions, discovery calls | #11, #12 |
| Business sale | Anonymous teasers, in-app NDA, seller approval, deal rooms | #13 |
| Suppliers and wholesalers | Capability profiles, find suppliers, quote and sample requests, buying requirements with compare, accept, reorder | #14, #15 |
| Professionals | Fixed-scope service packages and consult threads inside each journey | #16 |
| Inbox | One Inbox for inquiries, RFQs, quotes, offers and deal rooms, unread badge, alerts on FLAME PH | #17 |
| Points and Me | FLAME PH rewards points on the Me page, invite link, one points system with levels Spark to Beacon (old Bronze names gone) | #18, #22 |
| Brand and stories | New logo, favicon, app icons; flameph.org-style home top with shared Stories | #19, #20 |
| Budget plan | Budget wizard, matches with payback time, readiness and launch checklists | #21 |
| Preview testing | A Preview can sign in through a FLAME PH preview (settings ignored on Production) | #23, flameph-web2 #124 |

Not turned on: the **Fulfillment by MSMEs pilot** stays off. It needs its own approval later.

## What was tested (21–22 Dec 2026)

- **Automated:** type check, build, all 26 test files (every route at 7 screen widths with accessibility checks), and every database
  change applied, tested and rolled back on a scratch database. All passed.
- **Preview walk-through (signed out)**, on the PR #23 preview with the dev database: 31 journey pages render with the right heading and
  no page errors: newbie (welcome, budget, matches, ready, launch), franchisor, franchise buyer, seller, supplier, wholesaler
  (buying requirements), professional, investor (funder finder), plus Home, Inbox and Me. The dev database answers; pages that need
  an account correctly ask to sign in.

## Known limits

- **Sign-in, badges, points events and Inbox alerts were not tested end to end on a preview.** FLAME PH's preview has no database
  and no sign-in keys (only the live site does), so no preview can sign a member in. These paths are covered by automated tests with
  a stand-in FLAME PH only. See PR #23 for the options.
- **The live site has no database settings** (Supabase keys are on Preview only), so on negosyodepot.com, listings, leads, quotes, deal
  rooms, Inbox and points events show their "not connected yet" state until the owner connects a production database.
- NegosyoDepot's points change (`20261225000001_points.sql`) is **not yet applied to the dev database**, so points events can't be
  stored even on Preview until the owner says go.
- Shared Stories and "Inbox on FLAME PH" links always point at the live flameph.org, even on a preview.
- "Share and earn" points for higher-tier members is shown as **coming soon**; it is not built.
- Not checked here (other work in progress): the new post notice and link-preview wording, and the cross-site rewards wording on
  flameph.org, marketplaceph.com and managerspizza.com.

## How to roll back

- **Website code:** in Vercel, open the negosyodepot project, Deployments, pick the last good Production deployment and choose
  **Instant Rollback** (takes effect in seconds). To undo one feature for good, press **Revert** on its PR in GitHub and merge the revert.
- **Preview testing change (PR #23 / flameph-web2 #124):** revert the PR, or leave `FLAME_HUB_URL`, `SITE_ORIGIN`, `FLAME_HUB_BYPASS`
  and `SSO_PREVIEW_ORIGIN_NEGOSYODEPOT` unset; Production never reads them.
- **Dev database changes:** each has an undo file in `supabase/rollbacks/` (run newest first). They only touch the dev project; the
  live site has no NegosyoDepot database yet.
