# Listings database (NegosyoDepot's own Supabase project)

What it stores: one `listings` row per listing (shared fields) plus one typed detail row:
`listing_franchise`, `listing_business_package`, `listing_business_for_sale`, `listing_pasalo`,
`listing_supplier_capability`, `listing_service_package`, `listing_buying_requirement`.
Photos: `listing_media` rows, files in the private `listing-media` bucket, shown through 10-minute signed links.
Review queue: `listing_reviews`, `listing_review_queue` view, and the functions `submit_listing_for_review`,
`assign_listing_review` (admins) and `decide_listing_review` (assigned reviewer).

## Status flow

draft -> in_review (submit) -> published (reviewer approves) or draft (reviewer asks for changes, with a note)
published <-> paused, published/paused -> draft (to edit; editing needs a new review), any -> closed, closed -> draft.
Nothing is deleted. Nothing is published unless a reviewer approved that exact version, even with the service role.

## Who sees what

| Who | Sees |
|---|---|
| Visitor (publishable key) | Published listings with visibility `public`, their details and photos |
| Signed-in member | The above, plus published `members` listings, plus all of their own listings |
| Assigned reviewer | Listings in review that are assigned to them |
| Admin | All listings in review, the whole queue |

Members are identified by their FLAME PH subject. Staff are rows in `listing_staff`, added only in the SQL editor.

## Setting it up (owner, once per project)

1. In the Supabase dev project ("Negosyo Depot Web App Dev v1"), run `supabase/migrations/20261218000001_listings.sql` in the SQL editor.
2. Project Settings > JWT Keys: create a new key by importing a shared secret (32+ random characters).
   Note its key id. Keep the current key as it is.
3. In Vercel (Preview first), add `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_MEMBER_TOKEN_SECRET`
   (the secret from step 2) and `SUPABASE_MEMBER_TOKEN_KID`. Never put the service-role key in Vercel for this.
4. Add staff in the SQL editor: `insert into public.listing_staff (subject, role) values ('<FLAME PH subject>', 'admin');`
5. Check: `GET /api/listings` answers `{"configured": true, "listings": []}`.

## Tests

`npm run test:db` with `LISTINGS_TEST_DATABASE_URL` pointing at a disposable PostgreSQL server runs the migration,
76 row level security checks (supabase/tests/listings_rls.sql), the rollback and a re-apply. It refuses Supabase URLs.
The same `listings_rls.sql` file can also be run with `psql` against the dev project after the migration; it uses made-up subjects and rolls itself back.

## Rolling back

Before real listings exist: `supabase/rollbacks/20261218000001_listings.rollback.sql` (it refuses if any listing exists).
After that: unset the Vercel variables, which turns `/api/listings` off; the data stays.

## Status

- 2026-12-18: migration applied to the dev project "Negosyo Depot Web App Dev v1"; `listings_rls.sql` passed there.
  The project's current JWT signing key is an imported HS256 shared secret (the website's member-token key), set in
  Vercel Preview only. Production has no Supabase settings yet.
