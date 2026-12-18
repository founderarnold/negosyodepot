begin;

insert into auth.users(id,email) values
 ('81111111-1111-4111-8111-111111111111','hub-one@example.invalid'),
 ('82222222-2222-4222-8222-222222222222','hub-two@example.invalid');
insert into public.organizations(id,created_by,display_name,organization_type) values
 ('8a111111-1111-4111-8111-111111111111','81111111-1111-4111-8111-111111111111','Synthetic Hub One','hub'),
 ('8a222222-2222-4222-8222-222222222222','82222222-2222-4222-8222-222222222222','Synthetic Hub Two','hub');
insert into public.organization_memberships(organization_id,user_id,role,status) values
 ('8a111111-1111-4111-8111-111111111111','81111111-1111-4111-8111-111111111111','owner','active'),
 ('8a222222-2222-4222-8222-222222222222','82222222-2222-4222-8222-222222222222','owner','active');
insert into public.fulfillment_applications(id,created_by,organization_id,role,status,idempotency_key) values
 ('8b111111-1111-4111-8111-111111111111','81111111-1111-4111-8111-111111111111','8a111111-1111-4111-8111-111111111111','hub_operator','approved_for_pilot','synthetic-hub-one'),
 ('8b222222-2222-4222-8222-222222222222','82222222-2222-4222-8222-222222222222','8a222222-2222-4222-8222-222222222222','hub_operator','draft','synthetic-hub-two');
insert into public.hub_operator_application_drafts(application_id,current_step,draft_version,last_saved_by) values
 ('8b111111-1111-4111-8111-111111111111',6,1,'81111111-1111-4111-8111-111111111111'),
 ('8b222222-2222-4222-8222-222222222222',2,1,'82222222-2222-4222-8222-222222222222');
insert into public.hub_public_capability_profiles(application_id,organization_id,public_slug,display_name,public_location,coverage_summary,services,published,published_at) values
 ('8b111111-1111-4111-8111-111111111111','8a111111-1111-4111-8111-111111111111','synthetic-hub-one','Synthetic Hub One','Quezon City','[{"level":"city_municipality","name":"Quezon City"}]','{receiving,storage}',true,now()),
 ('8b222222-2222-4222-8222-222222222222','8a222222-2222-4222-8222-222222222222','synthetic-hub-two','Synthetic Hub Two','Private Draft','[]','{}',false,null);

set local role anon;
do $$ begin
 if (select count(*) from public.hub_public_capability_profiles) <> 1 then raise exception 'public profile publication filter failed'; end if;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','81111111-1111-4111-8111-111111111111',true);
do $$ begin
 if (select count(*) from public.hub_operator_application_drafts) <> 1 then raise exception 'hub draft owner isolation failed'; end if;
 begin
  update public.hub_operator_application_drafts set current_step=1 where application_id='8b111111-1111-4111-8111-111111111111';
  raise exception 'browser_hub_draft_write_not_blocked';
 exception when insufficient_privilege then null; end;
end $$;
reset role;

rollback;
