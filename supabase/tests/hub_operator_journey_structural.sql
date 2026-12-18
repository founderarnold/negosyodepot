begin;

do $$
declare t_name text;
begin
  foreach t_name in array array['hub_operator_application_drafts','hub_coverage_status','hub_application_reviews','hub_public_capability_profiles'] loop
    if not exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname=t_name and c.relrowsecurity)
      then raise exception 'missing table or RLS disabled: %', t_name; end if;
  end loop;
  if has_table_privilege('anon','public.hub_operator_application_drafts','SELECT')
     or has_table_privilege('anon','public.hub_application_reviews','SELECT')
     or has_table_privilege('authenticated','public.hub_operator_application_drafts','INSERT')
     or has_table_privilege('authenticated','public.hub_application_reviews','INSERT')
     or has_table_privilege('authenticated','public.hub_display_requests','INSERT') then
    raise exception 'private or server-owned hub records expose unsafe browser grants';
  end if;
  if not has_table_privilege('anon','public.hub_public_capability_profiles','SELECT') then
    raise exception 'reviewed public hub profile is unavailable';
  end if;
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='hub_public_capability_profiles' and column_name in ('private_location','capacity_bands','staffing_summary','escalation_contact','object_path')) then
    raise exception 'public hub profile contains a private field';
  end if;
end;
$$;

rollback;
