-- Replying counts as reading (owner, 23 Dec 2026: "users have replied already but the unread messages are still up").
--
-- Why: a conversation's unread count only went down when the member opened it in the Inbox (mark_inbox_read). A member
-- who answered from the deal room, the RFQ or the consult page itself still had the other side's messages counted as
-- unread, here and in "All chats" on FLAME PH, until they also opened the Inbox.
--
-- What changes: my_inbox counts only what the other side did after the member last read the conversation OR last did
-- something in it themselves (a reply, a quote, an offer), whichever is later. Same columns, same order, same rules.
--
-- Additive only: the view is redefined in place (create or replace keeps its grants). No table, row, grant or row level
-- security rule is added, changed or removed. security_invoker stays on, so each member still sees only their own rows.
-- Rollback: supabase/rollbacks/20261227000001_inbox_reply_counts_read.rollback.sql. Test: supabase/tests/inbox_reply_read.sql.
begin;

create or replace view public.my_inbox
with (security_invoker = true)
as
select t.thread_kind, t.thread_id, l.listing_id, l.requirement_id, l.title, l.side,
       l.event as last_event, l.by_me as last_by_me, t.last_at, t.unread, t.has_offer, t.events
from (
  select i.thread_kind, i.thread_id, max(i.created_at) as last_at,
         (count(*) filter (where not i.by_me
                             and i.created_at > greatest(coalesce(r.read_at, '-infinity'::timestamptz),
                                                         coalesce(m.mine_at, '-infinity'::timestamptz))))::int as unread,
         bool_or(i.event like 'offer%') as has_offer,
         count(*)::int as events
  from public.inbox_items i
  left join public.inbox_reads r on r.thread_kind = i.thread_kind and r.thread_id = i.thread_id
  -- The member's own newest action in this conversation (rows are the member's own: row level security).
  left join lateral (
    select max(x.created_at) as mine_at from public.inbox_items x
    where x.thread_kind = i.thread_kind and x.thread_id = i.thread_id and x.by_me
  ) m on true
  group by i.thread_kind, i.thread_id
) t
cross join lateral (
  select x.listing_id, x.requirement_id, x.title, x.side, x.event, x.by_me
  from public.inbox_items x
  where x.thread_kind = t.thread_kind and x.thread_id = t.thread_id
  order by x.created_at desc, x.id desc
  limit 1
) l;

commit;
