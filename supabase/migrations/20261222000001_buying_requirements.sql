-- Buying requirements and structured quotes (journey 6: wholesaler, distributor, bulk buyer).
--
-- 1. buying_requirements: a buyer posts what they need (product, specifications, quantity, optional target price,
--    delivery area and date, whether they need a sample) and who may see it: every matching supplier, or only the
--    suppliers they invite. "Matching" means a published supplier profile in the same category that delivers to the
--    buyer's area (nationwide, the same province or region, or the region of the buyer's province).
-- 2. requirement_quotes: a supplier answers with a structured quote (price per quantity tier, minimum order, lead
--    time, delivery terms, valid until). The buyer accepts one; the others are marked "not chosen".
-- 3. requirement_messages: questions and answers between the buyer and one supplier, under that supplier's quote.
-- Samples reuse supplier_requests (kind 'sample') from 20261221000001_supplier_profile.sql. Group orders stay on
-- flameph.org. No payments: the deal happens directly between the two members.
--
-- Additive only. Money is in centavos. Nothing is deleted. Member codes (subjects) are never readable.
-- Rollback: supabase/rollbacks/20261222000001_buying_requirements.rollback.sql

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Requirements
-- ---------------------------------------------------------------------------------------------------------------

create table public.buying_requirements (
  id uuid primary key default gen_random_uuid(),
  buyer_subject text not null default nd_private.subject() check (char_length(buyer_subject) between 1 and 200),
  product text not null check (char_length(btrim(product)) between 2 and 200),
  category text not null check (category ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(category) <= 60),
  specs text check (char_length(specs) <= 2000),
  quantity numeric(14,2) not null check (quantity > 0),
  unit text check (char_length(unit) <= 30),
  target_unit_price_centavos bigint check (target_unit_price_centavos >= 0),
  delivery_psgc text not null check (delivery_psgc ~ '^[0-9]{10}$'),
  delivery_area text check (char_length(delivery_area) <= 120),
  needed_by date not null,
  sample_needed boolean not null default false,
  visibility text not null default 'open' check (visibility in ('open', 'invited')),
  invited_listing_ids uuid[] not null default '{}' check (cardinality(invited_listing_ids) <= 10),
  reorder_of uuid references public.buying_requirements(id) on delete restrict,
  status text not null default 'open' check (status in ('open', 'awarded', 'closed')),
  accepted_quote_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (visibility = 'open' or cardinality(invited_listing_ids) >= 1)
);

create index buying_requirements_buyer on public.buying_requirements (buyer_subject, created_at desc);
create index buying_requirements_open on public.buying_requirements (status, category, created_at desc);

create or replace function nd_private.buying_requirements_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := nd_private.subject();
  bad int;
begin
  if tg_op = 'INSERT' then
    if me is not null and new.buyer_subject is distinct from me then
      raise exception 'You can only post requirements as yourself' using errcode = 'insufficient_privilege';
    end if;
    if new.needed_by < current_date then
      raise exception 'The date you need it by has already passed' using errcode = 'check_violation';
    end if;
    -- A buyer keeps at most 20 open requirements, so suppliers are not flooded.
    if (select count(*) from public.buying_requirements r where r.buyer_subject = new.buyer_subject and r.status = 'open') >= 20 then
      raise exception 'You have 20 open requirements. Close one before you post another' using errcode = 'check_violation';
    end if;
    new.invited_listing_ids := coalesce((select array_agg(distinct x) from unnest(new.invited_listing_ids) x), '{}');
    if new.visibility = 'open' then new.invited_listing_ids := '{}'; end if;
    select count(*) into bad from unnest(new.invited_listing_ids) x
    where not exists (
      select 1 from public.listings l
      where l.id = x and l.listing_type = 'supplier_capability' and l.status = 'published' and l.owner_subject <> new.buyer_subject
    );
    if bad > 0 then
      raise exception 'You can only invite published suppliers' using errcode = 'check_violation';
    end if;
    if new.reorder_of is not null and not exists (
      select 1 from public.buying_requirements o where o.id = new.reorder_of and o.buyer_subject = new.buyer_subject and o.status = 'awarded'
    ) then
      raise exception 'You can only reorder from your own accepted quote' using errcode = 'check_violation';
    end if;
    new.status := 'open';
    new.accepted_quote_id := null;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  -- UPDATE (only through accept_requirement_quote and close_buying_requirement): what the buyer posted never changes.
  if (new.id, new.buyer_subject, new.product, new.category, new.specs, new.quantity, new.unit,
      new.target_unit_price_centavos, new.delivery_psgc, new.delivery_area, new.needed_by, new.sample_needed,
      new.visibility, new.invited_listing_ids, new.reorder_of, new.created_at)
     is distinct from
     (old.id, old.buyer_subject, old.product, old.category, old.specs, old.quantity, old.unit,
      old.target_unit_price_centavos, old.delivery_psgc, old.delivery_area, old.needed_by, old.sample_needed,
      old.visibility, old.invited_listing_ids, old.reorder_of, old.created_at) then
    raise exception 'A posted requirement cannot be changed. Close it and post a new one' using errcode = 'check_violation';
  end if;
  if old.status <> 'open' and new.status is distinct from old.status then
    raise exception 'This requirement is already %', old.status using errcode = 'check_violation';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger buying_requirements_guard before insert or update on public.buying_requirements
