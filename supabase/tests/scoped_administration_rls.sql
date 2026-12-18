begin;
insert into auth.users(id,email) values('e1111111-1111-4111-8111-111111111111','reviewer@example.invalid'),('e2222222-2222-4222-8222-222222222222','other@example.invalid');
insert into public.fulfillment_reviewer_scopes(reviewer_user_id,role_scope,geography_level,geography_names,assigned_by) values('e1111111-1111-4111-8111-111111111111','hub_operator','province',array['Cavite'],'e1111111-1111-4111-8111-111111111111');
set local role authenticated;select set_config('request.jwt.claim.sub','e1111111-1111-4111-8111-111111111111',true);do $$begin if(select count(*) from public.fulfillment_reviewer_scopes)<>1 then raise exception 'reviewer cannot see own scope';end if;begin update public.fulfillment_reviewer_scopes set can_accredit=true;raise exception 'reviewer changed own scope';exception when insufficient_privilege then null;end;end$$;reset role;
set local role authenticated;select set_config('request.jwt.claim.sub','e2222222-2222-4222-8222-222222222222',true);do $$begin if(select count(*) from public.fulfillment_reviewer_scopes)<>0 then raise exception 'horizontal scope leak';end if;end$$;reset role;
rollback;
