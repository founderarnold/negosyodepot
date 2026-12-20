-- Rolls back 20261225000001_points.sql. Listings, quotes, offers and consults stay exactly where they are; this only
-- removes the points outbox and its triggers. Points FLAME PH already gave stay on FLAME PH (its own records).
-- Hide the points card first (remove points.js from the bundle) so the site stops asking.

begin;
drop trigger if exists listing_reviews_points on public.listing_reviews;
drop trigger if exists supplier_requests_points on public.supplier_requests;
drop trigger if exists requirement_quotes_points on public.requirement_quotes;
drop trigger if exists deal_offers_points on public.deal_offers;
drop trigger if exists service_consults_points on public.service_consults;

drop function if exists public.take_point_toasts();
drop function if exists public.finish_point_events(jsonb);
drop function if exists public.take_point_events(int);

drop function if exists nd_private.points_service_consult();
drop function if exists nd_private.points_deal_offer();
drop function if exists nd_private.points_requirement_quote();
drop function if exists nd_private.points_supplier_request();
drop function if exists nd_private.points_listing_review();
drop function if exists nd_private.point_void(text);
drop function if exists nd_private.point_note(text, text, text, text);

drop table if exists public.point_outbox;
commit;