for each row execute function nd_private.buying_requirements_guard();
create trigger buying_requirements_no_delete before delete on public.buying_requirements
for each row execute function nd_private.no_delete();

-- Does this published supplier profile deliver to the buyer's area? Nationwide; the same code; the region of the
-- buyer's province; or, when the buyer chose a whole region, any province in it.
create or replace function nd_private.supplier_covers(p_listing uuid, p_psgc text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select s.delivery_nationwide
        or p_psgc = any(s.delivery_psgc)
        or (left(p_psgc, 2) || '00000000') = any(s.delivery_psgc)
        or (p_psgc = left(p_psgc, 2) || '00000000' and exists (select 1 from unnest(s.delivery_psgc) c where left(c, 2) = left(p_psgc, 2)))
    from public.listing_supplier_capability s where s.listing_id = p_listing
  ), false);
$$;

-- Can the signed-in member quote on this requirement through this supplier profile of theirs?
create or replace function nd_private.requirement_listing_match(p_requirement uuid, p_listing uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case when r.visibility = 'invited' then p_listing = any(r.invited_listing_ids)
                else l.category = r.category and nd_private.supplier_covers(l.id, r.delivery_psgc) end
    from public.buying_requirements r
    join public.listings l on l.id = p_listing
    where r.id = p_requirement
      and nd_private.subject() is not null
      and l.owner_subject = nd_private.subject()
      and l.owner_subject <> r.buyer_subject
      and l.listing_type = 'supplier_capability'
      and l.status = 'published'
  ), false);
$$;

