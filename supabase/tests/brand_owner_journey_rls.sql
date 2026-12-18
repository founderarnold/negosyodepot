-- Synthetic staging-only owner isolation and server-write tests.
begin;

insert into auth.users (id, email) values
  ('61111111-1111-4111-8111-111111111111', 'brand-owner1@example.invalid'),
  ('62222222-2222-4222-8222-222222222222', 'brand-owner2@example.invalid');
insert into public.organizations (id, created_by, display_name, organization_type) values
  ('6a111111-1111-4111-8111-111111111111', '61111111-1111-4111-8111-111111111111', 'Synthetic Brand Journey One', 'brand'),
  ('6a222222-2222-4222-8222-222222222222', '62222222-2222-4222-8222-222222222222', 'Synthetic Brand Journey Two', 'brand');
insert into public.organization_memberships (organization_id, user_id, role, status) values
  ('6a111111-1111-4111-8111-111111111111', '61111111-1111-4111-8111-111111111111', 'owner', 'active'),
  ('6a222222-2222-4222-8222-222222222222', '62222222-2222-4222-8222-222222222222', 'owner', 'active');
insert into public.fulfillment_applications (id, created_by, organization_id, role, idempotency_key) values
  ('6b111111-1111-4111-8111-111111111111', '61111111-1111-4111-8111-111111111111', '6a111111-1111-4111-8111-111111111111', 'brand_owner', 'synthetic-brand-journey-one'),
  ('6b222222-2222-4222-8222-222222222222', '62222222-2222-4222-8222-222222222222', '6a222222-2222-4222-8222-222222222222', 'brand_owner', 'synthetic-brand-journey-two');
insert into public.brand_owner_application_drafts (application_id, current_step, draft_version, last_saved_by) values
  ('6b111111-1111-4111-8111-111111111111', 2, 1, '61111111-1111-4111-8111-111111111111'),
  ('6b222222-2222-4222-8222-222222222222', 4, 1, '62222222-2222-4222-8222-222222222222');

set local role authenticated;
select set_config('request.jwt.claim.sub', '61111111-1111-4111-8111-111111111111', true);
do $$
begin
  if (select count(*) from public.brand_owner_application_drafts) <> 1 then
    raise exception 'brand draft owner isolation failed';
  end if;
  begin
    update public.brand_owner_application_drafts set current_step = 5
      where application_id = '6b111111-1111-4111-8111-111111111111';
    raise exception 'browser_draft_write_was_not_blocked';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.hub_display_requests (brand_organization_id, hub_location_id, created_by, status, quantity)
    values ('6a111111-1111-4111-8111-111111111111', gen_random_uuid(), '61111111-1111-4111-8111-111111111111', 'requested', 1);
    raise exception 'browser_proposal_write_was_not_blocked';
  exception when insufficient_privilege then null; end;
end;
$$;
reset role;

rollback;
