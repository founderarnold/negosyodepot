# FLAME PH rewards points from NegosyoDepot

FLAME PH keeps the only points balance. NegosyoDepot never stores a balance, never
adds points itself and never handles money. It only reports what happened, and FLAME
PH decides how many points that is worth, applies the caps and keeps the record.

## What earns points

| Event | Points | Sent when | Limit |
| --- | --- | --- | --- |
| First listing approved | +30 | A reviewer approves the member's first listing | Once per member |
| Quick answer | +5 | A supplier request is answered, or a quote is sent, within 48 hours | 10 a month |
| Deal confirmed | +20 each side | Both sides agree: an accepted quote, an accepted deal offer, or an agreed service consult | Once per deal |
| Friend's first listing | +50 to the inviter | Added by FLAME PH when an invited friend's first listing is approved | Once per friend |

FLAME PH also caps NegosyoDepot points at 100 a day and 400 a month per member.
"Profile 100% complete" (+15) and "review after a deal" (+10) are ready on FLAME PH
but NegosyoDepot does not send them yet, because it has no server record of either.

## How it works

1. Database triggers (migration `20261225000001_points.sql`) write a row to
   `point_outbox` when an event happens. Each row has a fixed key such as
   `nd:pt:first_listing:<listing id>`, so the same event can never count twice.
2. If the event is undone (a quote withdrawn, an accepted quote reopened), the
   trigger writes a matching `:void` row. FLAME PH then takes those points back.
3. After any change, the member's own server call sends their pending rows to
   FLAME PH (`/api/ecosystem/point-events`, a signed server-to-server call) and
   records the answer. Nothing runs in the browser with a secret.
4. The Me page (`#/me`) reads the balance and level from FLAME PH
   (`/api/ecosystem/points`) and shows a "+N points" note once for new events.

The outbox has row level security on with no direct access for members. Only the
`take_point_events`, `finish_point_events` and `take_point_toasts` functions touch
it, and only for the signed-in member. Tests: `supabase/tests/points_rls.sql`
(run by `npm run test:db`), `tests/points-lib.mjs`, `tests/me.mjs`.

## Invite links

The Me page and the menu show the member's invite link
`https://www.negosyodepot.com/?ref=FP-XXXXXX`. A visitor who opens it and then
taps Join goes to FLAME PH's own `/join?ref=FP-XXXXXX` page, so the invite is
recorded by FLAME PH as usual.

## Rolling back

- Turn points off without a deploy: on FLAME PH, set the `points` switch in
  `settings.ecosystem` to false. NegosyoDepot keeps working and the Me card says
  points could not be loaded.
- Undo the database part: run `supabase/rollbacks/20261225000001_points.rollback.sql`.
  It removes the triggers and functions. Points already counted stay on FLAME PH
  unless voided there.
- Undo the site part: revert the pull request on GitHub; Vercel redeploys `main`.

## One points system on all four sites (2026-12-21)

FLAME PH levels are Bronze (0), Silver (50), Gold (100), Platinum (300), Diamond (750) and Black Diamond (1,500 points earned),
renamed from Spark-to-Beacon on 2026-12-21 at the owner's request so the value is clear; trust badges are named by confirmed deals (1+, 5+, 15+, 40+). The Me page says
the same thing as flameph.org, MarketplacePH and Manager's Pizza: one balance, usable anywhere in the ecosystem,
with "Share and earn" marked coming soon.