-- The signed-in member's first supplier profile that matches an open requirement (null when none does).
create or replace function nd_private.requirement_match_listing(p_requirement uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.id from public.listings l
  where nd_private.subject() is not null
    and l.owner_subject = nd_private.subject()
    and l.listing_type = 'supplier_capability' and l.status = 'published'
    and exists (select 1 from public.buying_requirements r where r.id = p_requirement and r.status = 'open')
    and nd_private.requirement_listing_match(p_requirement, l.id)
  order by l.published_at nulls last, l.id
  limit 1;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Quotes
-- ---------------------------------------------------------------------------------------------------------------

create table public.requirement_quotes (
  id uuid primary key default gen_random_uuid(),
  requirement_id uuid not null references public.buying_requirements(id) on delete restrict,
  listing_id uuid not null references public.listings(id) on delete restrict,
  -- Set by the database: the supplier from the listing, the buyer from the requirement.
  owner_subject text not null default '' check (char_length(owner_subject) <= 200),
  buyer_subject text not null default '' check (char_length(buyer_subject) <= 200),
  supplier_name text not null default '' check (char_length(supplier_name) <= 160),
  tiers jsonb not null check (nd_private.valid_supplier_tiers(tiers) and jsonb_array_length(tiers) >= 1),
  min_order_qty numeric(14,2) not null check (min_order_qty > 0),
  unit text check (char_length(unit) <= 30),
  lead_time_days int not null check (lead_time_days between 0 and 365),
  delivery_terms text not null check (char_length(btrim(delivery_terms)) between 2 and 500),
  valid_until date not null,
  note text check (char_length(note) <= 1000),
  status text not null default 'submitted' check (status in ('submitted', 'accepted', 'not_chosen', 'withdrawn')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (requirement_id, listing_id)
);

create index requirement_quotes_owner on public.requirement_quotes (owner_subject, created_at desc);
create index requirement_quotes_requirement on public.requirement_quotes (requirement_id, created_at);

alter table public.buying_requirements
  add constraint buying_requirements_accepted_quote foreign key (accepted_quote_id) references public.requirement_quotes(id) on delete restrict;

create or replace function nd_private.requirement_quotes_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := nd_private.subject();
  r public.buying_requirements%rowtype;
  l public.listings%rowtype;
begin
  if tg_op = 'INSERT' then
    select * into r from public.buying_requirements where id = new.requirement_id;
    select * into l from public.listings where id = new.listing_id;
    if r.id is null or r.status <> 'open' then
      raise exception 'This requirement is no longer taking quotes' using errcode = 'check_violation';
    end if;
    if l.id is null or l.listing_type <> 'supplier_capability' or l.status <> 'published' then
      raise exception 'Quote from your published supplier profile' using errcode = 'check_violation';
    end if;
    if me is not null and l.owner_subject is distinct from me then
      raise exception 'You can only quote from your own supplier profile' using errcode = 'insufficient_privilege';
    end if;
    if l.owner_subject = r.buyer_subject then
      raise exception 'This is your own requirement' using errcode = 'check_violation';
    end if;
    if me is not null and not nd_private.requirement_listing_match(r.id, l.id) then
      raise exception 'This requirement is not open to your supplier profile' using errcode = 'insufficient_privilege';
    end if;
    if new.valid_until < current_date then
      raise exception 'The quote must be good until today or later' using errcode = 'check_violation';
    end if;
    new.owner_subject := l.owner_subject;
    new.buyer_subject := r.buyer_subject;
    new.supplier_name := left(coalesce(nullif(btrim(l.organization_name), ''), l.title), 160);
    new.status := 'submitted';
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  -- UPDATE
  if (new.id, new.requirement_id, new.listing_id, new.owner_subject, new.buyer_subject, new.supplier_name, new.created_at)
     is distinct from
     (old.id, old.requirement_id, old.listing_id, old.owner_subject, old.buyer_subject, old.supplier_name, old.created_at) then
    raise exception 'Who sent the quote cannot be changed' using errcode = 'check_violation';
  end if;
  select * into r from public.buying_requirements where id = old.requirement_id;
  if me is null or me = old.owner_subject then
    -- The supplier revises or withdraws a quote while the buyer has not decided.
    if me is not null then
      if old.status <> 'submitted' or r.status <> 'open' then
        raise exception 'This quote can no longer be changed' using errcode = 'check_violation';
      end if;
      if new.status not in ('submitted', 'withdrawn') then
        raise exception 'Only the buyer accepts a quote' using errcode = 'insufficient_privilege';
      end if;
      if new.valid_until < current_date and new.status = 'submitted' then
        raise exception 'The quote must be good until today or later' using errcode = 'check_violation';
      end if;
    end if;
  elsif me = old.buyer_subject then
    -- Only accept_requirement_quote and close_buying_requirement reach here (the buyer has no update grant).
    if (new.tiers, new.min_order_qty, new.unit, new.lead_time_days, new.delivery_terms, new.valid_until, new.note)
       is distinct from
       (old.tiers, old.min_order_qty, old.unit, old.lead_time_days, old.delivery_terms, old.valid_until, old.note)
       or old.status <> 'submitted' or new.status not in ('accepted', 'not_chosen') then
      raise exception 'The buyer can only accept a quote' using errcode = 'insufficient_privilege';
    end if;
  else
    raise exception 'Only the supplier can change this quote' using errcode = 'insufficient_privilege';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger requirement_quotes_guard before insert or update on public.requirement_quotes
for each row execute function nd_private.requirement_quotes_guard();
create trigger requirement_quotes_no_delete before delete on public.requirement_quotes
for each row execute function nd_private.no_delete();

alter table public.requirement_quotes enable row level security;

create policy "requirement quotes: buyer or supplier reads" on public.requirement_quotes for select to authenticated
using (nd_private.subject() is not null and (owner_subject = nd_private.subject() or buyer_subject = nd_private.subject()));

create policy "requirement quotes: supplier sends" on public.requirement_quotes for insert to authenticated
with check (nd_private.subject() is not null and nd_private.requirement_listing_match(requirement_id, listing_id));

create policy "requirement quotes: supplier revises" on public.requirement_quotes for update to authenticated
using (owner_subject = nd_private.subject()) with check (owner_subject = nd_private.subject());

revoke all on public.requirement_quotes from anon, authenticated;
grant select (id, requirement_id, listing_id, supplier_name, tiers, min_order_qty, unit, lead_time_days, delivery_terms,
              valid_until, note, status, created_at, updated_at)
  on public.requirement_quotes to authenticated;
grant insert (requirement_id, listing_id, tiers, min_order_qty, unit, lead_time_days, delivery_terms, valid_until, note)
  on public.requirement_quotes to authenticated;
grant update (tiers, min_order_qty, unit, lead_time_days, delivery_terms, valid_until, note, status)
  on public.requirement_quotes to authenticated;

-- Requirements: row level security (after the quotes table, which the side check reads).

-- Which side of a requirement the signed-in member is on: buyer, supplier (matches it, or already quoted), or null.
create or replace function nd_private.requirement_side(p_requirement uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when nd_private.subject() is null then null
    when r.buyer_subject = nd_private.subject() then 'buyer'
    when exists (select 1 from public.requirement_quotes q where q.requirement_id = r.id and q.owner_subject = nd_private.subject()) then 'supplier'
    when r.status = 'open' and nd_private.requirement_match_listing(r.id) is not null then 'supplier'
  end
  from public.buying_requirements r where r.id = p_requirement;
$$;

alter table public.buying_requirements enable row level security;

create policy "buying requirements: buyer or matching supplier reads" on public.buying_requirements for select to authenticated
using (nd_private.subject() is not null and (buyer_subject = nd_private.subject() or nd_private.requirement_side(id) = 'supplier'));

create policy "buying requirements: signed-in buyer posts" on public.buying_requirements for insert to authenticated
with check (nd_private.subject() is not null and buyer_subject = nd_private.subject());

revoke all on public.buying_requirements from anon, authenticated;
grant select (id, product, category, specs, quantity, unit, target_unit_price_centavos, delivery_psgc, delivery_area,
              needed_by, sample_needed, visibility, invited_listing_ids, reorder_of, status, accepted_quote_id,
              created_at, updated_at)
  on public.buying_requirements to authenticated;
grant insert (product, category, specs, quantity, unit, target_unit_price_centavos, delivery_psgc, delivery_area,
              needed_by, sample_needed, visibility, invited_listing_ids, reorder_of)
  on public.buying_requirements to authenticated;

-- The buyer accepts one quote: the requirement is awarded, every other open quote is marked "not chosen".
create or replace function public.accept_requirement_quote(p_quote uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := nd_private.subject();
  q public.requirement_quotes%rowtype;
begin
  select * into q from public.requirement_quotes where id = p_quote;
  if me is null or q.id is null or q.buyer_subject <> me then
    raise exception 'Only the buyer can accept this quote' using errcode = 'insufficient_privilege';
  end if;
  if q.status <> 'submitted' then
    raise exception 'This quote can no longer be accepted' using errcode = 'check_violation';
  end if;
  if q.valid_until < current_date then
    raise exception 'This quote has expired. Ask the supplier for a new one' using errcode = 'check_violation';
  end if;
  if (select status from public.buying_requirements where id = q.requirement_id) <> 'open' then
    raise exception 'This requirement is already decided' using errcode = 'check_violation';
  end if;
  update public.requirement_quotes set status = 'accepted' where id = q.id;
  update public.requirement_quotes set status = 'not_chosen' where requirement_id = q.requirement_id and id <> q.id and status = 'submitted';
  update public.buying_requirements set status = 'awarded', accepted_quote_id = q.id where id = q.requirement_id;
end;
$$;

-- The buyer closes a requirement without accepting a quote.
create or replace function public.close_buying_requirement(p_requirement uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := nd_private.subject();
begin
  if me is null or not exists (select 1 from public.buying_requirements where id = p_requirement and buyer_subject = me) then
    raise exception 'Only the buyer can close this requirement' using errcode = 'insufficient_privilege';
  end if;
  update public.requirement_quotes set status = 'not_chosen' where requirement_id = p_requirement and status = 'submitted';
  update public.buying_requirements set status = 'closed' where id = p_requirement and status = 'open';
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Questions and answers under a quote
-- ---------------------------------------------------------------------------------------------------------------

create table public.requirement_messages (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.requirement_quotes(id) on delete restrict,
  requirement_id uuid not null default '00000000-0000-0000-0000-000000000000' references public.buying_requirements(id) on delete restrict,
  author_subject text not null default nd_private.subject() check (char_length(author_subject) between 1 and 200),
  author_side text not null default 'buyer' check (author_side in ('buyer', 'supplier')),
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);

create index requirement_messages_quote on public.requirement_messages (quote_id, created_at);

create or replace function nd_private.requirement_messages_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := nd_private.subject();
  q public.requirement_quotes%rowtype;
begin
  if tg_op <> 'INSERT' then
    raise exception 'Messages cannot be changed' using errcode = 'insufficient_privilege';
  end if;
  select * into q from public.requirement_quotes where id = new.quote_id;
  if q.id is null then
    raise exception 'This quote could not be found' using errcode = 'check_violation';
  end if;
  if me is not null and new.author_subject is distinct from me then
    raise exception 'You can only write as yourself' using errcode = 'insufficient_privilege';
  end if;
  new.author_side := case when new.author_subject = q.buyer_subject then 'buyer' when new.author_subject = q.owner_subject then 'supplier' end;
  if new.author_side is null then
    raise exception 'Only the buyer and this supplier can write here' using errcode = 'insufficient_privilege';
  end if;
  if q.status = 'withdrawn' then
    raise exception 'This quote was withdrawn' using errcode = 'check_violation';
  end if;
  if (select count(*) from public.requirement_messages m where m.quote_id = q.id) >= 100 then
    raise exception 'This conversation is full. Continue it directly with the other member' using errcode = 'check_violation';
  end if;
  new.requirement_id := q.requirement_id;
  new.created_at := now();
  return new;
end;
$$;

create trigger requirement_messages_guard before insert or update on public.requirement_messages
for each row execute function nd_private.requirement_messages_guard();
create trigger requirement_messages_no_delete before delete on public.requirement_messages
for each row execute function nd_private.no_delete();

-- Is the signed-in member the buyer or the supplier of this quote?
create or replace function nd_private.quote_side(p_quote uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when q.owner_subject = nd_private.subject() then 'supplier'
              when q.buyer_subject = nd_private.subject() then 'buyer' end
  from public.requirement_quotes q where q.id = p_quote and nd_private.subject() is not null;
$$;

alter table public.requirement_messages enable row level security;

create policy "requirement messages: buyer or supplier reads" on public.requirement_messages for select to authenticated
using (nd_private.quote_side(quote_id) is not null);

create policy "requirement messages: buyer or supplier writes" on public.requirement_messages for insert to authenticated
with check (author_subject = nd_private.subject() and nd_private.quote_side(quote_id) is not null);

revoke all on public.requirement_messages from anon, authenticated;
grant select (id, quote_id, requirement_id, author_side, body, created_at) on public.requirement_messages to authenticated;
grant insert (quote_id, body) on public.requirement_messages to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 4. Lists for each side. security_invoker keeps the tables' row level security.
-- ---------------------------------------------------------------------------------------------------------------

-- The buyer's own requirements, with how many quotes came in.
create view public.my_buying_requirements
with (security_invoker = true)
as
select r.id, r.product, r.category, r.specs, r.quantity, r.unit, r.target_unit_price_centavos, r.delivery_psgc,
       r.delivery_area, r.needed_by, r.sample_needed, r.visibility, r.invited_listing_ids, r.reorder_of, r.status,
       r.accepted_quote_id, r.created_at, r.updated_at,
       (select count(*) from public.requirement_quotes q where q.requirement_id = r.id and q.status <> 'withdrawn')::int as quote_count
from public.buying_requirements r
where nd_private.requirement_side(r.id) = 'buyer';

-- Requirements a supplier can quote on (open and matching, or invited) and the ones they already quoted on.
create view public.requirements_for_me
with (security_invoker = true)
as
select r.id, r.product, r.category, r.specs, r.quantity, r.unit, r.target_unit_price_centavos, r.delivery_psgc,
       r.delivery_area, r.needed_by, r.sample_needed, r.visibility, r.status, r.created_at,
       r.visibility = 'invited' as invited,
       coalesce(q.listing_id, nd_private.requirement_match_listing(r.id)) as listing_id,
       q.id as my_quote_id, q.status as my_quote_status
from public.buying_requirements r
left join lateral (
  select q.id, q.listing_id, q.status from public.requirement_quotes q
  where q.requirement_id = r.id and nd_private.quote_side(q.id) = 'supplier'
  order by q.created_at desc limit 1
) q on true
where nd_private.requirement_side(r.id) = 'supplier';

-- Quotes with the supplier's sample policy, for both sides.
create view public.requirement_quote_board
with (security_invoker = true)
as
select q.id, q.requirement_id, q.listing_id, q.supplier_name, q.tiers, q.min_order_qty, q.unit, q.lead_time_days,
       q.delivery_terms, q.valid_until, q.note, q.status, q.created_at, q.updated_at,
       nd_private.quote_side(q.id) as side,
       coalesce(s.sample_policy, 'none') as sample_policy
from public.requirement_quotes q
left join public.listing_supplier_capability s on s.listing_id = q.listing_id;

revoke all on public.my_buying_requirements, public.requirements_for_me, public.requirement_quote_board from anon, authenticated;
grant select on public.my_buying_requirements, public.requirements_for_me, public.requirement_quote_board to authenticated;

revoke all on function public.accept_requirement_quote(uuid), public.close_buying_requirement(uuid) from public, anon;
grant execute on function public.accept_requirement_quote(uuid), public.close_buying_requirement(uuid) to authenticated;

revoke all on all functions in schema nd_private from public;
grant execute on all functions in schema nd_private to anon, authenticated, service_role;
