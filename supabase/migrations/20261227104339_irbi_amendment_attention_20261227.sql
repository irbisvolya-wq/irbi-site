-- Additive migration: private request review and a staff-only paged queue.
alter table private.irbi_booking_reports
 add column reviewed_at timestamptz,
 add column reviewed_by uuid references public.profiles(id),
 add constraint irbi_report_review_pair check ((reviewed_at is null)=(reviewed_by is null));
create index irbi_reports_unreviewed_queue on private.irbi_booking_reports(created_at,id) where reviewed_at is null;

create function public.irbi_review_booking_report(p_report uuid) returns timestamptz
language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=auth.uid();stamp timestamptz;
begin
 if actor_id is null or not exists(select 1 from public.profiles where id=actor_id and role in ('admin','dispatcher')) then raise exception 'staff_required' using errcode='42501';end if;
 update private.irbi_booking_reports set reviewed_at=clock_timestamp(),reviewed_by=actor_id where id=p_report and reviewed_at is null returning reviewed_at into stamp;
 if stamp is null then select reviewed_at into stamp from private.irbi_booking_reports where id=p_report;end if;
 if stamp is null then raise exception 'report_not_found';end if;
 return stamp;
end $$;
revoke all on function public.irbi_review_booking_report(uuid) from public,anon,authenticated;
grant execute on function public.irbi_review_booking_report(uuid) to authenticated;

create function public.irbi_amendment_attention(p_cursor jsonb default null,p_limit integer default 500) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor_id uuid:=auth.uid();after_time timestamptz;after_id text;rows jsonb;last_row jsonb;more boolean;
begin
 if actor_id is null or not exists(select 1 from public.profiles where id=actor_id and role in ('admin','dispatcher')) then raise exception 'staff_required' using errcode='42501';end if;
 if p_limit is null or p_limit not between 1 and 500 then raise exception 'invalid_queue_limit';end if;
 if p_cursor is not null then
  if jsonb_typeof(p_cursor)<>'object' or p_cursor->>'created_at' is null or p_cursor->>'id' is null then raise exception 'invalid_queue_cursor';end if;
  begin after_time:=(p_cursor->>'created_at')::timestamptz;exception when others then raise exception 'invalid_queue_cursor';end;
  after_id:=p_cursor->>'id';
  if not isfinite(after_time) or after_id !~ '^(report|amendment):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'invalid_queue_cursor';end if;
 end if;
 with queue as (
  select 'report:'||r.id::text as id,r.id as item_id,r.booking_id,'change_reports'::text as kind,'open'::text as state,
   r.created_at,b.service_type,r.body as detail,b.total,null::timestamptz as expires_at
  from private.irbi_booking_reports r join public.bookings b on b.id=r.booking_id where r.reviewed_at is null
  union all
  select 'amendment:'||a.id::text,a.id,a.booking_id,'amendments',
   case when b.status not in ('confirmed','assigned','accepted','en_route','arrived','in_progress') then 'closed'
    when a.previous_terms is distinct from private.irbi_booking_terms(b) then 'stale'
    when a.expires_at<=now() then 'expired' else 'waiting' end,
   a.created_at,b.service_type,a.reason,a.new_total,a.expires_at
  from private.irbi_booking_amendments a join public.bookings b on b.id=a.booking_id where a.state='offered'
 ), page as (
  select * from queue where p_cursor is null or created_at>after_time or (created_at=after_time and id collate "C">after_id collate "C")
  order by created_at,id collate "C" limit p_limit+1
 ) select coalesce(jsonb_agg(to_jsonb(page) order by created_at,id collate "C"),'[]'::jsonb) into rows from page;
 more:=jsonb_array_length(rows)>p_limit;
 if more then rows:=rows-p_limit;end if;
 last_row:=rows->(jsonb_array_length(rows)-1);
 return jsonb_build_object('items',rows,'next_cursor',case when more then jsonb_build_object('created_at',last_row->>'created_at','id',last_row->>'id') else null end);
end $$;
revoke all on function public.irbi_amendment_attention(jsonb,integer) from public,anon,authenticated;
grant execute on function public.irbi_amendment_attention(jsonb,integer) to authenticated;

-- Keep the existing ownership rules; expose only review time, not reviewer IDs.
create or replace function public.irbi_booking_amendments(p_booking uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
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
 select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc,t.id desc),'[]') into reports from (
  select id,body,created_at,reviewed_at,case when actor=actor_id then 'Ви' else 'Учасник замовлення' end as author
  from private.irbi_booking_reports where booking_id=b.id and (r in ('admin','dispatcher') or actor=actor_id) order by created_at desc,id desc limit 20)t;
 return jsonb_build_object('offers',offers,'reports',reports,'status',b.status,'updated_at',b.updated_at,'total',b.total,'duration_minutes',b.duration_minutes,'scope',b.cleaning_features->>'agreed_scope');
end $$;
revoke all on function public.irbi_booking_amendments(uuid) from public,anon,authenticated;
grant execute on function public.irbi_booking_amendments(uuid) to authenticated;
