begin;
do $$ declare n text; begin
 foreach n in array array['business_acquisition_listings','business_acquisition_public_profiles','business_acquisition_review_assignments','business_acquisition_moderation_actions','business_acquisition_status_history','business_acquisition_inquiries','business_acquisition_reports','business_acquisition_private_documents'] loop
  if not exists(select 1 from pg_class c join pg_namespace s on s.oid=c.relnamespace where s.nspname='public' and c.relname=n and c.relrowsecurity) then raise exception 'missing acquisition RLS table: %',n;end if;
 end loop;
 if has_table_privilege('anon','public.business_acquisition_listings','SELECT') or has_table_privilege('authenticated','public.business_acquisition_listings','INSERT') or has_table_privilege('authenticated','public.business_acquisition_inquiries','UPDATE') or has_table_privilege('authenticated','public.business_acquisition_private_documents','SELECT') then raise exception 'unsafe acquisition grant';end if;
 if not has_table_privilege('anon','public.business_acquisition_public_profiles','SELECT') then raise exception 'public acquisition projection unavailable';end if;
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name='business_acquisition_public_profiles' and column_name in('owner_user_id','organization_id','object_path','original_filename','private_note','reporter_user_id','buyer_user_id','contact_details','financial_statements','employee_data','government_id')) then raise exception 'private field in acquisition public projection';end if;
 if not exists(select 1 from information_schema.check_constraints where constraint_schema='public' and check_clause like '%disabled_pending_legal_privacy_review%') then raise exception 'private document sharing gate missing';end if;
end $$;
rollback;
