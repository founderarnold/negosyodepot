-- Supplier capability profiles (journey 5: supplier, manufacturer, toll or OEM maker).
--
-- 1. listing_supplier_capability (already in 20261218000001_listings.sql) gets the rest of a capability profile:
--    capacity band, delivery areas by PSGC code, certifications (always "submitted" here: NegosyoDepot never marks a
--    document as reviewed in this step), sample policy and a link to the supplier's MarketplacePH store. Price tiers
--    by quantity get a fixed shape. A supplier profile goes to review only when the basics are filled in.
-- 2. supplier_requests: "Request a quote" and "Request a sample" from buyers, and the supplier's answers.
--    Only the buyer and the supplier can see a request. No payments: the deal happens between the two members.
--
-- Additive only. Money is in centavos. Rollback: supabase/rollbacks/20261221000001_supplier_profile.rollback.sql

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Capability profile fields
-- ---------------------------------------------------------------------------------------------------------------

-- Price tiers by quantity: [{ "min_qty": 100, "unit": "pcs", "unit_price_centavos": 4500 }, ...], lowest quantity
-- first, each quantity higher than the one before.
create or replace function nd_private.valid_supplier_tiers(tiers jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(tiers) = 'array' and jsonb_array_length(tiers) <= 10 and not exists (
    select 1 from jsonb_array_elements(tiers) with ordinality t(v, n)
    where not (
      jsonb_typeof(t.v) = 'object'
      and jsonb_typeof(t.v -> 'min_qty') = 'number'
      and (t.v ->> 'min_qty')::numeric >= 1 and (t.v ->> 'min_qty')::numeric <= 100000000
      and (t.v ->> 'min_qty')::numeric = trunc((t.v ->> 'min_qty')::numeric)
      and jsonb_typeof(t.v -> 'unit_price_centavos') = 'number'
      and (t.v ->> 'unit_price_centavos')::numeric >= 0
      and (t.v ->> 'unit_price_centavos')::numeric = trunc((t.v ->> 'unit_price_centavos')::numeric)
      and char_length(coalesce(t.v ->> 'unit', '')) <= 30
      and (t.n = 1 or (t.v ->> 'min_qty')::numeric > (tiers -> (t.n::int - 2) ->> 'min_qty')::numeric)
    )
  );
$$;

-- Certifications: [{ "kind": "fda_lto", "ref": "LTO-3000000123456", "label": null }, ...]. "other" needs a label.
-- There is no status field on purpose: everything typed here is shown as "Submitted, not yet reviewed".
create or replace function nd_private.valid_supplier_certifications(certs jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(certs) = 'array' and jsonb_array_length(certs) <= 20 and not exists (
    select 1 from jsonb_array_elements(certs) c
    where not (
      jsonb_typeof(c) = 'object'
      and (c ->> 'kind') in ('fda_lto', 'fda_cpr', 'halal', 'gmp', 'haccp', 'iso', 'bmbe', 'dti_ps', 'other')
      and char_length(coalesce(c ->> 'ref', '')) <= 80
      and char_length(coalesce(c ->> 'label', '')) <= 80
      and (c ->> 'kind' <> 'other' or char_length(btrim(coalesce(c ->> 'label', ''))) >= 2)
      and not (c ? 'status')
    )
  );
$$;

create or replace function nd_private.valid_psgc_list(codes text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select cardinality(codes) <= 100 and not exists (select 1 from unnest(codes) c where c is null or c !~ '^[0-9]{10}$');
$$;

alter table public.listing_supplier_capability
  -- Monthly output, in plain bands so buyers can compare: under 1,000; 1,000 to 10,000; 10,000 to 100,000; more.
  add column capacity_band text check (capacity_band in ('under_1k', '1k_10k', '10k_100k', 'over_100k')),
  add column capacity_unit text check (char_length(capacity_unit) <= 30),
  -- Where the supplier delivers: PSGC region or province codes, or the whole country.
  add column delivery_psgc text[] not null default '{}' check (nd_private.valid_psgc_list(delivery_psgc)),
  add column delivery_nationwide boolean not null default false,
  add column certifications jsonb not null default '[]'::jsonb check (nd_private.valid_supplier_certifications(certifications)),
  add column sample_policy text check (sample_policy in ('free', 'paid', 'paid_credited', 'none')),
  add column sample_note text check (char_length(sample_note) <= 300),
  -- Retail SKUs stay on MarketplacePH; NegosyoDepot only links to the store.
  add column marketplaceph_url text check (marketplaceph_url ~ '^https://(www\.)?marketplaceph\.com/[^[:space:]<>"'']{0,200}$'),
  add constraint listing_supplier_capability_tiers_shape check (nd_private.valid_supplier_tiers(moq_price_tiers));

-- samples_available (from the first migration) follows the sample policy, so older readers stay right.
create or replace function nd_private.supplier_samples_sync()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.samples_available := coalesce(new.sample_policy in ('free', 'paid', 'paid_credited'), false);
  return new;
end;
$$;

create trigger listing_supplier_capability_samples before insert or update on public.listing_supplier_capability
for each row execute function nd_private.supplier_samples_sync();

-- What is still missing from a supplier profile (empty when it can go to review).
create or replace function nd_private.supplier_profile_missing(p_listing uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select case when s.listing_id is null then array['capability profile'] else array_remove(array[
    case when cardinality(s.product_lines) = 0 then 'products or capabilities' end,
    case when s.min_order_qty is null then 'minimum order' end,
    case when jsonb_array_length(s.moq_price_tiers) = 0 then 'price tiers' end,
    case when s.capacity_band is null then 'monthly capacity' end,
    case when s.lead_time_days is null then 'lead time' end,
    case when not s.delivery_nationwide and cardinality(s.delivery_psgc) = 0 then 'delivery areas' end,
    case when s.sample_policy is null then 'sample policy' end
  ], null) end
  from (select p_listing as id) x
  left join public.listing_supplier_capability s on s.listing_id = x.id;
$$;

create or replace function nd_private.supplier_review_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  missing text[];
begin
  if (select listing_type from public.listings where id = new.listing_id) = 'supplier_capability' then
    missing := nd_private.supplier_profile_missing(new.listing_id);
    if cardinality(missing) > 0 then
      raise exception 'Finish your supplier profile first: %', array_to_string(missing, ', ') using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

create trigger listing_reviews_supplier_profile before insert on public.listing_reviews
for each row execute function nd_private.supplier_review_guard();

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Quote and sample requests
-- ---------------------------------------------------------------------------------------------------------------

create table public.supplier_requests (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete restrict,
  -- Set by the database: the buyer from the token, the supplier and the title from the listing.
  buyer_subject text not null default nd_private.subject() check (char_length(buyer_subject) between 1 and 200),
  owner_subject text not null default '' check (char_length(owner_subject) <= 200),
  listing_title text not null default '' check (char_length(listing_title) <= 120),
  kind text not null check (kind in ('quote', 'sample')),
  product text not null check (char_length(btrim(product)) between 2 and 200),
  quantity numeric(14,2) check (quantity > 0),
  unit text check (char_length(unit) <= 30),
  needed_by date,
  delivery_psgc text check (delivery_psgc ~ '^[0-9]{10}$'),
  delivery_area text check (char_length(delivery_area) <= 120),
  message text check (char_length(message) <= 1000),
  contact_note text check (char_length(contact_note) <= 200),
  -- The supplier's side.
  status text not null default 'open' check (status in ('open', 'answered', 'declined', 'closed')),
  reply text check (char_length(reply) <= 2000),
  quoted_unit_price_centavos bigint check (quoted_unit_price_centavos >= 0),
  quote_valid_until date,
  replied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind = 'sample' or quantity is not null)
);

create index supplier_requests_owner on public.supplier_requests (owner_subject, status, created_at desc);
create index supplier_requests_buyer on public.supplier_requests (buyer_subject, created_at desc);
-- One open request of each kind per buyer and supplier, so a buyer can't flood a supplier.
create unique index supplier_requests_one_open on public.supplier_requests (listing_id, buyer_subject, kind)
  where status = 'open';

create or replace function nd_private.supplier_requests_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := nd_private.subject();
  l public.listings%rowtype;
  policy text;
begin
  if tg_op = 'INSERT' then
    select * into l from public.listings where id = new.listing_id;
    if not found or l.listing_type <> 'supplier_capability' or l.status <> 'published' then
      raise exception 'You can only ask a published supplier' using errcode = 'check_violation';
    end if;
    if me is not null and new.buyer_subject is distinct from me then
      raise exception 'You can only send requests as yourself' using errcode = 'insufficient_privilege';
    end if;
    if new.buyer_subject = l.owner_subject then
      raise exception 'This is your own listing' using errcode = 'check_violation';
    end if;
    if new.kind = 'sample' then
      select s.sample_policy into policy from public.listing_supplier_capability s where s.listing_id = l.id;
      if policy is null or policy = 'none' then
        raise exception 'This supplier does not send samples' using errcode = 'check_violation';
      end if;
    end if;
    new.owner_subject := l.owner_subject;
    new.listing_title := l.title;
    new.status := 'open';
    new.reply := null;
    new.quoted_unit_price_centavos := null;
    new.quote_valid_until := null;
    new.replied_at := null;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  -- UPDATE: only the supplier answers, and only its own fields change.
  if (new.id, new.listing_id, new.buyer_subject, new.owner_subject, new.listing_title, new.kind, new.product,
      new.quantity, new.unit, new.needed_by, new.delivery_psgc, new.delivery_area, new.message, new.contact_note,
      new.created_at)
     is distinct from
     (old.id, old.listing_id, old.buyer_subject, old.owner_subject, old.listing_title, old.kind, old.product,
      old.quantity, old.unit, old.needed_by, old.delivery_psgc, old.delivery_area, old.message, old.contact_note,
      old.created_at) then
    raise exception 'What the buyer sent cannot be changed' using errcode = 'check_violation';
  end if;
  if me is not null and me <> old.owner_subject then
    raise exception 'Only the supplier can answer this request' using errcode = 'insufficient_privilege';
  end if;
  if new.reply is distinct from old.reply then
    new.replied_at := case when new.reply is null then null else now() end;
    if new.reply is not null and new.status = 'open' then new.status := 'answered'; end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger supplier_requests_guard before insert or update on public.supplier_requests
for each row execute function nd_private.supplier_requests_guard();
create trigger supplier_requests_no_delete before delete on public.supplier_requests
for each row execute function nd_private.no_delete();

alter table public.supplier_requests enable row level security;

create policy "supplier requests: buyer or supplier reads" on public.supplier_requests for select to authenticated
using (nd_private.subject() is not null and (buyer_subject = nd_private.subject() or owner_subject = nd_private.subject()));

create policy "supplier requests: signed-in buyer sends" on public.supplier_requests for insert to authenticated
with check (nd_private.subject() is not null and buyer_subject = nd_private.subject());

create policy "supplier requests: supplier answers" on public.supplier_requests for update to authenticated
using (owner_subject = nd_private.subject()) with check (owner_subject = nd_private.subject());

revoke all on public.supplier_requests from anon, authenticated;
grant select (id, listing_id, listing_title, kind, product, quantity, unit, needed_by, delivery_psgc, delivery_area,
              message, contact_note, status, reply, quoted_unit_price_centavos, quote_valid_until, replied_at,
              created_at, updated_at)
  on public.supplier_requests to authenticated;
grant insert (listing_id, kind, product, quantity, unit, needed_by, delivery_psgc, delivery_area, message, contact_note)
  on public.supplier_requests to authenticated;
grant update (status, reply, quoted_unit_price_centavos, quote_valid_until) on public.supplier_requests to authenticated;

-- Which side of a request the signed-in member is on (the subject columns themselves are not readable).
create or replace function nd_private.request_side(p_request uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when r.owner_subject = nd_private.subject() then 'supplier'
              when r.buyer_subject = nd_private.subject() then 'buyer' end
  from public.supplier_requests r where r.id = p_request and nd_private.subject() is not null;
$$;

-- The buyer's sent requests, and the supplier's inbox. security_invoker keeps the table's row level security.
create view public.my_supplier_requests
with (security_invoker = true)
as
select r.id, r.listing_id, r.listing_title, r.kind, r.product, r.quantity, r.unit, r.needed_by, r.delivery_psgc,
       r.delivery_area, r.message, r.status, r.reply, r.quoted_unit_price_centavos, r.quote_valid_until,
       r.replied_at, r.created_at, r.updated_at
from public.supplier_requests r
where nd_private.request_side(r.id) = 'buyer';

create view public.supplier_request_inbox
with (security_invoker = true)
as
select r.id, r.listing_id, r.listing_title, r.kind, r.product, r.quantity, r.unit, r.needed_by, r.delivery_psgc,
       r.delivery_area, r.message, r.contact_note, r.status, r.reply, r.quoted_unit_price_centavos,
       r.quote_valid_until, r.replied_at, r.created_at, r.updated_at
from public.supplier_requests r
where nd_private.request_side(r.id) = 'supplier';

revoke all on public.my_supplier_requests, public.supplier_request_inbox from anon, authenticated;
grant select on public.my_supplier_requests, public.supplier_request_inbox to authenticated;

revoke all on all functions in schema nd_private from public;
grant execute on all functions in schema nd_private to anon, authenticated, service_role;
