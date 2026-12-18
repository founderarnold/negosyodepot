begin;
insert into auth.users(id,email) values
 ('d1111111-1111-4111-8111-111111111111','party@example.invalid'),
 ('d2222222-2222-4222-8222-222222222222','outsider@example.invalid');
insert into public.organizations(id,created_by,display_name,organization_type) values
 ('da111111-1111-4111-8111-111111111111','d1111111-1111-4111-8111-111111111111','Synthetic Brand','brand');
insert into public.organization_memberships(organization_id,user_id,role,status,granted_by) values
 ('da111111-1111-4111-8111-111111111111','d1111111-1111-4111-8111-111111111111','owner','active','d1111111-1111-4111-8111-111111111111');
insert into public.fulfillment_applications(id,created_by,organization_id,role,status,idempotency_key,submitted_at) values
 ('db111111-1111-4111-8111-111111111111','d1111111-1111-4111-8111-111111111111','da111111-1111-4111-8111-111111111111','brand_owner','approved_for_pilot','rls-app',now());
insert into public.fulfillment_transactions(id,created_by,organization_id,status,idempotency_key,requested_at) values
 ('dc111111-1111-4111-8111-111111111111','d1111111-1111-4111-8111-111111111111','da111111-1111-4111-8111-111111111111','requested','rls-tx',now());
insert into public.fulfillment_transaction_parties(transaction_id,organization_id,user_id,party_role,status) values
 ('dc111111-1111-4111-8111-111111111111','da111111-1111-4111-8111-111111111111','d1111111-1111-4111-8111-111111111111','brand_owner','active');
insert into public.fulfillment_service_requests(id,transaction_id,requester_application_id,requester_role,target_roles,service_types,coverage_level,coverage_areas,created_by) values
 ('dd111111-1111-4111-8111-111111111111','dc111111-1111-4111-8111-111111111111','db111111-1111-4111-8111-111111111111','brand_owner',array['hub_operator'],array['storage'],'city_municipality',array['Quezon City'],'d1111111-1111-4111-8111-111111111111');
insert into public.notification_preferences(user_id) values('d1111111-1111-4111-8111-111111111111');

set local role anon;
do $$ begin
  begin perform * from public.fulfillment_service_requests; raise exception 'anon read private request'; exception when insufficient_privilege then null; end;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','d1111111-1111-4111-8111-111111111111',true);
do $$ begin
  if (select count(*) from public.fulfillment_service_requests)<>1 then raise exception 'party cannot read request'; end if;
  if (select count(*) from public.notification_preferences)<>1 then raise exception 'owner cannot read preferences'; end if;
  begin insert into public.fulfillment_service_requests(transaction_id,requester_application_id,requester_role,target_roles,service_types,coverage_level,coverage_areas,created_by) values('dc111111-1111-4111-8111-111111111111','db111111-1111-4111-8111-111111111111','brand_owner',array['hub_operator'],array['packing'],'city_municipality',array['Manila'],'d1111111-1111-4111-8111-111111111111'); raise exception 'browser write allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','d2222222-2222-4222-8222-222222222222',true);
do $$ begin
  if (select count(*) from public.fulfillment_service_requests)<>0 then raise exception 'outsider saw request'; end if;
  if (select count(*) from public.notification_preferences)<>0 then raise exception 'outsider saw preferences'; end if;
end $$;
reset role;
rollback;
