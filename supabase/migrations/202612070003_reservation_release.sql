-- NegosyoDepot requests a release only before allocation. MarketplacePH
-- restores sellable stock and confirms the final state by signed event.
create table public.reservation_release_requests (
  reservation_id uuid primary key references public.inventory_reservations(id) on delete restrict,
  reason text not null check (reason in ('released', 'expired')),
  requested_by uuid references auth.users(id) on delete restrict,
  source_event_id text not null unique,
  requested_at timestamptz not null default now(),
  completed_at timestamptz
);
alter table public.reservation_release_requests enable row level security;
revoke all on public.reservation_release_requests from public, anon, authenticated;
grant select, insert, update on public.reservation_release_requests to service_role;
create index inventory_reservations_release_due_idx
  on public.inventory_reservations(expires_at, id) where status = 'accepted';

create function public.prevent_allocation_after_release_request() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Serialize allocation with the release request on the same reservation.
  perform 1 from public.inventory_reservations where id = new.reservation_id for update;
  if new.status not in ('cancelled', 'released') and exists (
    select 1 from public.reservation_release_requests
    where reservation_id = new.reservation_id
  ) then raise exception 'reservation_release_pending'; end if;
  return new;
end;
$$;
create trigger fulfillment_allocation_release_guard
before insert or update of status, reservation_id on public.fulfillment_allocations
for each row execute function public.prevent_allocation_after_release_request();

create function public.queue_marketplace_reservation_release(
  target_reservation uuid, release_reason text, actor_user uuid default null
) returns boolean language plpgsql security definer set search_path = public as $$
declare reservation public.inventory_reservations%rowtype;
        event_key text;
begin
  if release_reason not in ('released', 'expired') then raise exception 'invalid_release_reason'; end if;
  select * into reservation from public.inventory_reservations
    where id = target_reservation for update;
  if not found then raise exception 'reservation_not_found'; end if;
  if reservation.status <> 'accepted' or reservation.accepted_inventory_version is null then
    raise exception 'reservation_state_conflict';
  end if;
  if release_reason = 'expired' and reservation.expires_at > now() then
    raise exception 'reservation_not_expired';
  end if;
  if exists (select 1 from public.fulfillment_allocations
    where reservation_id = target_reservation and status not in ('cancelled', 'released')) then
    raise exception 'reservation_already_allocated';
  end if;
  if exists (select 1 from public.reservation_release_requests
    where reservation_id = target_reservation) then return false; end if;
  event_key := 'reservation-release:' || target_reservation::text;
  insert into public.reservation_release_requests(reservation_id,reason,requested_by,source_event_id)
    values(target_reservation,release_reason,actor_user,event_key);
  insert into public.integration_outbox(
    destination_system,event_type,aggregate_type,aggregate_id,aggregate_version,
    idempotency_key,payload,status
  ) values (
    'marketplaceph','fulfillment.reservation.release_requested',
    'inventory_reservation',target_reservation::text,reservation.accepted_inventory_version,
    event_key,jsonb_build_object('reservationId',target_reservation,'reason',release_reason),
    'pending'
  );
  return true;
end;
$$;

create function public.queue_due_marketplace_reservation_releases(maximum_rows integer default 50)
returns integer language plpgsql security definer set search_path = public as $$
declare target uuid; queued integer := 0;
begin
  if maximum_rows < 1 or maximum_rows > 100 then raise exception 'invalid_batch_limit'; end if;
  for target in select r.id from public.inventory_reservations r
    where r.status = 'accepted' and r.expires_at <= now()
      and not exists (select 1 from public.reservation_release_requests q where q.reservation_id = r.id)
      and not exists (select 1 from public.fulfillment_allocations a
        where a.reservation_id = r.id and a.status not in ('cancelled', 'released'))
    order by r.expires_at, r.id limit maximum_rows for update of r skip locked
  loop
    if public.queue_marketplace_reservation_release(target,'expired',null) then
      queued := queued + 1;
    end if;
  end loop;
  return queued;
end;
$$;

create function public.apply_marketplace_reservation_release(
  target_reservation uuid, source_event_id text, release_reason text,
  source_inventory_version bigint
) returns table(reservation_id uuid, reservation_status public.reservation_status, duplicate boolean)
language plpgsql security definer set search_path = public as $$
declare reservation public.inventory_reservations%rowtype;
        request public.reservation_release_requests%rowtype;
begin
  if char_length(source_event_id) not between 8 and 200
    or release_reason not in ('released', 'expired') or source_inventory_version < 1 then
    raise exception 'invalid_release_decision';
  end if;
  select * into reservation from public.inventory_reservations
    where id = target_reservation for update;
  if not found then raise exception 'reservation_not_found'; end if;
  if exists (select 1 from public.inventory_reservation_status_history
    where event_id = source_event_id) then
    return query select reservation.id, reservation.status, true;
    return;
  end if;
  select * into request from public.reservation_release_requests q
    where q.reservation_id = target_reservation;
  if not found or request.reason <> release_reason
    or reservation.status <> 'accepted'
    or source_inventory_version <= reservation.accepted_inventory_version then
    raise exception 'reservation_release_conflict';
  end if;
  update public.inventory_reservations set status = release_reason::public.reservation_status,
    source_response_code = 'marketplace_source_' || release_reason, updated_at = now()
    where id = target_reservation;
  update public.reservation_release_requests q set completed_at = now()
    where q.reservation_id = target_reservation;
  insert into public.inventory_reservation_status_history(
    reservation_id,from_status,to_status,source_inventory_version,reason_code,event_id
  ) values (target_reservation,'accepted',release_reason::public.reservation_status,
    source_inventory_version,'marketplace_source_' || release_reason,source_event_id);
  return query select target_reservation, release_reason::public.reservation_status, false;
end;
$$;

revoke all on function public.prevent_allocation_after_release_request() from public, anon, authenticated;
revoke all on function public.queue_marketplace_reservation_release(uuid,text,uuid) from public, anon, authenticated;
revoke all on function public.queue_due_marketplace_reservation_releases(integer) from public, anon, authenticated;
revoke all on function public.apply_marketplace_reservation_release(uuid,text,text,bigint) from public, anon, authenticated;
grant execute on function public.queue_marketplace_reservation_release(uuid,text,uuid) to service_role;
grant execute on function public.queue_due_marketplace_reservation_releases(integer) to service_role;
grant execute on function public.apply_marketplace_reservation_release(uuid,text,text,bigint) to service_role;
