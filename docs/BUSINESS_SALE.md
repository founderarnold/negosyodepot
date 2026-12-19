# Business sale and deal room

Journeys 4 (seller and pasalo) and the buyer side of "Buy an existing business". Code: `public/sale.js`,
`public/sale.css`, `lib/sale.ts`, `lib/deal-storage.ts`, `app/api/sale/*`.

## Pages

| Address | What it does |
| --- | --- |
| `#/sell` | Seller step 1: ten preparation items (records, permits, lease, debts, staff, value range…). Ticks stay on the device (`nd_sale_prep_v1`). Shows the seller's teasers when the database is on. The old `#/sell-business` guide still works and is linked. |
| `#/sell/teaser` | Seller step 2: anonymous teaser in five steps. Kind of business, category, city or province, years operating, staff, monthly sales band, optional asking price, reason category, what is included, title and short description. Phone numbers, emails, links and street addresses are refused. The draft is always kept on the device (`nd_sale_teaser_v1`). |
| `#/buy-business` | Buyers browse published teasers. Filters (asking price, city or province, category, years operating) open in a bottom sheet below 1024px and sit above the list from 1024px. From 600px a teaser opens next to the list. With no listings, "Show examples" shows three made-up teasers marked "Example, not a real offer"; they cannot take requests. |
| `#/buy-business/<id>` | One teaser with a sticky "Request the deal room". Signed-in buyers read the NDA in the app, tick "I accept", introduce themselves and give a budget range and timeline. |
| `#/deal-rooms` | Both sides. Seller: each request with the buyer's introduction, budget and timeline, and Approve or Decline (with an optional note). Buyer: the status of each request and the seller's note; withdraw while waiting. |
| `#/deal-room/<id>` | Only the seller and an approved buyer. Shared checklist (records, visit, terms, agreement, handover; each side ticks its own box), private documents (10-minute links), questions and answers, offers with amount and terms (accept, decline, counter, withdraw), and the timeline. A "Next step in this deal room" card picks one action. At the records step it shows published service packages for the deal stage, or says plainly that none are listed yet. Phone: tabs above the section. 600px: sections beside the list of tabs. 1024px: tabs, section and a context panel (deal summary and timeline). |

"Your next step" (journey.js) uses only counts kept on the device: preparation ticks, the teaser draft, saved teasers,
requests sent, and the numbers of waiting and open rooms from the last visit to `#/deal-rooms` (`nd_sale_rooms_v1`).

## Server routes

| Route | Uses |
| --- | --- |
| `GET/POST /api/sale/listings` | The member's teasers; save, send for review (`submit_listing_for_review`), move back to draft. |
| `GET /api/sale/browse` | Published teasers (no business name exists to send). |
| `GET /api/sale/nda` | The current NDA text and version. |
| `GET/POST/PATCH /api/sale/rooms` | The member's rooms on both sides (`my_deal_rooms`); `request_deal_room`; `decide_deal_room`. |
| `GET/POST /api/sale/rooms/<id>` | Everything in one room; one change (tick, add item, question or answer, offer, respond, withdraw a document). |
| `GET/POST /api/sale/rooms/<id>/documents` | A 10-minute signed link to one file (and "opened" on the timeline); share a file (up to 4 MB: PDF, JPG, PNG, WebP, CSV, XLSX, DOCX). |
| `GET /api/sale/services` | Published service packages whose journey stage is qualify or deal. |

Every call runs as the visitor or as the signed-in member (5-minute member token). No service-role key. All routes
answer `{ configured: false }` until the Supabase settings are in Vercel, and the pages then say so in plain words.

## Database

`supabase/migrations/20261220000001_business_sale.sql`

- `listing_business_for_sale.reason_category`.
- A business-for-sale or pasalo listing can never carry `organization_name` or `organization_ref` (both are public).
- Review needs a complete teaser: city or province, revenue band, years operating, reason, what is included.
- `deal_nda_terms`: NDA text by version; versions are never rewritten or deleted.
- `deal_rooms`: one per buyer and listing, made only by `request_deal_room` (signed in, current NDA, published
  listing, not your own). The seller approves, declines or closes; the buyer withdraws (`decide_deal_room`).
  Members can't read the subjects behind a room.
- `deal_room_events`: the timeline, written only by the database.

`supabase/migrations/20261220000002_deal_room.sql`

- `deal_documents` and the private `deal-documents` bucket. The database sets each file's path; storage only accepts
  an upload to that path from the side that made the row, and only signs a link for the seller or an approved buyer
  while the document is not withdrawn. No update or delete on files.
- `deal_checklist_items` (standard list added on approval; `tick_deal_item`, `add_deal_item`).
- `deal_messages` (`post_deal_message`: answers only to the other side's question).
- `deal_offers` (`make_deal_offer` replaces the open offer; `respond_deal_offer`: the other side accepts or declines,
  the maker withdraws; nothing new after an accepted offer).
- Nothing is changed directly or deleted. Once a room is closed or withdrawn it is read-only for the seller and closed
  to the buyer.

Tests: `supabase/tests/business_sale_rls.sql` (46 checks) and `supabase/tests/deal_room_rls.sql` (52 checks), run by
`npm run test:db` together with the rollbacks and a re-apply.

## Applying to the dev project

In the Supabase dashboard for "Negosyo Depot Web App Dev v1", SQL Editor: paste and run
`20261220000001_business_sale.sql`, then `20261220000002_deal_room.sql`. Then paste and run each test file; they end
with "All business sale RLS tests passed" and "All deal room RLS tests passed" and change nothing (they roll back).
As with the franchise tests, remove the `\set ON_ERROR_STOP 1` line first and choose "Run without RLS" if the editor
warns about `tests.ids`.

## Rolling back

Code: remove `sale.js` and `sale.css` from `scripts/build-bundles.mjs`, run `npm run build:bundles`, and revert the
nav and journey links (one revert of the pull request does all of this). Every old address keeps working either way.

Database, only while there is no real data: `supabase/rollbacks/20261220000002_deal_room.rollback.sql`, then
`supabase/rollbacks/20261220000001_business_sale.rollback.sql`. Each refuses to run once rooms or room content exist;
after that, turn the pages off instead.
