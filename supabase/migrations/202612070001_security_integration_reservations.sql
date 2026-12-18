-- Staging security gate: shared request throttling and authoritative MarketplacePH
-- reservation decisions. Additive and reversible; no production seed data.

create table public.security_rate_limits (
  key_hash text not null,
  action_scope text not null,
  window_started_at timestamptz not null,
  request_count integer not null default 0 check (request_count >= 0),
  updated_at timestamptz not null default now(),
  primary key (key_hash, action_scope, window_started_at)
);

alter table public.security_rate_limits enable row level security;
revoke all on public.security_rate_limits from public, anon, authenticated;

create or replace function public.consume_security_rate_limit(
  target_key_hash text,
  target_scope text,
  maximum_requests integer,
  window_seconds integer
) returns table(allowed boolean, request_count integer, retry_after_seconds integer)
language plpgsql security definer set search_path = public as $$
declare
  window_start timestamptz;
  current_count integer;
begin
  if target_key_hash !~ '^[0-9a-f]{64}$' or char_length(target_scope) not between 1 and 80
     or maximum_requests < 1 or maximum_requests > 10000
     or window_seconds < 1 or window_seconds > 86400 then
    raise exception 'invalid_rate_limit_parameters';
  end if;
  window_start := to_timestamp(floor(extract(epoch from now()) / window_seconds) * window_seconds);
  perform pg_advisory_xact_lock(hashtextextended(target_key_hash || ':' || target_scope || ':' || window_start::text, 0));
  insert into public.security_rate_limits(key_hash, action_scope, window_started_at, request_count)
  values(target_key_hash, target_scope, window_start, 1)
  on conflict (key_hash, action_scope, window_started_at) do update
    set request_count = public.security_rate_limits.request_count + 1, updated_at = now()
  returning security_rate_limits.request_count into current_count;
  return query select current_count <= maximum_requests, current_count,
    greatest(1, ceil(extract(epoch from window_start + make_interval(secs => window_seconds) - now()))::integer);
end;
$$;

create or replace function public.apply_marketplace_reservation_decision(
  target_reservation uuid,
  source_event_id text,
  decision text,
  source_inventory_version bigint,
  response_code text default null
) returns table(reservation_id uuid, reservation_status public.reservation_status, duplicate boolean)
language plpgsql security definer set search_path = public as $$
declare
  current_reservation public.inventory_reservations%rowtype;
  target_status public.reservation_status;
begin
  if char_length(source_event_id) not between 8 and 200 or decision not in ('accepted', 'rejected')
     or source_inventory_version < 1 then raise exception 'invalid_reservation_decision'; end if;
  select * into current_reservation from public.inventory_reservations where id = target_reservation for update;
  if not found then raise exception 'reservation_not_found'; end if;
  if exists(select 1 from public.inventory_reservation_status_history where event_id = source_event_id) then
    return query select current_reservation.id, current_reservation.status, true; return;
  end if;
  if current_reservation.status <> 'pending_source_acceptance' then raise exception 'reservation_state_conflict'; end if;
  if source_inventory_version < current_reservation.expected_inventory_version then raise exception 'source_inventory_version_conflict'; end if;
  target_status := decision::public.reservation_status;
  update public.inventory_reservations set
    status = target_status,
    accepted_inventory_version = case when decision = 'accepted' then source_inventory_version else null end,
    source_response_code = left(coalesce(response_code, decision), 80),
    updated_at = now()
  where id = target_reservation;
  insert into public.inventory_reservation_status_history(
    reservation_id, from_status, to_status, source_inventory_version, reason_code, event_id
  ) values (
    target_reservation, 'pending_source_acceptance', target_status, source_inventory_version,
    'marketplace_source_' || decision, source_event_id
  );
  return query select target_reservation, target_status, false;
end;
$$;

revoke all on function public.consume_security_rate_limit(text,text,integer,integer) from public, anon, authenticated;
revoke all on function public.apply_marketplace_reservation_decision(uuid,text,text,bigint,text) from public, anon, authenticated;

create index security_rate_limits_cleanup_idx on public.security_rate_limits(updated_at);
comment on function public.apply_marketplace_reservation_decision is
  'Server-only atomic transition from a signed MarketplacePH accept/reject event; serializes concurrent decisions and records replay IDs.';
