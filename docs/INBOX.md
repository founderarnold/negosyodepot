# Inbox

One Inbox for every conversation on NegosyoDepot, and a short alert in the member's FLAME PH Inbox for each new thing.

## Pages

| Address | What it does |
| --- | --- |
| `#/inbox` | Franchise inquiries, RFQs and sample requests, quotes on buying requirements, consults with professionals, and deal rooms (requests, questions, answers, offers), newest first. Each card shows the kind, Buying or Selling, the listing or requirement, what happened last ("You:" when it was you) and how many are new. Filters: All, Unread, Inquiries, RFQs, Quotes, Offers, Deal rooms; and Buying and selling, Buying, Selling (`?f=` and `?side=`). "Mark all read". |
| `#/inbox/<kind>/<id>` | One conversation: what happened, in order, and one main action, "Open the conversation", which goes to the page that already holds its messages and buttons (the deal room, the buying requirement, the consult thread, the RFQ list, the franchise leads or inquiries). Opening it marks it read. FLAME PH alerts link here. |

Phones: the list, filters in a bottom sheet, a conversation on its own screen with a sticky main action.
600-1023px: list and conversation side by side. 1024px and up: filters, list and conversation.

The Inbox tab (phone tab bar, tablet rail, desktop side menu) shows how many are new, and "Your next step" says
"Answer your N new messages" while anything is unread. The account menu still links to the FLAME PH Inbox.

## Data

Migration `supabase/migrations/20261224000001_inbox.sql` (rollback in `supabase/rollbacks/`, tests in
`supabase/tests/inbox_rls.sql`, run by `npm run test:db`).

- `inbox_items`: one row per member per thing that happened. Written only by AFTER triggers on `franchise_leads`,
  `deal_rooms`, `deal_messages`, `deal_offers`, `supplier_requests`, `requirement_quotes`, `requirement_messages`,
  `service_consults` and `service_consult_messages`. Keeps what happened and the listing title, never the message.
  Members read their own rows; they cannot read whose inbox a row is in, who did it, or the alert state.
- `inbox_reads`: when each member last opened each conversation (`mark_inbox_read`, `mark_all_inbox_read`).
- `my_inbox`: conversations with the latest event, unread count and whether there was an offer.
- Nothing existing changes. Conversations stay where they are; rolling back only removes the list.
- Conversations from before this migration are not listed (there is no hosted production database yet).

## FLAME PH alerts

When a member does something (sends an inquiry, a quote, an offer, a message...), the other member's row starts as
`pending`. Right after the answer goes back to the browser, NegosyoDepot's server (`lib/inbox-server.ts`, called with
`after()` from every route that writes a conversation, and from `/api/inbox`) takes up to 10 of the alerts that member
caused (`take_inbox_alerts`), sends them to flameph.org's signed `/api/ecosystem/site-alerts`
(flameph-web2 PR, migration 0058), and reports back (`finish_inbox_alerts`).

What leaves NegosyoDepot: the other member's private FLAME PH code for this site, the code of the member who did it
(so FLAME PH can respect blocks), an alert id, a title such as "New quote on your buying requirement", one line
("On “Bulk coffee beans”. Open NegosyoDepot to read it.") and the Inbox page to open. Never the message.

FLAME PH shows it in Workspace → Inbox (labelled NegosyoDepot), counts it in the Workspace inbox badge, and sends a
phone alert or email as the member chose in Settings ("Alerts from NegosyoDepot": phone on, email off by default).
A failed alert is tried again (up to 5 times within 3 days); one FLAME PH refuses is never retried.
Until flameph.org has the endpoint, alerts simply wait and then expire; the NegosyoDepot Inbox works either way.

## Turning it off

Remove `inbox.css` and `inbox.js` from `scripts/build-bundles.mjs`, run `npm run build:bundles`, and change
`inboxHref` in `public/nav-shell.js` back to the FLAME PH Inbox. On flameph.org, an admin can turn alerts off with the
`alerts` switch in settings key `ecosystem`.
