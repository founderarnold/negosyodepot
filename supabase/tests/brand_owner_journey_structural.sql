begin;

do $$
begin
  if not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'brand_owner_application_drafts'
      and c.relkind = 'r' and c.relrowsecurity
  ) then raise exception 'brand-owner draft table is missing or RLS is disabled'; end if;

  if has_table_privilege('anon', 'public.brand_owner_application_drafts', 'SELECT')
     or has_table_privilege('authenticated', 'public.brand_owner_application_drafts', 'INSERT')
     or has_table_privilege('authenticated', 'public.brand_owner_application_drafts', 'UPDATE')
     or has_table_privilege('authenticated', 'public.hub_display_requests', 'INSERT')
     or has_table_privilege('authenticated', 'public.hub_display_requests', 'UPDATE') then
    raise exception 'browser role can read or mutate a server-owned brand journey record';
  end if;

  if not has_table_privilege('authenticated', 'public.brand_owner_application_drafts', 'SELECT') then
    raise exception 'authenticated owner cannot read the protected draft pointer';
  end if;

  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='brand_capabilities' and column_name='target_order_volume_band')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='brand_capabilities' and column_name='shelf_life_considerations')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='hub_display_requests' and column_name='source_inventory_version')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='hub_display_requests' and column_name='price_snapshot_minor') then
    raise exception 'required brand workflow fields are missing';
  end if;
end;
$$;

rollback;
