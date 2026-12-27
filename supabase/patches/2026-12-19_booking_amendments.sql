-- Recovered from applied migration 20261219201451; do not reapply.
create table private.irbi_booking_reports(
 id uuid primary key default gen_random_uuid(),booking_id uuid not null references public.bookings(id),
 actor uuid not null references public.profiles(id),request_id uuid not null,body text not null check(length(body) between 5 and 2000),
 created_at timestamptz not null default clock_timestamp(),unique(actor,request_id)
);
create index irbi_reports_booking on private.irbi_booking_reports(booking_id,created_at desc);
create table private.irbi_booking_amendments(
 id uuid primary key default gen_random_uuid(),revision bigint generated always as identity unique,
 booking_id uuid not null references public.bookings(id),actor uuid not null references public.profiles(id),request_id uuid not null,
 payload jsonb not null,previous_terms jsonb not null,new_total numeric not null check(new_total between 1 and 1000000 and new_total=round(new_total,2)),
 new_duration integer not null check(new_duration between 15 and 1440),new_scope text not null check(length(new_scope) between 10 and 2000),
 reason text not null check(length(reason) between 5 and 1000),created_at timestamptz not null default clock_timestamp(),expires_at timestamptz not null,
 state text not null default 'offered' check(state in ('offered','superseded','accepted','declined','withdrawn')),
 decided_at timestamptz,decided_by uuid references public.profiles(id),unique(actor,request_id)
);
create index irbi_amendments_booking on private.irbi_booking_amendments(booking_id,revision desc);
create unique index irbi_amendment_one_active on private.irbi_booking_amendments(booking_id) where state='offered';
alter table private.irbi_booking_reports enable row level security;
alter table private.irbi_booking_amendments enable row level security;
revoke all on private.irbi_booking_reports,private.irbi_booking_amendments from public,anon,authenticated;

create function private.irbi_booking_terms(b public.bookings) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('total',b.total,'discount',b.discount,'duration_minutes',b.duration_minutes,'scope',b.cleaning_features->>'agreed_scope',
 'scheduled_at',b.scheduled_at,'assigned_cleaner_id',b.assigned_cleaner_id,'address',b.address,'apartment',b.apartment,'entrance',b.entrance,'floor',b.floor,
 'phone',b.contact_phone,'access_notes',b.access_notes,'service',b.service_type,'rooms',b.rooms,'bathrooms',b.bathrooms,'area_m2',b.area_m2,'frequency',b.frequency,'addons',b.cleaning_features->'requested_addons')
$$;
revoke all on function private.irbi_booking_terms(public.bookings) from public,anon,authenticated;

create function private.irbi_amendment_finance(p_booking uuid,p_total numeric) returns void language plpgsql set search_path='' as $$
begin
 if exists(select 1 from public.payment_records where booking_id=p_booking and status in ('processing','partially_refunded','refunded'))
 or (select coalesce(sum(amount),0) from public.payment_records where booking_id=p_booking and status='paid')>p_total then raise exception 'payment_reconciliation_required';end if;
 if exists(select 1 from public.cleaner_earnings where booking_id=p_booking and status<>'void') then raise exception 'payroll_reconciliation_required';end if;
end $$;
revoke all on function private.irbi_amendment_finance(uuid,numeric) from public,anon,authenticated;

create function public.irbi_report_booking_change(p_request uuid,p_booking uuid,p_body text) returns uuid language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=auth.uid();r text;b public.bookings;old private.irbi_booking_reports;result uuid;
begin
 select role into r from public.profiles where id=actor_id;
 select * into b from public.bookings where id=p_booking for update;
 if actor_id is null or r is null or not found or not ((r='customer' and b.customer_id=actor_id) or (r='cleaner' and b.assigned_cleaner_id=actor_id) or r in ('admin','dispatcher')) then raise exception 'booking_forbidden' using errcode='42501';end if;
 if p_request is null or length(btrim(coalesce(p_body,''))) not between 5 and 2000 then raise exception 'invalid_change_report';end if;
 perform pg_advisory_xact_lock(hashtextextended('booking-report:'||actor_id::text||':'||p_request::text,0));
 select * into old from private.irbi_booking_reports where actor=actor_id and request_id=p_request;
 if found then
  if old.booking_id<>p_booking or old.body<>btrim(p_body) then raise exception 'amendment_attempt_changed';end if;
  return old.id;
 end if;
 if b.status not in ('confirmed','assigned','accepted','en_route','arrived','in_progress') then raise exception 'amendment_locked';end if;
 if (select count(*) from private.irbi_booking_reports where actor=actor_id and created_at>now()-interval '24 hours')>=30 then raise exception 'change_report_rate_limited';end if;
 insert into private.irbi_booking_reports(booking_id,actor,request_id,body) values(p_booking,actor_id,p_request,btrim(p_body)) returning id into result;
 insert into public.irbi_notifications(user_id,booking_id,event_type,title,body)
 select id,p_booking,'booking_change_report','Запит на зміну замовлення','У картці замовлення є новий запит на коригування. Перевірте його перед додатковими роботами.' from public.profiles where role in ('admin','dispatcher');
 return result;
