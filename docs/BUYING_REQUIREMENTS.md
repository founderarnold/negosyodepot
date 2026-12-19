# Buying requirements and quotes

Journey 6 (wholesaler, distributor, bulk buyer) from Discover to Grow, and the quoting side of journey 5 (supplier).

## Pages

| Address | What it does |
| --- | --- |
| `#/requirements/new` | Post a buying requirement in three short parts: what you need (product, category, specifications, quantity, optional target price), delivery (province or region from the PSGC list, needed-by date, sample first yes/no) and who can see it (all matching suppliers, or up to 10 invited suppliers). The draft is kept on the device (`nd_requirement_draft_v1`). `?invite=<supplier>` pre-picks a supplier (linked from each supplier profile). `?reorder=<requirement>` copies an accepted requirement and invites the same supplier. |
| `#/requirements` | The buyer's requirements, with status and number of quotes. Accepted ones offer Reorder. |
| `#/requirements/<id>` | Buyer: quotes side by side. Cards on phones and foldables (requirement next to the cards from 600px), one table with a column per supplier from 1024px. Each quote shows the price for the buyer's quantity (from the tier it reaches), the estimated total, the difference from the target price, minimum order, lead time, delivery terms, good-until date (expired quotes cannot be accepted), price tiers, notes and FLAME PH trust labels in plain words. "Lowest price" marks the cheapest live quote in words. Actions: Accept (asks first, cannot be undone), Ask a question (only the buyer and that supplier see it), Request a sample (reuses the supplier sample request; only when the supplier sends samples), Group order at this price (flameph.org, pre-filled), Reorder (after accepting). The sticky action is "Turn into a group order" while quotes are open, "Find suppliers to invite" with no quotes, "Reorder" after accepting. Supplier: what the buyer needs (not who they are, nor who else sees it), the quote form pre-filled from their capability profile, then their quote, changes or withdrawal, and the questions. |
| `#/supplier/requirements` | Requirements for the supplier: open ones that match a published profile (same category, and delivers to the buyer's area) or that invited them, plus ones they already quoted on with the outcome. |

"Your next step" uses `nd_requirements_v1` (open requirements, quotes on them, accepted ones) and
`nd_requirements_inbox_v1` (matching requirements without a quote), counted on the last visit to each list. The old
device-only `#/looking-for` page still works; menus and the Create sheet now open the new form.

## Matching

A supplier sees an open requirement when one of their published supplier profiles is in the same category and delivers
to the buyer's area: nationwide, the same province or region code, the region of the buyer's province, or, when the
buyer picked a whole region, any province in it. Invited-only requirements reach only the invited profiles, in any
category. A supplier never sees their own requirement.

Notifications are in NegosyoDepot for now (the supplier list and "Your next step"). FLAME PH has no inbox API for other
sites yet; sending these to the FLAME PH inbox is a follow-up.

## Server routes

| Route | Uses |
| --- | --- |
| `GET/POST/PATCH /api/requirements` | `?view=mine`, `?view=for-me`, `?id=`; post; `{ id, action: "close" }`. |
| `GET/POST/PATCH /api/requirements/quotes` | `?requirement=` with FLAME PH badges; a supplier sends, changes or withdraws a quote; `{ id, action: "accept" }` for the buyer. |
| `GET/POST /api/requirements/messages` | Questions and answers under one quote. |
| `POST /api/supplier/requests` | Reused for "Request a sample" (kind `sample`). |

Rules before the database: `lib/requirements.ts` (tests: `tests/requirements-lib.mjs`). Pages: `public/requirements.js`
and `public/requirements.css` (tests: `tests/requirements.mjs`, all seven widths, axe, 44px targets, no sideways scroll).

## Database

`supabase/migrations/20261222000001_buying_requirements.sql` adds `buying_requirements`, `requirement_quotes` and
`requirement_messages`, all with row level security, and the views `my_buying_requirements`, `requirements_for_me` and
`requirement_quote_board`. Member codes are never readable. A posted requirement cannot be edited (close it and post a
new one), nothing is deleted, a buyer keeps at most 20 open requirements, quotes must be good until today or later, one
quote per supplier profile per requirement, only the buyer accepts (`accept_requirement_quote` marks the other open
quotes "not chosen"), and a reorder must point to the buyer's own accepted requirement. Money is in centavos. No
payments: members pay each other directly.

Tests: `supabase/tests/buying_requirements_rls.sql` (59 checks, run by `npm run test:db`). Rollback:
`supabase/rollbacks/20261222000001_buying_requirements.rollback.sql` (refuses to run once real requirements exist).
