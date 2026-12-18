begin;
do $$ declare n text; begin
 foreach n in array array['logistics_application_drafts','logistics_coverage_status','logistics_application_reviews','logistics_public_profiles','shipment_leg_assignments','shipment_proof_events'] loop
  if not exists(select 1 from pg_class c join pg_namespace s on s.oid=c.relnamespace where s.nspname='public' and c.relname=n and c.relrowsecurity) then raise exception 'missing logistics RLS table: %',n; end if;
 end loop;
 if has_table_privilege('anon','public.shipment_leg_assignments','SELECT') or has_table_privilege('authenticated','public.shipment_proof_events','INSERT') or has_table_privilege('authenticated','public.logistics_application_reviews','INSERT') then raise exception 'unsafe logistics browser grant'; end if;
 if not has_table_privilege('anon','public.logistics_public_profiles','SELECT') then raise exception 'public logistics profile unavailable'; end if;
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name='logistics_public_profiles' and column_name in('insurance_permits','integration_capability','incident_contact','escalation_contact','brand_delivery_requirements','hub_transfer_requirements')) then raise exception 'private field in public logistics profile'; end if;
end $$;
rollback;
