-- Rolls back 20261224000001_inbox.sql. Every conversation (inquiries, RFQs, quotes, consults, deal rooms, messages,
-- offers) stays exactly where it is: this only removes the Inbox list, its read marks and the FLAME PH alert queue,
-- which are made from those conversations. Hide the Inbox page first (remove inbox.js from the bundle).

begin;

drop trigger if exists franchise_leads_inbox on public.franchise_leads;
drop trigger if exists deal_rooms_inbox on public.deal_rooms;
drop trigger if exists deal_messages_inbox on public.deal_messages;
drop trigger if exists deal_offers_inbox on public.deal_offers;
drop trigger if exists supplier_requests_inbox on public.supplier_requests;
drop trigger if exists requirement_quotes_inbox on public.requirement_quotes;
drop trigger if exists requirement_messages_inbox on public.requirement_messages;
drop trigger if exists service_consults_inbox on public.service_consults;
drop trigger if exists service_consult_messages_inbox on public.service_consult_messages;

drop function if exists public.finish_inbox_alerts(bigint[], bigint[], bigint[]);
drop function if exists public.take_inbox_alerts(int);
drop function if exists public.mark_all_inbox_read();
drop function if exists public.mark_inbox_read(text, uuid);
drop view if exists public.my_inbox;

drop function if exists nd_private.inbox_consult_message();
drop function if exists nd_private.inbox_service_consult();
drop function if exists nd_private.inbox_requirement_message();
drop function if exists nd_private.inbox_requirement_quote();
drop function if exists nd_private.inbox_supplier_request();
drop function if exists nd_private.inbox_deal_offer();
drop function if exists nd_private.inbox_deal_message();
drop function if exists nd_private.inbox_deal_side(uuid, text, text);
drop function if exists nd_private.inbox_deal_room();
drop function if exists nd_private.inbox_franchise_lead();
drop function if exists nd_private.listing_title(uuid);
drop function if exists nd_private.inbox_note(text, uuid, uuid, uuid, text, text, text, text, text, text);

drop table if exists public.inbox_reads;
drop table if exists public.inbox_items;

commit;
