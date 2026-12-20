-- Professional service packages (journey 7: service providers and professionals).
--
-- 1. listing_service_package (already in 20261218000001_listings.sql) gets the rest of a fixed-scope package: the
--    FLAME PH service category, the journey steps it helps with ("needs"), what is NOT included, a price range, a
--    timeline range, what the client must provide, where the work can be done, and whether the first consult is free.
--    A package goes to review only when all of that is filled in, and never with a promise of a government approval
--    or "100% satisfaction".
-- 2. service_consults: "Request a consult" from a member, and a private thread (service_consult_messages) between that
--    member and the professional. No payments, no bookings: the two members agree on the work and pay each other
--    directly, outside NegosyoDepot.
--
-- Additive only. Money is in centavos. Rollback: supabase/rollbacks/20261223000001_service_packages.rollback.sql

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Package fields
-- ---------------------------------------------------------------------------------------------------------------

-- The journey steps a package can be shown in. Keep in step with NEEDS in lib/services.ts and public/services.js.
create or replace function nd_private.valid_service_needs(needs text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select cardinality(needs) <= 4 and not exists (
    select 1 from unnest(needs) n
    where n is null or n not in ('register_business', 'prepare_records', 'review_contract', 'operations_manual',
                                 'fda_lto', 'packaging_design', 'marketing_launch', 'it_setup')
  );
$$;

create or replace function nd_private.valid_short_list(items text[], max_items int, max_len int)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select cardinality(items) <= max_items
    and not exists (select 1 from unnest(items) i where i is null or char_length(btrim(i)) not between 2 and max_len);
$$;

-- Promises nobody can make: a government approval, or "100% satisfaction". Results are judged against the written scope.
create or replace function nd_private.service_overpromise(t text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(t, '') ~* '(guarantee[ds]?|assured|sure|siguradong)\s*(fda\s*|lto\s*|bir\s*|dti\s*|sec\s*|permit\s*|license\s*|licence\s*)*(approv|pass|release)|(100\s*(%|percent)|one hundred percent)\s*(customer\s*|client\s*)?(satisf|approv)|satisfaction\s*(is\s*)?(guarantee|assured)|money\s*back\s*guarantee';
$$;

alter table public.listing_service_package
  -- Same categories as FLAME PH's service offers (flameph-web2 0036), so a FLAME PH offer can fill the form.
  add column service_category text check (service_category in ('accounting_tax', 'legal_permits', 'marketing_digital',
    'design_printing', 'it_web', 'logistics_delivery', 'repairs_maintenance', 'training_coaching', 'photo_video',
    'business_consulting', 'hr_staffing', 'food_safety_testing', 'construction_renovation', 'cleaning_sanitation', 'other')),
  add column needs text[] not null default '{}' check (nd_private.valid_service_needs(needs)),
  add column exclusions text check (char_length(exclusions) <= 1500),
  add column price_min_centavos bigint check (price_min_centavos between 0 and 10000000000),
  add column price_max_centavos bigint check (price_max_centavos between 0 and 10000000000),
  add column timeline_min_days integer check (timeline_min_days between 1 and 365),
  add column timeline_max_days integer check (timeline_max_days between 1 and 365),
  add column client_provides text[] not null default '{}' check (nd_private.valid_short_list(client_provides, 20, 200)),
  add column areas_psgc text[] not null default '{}' check (nd_private.valid_psgc_list(areas_psgc)),
  add column nationwide boolean not null default false,
  add column free_consult boolean not null default false,
  add constraint listing_service_package_deliverables_shape check (nd_private.valid_short_list(deliverables, 20, 200)),
  add constraint listing_service_package_price_range check (price_min_centavos is null or price_max_centavos is null or price_min_centavos <= price_max_centavos),
  add constraint listing_service_package_timeline_range check (timeline_min_days is null or timeline_max_days is null or timeline_min_days <= timeline_max_days);

-- The older columns follow the new ones, so earlier readers stay right.
create or replace function nd_private.service_package_sync()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.price_centavos := new.price_min_centavos;
  new.price_is_starting := new.price_min_centavos is not null
    and (new.price_max_centavos is null or new.price_max_centavos > new.price_min_centavos);
  new.turnaround_days := coalesce(new.timeline_max_days, new.timeline_min_days);
  return new;
end;
$$;

create trigger listing_service_package_sync before insert or update on public.listing_service_package
for each row execute function nd_private.service_package_sync();

-- What is still missing from a package (empty when it can go to review). Same list as packageMissing() in lib/services.ts.
create or replace function nd_private.service_package_missing(p_listing uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select case when s.listing_id is null then array['package details'] else array_remove(array[
    case when s.service_category is null then 'service category' end,
    case when cardinality(s.deliverables) = 0 then 'what you deliver' end,
    case when coalesce(btrim(s.exclusions), '') = '' then 'what is not included' end,
    case when s.price_min_centavos is null then 'price range' end,
    case when s.timeline_max_days is null then 'timeline' end,
    case when cardinality(s.client_provides) = 0 then 'what the client must provide' end,
    case when cardinality(s.needs) = 0 then 'journey steps' end,
    case when s.delivery_mode <> 'online' and not s.nationwide and cardinality(s.areas_psgc) = 0 then 'where you work' end,
    case when nd_private.service_overpromise(concat_ws(' ', l.title, l.summary, s.scope_summary, s.exclusions, array_to_string(s.deliverables, ' ')))
         then 'no promise of an approval or 100% satisfaction' end
  ], null) end
  from (select p_listing as id) x
  left join public.listing_service_package s on s.listing_id = x.id
  left join public.listings l on l.id = x.id;
$$;

create or replace function nd_private.service_review_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  missing text[];
begin
  if (select listing_type from public.listings where id = new.listing_id) = 'service_package' then
    missing := nd_private.service_package_missing(new.listing_id);
    if cardinality(missing) > 0 then
      raise exception 'Finish your service package first: %', array_to_string(missing, ', ') using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

create trigger listing_reviews_service_package before insert on public.listing_reviews
for each row execute function nd_private.service_review_guard();

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Consult requests and their private thread
-- ---------------------------------------------------------------------------------------------------------------

create table public.service_consults (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete restrict,
  -- Set by the database: the client from the token, the professional and the title from the listing.
  client_subject text not null default nd_private.subject() check (char_length(client_subject) between 1 and 200),
  owner_subject text not null default '' check (char_length(owner_subject) <= 200),
  listing_title text not null default '' check (char_length(listing_title) <= 120),
  -- Which journey step the client came from, so the professional knows the context.
  need text check (need is null or nd_private.valid_service_needs(array[need])),
  about text not null check (char_length(btrim(about)) between 10 and 1000),
  preferred_mode text not null default 'either' check (preferred_mode in ('online', 'on_site', 'either')),
  area_psgc text check (area_psgc ~ '^[0-9]{10}$'),
  area_name text check (char_length(area_name) <= 120),
  contact_note text check (char_length(contact_note) <= 200),
  -- open: waiting for the professional; talking: the professional wrote back; agreed: both said yes to go ahead
  -- (outside NegosyoDepot); declined: the professional said no; closed: either side ended it.
  status text not null default 'open' check (status in ('open', 'talking', 'agreed', 'declined', 'closed')),
  closed_by text check (closed_by in ('client', 'provider')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index service_consults_owner on public.service_consults (owner_subject, status, created_at desc);
create index service_consults_client on public.service_consults (client_subject, created_at desc);
-- One live consult per client and package, so nobody floods a professional.
create unique index service_consults_one_open on public.service_consults (listing_id, client_subject)
  where status in ('open', 'talking');

create or replace function nd_private.service_consults_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := nd_private.subject();
  l public.listings%rowtype;
  side text;
begin
  if tg_op = 'INSERT' then
    select * into l from public.listings where id = new.listing_id;
    if not found or l.listing_type <> 'service_package' or l.status <> 'published' then
      raise exception 'You can only ask about a published service package' using errcode = 'check_violation';
    end if;
    if me is not null and new.client_subject is distinct from me then
      raise exception 'You can only ask as yourself' using errcode = 'insufficient_privilege';
    end if;
    if new.client_subject = l.owner_subject then
      raise exception 'This is your own listing' using errcode = 'check_violation';
    end if;
    new.owner_subject := l.owner_subject;
    new.listing_title := l.title;
    new.status := 'open';
    new.closed_by := null;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  -- UPDATE: only the status moves, and only along the allowed steps.
  if (new.id, new.listing_id, new.client_subject, new.owner_subject, new.listing_title, new.need, new.about,
      new.preferred_mode, new.area_psgc, new.area_name, new.contact_note, new.created_at)
     is distinct from
     (old.id, old.listing_id, old.client_subject, old.owner_subject, old.listing_title, old.need, old.about,
      old.preferred_mode, old.area_psgc, old.area_name, old.contact_note, old.created_at) then
    raise exception 'What the client sent cannot be changed' using errcode = 'check_violation';
  end if;
  side := case when me = old.owner_subject then 'provider' when me = old.client_subject then 'client' end;
  if me is not null and side is null then
    raise exception 'Only the client and the professional can change this consult' using errcode = 'insufficient_privilege';
  end if;
  if new.status is distinct from old.status then
    if not (
      (old.status in ('open', 'talking') and new.status = 'closed')
      or (old.status = 'agreed' and new.status = 'closed')
      or (old.status in ('open', 'talking') and new.status in ('declined', 'agreed') and (side is null or side = 'provider'))
      or (old.status = 'open' and new.status = 'talking' and (side is null or side = 'provider'))
    ) then
      raise exception 'This consult cannot move from % to %', old.status, new.status using errcode = 'check_violation';
    end if;
    new.closed_by := case when new.status = 'closed' then coalesce(side, 'provider') else null end;
  else
    new.closed_by := old.closed_by;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger service_consults_guard before insert or update on public.service_consults
for each row execute function nd_private.service_consults_guard();
create trigger service_consults_no_delete before delete on public.service_consults
for each row execute function nd_private.no_delete();

-- Which side of a consult the signed-in member is on (the subject columns themselves are not readable).
create or replace function nd_private.consult_side(p_consult uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when c.owner_subject = nd_private.subject() then 'provider'
              when c.client_subject = nd_private.subject() then 'client' end
  from public.service_consults c where c.id = p_consult and nd_private.subject() is not null;
$$;

alter table public.service_consults enable row level security;

create policy "service consults: client or professional reads" on public.service_consults for select to authenticated
using (nd_private.subject() is not null and (client_subject = nd_private.subject() or owner_subject = nd_private.subject()));

create policy "service consults: signed-in client asks" on public.service_consults for insert to authenticated
with check (nd_private.subject() is not null and client_subject = nd_private.subject());

create policy "service consults: either side moves the status" on public.service_consults for update to authenticated
using (client_subject = nd_private.subject() or owner_subject = nd_private.subject())
with check (client_subject = nd_private.subject() or owner_subject = nd_private.subject());

revoke all on public.service_consults from anon, authenticated;
grant select (id, listing_id, listing_title, need, about, preferred_mode, area_psgc, area_name, contact_note, status,
              closed_by, created_at, updated_at)
  on public.service_consults to authenticated;
grant insert (listing_id, need, about, preferred_mode, area_psgc, area_name, contact_note) on public.service_consults to authenticated;
grant update (status) on public.service_consults to authenticated;

create table public.service_consult_messages (
  id uuid primary key default gen_random_uuid(),
  consult_id uuid not null references public.service_consults(id) on delete restrict,
  author_subject text not null default nd_private.subject() check (char_length(author_subject) between 1 and 200),
  author_side text not null default 'client' check (author_side in ('client', 'provider')),
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);

create index service_consult_messages_consult on public.service_consult_messages (consult_id, created_at);

create or replace function nd_private.service_consult_messages_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := nd_private.subject();
  c public.service_consults%rowtype;
begin
  if tg_op <> 'INSERT' then
    raise exception 'Messages cannot be changed' using errcode = 'insufficient_privilege';
  end if;
  select * into c from public.service_consults where id = new.consult_id for update;
  if c.id is null then
    raise exception 'This consult could not be found' using errcode = 'check_violation';
  end if;
  if me is not null and new.author_subject is distinct from me then
    raise exception 'You can only write as yourself' using errcode = 'insufficient_privilege';
  end if;
  new.author_side := case when new.author_subject = c.client_subject then 'client' when new.author_subject = c.owner_subject then 'provider' end;
  if new.author_side is null then
    raise exception 'Only the client and this professional can write here' using errcode = 'insufficient_privilege';
  end if;
  if c.status in ('declined', 'closed') then
    raise exception 'This consult is closed' using errcode = 'check_violation';
  end if;
  if (select count(*) from public.service_consult_messages m where m.consult_id = c.id) >= 200 then
    raise exception 'This conversation is full. Continue it directly with the other member' using errcode = 'check_violation';
  end if;
  new.created_at := now();
  -- The professional's first answer moves the consult from "waiting" to "talking".
  if new.author_side = 'provider' and c.status = 'open' then
    update public.service_consults set status = 'talking' where id = c.id;
  else
    update public.service_consults set updated_at = now() where id = c.id;
  end if;
  return new;
end;
$$;

create trigger service_consult_messages_guard before insert or update on public.service_consult_messages
for each row execute function nd_private.service_consult_messages_guard();
create trigger service_consult_messages_no_delete before delete on public.service_consult_messages
for each row execute function nd_private.no_delete();

alter table public.service_consult_messages enable row level security;

create policy "consult messages: client or professional reads" on public.service_consult_messages for select to authenticated
using (nd_private.consult_side(consult_id) is not null);

create policy "consult messages: client or professional writes" on public.service_consult_messages for insert to authenticated
with check (author_subject = nd_private.subject() and nd_private.consult_side(consult_id) is not null);

revoke all on public.service_consult_messages from anon, authenticated;
grant select (id, consult_id, author_side, body, created_at) on public.service_consult_messages to authenticated;
grant insert (consult_id, body) on public.service_consult_messages to authenticated;

-- The client's consults, and the professional's inbox. security_invoker keeps the table's row level security.
create view public.my_service_consults
with (security_invoker = true)
as
select c.id, c.listing_id, c.listing_title, c.need, c.about, c.preferred_mode, c.area_psgc, c.area_name, c.status,
       c.closed_by, c.created_at, c.updated_at,
       (select count(*) from public.service_consult_messages m where m.consult_id = c.id)::int as message_count
from public.service_consults c
where nd_private.consult_side(c.id) = 'client';

create view public.service_consult_inbox
with (security_invoker = true)
as
select c.id, c.listing_id, c.listing_title, c.need, c.about, c.preferred_mode, c.area_psgc, c.area_name,
       c.contact_note, c.status, c.closed_by, c.created_at, c.updated_at,
       (select count(*) from public.service_consult_messages m where m.consult_id = c.id)::int as message_count
from public.service_consults c
where nd_private.consult_side(c.id) = 'provider';

revoke all on public.my_service_consults, public.service_consult_inbox from anon, authenticated;
grant select on public.my_service_consults, public.service_consult_inbox to authenticated;

revoke all on all functions in schema nd_private from public;
grant execute on all functions in schema nd_private to anon, authenticated, service_role;
