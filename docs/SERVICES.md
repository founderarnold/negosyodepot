# Professional service packages

Journey 7 (service providers and professionals), and the packages shown inside the other journeys.

## Pages

| Address | What it does |
| --- | --- |
| `#/pro/package` | A professional publishes one fixed-scope package in one form with five parts: about the package, scope (what is covered, what the client receives, what is not included), price range and timeline, what the client must provide, and where it helps (journey steps, online or on-site, areas by PSGC). A checklist shows the 8 basics a package needs before review. "Save draft" and "Send for review" sit in one sticky bar. The draft is always kept on the device (`nd_service_package_v1`). `?new=1` starts a new package, `?id=` edits one. |
| `#/pro` | The professional's packages with their status, and how many consults wait for an answer. |
| `#/services` | Members find a professional by journey step ("Help with"), kind of service, words, area (on-site work) and "can be done online". Filters open in a bottom sheet below 1024px. From 600px a package opens next to the list. With no packages, "Show examples" shows three made-up packages marked "Example, not a real professional" (they cannot receive consults and show no trust labels). |
| `#/services/<id>` | One package: FLAME PH trust labels, price range, timeline, where, first consult, scope, what you receive, not included, what you need to provide, and the sticky "Request a consult". `?need=` keeps the journey step the member came from. |
| `#/consults` | Consult requests: Received (professional) and Sent (member). |
| `#/consults/<id>` | The private thread of one consult. The professional can mark "We agreed to go ahead" or decline; either side closes it. |

## Packages inside other journeys

Each of these pages ends with "Get help with this step" and up to 3 published packages for each step. Never examples;
when nobody has published one yet, it says so in one line and links to `#/pro/package`.

| Page | Steps shown |
| --- | --- |
| `#/sell`, `#/deal-room/<id>` | Prepare your records; Have your contract reviewed |
| `#/franchisor`, `#/franchisor/listing` | Write your operations manual; Have your contract reviewed |
| `#/franchise/listing/<id>` | Have your contract reviewed |
| `#/supplier` | Get your FDA LTO (food, drinks and cosmetics, or no category yet); Design your labels and packaging |
| `#/find` (business finder) | Register your business |
| `#/grow` | Plan your launch marketing; Set up your online store or POS |

"Your next step" for the "Offer professional services" journey uses `nd_service_package_v1` and
`nd_service_consults_v1` (consults waiting and published packages, counted on the last visit): publish a package,
finish it, wait for review, answer consults, keep packages current.

## Pre-fill from FLAME PH

`GET /api/services/flame-offers` asks flameph.org's `/api/ecosystem/my-service-offers` (signed server call, purpose
`service-share`) for the member's own service offers that FLAME PH's national team selected, only while the member is an
accredited service provider. The form offers each package as "Fill in from your FLAME PH service offer": name,
profession, category, scope, exclusions, milestones as what the client receives, price range (member rate to normal
rate, times the minimum units), timeline and online or on-site. Nothing is stored and nothing turns into a trust label.
Until flameph.org has that route, the answer is `{ available: false }` and the form is filled in by hand.

## Trust labels

Same rules as suppliers, only from FLAME PH's `/api/ecosystem/badges`: FLAME PH member since, package reviewed before
it was published, business documents reviewed by FLAME PH, completed transactions recorded on FLAME PH, and "FLAME PH
accredited partner" only when FLAME PH sends `accredited: true`. Never "Verified". NegosyoDepot does not check licences.

## Server routes

| Route | Uses |
| --- | --- |
| `GET/POST /api/services/packages` | The member's own packages; save a draft, send for review, move back to draft. |
| `GET /api/services/browse` | Published packages with FLAME PH badges. `?need=`, `?category=`, `?limit=`, `?id=`. Member codes are removed before the answer leaves the server. |
| `GET/POST/PATCH /api/services/consults` | `?view=inbox` (professional), `?view=sent` (member); ask for a consult; change its status. |
| `GET/POST /api/services/messages` | The thread of one consult. |
| `GET /api/services/flame-offers` | Pre-fill from FLAME PH (above). |

All routes answer `{ configured: false }` until the Supabase settings are in Vercel, and the pages then say so.

## Database

`supabase/migrations/20261223000001_service_packages.sql` adds only:

- On `listing_service_package`: FLAME PH service category, journey steps (up to 4 from a fixed list), what is not
  included, price range and timeline range (lowest first), what the client must provide, work areas as 10-digit PSGC
  codes or nationwide, and "first consult is free". The older `price_centavos`, `price_is_starting` and
  `turnaround_days` follow the new columns.
- A check that refuses to send a package to review until the 8 basics are filled in, or when it promises a government
  approval or "100% satisfaction".
- `service_consults` and `service_consult_messages` with row level security: only the member and the professional see
  a consult and its thread; only published packages can be asked; one live consult per member and package; the
  professional's first answer moves it to "talking"; only the professional marks "agreed" or "declined"; either side
  closes it; nothing written can be changed or deleted; at most 200 messages; the private member codes cannot be read.

Tests: `supabase/tests/service_packages_rls.sql` (run by `npm run test:db`). Rollback:
`supabase/rollbacks/20261223000001_service_packages.rollback.sql` (refuses to run once real consults exist).

## Not built yet

- FLAME PH inbox notifications for new consults and messages (no cross-site inbox API).
- Ratings after the work is done.
