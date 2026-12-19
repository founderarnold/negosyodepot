# Supplier capability profiles

Journey 5 (supplier, manufacturer, toll or OEM maker), and the "find suppliers" part of journey 6 (bulk buyer).

## Pages

| Address | What it does |
| --- | --- |
| `#/supplier` | The supplier's capability profile in one form with four parts: business (pre-filled from FLAME PH), orders and prices, delivery and samples, certificates and MarketplacePH store. A checklist shows the 7 basics a profile needs before review. "Save draft" and "Send for review" sit in one sticky bar. The draft is always kept on the device (`nd_supplier_profile_v1`). |
| `#/suppliers` | Buyers find suppliers by product, delivery area (PSGC region or province), type and "sends samples". Filters open in a bottom sheet below 1024px. From 600px a profile opens next to the list. With no profiles, "Show examples" shows three made-up suppliers marked "Example, not a real supplier" (they cannot receive requests and show no trust labels). |
| `#/suppliers/<id>` | One supplier: FLAME PH trust labels, capability profile, price table, certificates ("Submitted, not yet reviewed"), and the actions: Request a quote (sticky), Request a sample (only when the supplier sends samples), Join a group order, and See retail products on MarketplacePH. |
| `#/supplier/requests` | Received (supplier answers with a reply, a price per unit and how long it is good for, or declines or closes) and Sent (buyer reads answers). |

Device keys: `nd_supplier_profile_v1` (draft and status) and `nd_supplier_inbox_v1` (open requests counted on the last
visit). "Your next step" uses both: build the profile, finish it, wait for review, answer requests, keep it current.

## Trust labels

Only from FLAME PH's `/api/ecosystem/badges` (through `lib/supplier-server.ts`, cached 5 minutes, same notice tag as
`/api/me`). In plain words, never "Verified":

- FLAME PH member since (month and year)
- Profile reviewed before it was published (NegosyoDepot's own listing review)
- Business documents reviewed by FLAME PH (badge `verified`)
- N completed transactions recorded on FLAME PH (badge `counted`)
- FLAME PH accredited partner, only when the badge answer has `accredited: true`. FLAME PH does not send this field
  yet; until it does, the label never shows. NegosyoDepot never grants accreditation.

Certificates the supplier types (FDA LTO, product registration and others) are always shown as "Submitted, not yet
reviewed". The database refuses any status on a certificate.

## Group orders and retail

"Join a group order" opens `https://www.flameph.org/group-order/new` with `title`, `quantity`, `unit`,
`min_quantity`, `price` and `from=negosyodepot`. The form reads them after flameph-web2's pre-fill change; before that
the link still opens an empty form. Retail SKUs stay on MarketplacePH: the profile only links to the store
(`https://marketplaceph.com/...` or `https://www.marketplaceph.com/...`).

## Server routes

| Route | Uses |
| --- | --- |
| `GET /api/franchise/my-businesses` | Reused for the pre-fill (FLAME PH `my-businesses`, nothing stored). |
| `GET/POST /api/supplier/profile` | The member's supplier profiles; save a draft, send for review, move back to draft. |
| `GET /api/supplier/browse` | Published profiles with FLAME PH badges (`?id=` for one). The member codes used to ask FLAME PH are removed before the answer leaves the server. |
| `GET/POST/PATCH /api/supplier/requests` | `?view=inbox` (supplier), `?view=sent` (buyer); a buyer sends a quote or sample request; the supplier answers. |

All routes answer `{ configured: false }` until the Supabase settings are in Vercel, and the pages then say so.

## Database

`supabase/migrations/20261221000001_supplier_profile.sql` adds only:

- On `listing_supplier_capability`: capacity band and unit, delivery areas as 10-digit PSGC codes or nationwide,
  certifications (fixed shape, no status), sample policy and note, MarketplacePH store link, and a fixed shape for
  price tiers (quantity going up, whole centavos). `samples_available` follows the sample policy.
- A check that refuses to send a supplier profile to review until the 7 basics are filled in.
- `supplier_requests` with row level security: only the buyer and the supplier see a request; only published
  supplier profiles can be asked; a sample request is refused when the supplier sends no samples; one open request of
  each kind per buyer and supplier; only the supplier answers; what the buyer sent cannot change; nothing is deleted.
  The private member codes on a request cannot be read by anyone; two views give each side its list.

Tests: `supabase/tests/supplier_rls.sql` (40 checks, run by `npm run test:db`). Rollback:
`supabase/rollbacks/20261221000001_supplier_profile.rollback.sql` (refuses to run once real requests exist).

PSGC list: `public/psgc.js`, 18 regions and 82 provinces from the PSA PSGC as packaged in `@aivangogh/ph-address`
2026.2.4 (MIT). Update it when the PSA publishes a new province or region.

## Not built yet

- FLAME PH's `accredited` flag in the badge answer (needs a flameph-web2 database change).
- Inbox notifications on FLAME PH for new requests and answers.
- Document review of certificates by FLAME PH.
