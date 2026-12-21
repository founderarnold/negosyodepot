# Budget plan, readiness and launch checklists (Step 13)

Code: `public/budget.js`, `public/budget.css`. Test: `npm run test:budget` (7 widths, axe, 44px targets).

| Page | What it does |
| --- | --- |
| `#/budget` | Five short screens, one question each: capital, city or province, hours a week, interests, risk comfort. Each can be skipped. Starts from the welcome survey's budget and the FLAME PH province when known. |
| `#/budget/results` | Franchises whose cheapest package fits the capital, offered in the place (or nationwide), in the chosen kinds of business. Shows the total investment, only the packages within budget, outlets open and closed, and the payback range **exactly as the franchisor gave it**, or "Not given". Low risk sorts by fewest closures; otherwise by lowest start cost. Links to FLAME PH business calculators and to professional packages (contract review, registration). |
| `#/ready` | Registration, permits, capital, location, supplier. Links to FLAME PH workshops, Ka-FLAME AI, Funder Finder, suppliers and professionals. |
| `#/launch` | Starts after a deal is done: a franchise lead marked "Signed" (link on "Your franchise questions"), a deal room where both sides ticked every handover item (buyer side), or the member saying so. Permits, supplier set-up, FLAME PH free POS, MarketplacePH store, first 30 days. |

Saved on this device in `nd_member_profile_v1`: `budget`, `readiness`, `launch`, `launchTicks`. "Your next step" on Home uses them for the "Start my first business" goal.

## Payback on the disclosure card

Migration `supabase/migrations/20261226000001_franchise_payback.sql` adds optional `payback_months_min`, `payback_months_max`, `payback_note` to `listing_franchise` (existing row level security covers them). Tests: `supabase/tests/franchise_payback.sql` (in `npm run test:db`). Rollback: `supabase/rollbacks/20261226000001_franchise_payback.rollback.sql`.

The form only sends payback fields when the franchisor fills them in, so saving keeps working before the migration is applied to the dev database. Not part of the "complete card" rule.

## Honesty rules

- No figures of our own: totals and payback come from the listing; closures are the franchisor's own counts.
- Payback is labelled "the franchisor's estimate" and the page says it is never a promise.
- Independent legal and financial advice note on results, readiness and launch. No payments on NegosyoDepot.
- Examples only with `?examples=1`, each marked "Example, not a real offer".

## Roll back

Revert the pull request. If the migration was applied and no franchisor has typed a payback yet, run the rollback file; otherwise leave the columns (the pages work without them).
