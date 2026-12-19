-- What is inside an approved deal room (adds to 20261220000001_business_sale.sql; changes nothing that exists):
--
--   deal_documents        private files in the `deal-documents` bucket, opened through 10-minute signed links.
--                         Either side can share a file. Files are never deleted; the side that shared one can
--                         withdraw it, which hides it from both.
--   deal_checklist_items  a shared checklist (records, visit, terms, agreement, handover). Each side ticks its own
--                         box; an item is done when both have ticked it. A standard list is added on approval.
--   deal_messages         questions and answers between the two sides.
--   deal_offers           offers with an amount and terms. The other side accepts or declines; a new offer replaces
--                         the open one. An accepted offer is a record of agreement in principle, not a contract, and
--                         no money moves through NegosyoDepot.
-- Every change is added to deal_room_events (the timeline). Nothing here is ever deleted.
-- Only the seller and an approved buyer are inside a room. Once the room is closed or withdrawn, it is read-only for
-- the seller and closed to the buyer.
--
-- Rollback: supabase/rollbacks/20261220000002_deal_room.rollback.sql (only while no deal room has content).

-- The signed-in member's side in a room that is open for changes (approved), or null.
create or replace function nd_private.deal_active_side(p_room uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when r.status = 'approved' then nd_private.deal_side(r.id) end from public.deal_rooms r where r.id = p_room;
$$;

create or replace function nd_private.deal_require_side(p_room uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  side text := nd_private.deal_active_side(p_room);
begin
  if side is null then
    raise exception 'Only the seller and an approved buyer can change this deal room while it is open' using errcode = 'insufficient_privilege';
  end if;
  return side;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Documents
-- ---------------------------------------------------------------------------------------------------------------

create table public.deal_documents (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.deal_rooms(id) on delete restrict,
  -- <room id>/<document id>.<ext>; set by the database.
  object_path text not null unique,
  title text not null check (char_length(btrim(title)) between 3 and 120),
  category text not null default 'other' check (category in (
    'permits', 'sales_records', 'expenses', 'tax', 'lease', 'equipment', 'staff', 'contracts', 'debts', 'photos', 'other')),
  mime_type text not null check (mime_type in (
    'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'text/csv',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document')),
  size_bytes integer not null check (size_bytes between 1 and 4194304),
  shared_by text not null check (shared_by in ('seller', 'buyer')),
  withdrawn_at timestamptz,
  created_at timestamptz not null default now()
);
create index deal_documents_room on public.deal_documents (room_id, created_at desc);

create or replace function nd_private.deal_document_ext(p_mime text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_mime
    when 'application/pdf' then 'pdf' when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp'
    when 'text/csv' then 'csv'
    when 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' then 'xlsx'
    when 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' then 'docx'
  end;
$$;

create or replace function nd_private.deal_documents_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.shared_by := nd_private.deal_require_side(new.room_id);
    new.id := coalesce(new.id, gen_random_uuid());
    new.object_path := new.room_id::text || '/' || new.id::text || '.' || nd_private.deal_document_ext(new.mime_type);
    new.withdrawn_at := null;
    new.created_at := now();
    perform nd_private.log_deal_event(new.room_id, 'document_added', new.shared_by, btrim(new.title));
    return new;
  end if;
  -- Only withdraw_deal_document() changes a row, and only its withdrawn time.
  if tg_op = 'UPDATE' and current_user not in ('anon', 'authenticated') and old.withdrawn_at is null
     and (new.id, new.room_id, new.object_path, new.title, new.category, new.mime_type, new.size_bytes, new.shared_by, new.created_at)
         is not distinct from
         (old.id, old.room_id, old.object_path, old.title, old.category, old.mime_type, old.size_bytes, old.shared_by, old.created_at) then
    return new;
  end if;
  raise exception 'Documents are kept; withdraw one instead' using errcode = 'insufficient_privilege';
end;
$$;

create trigger deal_documents_guard before insert or update or delete on public.deal_documents
for each row execute function nd_private.deal_documents_guard();

-- Withdraw a file: only the side that shared it, only while the room is open. The file stays in storage.
create or replace function public.withdraw_deal_document(p_document uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.deal_documents%rowtype;
begin
  select * into d from public.deal_documents where id = p_document;
  if not found or nd_private.deal_active_side(d.room_id) is distinct from d.shared_by then
    raise exception 'Only the side that shared this document can withdraw it' using errcode = 'insufficient_privilege';
  end if;
  if d.withdrawn_at is null then
    update public.deal_documents set withdrawn_at = now() where id = d.id;
    perform nd_private.log_deal_event(d.room_id, 'document_withdrawn', d.shared_by, d.title);
  end if;
end;
$$;

-- Called by the site when it makes a signed link, so the other side sees "opened" on the timeline.
create or replace function public.note_deal_document_opened(p_document uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.deal_documents%rowtype;
  side text;
begin
  select * into d from public.deal_documents where id = p_document and withdrawn_at is null;
  side := case when found then nd_private.deal_side(d.room_id) end;
  if side is null then
    raise exception 'This document could not be found' using errcode = 'insufficient_privilege';
  end if;
  if side <> d.shared_by and not exists (
    select 1 from public.deal_room_events e
    where e.room_id = d.room_id and e.kind = 'document_opened' and e.detail = d.title and e.by_side = side and e.at > now() - interval '1 hour'
  ) then
    perform nd_private.log_deal_event(d.room_id, 'document_opened', side, d.title);
  end if;
end;
$$;

-- Storage: one private bucket. A file is readable only through its document row, by the two sides, while the
-- document is not withdrawn. Upload only to the path the database gave the row, by the side that made it.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('deal-documents', 'deal-documents', false, 4194304, array[
  'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'text/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function nd_private.can_read_deal_object(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.deal_documents d
    where d.object_path = p_name and d.withdrawn_at is null and nd_private.deal_side(d.room_id) is not null
  );
$$;

create or replace function nd_private.can_upload_deal_object(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.deal_documents d
    where d.object_path = p_name and d.withdrawn_at is null and nd_private.deal_active_side(d.room_id) = d.shared_by
  );
$$;

create policy "deal documents: read inside the room"
on storage.objects for select to authenticated
using (bucket_id = 'deal-documents' and nd_private.can_read_deal_object(name));

create policy "deal documents: upload to the given path"
on storage.objects for insert to authenticated
with check (bucket_id = 'deal-documents' and nd_private.can_upload_deal_object(name));

-- No update or delete policy for deal documents: a shared file cannot be swapped or removed.

-- ---------------------------------------------------------------------------------------------------------------
-- Shared checklist
-- ---------------------------------------------------------------------------------------------------------------

create table public.deal_checklist_items (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.deal_rooms(id) on delete restrict,
  stage text not null check (stage in ('records', 'visit', 'terms', 'agreement', 'handover')),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  sort_order integer not null default 100 check (sort_order between 0 and 1000),
  added_by text check (added_by in ('seller', 'buyer')),  -- null for the standard list
  seller_done_at timestamptz,
  buyer_done_at timestamptz,
  created_at timestamptz not null default now()
);
create index deal_checklist_items_room on public.deal_checklist_items (room_id, sort_order, created_at);

create or replace function nd_private.deal_standard_checklist(p_room uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.deal_checklist_items (room_id, stage, title, sort_order)
  select p_room, s.stage, s.title, s.n from (values
    ('records', 'Business registration (DTI or SEC) and mayor''s permit', 10),
    ('records', 'BIR registration and last year''s tax filings', 20),
    ('records', '12 months of sales and expense records', 30),
    ('records', 'List of debts, loans and unpaid bills', 40),
    ('visit', 'Site visit and equipment check', 50),
    ('visit', 'Talk about the staff who will stay', 60),
    ('terms', 'Lease transfer confirmed with the landlord', 70),
    ('terms', 'Price and payment terms agreed in writing', 80),
    ('agreement', 'Sale agreement reviewed by each side''s own lawyer', 90),
    ('handover', 'Handover and training plan agreed', 100)
  ) as s(stage, title, n)
  where not exists (select 1 from public.deal_checklist_items i where i.room_id = p_room);
$$;

create or replace function nd_private.deal_room_approved()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    perform nd_private.deal_standard_checklist(new.id);
  end if;
  return new;
end;
$$;

create trigger deal_rooms_standard_checklist after update on public.deal_rooms
for each row execute function nd_private.deal_room_approved();

create or replace function public.add_deal_item(p_room uuid, p_stage text, p_title text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  side text := nd_private.deal_require_side(p_room);
  item uuid;
begin
  if (select count(*) from public.deal_checklist_items where room_id = p_room) >= 60 then
    raise exception 'This checklist is full' using errcode = 'check_violation';
  end if;
  insert into public.deal_checklist_items (room_id, stage, title, sort_order, added_by)
  values (p_room, p_stage, btrim(p_title), 500, side) returning id into item;
  perform nd_private.log_deal_event(p_room, 'item_added', side, btrim(p_title));
  return item;
end;
$$;

-- Tick or untick your own side's box.
create or replace function public.tick_deal_item(p_item uuid, p_done boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.deal_checklist_items%rowtype;
  side text;
begin
  select * into i from public.deal_checklist_items where id = p_item for update;
  if not found then
    raise exception 'This checklist item could not be found' using errcode = 'insufficient_privilege';
  end if;
  side := nd_private.deal_require_side(i.room_id);
  if side = 'seller' and (i.seller_done_at is not null) is distinct from p_done then
    update public.deal_checklist_items set seller_done_at = case when p_done then now() end where id = i.id;
  elsif side = 'buyer' and (i.buyer_done_at is not null) is distinct from p_done then
    update public.deal_checklist_items set buyer_done_at = case when p_done then now() end where id = i.id;
  else
    return;
  end if;
  perform nd_private.log_deal_event(i.room_id, case when p_done then 'item_ticked' else 'item_unticked' end, side, i.title);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Questions and answers
-- ---------------------------------------------------------------------------------------------------------------

create table public.deal_messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.deal_rooms(id) on delete restrict,
  side text not null check (side in ('seller', 'buyer')),
  kind text not null check (kind in ('question', 'answer')),
  reply_to uuid references public.deal_messages(id) on delete restrict,
  body text not null check (char_length(btrim(body)) between 2 and 2000),
  created_at timestamptz not null default now(),
  check ((kind = 'answer') = (reply_to is not null))
);
create index deal_messages_room on public.deal_messages (room_id, created_at);

create or replace function public.post_deal_message(p_room uuid, p_body text, p_reply_to uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  side text := nd_private.deal_require_side(p_room);
  q public.deal_messages%rowtype;
  msg uuid;
begin
  if p_reply_to is not null then
    select * into q from public.deal_messages where id = p_reply_to;
    if not found or q.room_id <> p_room or q.kind <> 'question' or q.side = side then
      raise exception 'You can only answer the other side''s question in this room' using errcode = 'check_violation';
    end if;
  end if;
  insert into public.deal_messages (room_id, side, kind, reply_to, body)
  values (p_room, side, case when p_reply_to is null then 'question' else 'answer' end, p_reply_to, btrim(p_body))
  returning id into msg;
  perform nd_private.log_deal_event(p_room, case when p_reply_to is null then 'question' else 'answer' end, side, left(btrim(p_body), 120));
  return msg;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Offers
-- ---------------------------------------------------------------------------------------------------------------

create table public.deal_offers (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.deal_rooms(id) on delete restrict,
  side text not null check (side in ('seller', 'buyer')),
  amount_centavos bigint not null check (amount_centavos > 0 and amount_centavos <= 100000000000),
  terms text not null check (char_length(btrim(terms)) between 10 and 2000),
  valid_until date,
  status text not null default 'open' check (status in ('open', 'accepted', 'declined', 'withdrawn', 'replaced')),
  response_note text check (char_length(response_note) <= 500),
  responded_at timestamptz,
  created_at timestamptz not null default now()
);
create index deal_offers_room on public.deal_offers (room_id, created_at desc);
create unique index deal_offers_one_open on public.deal_offers (room_id) where status = 'open';

create or replace function public.make_deal_offer(p_room uuid, p_amount_centavos bigint, p_terms text, p_valid_until date default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  side text := nd_private.deal_require_side(p_room);
  offer uuid;
begin
  if exists (select 1 from public.deal_offers where room_id = p_room and status = 'accepted') then
    raise exception 'An offer was already accepted in this room' using errcode = 'check_violation';
  end if;
  if p_valid_until is not null and p_valid_until < current_date then
    raise exception 'The offer must be valid until today or later' using errcode = 'check_violation';
  end if;
  update public.deal_offers set status = 'replaced', responded_at = now() where room_id = p_room and status = 'open';
  insert into public.deal_offers (room_id, side, amount_centavos, terms, valid_until)
  values (p_room, side, p_amount_centavos, btrim(p_terms), p_valid_until) returning id into offer;
  perform nd_private.log_deal_event(p_room, 'offer_made', side,
    '₱' || to_char(p_amount_centavos / 100, 'FM999,999,999,990'));
  return offer;
end;
$$;

-- The other side accepts or declines an open offer; the side that made it withdraws it.
create or replace function public.respond_deal_offer(p_offer uuid, p_action text, p_note text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.deal_offers%rowtype;
  side text;
begin
  select * into o from public.deal_offers where id = p_offer for update;
  if not found then
    raise exception 'This offer could not be found' using errcode = 'insufficient_privilege';
  end if;
  side := nd_private.deal_require_side(o.room_id);
  if o.status <> 'open' then
    raise exception 'This offer is no longer open' using errcode = 'check_violation';
  end if;
  if o.valid_until is not null and o.valid_until < current_date and p_action = 'accepted' then
    raise exception 'This offer has expired; ask for a new one' using errcode = 'check_violation';
  end if;
  if not ((p_action in ('accepted', 'declined') and side <> o.side) or (p_action = 'withdrawn' and side = o.side)) then
    raise exception 'You cannot % this offer', p_action using errcode = 'check_violation';
  end if;
  update public.deal_offers set status = p_action, response_note = nullif(btrim(left(p_note, 500)), ''), responded_at = now()
  where id = o.id;
  perform nd_private.log_deal_event(o.room_id, 'offer_' || p_action, side,
    '₱' || to_char(o.amount_centavos / 100, 'FM999,999,999,990'));
  return p_action;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Nothing is changed directly or deleted; row level security and grants
-- ---------------------------------------------------------------------------------------------------------------

create trigger deal_checklist_items_guard before update or delete on public.deal_checklist_items
for each row execute function nd_private.deal_no_direct_change();
create trigger deal_messages_guard before update or delete on public.deal_messages
for each row execute function nd_private.deal_no_direct_change();
create trigger deal_offers_guard before update or delete on public.deal_offers
for each row execute function nd_private.deal_no_direct_change();

alter table public.deal_documents enable row level security;
alter table public.deal_checklist_items enable row level security;
alter table public.deal_messages enable row level security;
alter table public.deal_offers enable row level security;

-- The seller and an approved buyer read the room. Withdrawn documents stay listed for the record, without a file.
create policy "deal documents: inside the room" on public.deal_documents for select to authenticated
using (nd_private.deal_side(room_id) is not null);
create policy "deal documents: share while the room is open" on public.deal_documents for insert to authenticated
with check (nd_private.deal_active_side(room_id) is not null);
create policy "deal checklist: inside the room" on public.deal_checklist_items for select to authenticated
using (nd_private.deal_side(room_id) is not null);
create policy "deal messages: inside the room" on public.deal_messages for select to authenticated
using (nd_private.deal_side(room_id) is not null);
create policy "deal offers: inside the room" on public.deal_offers for select to authenticated
using (nd_private.deal_side(room_id) is not null);

revoke all on public.deal_documents, public.deal_checklist_items, public.deal_messages, public.deal_offers from anon, authenticated;
grant select on public.deal_documents, public.deal_checklist_items, public.deal_messages, public.deal_offers to authenticated;
grant insert (room_id, title, category, mime_type, size_bytes) on public.deal_documents to authenticated;

revoke all on all functions in schema nd_private from public;
grant execute on all functions in schema nd_private to anon, authenticated, service_role;
revoke execute on function nd_private.log_deal_event(uuid, text, text, text) from anon, authenticated;
revoke execute on function nd_private.deal_standard_checklist(uuid) from anon, authenticated;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.withdraw_deal_document(uuid)', 'public.note_deal_document_opened(uuid)',
    'public.add_deal_item(uuid, text, text)', 'public.tick_deal_item(uuid, boolean)',
    'public.post_deal_message(uuid, text, uuid)', 'public.make_deal_offer(uuid, bigint, text, date)',
    'public.respond_deal_offer(uuid, text, text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
