-- Additive retry endpoints. Existing endpoints and permissions are preserved.
create table private.irbi_message_receipts (
 actor_id uuid not null references public.profiles(id),
 request_id uuid not null,
 booking_id uuid not null references public.bookings(id),
 body text not null,
 message_id uuid not null references public.irbi_booking_messages(id),
 primary key(actor_id,request_id)
);
alter table private.irbi_message_receipts enable row level security;
revoke all on private.irbi_message_receipts from public,anon,authenticated;

create or replace function public.irbi_send_booking_message_once(p_request_id uuid,p_booking uuid,p_body text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); previous private.irbi_message_receipts; result_id uuid;
begin
 if actor is null or not exists(select 1 from public.profiles where id=actor) then raise exception 'forbidden' using errcode='42501'; end if;
 if not exists(select 1 from public.bookings b where b.id=p_booking and
 (b.customer_id=actor or exists(select 1 from public.profiles p where p.id=actor and p.role in ('admin','dispatcher'))))
 then raise exception 'forbidden' using errcode='42501';end if;
 if p_request_id is null or length(btrim(coalesce(p_body,''))) not between 1 and 2000 then raise exception 'invalid_message';end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_request_id::text,0));
 select * into previous from private.irbi_message_receipts where actor_id=actor and request_id=p_request_id;
 if found then
  if previous.booking_id is distinct from p_booking or previous.body is distinct from btrim(p_body) then raise exception 'request_changed';end if;
  return previous.message_id;
 end if;
 result_id:=public.irbi_send_booking_message(p_booking,p_body);
 insert into private.irbi_message_receipts values(actor,p_request_id,p_booking,btrim(p_body),result_id);
 return result_id;
end $$;
revoke all on function public.irbi_send_booking_message_once(uuid,uuid,text) from public,anon;
grant execute on function public.irbi_send_booking_message_once(uuid,uuid,text) to authenticated;

create or replace function public.irbi_register_photo_once(p_booking uuid,p_path text,p_purpose text,p_caption text default null,p_issue uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); who text; b public.bookings; previous public.booking_photos;
begin
 select role into who from public.profiles where id=actor;
 select * into b from public.bookings where id=p_booking;
 if actor is null or b.id is null or not b.photo_consent or who is null or who not in ('cleaner','dispatcher','admin')
 or (who='cleaner' and b.assigned_cleaner_id is distinct from actor) then raise exception 'forbidden' using errcode='42501';end if;
 if p_path is null or p_path not like p_booking::text||'/%' or length(p_path)>400 or p_purpose is null or p_purpose not in ('before','after','issue','other')
 then raise exception 'invalid_photo';end if;
 perform pg_advisory_xact_lock(hashtextextended('photo:'||p_path,0));
 select * into previous from public.booking_photos where storage_bucket='irbi-job-photos' and object_path=p_path order by created_at limit 1;
 if found then
  if previous.booking_id is distinct from p_booking or previous.uploaded_by is distinct from actor
  or previous.purpose is distinct from p_purpose or coalesce(previous.caption,'') is distinct from left(coalesce(p_caption,''),500)
  or previous.issue_id is distinct from p_issue then raise exception 'request_changed';end if;
  return previous.id;
 end if;
 if who='cleaner' and b.status not in ('arrived','in_progress') then raise exception 'invalid_transition';end if;
 return public.irbi_register_photo(p_booking,p_path,p_purpose,p_caption,p_issue);
end $$;
revoke all on function public.irbi_register_photo_once(uuid,text,text,text,uuid) from public,anon;
grant execute on function public.irbi_register_photo_once(uuid,text,text,text,uuid) to authenticated;
