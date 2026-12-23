-- Rolls back 20261227000001_inbox_reply_counts_read.sql: my_inbox goes back to counting only what the member opened
-- (as 20261224000001_inbox.sql made it). No rows are touched; grants stay (create or replace keeps them).
begin;

create or replace view public.my_inbox
with (security_invoker = true)
as
select t.thread_kind, t.thread_id, l.listing_id, l.requirement_id, l.title, l.side,
       l.event as last_event, l.by_me as last_by_me, t.last_at, t.unread, t.has_offer, t.events
from (
  select i.thread_kind, i.thread_id, max(i.created_at) as last_at,
         (count(*) filter (where not i.by_me and i.created_at > coalesce(r.read_at, '-infinity'::timestamptz)))::int as unread,
         bool_or(i.event like 'offer%') as has_offer,
         count(*)::int as events
  from public.inbox_items i
  left join public.inbox_reads r on r.thread_kind = i.thread_kind and r.thread_id = i.thread_id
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
