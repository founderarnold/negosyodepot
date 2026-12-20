-- One Inbox for every conversation on NegosyoDepot: franchise inquiries, RFQs and sample requests, quotes on buying
-- requirements, consults with professionals, deal-room requests, messages and offers.
--
-- Additive. Nothing existing is changed: new tables, a view, functions, and AFTER triggers that only write to the new
-- inbox_items table. Every conversation stays where it is; the Inbox only lists them, tied to their listing or
-- requirement, with what happened last and how many things are new.
--
--   inbox_items   one row per member per thing that happened in a conversation (a new inquiry, a reply, a quote, an
--                 offer, a message). Only what happened and the listing title are kept, never the message itself.
--                 Members read their own rows only. Nobody writes them except the triggers below.
--   inbox_reads   when each member last opened each conversation (their own rows only; written by mark_inbox_read).
--   my_inbox      the member's conversations, newest first, with unread counts.
--   FLAME PH alerts: the row for the other member starts as alert_state 'pending'. The server of the member who did
--   it (never a browser) takes those rows with take_inbox_alerts, sends a short alert to FLAME PH, and reports back
--   with finish_inbox_alerts. Only the other member's private code, what happened and the listing title go to
--   FLAME PH; the message stays here.
-- Rollback: supabase/rollbacks/20261224000001_inbox.rollback.sql (only removes the inbox; conversations stay).

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------------------------------------------

create table public.inbox_items (
  id bigint generated always as identity primary key,
  -- Whose inbox this row is in, and who did it. Neither column is readable by members.
  subject text not null check (char_length(subject) between 1 and 200),
  actor_subject text check (char_length(actor_subject) <= 200),
  thread_kind text not null check (thread_kind in ('franchise_lead', 'deal_room', 'supplier_request', 'requirement_quote', 'service_consult')),
  thread_id uuid not null,
  listing_id uuid,
  requirement_id uuid,
  -- buying: the member asked, bought or requested; selling: the member listed, supplied or quoted.
  side text not null check (side in ('buying', 'selling')),
  event text not null check (event ~ '^[a-z_]{2,30}$'),
  title text not null default '' check (char_length(title) <= 200),
  by_me boolean not null default false,
  alert_state text not null default 'none' check (alert_state in ('none', 'pending', 'sending', 'sent', 'skipped', 'failed')),
  alert_attempts int not null default 0 check (alert_attempts between 0 and 20),
  alert_at timestamptz,
  -- clock_timestamp(): several things can happen in one transaction (an answer and a status change), each in order.
  created_at timestamptz not null default clock_timestamp()
);

create index inbox_items_mine on public.inbox_items (subject, created_at desc);
create index inbox_items_thread on public.inbox_items (subject, thread_kind, thread_id, created_at desc);
create index inbox_items_alerts on public.inbox_items (actor_subject, id) where alert_state in ('pending', 'sending', 'failed');

create table public.inbox_reads (
  subject text not null check (char_length(subject) between 1 and 200),
  thread_kind text not null,
  thread_id uuid not null,
  read_at timestamptz not null default clock_timestamp(),
  primary key (subject, thread_kind, thread_id)
);

alter table public.inbox_items enable row level security;
alter table public.inbox_reads enable row level security;

create policy "inbox: members read their own" on public.inbox_items for select to authenticated
using (nd_private.subject() is not null and subject = nd_private.subject());
create policy "inbox reads: members read their own" on public.inbox_reads for select to authenticated
using (nd_private.subject() is not null and subject = nd_private.subject());

revoke all on public.inbox_items, public.inbox_reads from anon, authenticated;
grant select (id, thread_kind, thread_id, listing_id, requirement_id, side, event, title, by_me, created_at) on public.inbox_items to authenticated;
grant select (thread_kind, thread_id, read_at) on public.inbox_reads to authenticated;

create trigger inbox_items_no_delete before delete on public.inbox_items for each row execute function nd_private.no_delete();

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Writing to the inbox (triggers only)
-- ---------------------------------------------------------------------------------------------------------------

