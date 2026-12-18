-- Franchisor and buyer journeys (adds to 20261218000001_listings.sql; changes nothing that exists).
--
-- 1. The standard franchise disclosure card: the fields every franchise listing must fill in before it can be sent
--    for review (total investment including working capital, franchise fee, royalty and marketing fees, term and
--    renewal, territory, required suppliers, training and support, outlets open and closed, package tiers).
-- 2. franchise_leads: "Ask a question" and "Request a discovery call" from buyers, and the franchisor's pipeline
--    (inquiry, call, site check, offer, signed, lost). Only the buyer and the listing's owner can see a lead.
--    No payments, no documents: a lead is a conversation starter, the deal happens between the two members.
--
-- Money is in centavos. Rollback: supabase/rollbacks/20261219000001_franchise.rollback.sql

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Disclosure card fields on listing_franchise
-- ---------------------------------------------------------------------------------------------------------------

alter table public.listing_franchise
  add column working_capital_min_centavos bigint check (working_capital_min_centavos >= 0),
  add column working_capital_max_centavos bigint check (working_capital_max_centavos >= 0),
  -- For fees that are a fixed amount, or have conditions ("₱3,000 a month", "2% after month 6").
  add column royalty_note text check (char_length(royalty_note) <= 200),
  add column marketing_fee_note text check (char_length(marketing_fee_note) <= 200),
  add column renewal_note text check (char_length(renewal_note) <= 500),
  add column required_suppliers text check (char_length(required_suppliers) <= 1000),
  add column training_note text check (char_length(training_note) <= 1000),
  add column outlets_closed integer check (outlets_closed >= 0),
  add constraint listing_franchise_working_capital_order check (
    working_capital_min_centavos is null or working_capital_max_centavos is null
    or working_capital_min_centavos <= working_capital_max_centavos);

