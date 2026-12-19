-- Rolls back 20261220000002_deal_room.sql. Only while no deal room has documents, messages or offers.
-- With real data, do not roll back: hide the deal room page instead (remove sale.js from the bundle).
-- Files already in the deal-documents bucket are not touched; the bucket is left in place, private.

begin;

do $$
begin
  if exists (select 1 from public.deal_documents) or exists (select 1 from public.deal_messages)
     or exists (select 1 from public.deal_offers) then
    raise exception 'The deal room has content. Do not roll back; turn the pages off instead.';
  end if;
end;
$$;

drop policy if exists "deal documents: read inside the room" on storage.objects;
drop policy if exists "deal documents: upload to the given path" on storage.objects;
drop trigger if exists deal_rooms_standard_checklist on public.deal_rooms;
drop function if exists public.withdraw_deal_document(uuid);
drop function if exists public.note_deal_document_opened(uuid);
drop function if exists public.add_deal_item(uuid, text, text);
drop function if exists public.tick_deal_item(uuid, boolean);
drop function if exists public.post_deal_message(uuid, text, uuid);
drop function if exists public.make_deal_offer(uuid, bigint, text, date);
drop function if exists public.respond_deal_offer(uuid, text, text);
drop table if exists public.deal_offers, public.deal_messages, public.deal_checklist_items, public.deal_documents cascade;
drop function if exists nd_private.deal_room_approved();
drop function if exists nd_private.deal_standard_checklist(uuid);
drop function if exists nd_private.can_read_deal_object(text);
drop function if exists nd_private.can_upload_deal_object(text);
drop function if exists nd_private.deal_documents_guard();
drop function if exists nd_private.deal_document_ext(text);
drop function if exists nd_private.deal_require_side(uuid);
drop function if exists nd_private.deal_active_side(uuid);

commit;
