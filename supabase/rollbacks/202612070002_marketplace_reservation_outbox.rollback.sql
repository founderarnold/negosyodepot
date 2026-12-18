drop trigger if exists inventory_reservation_marketplace_outbox on public.inventory_reservations;
drop function if exists public.enqueue_marketplace_reservation_request();