-- Package tiers: a list of { format, name, investment_min_centavos, investment_max_centavos,
-- franchise_fee_centavos?, territory_level?, territory_name? }. A master franchise is sold by province or region.
create or replace function nd_private.valid_franchise_tiers(tiers jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(tiers) = 'array' and not exists (
    select 1 from jsonb_array_elements(tiers) t
    where not (
      jsonb_typeof(t) = 'object'
      and (t ->> 'format') in ('cart', 'kiosk', 'inline', 'master')
      and char_length(btrim(coalesce(t ->> 'name', ''))) between 2 and 80
      and jsonb_typeof(t -> 'investment_min_centavos') = 'number'
      and jsonb_typeof(t -> 'investment_max_centavos') = 'number'
      and (t ->> 'investment_min_centavos')::numeric >= 0
      and (t ->> 'investment_min_centavos')::numeric <= (t ->> 'investment_max_centavos')::numeric
      and (t -> 'franchise_fee_centavos' is null or jsonb_typeof(t -> 'franchise_fee_centavos') = 'null'
           or (jsonb_typeof(t -> 'franchise_fee_centavos') = 'number' and (t ->> 'franchise_fee_centavos')::numeric >= 0))
      and char_length(coalesce(t ->> 'territory_name', '')) <= 120
      and case when t ->> 'format' = 'master'
               then (t ->> 'territory_level') in ('province', 'region') and char_length(btrim(coalesce(t ->> 'territory_name', ''))) >= 2
               else coalesce(t ->> 'territory_level', '') in ('', 'city_municipality', 'barangay', 'province', 'region')
          end
    )
  );
$$;

alter table public.listing_franchise
  add constraint listing_franchise_tiers_shape check (nd_private.valid_franchise_tiers(package_tiers));

-- What is still missing from a franchise listing's disclosure card (empty when complete).
create or replace function nd_private.franchise_disclosure_missing(p_listing uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select case when f.listing_id is null then array['disclosure card'] else array_remove(array[
    case when f.total_investment_min_centavos is null or f.total_investment_max_centavos is null then 'total investment range' end,
    case when f.working_capital_min_centavos is null or f.working_capital_max_centavos is null then 'working capital' end,
    case when f.franchise_fee_centavos is null then 'franchise fee' end,
    case when f.royalty_percent is null and nullif(btrim(f.royalty_note), '') is null then 'royalty fee' end,
    case when f.marketing_fee_percent is null and nullif(btrim(f.marketing_fee_note), '') is null then 'marketing fee' end,
    case when f.contract_term_years is null then 'contract term' end,
    case when nullif(btrim(f.renewal_note), '') is null then 'renewal terms' end,
    case when nullif(btrim(f.territory_note), '') is null then 'territory' end,
    case when nullif(btrim(f.required_suppliers), '') is null then 'required suppliers' end,
    case when nullif(btrim(f.training_note), '') is null then 'training and support' end,
    case when f.outlets_operating is null then 'outlets open' end,
    case when f.outlets_closed is null then 'outlets closed' end,
    case when jsonb_array_length(f.package_tiers) = 0 then 'package tiers' end
  ], null) end
  from (select p_listing as id) x
  left join public.listing_franchise f on f.listing_id = x.id;
$$;

-- A franchise listing goes to review only with a complete disclosure card.
create or replace function nd_private.franchise_review_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  missing text[];
begin
  if (select listing_type from public.listings where id = new.listing_id) = 'franchise' then
    missing := nd_private.franchise_disclosure_missing(new.listing_id);
    if cardinality(missing) > 0 then
      raise exception 'Finish the disclosure card first: %', array_to_string(missing, ', ') using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

create trigger listing_reviews_franchise_disclosure before insert on public.listing_reviews
for each row execute function nd_private.franchise_review_guard();

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Leads from buyers, and the franchisor's pipeline
-- ---------------------------------------------------------------------------------------------------------------

create table public.franchise_leads (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete restrict,
  -- Set by the database: the buyer from the token, the owner from the listing.
  buyer_subject text not null default nd_private.subject() check (char_length(buyer_subject) between 1 and 200),
  owner_subject text not null default '' check (char_length(owner_subject) <= 200),
  kind text not null check (kind in ('question', 'discovery_call')),
  message text not null check (char_length(btrim(message)) between 10 and 1000),
  -- What the buyer told us about themselves (all optional, all typed by the buyer).
  budget_max_centavos bigint check (budget_max_centavos >= 0),
  area_name text check (char_length(area_name) <= 120),
  timeline text check (timeline in ('now', '3_months', '6_months', '12_months', 'exploring')),
  preferred_tier text check (preferred_tier in ('cart', 'kiosk', 'inline', 'master')),
  contact_note text check (char_length(contact_note) <= 200),
  -- The franchisor's side.
  stage text not null default 'inquiry' check (stage in ('inquiry', 'call', 'site_check', 'offer', 'signed', 'lost')),
  lost_reason text check (char_length(lost_reason) <= 300),
  owner_note text check (char_length(owner_note) <= 2000),       -- private to the franchisor
  reply text check (char_length(reply) <= 2000),                 -- shown to the buyer
  replied_at timestamptz,
  stage_changed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index franchise_leads_owner on public.franchise_leads (owner_subject, stage, created_at desc);
create index franchise_leads_buyer on public.franchise_leads (buyer_subject, created_at desc);
-- One open lead of each kind per buyer and listing, so a buyer can't flood a franchisor.
create unique index franchise_leads_one_open on public.franchise_leads (listing_id, buyer_subject, kind)
  where stage not in ('signed', 'lost');

-- Every stage change, kept as a record.
create table public.franchise_lead_events (
  id bigint generated always as identity primary key,
  lead_id uuid not null references public.franchise_leads(id) on delete restrict,
  from_stage text,
  to_stage text not null,
  by_subject text,
  at timestamptz not null default now()
);
create index franchise_lead_events_lead on public.franchise_lead_events (lead_id, at);

-- True when the signed-in member owns the listing this lead is about.
create or replace function nd_private.is_lead_owner(p_lead uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.franchise_leads f where f.id = p_lead and f.owner_subject = nd_private.subject());
$$;

-- The franchisor's private note on a lead, for the franchisor only (buyers have no column grant on it).
create or replace function nd_private.lead_owner_note(p_lead uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select f.owner_note from public.franchise_leads f where f.id = p_lead and f.owner_subject = nd_private.subject();
$$;

create or replace function nd_private.can_see_lead(p_lead uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.franchise_leads f
    where f.id = p_lead and nd_private.subject() is not null
      and (f.owner_subject = nd_private.subject() or f.buyer_subject = nd_private.subject())
  );
$$;

create or replace function nd_private.franchise_leads_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := nd_private.subject();
  l public.listings%rowtype;
begin
  if tg_op = 'INSERT' then
    select * into l from public.listings where id = new.listing_id;
    if not found or l.listing_type <> 'franchise' or l.status <> 'published' then
      raise exception 'You can only ask about a published franchise listing' using errcode = 'check_violation';
    end if;
    if me is not null and new.buyer_subject is distinct from me then
      raise exception 'You can only send leads as yourself' using errcode = 'insufficient_privilege';
    end if;
    if new.buyer_subject = l.owner_subject then
      raise exception 'This is your own listing' using errcode = 'check_violation';
    end if;
    new.owner_subject := l.owner_subject;
    new.stage := 'inquiry';
    new.owner_note := null;
    new.reply := null;
    new.replied_at := null;
    new.lost_reason := null;
    new.created_at := now();
    new.updated_at := now();
    new.stage_changed_at := now();
    return new;
  end if;

  -- UPDATE: only the franchisor moves a lead, and only its own fields change.
  if (new.id, new.listing_id, new.buyer_subject, new.owner_subject, new.kind, new.message, new.budget_max_centavos,
      new.area_name, new.timeline, new.preferred_tier, new.contact_note, new.created_at)
     is distinct from
     (old.id, old.listing_id, old.buyer_subject, old.owner_subject, old.kind, old.message, old.budget_max_centavos,
      old.area_name, old.timeline, old.preferred_tier, old.contact_note, old.created_at) then
    raise exception 'What the buyer sent cannot be changed' using errcode = 'check_violation';
  end if;
  if me is not null and me <> old.owner_subject then
    raise exception 'Only the franchisor can update this lead' using errcode = 'insufficient_privilege';
  end if;
  if new.stage <> 'lost' then
    new.lost_reason := null;
  end if;
  if new.stage is distinct from old.stage then
    new.stage_changed_at := now();
    insert into public.franchise_lead_events (lead_id, from_stage, to_stage, by_subject)
    values (new.id, old.stage, new.stage, me);
  else
    new.stage_changed_at := old.stage_changed_at;
  end if;
  if new.reply is distinct from old.reply then
    new.replied_at := case when nullif(btrim(new.reply), '') is null then null else now() end;
  else
    new.replied_at := old.replied_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger franchise_leads_guard before insert or update on public.franchise_leads
for each row execute function nd_private.franchise_leads_guard();

create or replace function nd_private.franchise_lead_first_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.franchise_lead_events (lead_id, from_stage, to_stage, by_subject)
  values (new.id, null, new.stage, new.buyer_subject);
  return new;
end;
$$;

create trigger franchise_leads_first_event after insert on public.franchise_leads
for each row execute function nd_private.franchise_lead_first_event();

create trigger franchise_leads_no_delete before delete on public.franchise_leads
for each row execute function nd_private.no_delete();
create trigger franchise_lead_events_no_delete before delete on public.franchise_lead_events
for each row execute function nd_private.no_delete();

alter table public.franchise_leads enable row level security;
alter table public.franchise_lead_events enable row level security;

create policy "leads: buyer or franchisor reads" on public.franchise_leads for select to authenticated
using (nd_private.subject() is not null and (buyer_subject = nd_private.subject() or owner_subject = nd_private.subject()));

create policy "leads: signed-in buyer sends" on public.franchise_leads for insert to authenticated
with check (nd_private.subject() is not null and buyer_subject = nd_private.subject());

create policy "leads: franchisor updates" on public.franchise_leads for update to authenticated
using (owner_subject = nd_private.subject()) with check (owner_subject = nd_private.subject());

create policy "lead events: read with the lead" on public.franchise_lead_events for select to authenticated
using (nd_private.can_see_lead(lead_id));

-- What the buyer sees: their own leads without the franchisor's private note.
create view public.my_franchise_inquiries
with (security_invoker = true)
as
select f.id, f.listing_id, f.kind, f.message, f.budget_max_centavos, f.area_name, f.timeline, f.preferred_tier,
       f.stage, f.reply, f.replied_at, f.created_at, l.title, l.organization_name
from public.franchise_leads f
join public.listings l on l.id = f.listing_id
where f.buyer_subject = nd_private.subject();

-- The buyer could otherwise read owner_note through the table; column grants keep it to the franchisor's view.
revoke all on public.franchise_leads, public.franchise_lead_events, public.my_franchise_inquiries from anon, authenticated;
grant select (id, listing_id, buyer_subject, kind, message, budget_max_centavos, area_name, timeline, preferred_tier,
              contact_note, stage, lost_reason, reply, replied_at, stage_changed_at, created_at, updated_at)
  on public.franchise_leads to authenticated;
grant insert (listing_id, kind, message, budget_max_centavos, area_name, timeline, preferred_tier, contact_note)
  on public.franchise_leads to authenticated;
grant update (stage, lost_reason, owner_note, reply) on public.franchise_leads to authenticated;
grant select on public.franchise_lead_events, public.my_franchise_inquiries to authenticated;

-- The franchisor's pipeline, with the private note. security_invoker plus the owner filter keeps buyers out.
create view public.franchise_pipeline
with (security_invoker = true)
as
select f.id, f.listing_id, l.title, f.kind, f.message, f.budget_max_centavos, f.area_name, f.timeline, f.preferred_tier,
       f.contact_note, f.stage, f.lost_reason, f.reply, f.replied_at, f.stage_changed_at, f.created_at, f.updated_at,
       nd_private.lead_owner_note(f.id) as owner_note
from public.franchise_leads f
join public.listings l on l.id = f.listing_id
where nd_private.is_lead_owner(f.id);

revoke all on public.franchise_pipeline from anon, authenticated;
grant select on public.franchise_pipeline to authenticated;

revoke all on all functions in schema nd_private from public;
grant execute on all functions in schema nd_private to anon, authenticated, service_role;
