begin;
do $$ declare t text;begin
 foreach t in array array['fulfillment_reviewer_scopes','application_review_dimensions','fulfillment_reconciliation_cases','high_impact_change_requests','high_impact_change_approvals','fulfillment_export_audit'] loop
  if not(select relrowsecurity from pg_class where oid=('public.'||t)::regclass) then raise exception 'RLS disabled on %',t;end if;
  if exists(select 1 from information_schema.role_table_grants where table_schema='public' and table_name=t and grantee in('anon','authenticated') and privilege_type<>'SELECT') then raise exception 'browser mutation grant on %',t;end if;
 end loop;
 if exists(select 1 from public.high_impact_change_requests where required_approvals<2) then raise exception 'two-person floor violated';end if;
end$$;
rollback;