-- Adds the thing that happened to the other member's inbox (unread, with a FLAME PH alert waiting) and to the inbox of
-- the member who did it (already read, no alert), so both see the conversation.
create or replace function nd_private.inbox_note(
  p_kind text, p_thread uuid, p_listing uuid, p_requirement uuid, p_title text, p_event text,
  p_to text, p_to_side text, p_by text, p_by_side text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(p_to, '') <> '' and p_to is distinct from p_by then
    insert into public.inbox_items (subject, actor_subject, thread_kind, thread_id, listing_id, requirement_id, side, event, title, by_me, alert_state)
    values (p_to, nullif(p_by, ''), p_kind, p_thread, p_listing, p_requirement, p_to_side, p_event, left(coalesce(p_title, ''), 200), false,
            case when coalesce(p_by, '') <> '' then 'pending' else 'none' end);
  end if;
  if coalesce(p_by, '') <> '' then
    insert into public.inbox_items (subject, actor_subject, thread_kind, thread_id, listing_id, requirement_id, side, event, title, by_me)
    values (p_by, p_by, p_kind, p_thread, p_listing, p_requirement, p_by_side, p_event, left(coalesce(p_title, ''), 200), true);
  end if;
end;
$$;

create or replace function nd_private.listing_title(p_listing uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select l.title from public.listings l where l.id = p_listing;
$$;

-- Franchise inquiries: a new question or discovery call goes to the franchisor; a reply or a stage change to the buyer.
create or replace function nd_private.inbox_franchise_lead()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  t text := nd_private.listing_title(new.listing_id);
begin
  if tg_op = 'INSERT' then
    perform nd_private.inbox_note('franchise_lead', new.id, new.listing_id, null, t,
      case when new.kind = 'discovery_call' then 'call_request' else 'inquiry' end,
      new.owner_subject, 'selling', new.buyer_subject, 'buying');
  elsif new.reply is distinct from old.reply and coalesce(new.reply, '') <> '' then
    perform nd_private.inbox_note('franchise_lead', new.id, new.listing_id, null, t, 'reply', new.buyer_subject, 'buying', new.owner_subject, 'selling');
  elsif new.stage is distinct from old.stage then
    perform nd_private.inbox_note('franchise_lead', new.id, new.listing_id, null, t, 'stage_' || new.stage, new.buyer_subject, 'buying', new.owner_subject, 'selling');
  end if;
  return null;
end;
$$;

create trigger franchise_leads_inbox after insert or update on public.franchise_leads
for each row execute function nd_private.inbox_franchise_lead();

-- Deal rooms: the request goes to the seller; the seller's answer to the buyer; withdrawing or closing to the other side.
create or replace function nd_private.inbox_deal_room()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  t text := nd_private.listing_title(new.listing_id);
  me text := nd_private.subject();
begin
  if tg_op = 'INSERT' then
    perform nd_private.inbox_note('deal_room', new.id, new.listing_id, null, t, 'deal_request', new.owner_subject, 'selling', new.buyer_subject, 'buying');
  elsif new.status is distinct from old.status then
    if new.status in ('approved', 'declined') then
      perform nd_private.inbox_note('deal_room', new.id, new.listing_id, null, t, 'deal_' || new.status, new.buyer_subject, 'buying', new.owner_subject, 'selling');
    elsif new.status = 'withdrawn' then
      perform nd_private.inbox_note('deal_room', new.id, new.listing_id, null, t, 'deal_withdrawn', new.owner_subject, 'selling', new.buyer_subject, 'buying');
    elsif new.status = 'closed' and me = new.buyer_subject then
      perform nd_private.inbox_note('deal_room', new.id, new.listing_id, null, t, 'deal_closed', new.owner_subject, 'selling', new.buyer_subject, 'buying');
    elsif new.status = 'closed' then
      perform nd_private.inbox_note('deal_room', new.id, new.listing_id, null, t, 'deal_closed', new.buyer_subject, 'buying', new.owner_subject, 'selling');
    end if;
  end if;
  return null;
end;
$$;

create trigger deal_rooms_inbox after insert or update on public.deal_rooms
for each row execute function nd_private.inbox_deal_room();

-- Deal-room questions, answers and offers go to the other side.
create or replace function nd_private.inbox_deal_side(p_room uuid, p_from_side text, p_event text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.deal_rooms%rowtype;
  t text;
begin
  select * into r from public.deal_rooms where id = p_room;
  if r.id is null then return; end if;
  t := nd_private.listing_title(r.listing_id);
  if p_from_side = 'buyer' then
    perform nd_private.inbox_note('deal_room', r.id, r.listing_id, null, t, p_event, r.owner_subject, 'selling', r.buyer_subject, 'buying');
  else
    perform nd_private.inbox_note('deal_room', r.id, r.listing_id, null, t, p_event, r.buyer_subject, 'buying', r.owner_subject, 'selling');
  end if;
end;
$$;

create or replace function nd_private.inbox_deal_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform nd_private.inbox_deal_side(new.room_id, new.side, case when new.kind = 'answer' then 'deal_answer' else 'deal_question' end);
  return null;
end;
$$;

create trigger deal_messages_inbox after insert on public.deal_messages
for each row execute function nd_private.inbox_deal_message();

create or replace function nd_private.inbox_deal_offer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform nd_private.inbox_deal_side(new.room_id, new.side, 'offer');
  elsif new.status is distinct from old.status and new.status in ('accepted', 'declined') then
    -- The answer goes back to the side that made the offer.
    perform nd_private.inbox_deal_side(new.room_id, case when new.side = 'buyer' then 'seller' else 'buyer' end, 'offer_' || new.status);
  elsif new.status is distinct from old.status and new.status = 'withdrawn' then
    perform nd_private.inbox_deal_side(new.room_id, new.side, 'offer_withdrawn');
  end if;
  return null;
end;
$$;

create trigger deal_offers_inbox after insert or update on public.deal_offers
for each row execute function nd_private.inbox_deal_offer();

-- Quote and sample requests to a supplier, and the supplier's answer.
create or replace function nd_private.inbox_supplier_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := nd_private.subject();
begin
  if tg_op = 'INSERT' then
    perform nd_private.inbox_note('supplier_request', new.id, new.listing_id, null, new.listing_title,
      case when new.kind = 'sample' then 'sample_request' else 'rfq' end, new.owner_subject, 'selling', new.buyer_subject, 'buying');
  elsif new.status is distinct from old.status and new.status in ('answered', 'declined') then
    perform nd_private.inbox_note('supplier_request', new.id, new.listing_id, null, new.listing_title,
      'rfq_' || new.status, new.buyer_subject, 'buying', new.owner_subject, 'selling');
  elsif new.reply is distinct from old.reply and coalesce(new.reply, '') <> '' then
    perform nd_private.inbox_note('supplier_request', new.id, new.listing_id, null, new.listing_title,
      'rfq_answered', new.buyer_subject, 'buying', new.owner_subject, 'selling');
  elsif new.status is distinct from old.status and new.status = 'closed' then
    if me = new.owner_subject then
      perform nd_private.inbox_note('supplier_request', new.id, new.listing_id, null, new.listing_title, 'rfq_closed', new.buyer_subject, 'buying', new.owner_subject, 'selling');
    else
      perform nd_private.inbox_note('supplier_request', new.id, new.listing_id, null, new.listing_title, 'rfq_closed', new.owner_subject, 'selling', new.buyer_subject, 'buying');
    end if;
  end if;
  return null;
end;
$$;

create trigger supplier_requests_inbox after insert or update on public.supplier_requests
for each row execute function nd_private.inbox_supplier_request();

-- Quotes on buying requirements: a quote (or a changed quote) goes to the buyer; the buyer's choice to the supplier.
create or replace function nd_private.inbox_requirement_quote()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  t text := (select r.product from public.buying_requirements r where r.id = new.requirement_id);
begin
  if tg_op = 'INSERT' then
    perform nd_private.inbox_note('requirement_quote', new.id, new.listing_id, new.requirement_id, t, 'quote', new.buyer_subject, 'buying', new.owner_subject, 'selling');
  elsif new.status is distinct from old.status and new.status in ('accepted', 'not_chosen') then
    perform nd_private.inbox_note('requirement_quote', new.id, new.listing_id, new.requirement_id, t, 'quote_' || new.status, new.owner_subject, 'selling', new.buyer_subject, 'buying');
  elsif new.status is distinct from old.status and new.status = 'withdrawn' then
    perform nd_private.inbox_note('requirement_quote', new.id, new.listing_id, new.requirement_id, t, 'quote_withdrawn', new.buyer_subject, 'buying', new.owner_subject, 'selling');
  elsif new.status = 'submitted' and (new.tiers, new.min_order_qty, new.lead_time_days, new.delivery_terms, new.valid_until, new.note)
        is distinct from (old.tiers, old.min_order_qty, old.lead_time_days, old.delivery_terms, old.valid_until, old.note) then
    perform nd_private.inbox_note('requirement_quote', new.id, new.listing_id, new.requirement_id, t, 'quote_updated', new.buyer_subject, 'buying', new.owner_subject, 'selling');
  end if;
  return null;
end;
$$;

create trigger requirement_quotes_inbox after insert or update on public.requirement_quotes
for each row execute function nd_private.inbox_requirement_quote();

create or replace function nd_private.inbox_requirement_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  q public.requirement_quotes%rowtype;
  t text;
begin
  select * into q from public.requirement_quotes where id = new.quote_id;
  if q.id is null then return null; end if;
  t := (select r.product from public.buying_requirements r where r.id = q.requirement_id);
  if new.author_side = 'buyer' then
    perform nd_private.inbox_note('requirement_quote', q.id, q.listing_id, q.requirement_id, t, 'quote_message', q.owner_subject, 'selling', q.buyer_subject, 'buying');
  else
    perform nd_private.inbox_note('requirement_quote', q.id, q.listing_id, q.requirement_id, t, 'quote_message', q.buyer_subject, 'buying', q.owner_subject, 'selling');
  end if;
  return null;
end;
$$;

create trigger requirement_messages_inbox after insert on public.requirement_messages
for each row execute function nd_private.inbox_requirement_message();

-- Consults with professionals.
create or replace function nd_private.inbox_service_consult()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform nd_private.inbox_note('service_consult', new.id, new.listing_id, null, new.listing_title, 'consult', new.owner_subject, 'selling', new.client_subject, 'buying');
  elsif new.status is distinct from old.status and new.status in ('agreed', 'declined') then
    perform nd_private.inbox_note('service_consult', new.id, new.listing_id, null, new.listing_title, 'consult_' || new.status, new.client_subject, 'buying', new.owner_subject, 'selling');
  elsif new.status is distinct from old.status and new.status = 'closed' and new.closed_by = 'provider' then
    perform nd_private.inbox_note('service_consult', new.id, new.listing_id, null, new.listing_title, 'consult_closed', new.client_subject, 'buying', new.owner_subject, 'selling');
  elsif new.status is distinct from old.status and new.status = 'closed' then
    perform nd_private.inbox_note('service_consult', new.id, new.listing_id, null, new.listing_title, 'consult_closed', new.owner_subject, 'selling', new.client_subject, 'buying');
  end if;
  return null;
end;
$$;

create trigger service_consults_inbox after insert or update on public.service_consults
for each row execute function nd_private.inbox_service_consult();

create or replace function nd_private.inbox_consult_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.service_consults%rowtype;
begin
  select * into c from public.service_consults where id = new.consult_id;
  if c.id is null then return null; end if;
  if new.author_side = 'client' then
    perform nd_private.inbox_note('service_consult', c.id, c.listing_id, null, c.listing_title, 'consult_message', c.owner_subject, 'selling', c.client_subject, 'buying');
  else
    perform nd_private.inbox_note('service_consult', c.id, c.listing_id, null, c.listing_title, 'consult_message', c.client_subject, 'buying', c.owner_subject, 'selling');
  end if;
  return null;
end;
$$;

create trigger service_consult_messages_inbox after insert on public.service_consult_messages
for each row execute function nd_private.inbox_consult_message();

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Reading the inbox
-- ---------------------------------------------------------------------------------------------------------------

-- The member's conversations, newest first. Row level security on both tables keeps it to the member's own rows.
create view public.my_inbox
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

revoke all on public.my_inbox from anon, authenticated;
grant select on public.my_inbox to authenticated;

-- Opening a conversation marks it read (only one the member is part of).
create or replace function public.mark_inbox_read(p_kind text, p_thread uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := nd_private.subject();
begin
  if me is null then
    raise exception 'Sign in first' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.inbox_items i where i.subject = me and i.thread_kind = p_kind and i.thread_id = p_thread) then
    return;
  end if;
  insert into public.inbox_reads (subject, thread_kind, thread_id, read_at) values (me, p_kind, p_thread, clock_timestamp())
  on conflict (subject, thread_kind, thread_id) do update set read_at = excluded.read_at;
end;
$$;

create or replace function public.mark_all_inbox_read()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := nd_private.subject();
begin
  if me is null then
    raise exception 'Sign in first' using errcode = 'insufficient_privilege';
  end if;
  insert into public.inbox_reads (subject, thread_kind, thread_id, read_at)
  select me, t.thread_kind, t.thread_id, clock_timestamp()
  from (select distinct i.thread_kind, i.thread_id from public.inbox_items i where i.subject = me) t
  on conflict (subject, thread_kind, thread_id) do update set read_at = excluded.read_at;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- 4. FLAME PH alerts (called by NegosyoDepot's server for the member who did something; never from a browser)
-- ---------------------------------------------------------------------------------------------------------------

-- Up to 10 alerts this member caused that still need sending (new, failed fewer than 5 times, or stuck while sending
-- for 5 minutes), at most 3 days old. Marks them 'sending'. Returns the other member's private code, what happened,
-- the conversation and the listing title. Never the message.
create or replace function public.take_inbox_alerts(p_limit int default 10)
returns table (id bigint, recipient text, event text, thread_kind text, thread_id uuid, title text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := nd_private.subject();
begin
  if me is null then return; end if;
  return query
  with c as (
    select i.id from public.inbox_items i
    where i.actor_subject = me and not i.by_me and i.created_at > now() - interval '3 days'
      and (i.alert_state = 'pending'
           or (i.alert_state = 'failed' and i.alert_attempts < 5)
           or (i.alert_state = 'sending' and i.alert_at < now() - interval '5 minutes' and i.alert_attempts < 5))
    order by i.id
    limit least(greatest(coalesce(p_limit, 10), 1), 10)
    for update skip locked
  )
  update public.inbox_items i set alert_state = 'sending', alert_attempts = i.alert_attempts + 1, alert_at = now()
  from c where i.id = c.id
  returning i.id, i.subject, i.event, i.thread_kind, i.thread_id, i.title;
end;
$$;

-- Reports what FLAME PH answered: sent, failed (try again later) or skipped (never try again).
create or replace function public.finish_inbox_alerts(p_sent bigint[], p_failed bigint[], p_skipped bigint[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := nd_private.subject();
begin
  if me is null then return; end if;
  update public.inbox_items i set alert_state = case
      when i.id = any(coalesce(p_sent, '{}')) then 'sent'
      when i.id = any(coalesce(p_skipped, '{}')) then 'skipped'
      else 'failed' end,
    alert_at = now()
  where i.actor_subject = me and i.alert_state = 'sending'
    and i.id = any(coalesce(p_sent, '{}') || coalesce(p_failed, '{}') || coalesce(p_skipped, '{}'));
end;
$$;

revoke all on function public.mark_inbox_read(text, uuid), public.mark_all_inbox_read(),
  public.take_inbox_alerts(int), public.finish_inbox_alerts(bigint[], bigint[], bigint[]) from public, anon;
grant execute on function public.mark_inbox_read(text, uuid), public.mark_all_inbox_read(),
  public.take_inbox_alerts(int), public.finish_inbox_alerts(bigint[], bigint[], bigint[]) to authenticated;

revoke all on all functions in schema nd_private from public;
grant execute on all functions in schema nd_private to anon, authenticated, service_role;
-- Only the triggers above write to the inbox.
revoke all on function nd_private.inbox_note(text, uuid, uuid, uuid, text, text, text, text, text, text),
  nd_private.inbox_deal_side(uuid, text, text) from anon, authenticated;