end $$;
revoke all on function public.irbi_report_booking_change(uuid,uuid,text) from public,anon;
grant execute on function public.irbi_report_booking_change(uuid,uuid,text) to authenticated;

create function public.irbi_propose_booking_amendment(p_request uuid,p_booking uuid,p_expected_updated_at timestamptz,p_total numeric,p_duration integer,p_scope text,p_reason text) returns uuid language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=auth.uid();b public.bookings;old private.irbi_booking_amendments;args jsonb;result uuid;
begin
 if actor_id is null or not exists(select 1 from public.profiles where id=actor_id and role in ('admin','dispatcher')) then raise exception 'staff_required' using errcode='42501';end if;
 if p_request is null or p_booking is null or p_expected_updated_at is null then raise exception 'invalid_amendment';end if;
 args:=jsonb_build_object('booking',p_booking,'version',p_expected_updated_at,'total',p_total,'duration',p_duration,'scope',btrim(p_scope),'reason',btrim(p_reason));
 perform pg_advisory_xact_lock(hashtextextended('booking-amendment:'||actor_id::text||':'||p_request::text,0));
 select * into old from private.irbi_booking_amendments where actor=actor_id and request_id=p_request;
 if found then
  if old.payload is distinct from args then raise exception 'amendment_attempt_changed';end if;
  return old.id;
 end if;
 if p_total is null or p_total::text in ('NaN','Infinity','-Infinity') or p_total not between 1 and 1000000 or p_total<>round(p_total,2)
 or p_duration is null or p_duration not between 15 and 1440 or length(btrim(coalesce(p_scope,''))) not between 10 and 2000 or length(btrim(coalesce(p_reason,''))) not between 5 and 1000 then raise exception 'invalid_amendment';end if;
 select * into b from public.bookings where id=p_booking for update;
 if not found then raise exception 'booking_forbidden' using errcode='42501';end if;
 if b.status not in ('confirmed','assigned','accepted','en_route','arrived','in_progress') then raise exception 'amendment_locked';end if;
 if b.updated_at is distinct from p_expected_updated_at then raise exception 'booking_changed';end if;
 if b.total=p_total and b.duration_minutes=p_duration and b.cleaning_features->>'agreed_scope'=btrim(p_scope) then raise exception 'amendment_not_needed';end if;
 perform private.irbi_amendment_finance(b.id,p_total);
 update private.irbi_booking_amendments set state='superseded' where booking_id=b.id and state='offered';
 insert into private.irbi_booking_amendments(booking_id,actor,request_id,payload,previous_terms,new_total,new_duration,new_scope,reason,expires_at)
 values(b.id,actor_id,p_request,args,private.irbi_booking_terms(b),p_total,p_duration,btrim(p_scope),btrim(p_reason),clock_timestamp()+interval '24 hours') returning id into result;
 -- Update only the version, without changing any agreed term.
 update public.bookings set updated_at=clock_timestamp() where id=b.id;
 insert into public.irbi_notifications(user_id,booking_id,event_type,title,body) values(b.customer_id,b.id,'booking_amendment','Погодьте зміни замовлення','Координатор запропонував нову суму, тривалість і склад робіт. Перегляньте та підтвердьте або відхиліть умови у картці замовлення. До підтвердження діють попередні умови.');
 return result;
end $$;
revoke all on function public.irbi_propose_booking_amendment(uuid,uuid,timestamptz,numeric,integer,text,text) from public,anon;
grant execute on function public.irbi_propose_booking_amendment(uuid,uuid,timestamptz,numeric,integer,text,text) to authenticated;

