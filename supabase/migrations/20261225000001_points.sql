-- FLAME PH reward points for what members do on NegosyoDepot (Step 11).
--
-- FLAME PH keeps the only points balance. NegosyoDepot never stores or computes a balance: it only notes what happened
-- (in point_outbox) and its server reports each event to flameph.org's signed /api/ecosystem/point-events with a key
-- that never changes, so a retry can never count twice. FLAME PH decides the points, applies the caps and adds them
-- to the member's balance. If something stops counting (a quote withdrawn, an accepted quote undone), NegosyoDepot
-- reports it voided and FLAME PH drops those points.
--
-- Additive. Nothing existing is changed: a new table, functions, and AFTER triggers that only write to the new table.
--
--   Events noted here (the points are FLAME PH's rules, shown for reference):
--     first_listing_approved  a reviewer approved one of the member's listings (FLAME PH counts the first, +30)
--     quote_answered_fast     the supplier answered an RFQ, or quoted on a buying requirement, within 48 hours (+5,
--                             up to 10 a month); voided if that quote is withdrawn
--     deal_confirmed          both sides confirmed a deal: a buyer accepted a supplier's quote, a deal-room offer was
--                             accepted, or a professional and client agreed to go ahead (+20 each side); voided if
--                             the acceptance is undone
--   Not noted yet: "profile 100% complete" and "review after a completed deal" (NegosyoDepot keeps no profile or deal
--   reviews in its database yet). FLAME PH already accepts them for when it does.
--
--   point_outbox  one row per member per event (earn) or take-back (void). Members cannot read or write it; their own
--                 server takes their rows with take_point_events, sends them, and reports back with finish_point_events.
--                 take_point_toasts gives the member's newly accepted points once, for the "+20 points" message.
-- Rollback: supabase/rollbacks/20261225000001_points.rollback.sql (points already given stay on FLAME PH).

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Table
-- ---------------------------------------------------------------------------------------------------------------

create table public.point_outbox (
  id bigint generated always as identity primary key,
  -- Whose points these are (the FLAME PH subject).
  subject text not null check (char_length(subject) between 1 and 200),
  event_type text not null check (event_type in ('first_listing_approved', 'quote_answered_fast', 'deal_confirmed')),
  -- What it was about: lst:<listing>, sr:<supplier request>, rq:<quote>, rqa:<accepted quote>, do:<deal offer>,
  -- sc:<service consult>.
  source_id text not null check (source_id ~ '^[a-z]{2,3}:[0-9a-f-]{36}$'),
  -- The key FLAME PH sees. The same key is never sent for two different things.
  idem_key text not null unique check (idem_key ~ '^nd:pt:[A-Za-z0-9:_-]{4,90}$'),
  action text not null default 'earn' check (action in ('earn', 'void')),
  -- For a void row: the key of the earn row it takes back.
  voids text check ((action = 'void') = (voids is not null)),
  state text not null default 'pending' check (state in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts int not null default 0 check (attempts between 0 and 20),
  -- FLAME PH's answer: added, duplicate, capped, voided, already, missing, off, invalid, unknown_member, skipped.
  result text check (result ~ '^[a-z_]{2,30}$'),
  points int check (points between 0 and 1000),
  state_at timestamptz,
  shown_at timestamptz,
  created_at timestamptz not null default clock_timestamp()
);

create index point_outbox_send on public.point_outbox (subject, id) where state in ('pending', 'sending', 'failed');
create index point_outbox_toasts on public.point_outbox (subject, id) where state = 'sent' and shown_at is null;

alter table public.point_outbox enable row level security;
revoke all on public.point_outbox from anon, authenticated;
create trigger point_outbox_no_delete before delete on public.point_outbox for each row execute function nd_private.no_delete();

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Noting events (triggers only)
-- ---------------------------------------------------------------------------------------------------------------

create or replace function nd_private.point_note(p_subject text, p_type text, p_source text, p_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_subject is null or p_subject = '' then return; end if;
  insert into public.point_outbox (subject, event_type, source_id, idem_key)
  values (p_subject, p_type, p_source, p_key)
  on conflict (idem_key) do nothing;
end;
$$;

-- Takes an event back. Never sent yet: it is simply skipped. Already sent: a void goes to FLAME PH.
create or replace function nd_private.point_void(p_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.point_outbox%rowtype;
begin
  select * into e from public.point_outbox where idem_key = p_key and action = 'earn' for update;
  if not found then return; end if;
  if e.state = 'pending' then
    update public.point_outbox set state = 'skipped', result = 'withdrawn', state_at = now() where id = e.id;
    return;
  end if;
  insert into public.point_outbox (subject, event_type, source_id, idem_key, action, voids)
  values (e.subject, e.event_type, e.source_id, p_key || ':void', 'void', p_key)
  on conflict (idem_key) do nothing;
end;
$$;

-- A listing approved by a reviewer. FLAME PH counts only the member's first; later ones are not even sent.
create or replace function nd_private.points_listing_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner text;
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    select l.owner_subject into owner from public.listings l where l.id = new.listing_id;
    if not exists (select 1 from public.point_outbox o where o.subject = owner and o.event_type = 'first_listing_approved'
                   and o.action = 'earn' and o.state <> 'skipped') then
      perform nd_private.point_note(owner, 'first_listing_approved', 'lst:' || new.listing_id, 'nd:pt:first_listing:' || new.listing_id);
    end if;
  end if;
  return null;
end;
$$;
create trigger listing_reviews_points after update on public.listing_reviews
for each row execute function nd_private.points_listing_review();

-- An RFQ or sample request answered within 48 hours.
create or replace function nd_private.points_supplier_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'answered' and old.status = 'open'
     and coalesce(new.replied_at, clock_timestamp()) - new.created_at <= interval '48 hours' then
    perform nd_private.point_note(new.owner_subject, 'quote_answered_fast', 'sr:' || new.id, 'nd:pt:fast:sr:' || new.id);
  end if;
  return null;
end;
$$;
create trigger supplier_requests_points after update on public.supplier_requests
for each row execute function nd_private.points_supplier_request();

-- A quote on a buying requirement: sent within 48 hours of the requirement, accepted by the buyer, or withdrawn.
create or replace function nd_private.points_requirement_quote()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  posted timestamptz;
begin
  if tg_op = 'INSERT' then
    select r.created_at into posted from public.buying_requirements r where r.id = new.requirement_id;
    if posted is not null and new.created_at - posted <= interval '48 hours' then
      perform nd_private.point_note(new.owner_subject, 'quote_answered_fast', 'rq:' || new.id, 'nd:pt:fast:rq:' || new.id);
    end if;
    return null;
  end if;
  if new.status = 'withdrawn' and old.status <> 'withdrawn' then
    perform nd_private.point_void('nd:pt:fast:rq:' || new.id);
  end if;
  if new.status = 'accepted' and old.status <> 'accepted' then
    perform nd_private.point_note(new.owner_subject, 'deal_confirmed', 'rqa:' || new.id, 'nd:pt:deal:rqa:' || new.id || ':seller');
    perform nd_private.point_note(new.buyer_subject, 'deal_confirmed', 'rqa:' || new.id, 'nd:pt:deal:rqa:' || new.id || ':buyer');
  elsif old.status = 'accepted' and new.status <> 'accepted' then
    perform nd_private.point_void('nd:pt:deal:rqa:' || new.id || ':seller');
    perform nd_private.point_void('nd:pt:deal:rqa:' || new.id || ':buyer');
  end if;
  return null;
end;
$$;
create trigger requirement_quotes_points after insert or update on public.requirement_quotes
for each row execute function nd_private.points_requirement_quote();

-- A deal-room offer accepted: the buyer and the seller both confirmed the deal.
create or replace function nd_private.points_deal_offer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.deal_rooms%rowtype;
begin
  if new.status = 'accepted' and old.status <> 'accepted' then
    select * into r from public.deal_rooms where id = new.room_id;
    perform nd_private.point_note(r.owner_subject, 'deal_confirmed', 'do:' || new.id, 'nd:pt:deal:do:' || new.id || ':seller');
    perform nd_private.point_note(r.buyer_subject, 'deal_confirmed', 'do:' || new.id, 'nd:pt:deal:do:' || new.id || ':buyer');
  end if;
  return null;
end;
$$;
create trigger deal_offers_points after update on public.deal_offers
for each row execute function nd_private.points_deal_offer();

-- A consult the client asked for and the professional agreed to go ahead with.
create or replace function nd_private.points_service_consult()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'agreed' and old.status <> 'agreed' then
    perform nd_private.point_note(new.owner_subject, 'deal_confirmed', 'sc:' || new.id, 'nd:pt:deal:sc:' || new.id || ':seller');
    perform nd_private.point_note(new.client_subject, 'deal_confirmed', 'sc:' || new.id, 'nd:pt:deal:sc:' || new.id || ':buyer');
  end if;
  return null;
end;
$$;
create trigger service_consults_points after update on public.service_consults
for each row execute function nd_private.points_service_consult();

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Sending (the member's own server only) and the "+20 points" message
-- ---------------------------------------------------------------------------------------------------------------

-- The signed-in member's events waiting to go to FLAME PH (and ones that failed or got stuck), oldest first.
create or replace function public.take_point_events(p_limit int default 10)
returns table (id bigint, event_type text, source_id text, idem_key text, action text, voids text)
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
    select o.id from public.point_outbox o
    where o.subject = me and o.created_at > now() - interval '30 days'
      and (o.state = 'pending'
           or (o.state = 'failed' and o.attempts < 8)
           or (o.state = 'sending' and o.state_at < now() - interval '5 minutes' and o.attempts < 8))
    order by o.id
    limit least(greatest(coalesce(p_limit, 10), 1), 10)
    for update skip locked
  )
  update public.point_outbox o set state = 'sending', attempts = o.attempts + 1, state_at = now()
  from c where o.id = c.id
  returning o.id, o.event_type, o.source_id, o.idem_key, o.action, o.voids;
end;
$$;

-- Reports FLAME PH's answers: [{ "id": 1, "result": "added", "points": 20 }]. "failed" (or no answer) tries again later.
create or replace function public.finish_point_events(p_results jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := nd_private.subject();
  x jsonb;
  res text;
begin
  if me is null or jsonb_typeof(p_results) <> 'array' then return; end if;
  for x in select * from jsonb_array_elements(p_results) limit 10 loop
    res := coalesce(x ->> 'result', 'failed');
    if res !~ '^[a-z_]{2,30}$' then res := 'failed'; end if;
    update public.point_outbox o set
      state = case when res = 'failed' then 'failed' else 'sent' end,
      result = res,
      points = case when res = 'added' then least(greatest(coalesce((x ->> 'points')::int, 0), 0), 1000) else 0 end,
      state_at = now()
    where o.subject = me and o.state = 'sending' and o.id = (x ->> 'id')::bigint;
  end loop;
end;
$$;

-- Newly accepted points, each given once, for the "+20 points" message (last 7 days only).
create or replace function public.take_point_toasts()
returns table (event_type text, points int)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := nd_private.subject();
begin
  if me is null then return; end if;
  return query
  update public.point_outbox o set shown_at = now()
  where o.subject = me and o.state = 'sent' and o.shown_at is null and o.action = 'earn'
    and o.result = 'added' and o.points > 0 and o.state_at > now() - interval '7 days'
  returning o.event_type, o.points;
end;
$$;

revoke all on function public.take_point_events(int), public.finish_point_events(jsonb), public.take_point_toasts() from public, anon;
grant execute on function public.take_point_events(int), public.finish_point_events(jsonb), public.take_point_toasts() to authenticated;

revoke all on function nd_private.point_note(text, text, text, text), nd_private.point_void(text) from public, anon, authenticated;
revoke all on function nd_private.points_listing_review(), nd_private.points_supplier_request(), nd_private.points_requirement_quote(),
  nd_private.points_deal_offer(), nd_private.points_service_consult() from public, anon, authenticated;
