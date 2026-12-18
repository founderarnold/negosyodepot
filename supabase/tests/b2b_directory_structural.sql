begin;
do $$ declare n text; begin
 foreach n in array array['b2b_application_drafts','b2b_capability_reviews','b2b_public_capability_profiles','b2b_marketplace_links','b2b_content_mappings','b2b_quote_requests'] loop
  if not exists(select 1 from pg_class c join pg_namespace s on s.oid=c.relnamespace where s.nspname='public' and c.relname=n and c.relrowsecurity) then raise exception 'missing b2b RLS table: %',n; end if;
 end loop;
 if has_table_privilege('anon','public.b2b_quote_requests','SELECT') or has_table_privilege('authenticated','public.b2b_quote_requests','UPDATE') or has_table_privilege('authenticated','public.b2b_marketplace_links','INSERT') or has_table_privilege('authenticated','public.b2b_capability_reviews','INSERT') or has_table_privilege('anon','public.b2b_content_mappings','SELECT') then raise exception 'unsafe b2b grant'; end if;
 if not has_table_privilege('anon','public.b2b_public_capability_profiles','SELECT') then raise exception 'public capability directory unavailable'; end if;
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name='b2b_public_capability_profiles' and column_name in('confidential_commercial_terms','certifications_summary','private_review_note','object_path')) then raise exception 'private field in public directory profile'; end if;
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name='b2b_marketplace_links' and column_name in('title','description','price','commercial_price_minor','stock','sellable_stock')) then raise exception 'MarketplacePH master data duplicated'; end if;
end $$;
rollback;
