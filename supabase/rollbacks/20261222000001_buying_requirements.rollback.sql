-- Rolls back 20261222000001_buying_requirements.sql. Only while no real requirements exist: it removes the tables.
-- With real data, do not roll back: hide the pages instead (remove requirements.js from the bundle).

begin;

do $$
begin
  if exists (select 1 from public.buying_requirements) then
    raise exception 'public.buying_requirements has rows. Do not roll back; turn the pages off instead.';
  end if;
end;
$$;

drop view if exists public.requirement_quote_board;
drop view if exists public.requirements_for_me;
drop view if exists public.my_buying_requirements;
drop function if exists public.accept_requirement_quote(uuid);
drop function if exists public.close_buying_requirement(uuid);
drop table if exists public.requirement_messages cascade;
alter table if exists public.buying_requirements drop constraint if exists buying_requirements_accepted_quote;
drop table if exists public.requirement_quotes cascade;
drop table if exists public.buying_requirements cascade;
drop function if exists nd_private.quote_side(uuid);
drop function if exists nd_private.requirement_messages_guard();
drop function if exists nd_private.requirement_side(uuid);
drop function if exists nd_private.requirement_quotes_guard();
drop function if exists nd_private.requirement_match_listing(uuid);
drop function if exists nd_private.requirement_listing_match(uuid, uuid);
drop function if exists nd_private.supplier_covers(uuid, text);
drop function if exists nd_private.buying_requirements_guard();

commit;
