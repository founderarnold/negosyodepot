# Franchise journeys

Franchisor side (PR #11) and buyer side of journeys 2 and 3.

## Pages

| Address | What it does |
| --- | --- |
| `#/franchisor` | Readiness self-check (nine yes / not yet questions, kept on the device), then "Start my listing". Shows the member's franchise listings and review notes when the database is on. |
| `#/franchisor/listing` | Six steps: business (pre-filled from FLAME PH), money, terms and territory, training and outlets, package tiers, check and send. The draft is always kept on the device (`nd_franchise_draft_v1`). |
| `#/franchisor/leads` | Lead pipeline: inquiry, call, site check, offer, signed, lost. Each lead shows budget, area and timeline; the franchisor replies to the buyer and keeps a private note. |
| `#/franchise` | Buyer: published franchises filtered by budget (cheapest way to start), area, category and format. Filters open in a bottom sheet below 1024px. Save and Compare on each card. From 600px a listing opens next to the list. With no listings, "Show examples" shows four made-up listings marked "Example, not a real offer" (they cannot receive questions). |
| `#/franchise/listing/<id>` | One franchise: disclosure card, sticky "Ask a question" and "Request a discovery call" (sends a lead with budget, area, timeline and package). |
| `#/franchise/compare` | Up to 3 side by side below 1024px (2 on screen, swipe for the 3rd), up to 4 from 1024px. |
| `#/franchise/inquiries` | The buyer's questions and call requests with the franchisor's replies. |

Device keys: `nd_franchise_saved`, `nd_franchise_compare`, `nd_franchise_asked` (used by "Your next step").

## Server routes

| Route | Uses |
| --- | --- |
| `GET /api/franchise/my-businesses` | FLAME PH `POST /api/ecosystem/my-businesses` (purpose `business-share`), signed with this site's key. Only id, name, sector, description, city, province, region and profile link are passed to the page. Nothing is stored. |
| `GET/POST /api/franchise/listings` | The member's franchise listings; save a draft, send for review, move back to draft. |
| `GET /api/franchise/browse` | Published franchise listings with their disclosure cards (for the buyer pages). |
| `GET/POST/PATCH /api/franchise/leads` | `?view=pipeline` (franchisor), `?view=sent` (buyer); a buyer sends a question or call request; the franchisor moves a lead. |

All routes answer `{ configured: false }` until the Supabase settings are in Vercel (Production has none today), and
the pages then say so in plain words.

## Database

`supabase/migrations/20261219000001_franchise.sql` adds only:

- Disclosure fields on `listing_franchise`: working capital, royalty and marketing fee notes, renewal, required
  suppliers, training, outlets closed, and a fixed shape for package tiers (cart, kiosk, inline, master by province or
  region).
- A check that refuses to send a franchise listing to review until the disclosure card is complete.
- `franchise_leads` and `franchise_lead_events`, with row level security: only the buyer and the listing's owner see a
  lead; only the owner moves it; the owner's private note is hidden from the buyer; nothing is deleted.

Tests: `supabase/tests/franchise_rls.sql` (run by `npm run test:db`). Rollback:
`supabase/rollbacks/20261219000001_franchise.rollback.sql` (only while there are no real leads).

To apply it to the dev project: open the Supabase dashboard for "Negosyo Depot Web App Dev v1", go to SQL Editor,
paste the migration file and run it. Then paste and run `supabase/tests/franchise_rls.sql`; it should end with
"All franchise RLS tests passed" and changes nothing (it rolls back).