create function public.irbi_decide_booking_amendment(p_amendment uuid,p_decision text) returns uuid language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=auth.uid();r text;booking uuid;b public.bookings;a private.irbi_booking_amendments;
begin
 select role into r from public.profiles where id=actor_id;
 if actor_id is null or r is null then raise exception 'booking_forbidden' using errcode='42501';end if;
 if p_decision is null or p_decision not in ('accepted','declined','withdrawn') then raise exception 'invalid_amendment_decision';end if;
 select booking_id into booking from private.irbi_booking_amendments where id=p_amendment;
 select * into b from public.bookings where id=booking for update;
 if not found or not ((p_decision in ('accepted','declined') and r='customer' and b.customer_id=actor_id) or (p_decision='withdrawn' and r in ('admin','dispatcher'))) then raise exception 'booking_forbidden' using errcode='42501';end if;
 select * into a from private.irbi_booking_amendments where id=p_amendment;
 if a.state=p_decision then return b.id;end if;
 if a.state<>'offered' then raise exception 'amendment_already_decided';end if;
 if p_decision='accepted' then
  if b.status not in ('confirmed','assigned','accepted','en_route','arrived','in_progress') then raise exception 'amendment_locked';end if;
  if a.expires_at<=clock_timestamp() then raise exception 'amendment_expired';end if;
  if a.previous_terms is distinct from private.irbi_booking_terms(b) then raise exception 'amendment_stale';end if;
  perform private.irbi_amendment_finance(b.id,a.new_total);
  update public.bookings set subtotal=a.new_total+discount,total=a.new_total,duration_minutes=a.new_duration,
   cleaning_features=cleaning_features||jsonb_build_object('agreed_scope',a.new_scope,'quote_is_preliminary',false,'last_amendment_id',a.id,'customer_agreed_at',clock_timestamp()) where id=b.id;
  insert into public.booking_status_history(booking_id,status,changed_by,note) values(b.id,b.status,actor_id,'Клієнт підтвердив зміну умов. Пропозиція '||a.id::text);
 end if;
 update private.irbi_booking_amendments set state=p_decision,decided_at=clock_timestamp(),decided_by=actor_id where id=a.id;
 insert into public.irbi_notifications(user_id,booking_id,event_type,title,body)
 select distinct recipient,b.id,'booking_amendment_decision',case p_decision when 'accepted' then 'Зміни замовлення підтверджено' when 'declined' then 'Клієнт відхилив зміни' else 'Пропозицію змін відкликано' end,
 case p_decision when 'accepted' then 'Погоджені сума, тривалість і склад робіт оновлені у картці. Оплата автоматично не списується.' else 'Попередні умови замовлення збережено. Додаткові роботи за цією пропозицією не погоджені.' end
 from (select id as recipient from public.profiles where role in ('admin','dispatcher') union select b.customer_id union select b.assigned_cleaner_id) recipients where recipient is not null;
 return b.id;
end $$;
revoke all on function public.irbi_decide_booking_amendment(uuid,text) from public,anon;
grant execute on function public.irbi_decide_booking_amendment(uuid,text) to authenticated;

create function public.irbi_booking_amendments(p_booking uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor_id uuid:=auth.uid();r text;b public.bookings;offers jsonb;reports jsonb;
begin
 select role into r from public.profiles where id=actor_id;
 select * into b from public.bookings where id=p_booking;
 if actor_id is null or r is null or not found or not ((r='customer' and b.customer_id=actor_id) or (r='cleaner' and b.assigned_cleaner_id=actor_id) or r in ('admin','dispatcher')) then raise exception 'booking_forbidden' using errcode='42501';end if;
 select coalesce(jsonb_agg(to_jsonb(t) order by t.revision desc),'[]') into offers from (
  select a.id,a.revision,a.previous_terms->'total' as previous_total,a.previous_terms->'duration_minutes' as previous_duration,a.previous_terms->>'scope' as previous_scope,
   a.new_total,a.new_duration,a.new_scope,a.reason,a.state,a.created_at,a.expires_at,a.decided_at,
   a.previous_terms is distinct from private.irbi_booking_terms(b) as stale
  from private.irbi_booking_amendments a where a.booking_id=b.id order by a.revision desc limit 20)t;
 select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc),'[]') into reports from (
  select id,body,created_at,case when actor=actor_id then 'Ви' else 'Учасник замовлення' end as author
  from private.irbi_booking_reports where booking_id=b.id and (r in ('admin','dispatcher') or actor=actor_id) order by created_at desc,id desc limit 20)t;
 return jsonb_build_object('offers',offers,'reports',reports,'status',b.status,'updated_at',b.updated_at,'total',b.total,'duration_minutes',b.duration_minutes,'scope',b.cleaning_features->>'agreed_scope');
end $$;
revoke all on function public.irbi_booking_amendments(uuid) from public,anon;
grant execute on function public.irbi_booking_amendments(uuid) to authenticated;

-- Do not complete a job while an actionable proposal still awaits the customer.
create function private.irbi_guard_pending_amendment() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='completed' and old.status is distinct from new.status and exists(select 1 from private.irbi_booking_amendments a where a.booking_id=old.id and a.state='offered' and a.expires_at>clock_timestamp() and a.previous_terms=private.irbi_booking_terms(old)) then raise exception 'amendment_pending';end if;
 return new;
end $$;
revoke all on function private.irbi_guard_pending_amendment() from public,anon,authenticated;
create trigger irbi_amendment_completion_guard before update of status on public.bookings for each row execute function private.irbi_guard_pending_amendment();
-- Initial confirmation remains for pending requests only; confirmed price changes require consent.
do $$
declare definition text;
begin
 select pg_get_functiondef(oid) into definition from pg_proc where oid='public.irbi_staff_confirm_request(uuid,timestamptz,integer,numeric,timestamptz)'::regprocedure;
 if position('b.status not in (''pending'',''confirmed'')' in definition)=0 then raise exception 'unexpected_confirmation_definition';end if;
 execute replace(definition,'b.status not in (''pending'',''confirmed'')','b.status<>''pending''');
end $$;
