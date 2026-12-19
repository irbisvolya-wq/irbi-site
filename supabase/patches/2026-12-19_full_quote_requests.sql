create table private.irbi_quote_requests(
 customer_id uuid not null references public.profiles(id),
 request_id uuid not null,
 lead_id uuid not null unique references public.prelaunch_leads(id),
 full_name text not null,
 details jsonb not null,
 created_at timestamptz not null default now(),
 primary key(customer_id,request_id)
);
alter table private.irbi_quote_requests enable row level security;
revoke all on private.irbi_quote_requests from public,anon,authenticated;

create or replace function public.irbi_customer_quote_request_once(p_request_id uuid,p_request jsonb,p_name text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();previous private.irbi_quote_requests;new_lead uuid;addon text;desired timestamptz;
 required_keys text[]:=array['p_service','p_rooms','p_scheduled_at','p_address','p_property_type','p_bathrooms','p_area_m2','p_phone','p_apartment','p_entrance','p_floor','p_access_notes','p_frequency','p_addons'];
begin
 if actor is null or not exists(select 1 from public.profiles where id=actor and role='customer') then raise exception 'customer_required' using errcode='42501';end if;
 if p_request_id is null or p_request is null or jsonb_typeof(p_request)<>'object' or not p_request ?& required_keys
 or (select count(*) from jsonb_object_keys(p_request))<>14 or exists(select 1 from jsonb_each(p_request) where value='null'::jsonb)
 then raise exception 'invalid_quote_request';end if;
 perform pg_advisory_xact_lock(hashtextextended('quote:'||actor::text,0));
 select * into previous from private.irbi_quote_requests where customer_id=actor and request_id=p_request_id;
 if found then
  if previous.details is distinct from p_request or previous.full_name is distinct from btrim(p_name) then raise exception 'request_changed';end if;
  return previous.lead_id;
 end if;
 if length(btrim(coalesce(p_name,''))) not between 2 and 120 then raise exception 'Вкажіть ім’я від 2 до 120 символів';end if;
 if (select count(*) from private.irbi_quote_requests where customer_id=actor and created_at>now()-interval '24 hours')>=10 then raise exception 'quote_rate_limited';end if;
 if p_request->>'p_property_type' not in ('apartment','house','office','other') then raise exception 'Вкажіть тип приміщення';end if;
 if (p_request->>'p_bathrooms')::integer not between 1 and 8 then raise exception 'Некоректна кількість санвузлів';end if;
 if (p_request->>'p_area_m2')::numeric not between 10 and 1500 then raise exception 'Некоректна площа';end if;
 if length(btrim(p_request->>'p_address')) not between 8 and 250 then raise exception 'Вкажіть повну адресу';end if;
 if length(btrim(p_request->>'p_phone')) not between 9 and 24 then raise exception 'Вкажіть контактний номер телефону';end if;
 desired:=(p_request->>'p_scheduled_at')::timestamptz;
 if not isfinite(desired) or desired<now()+interval '12 hours' or desired>now()+interval '90 days' then raise exception 'Оберіть час від 12 годин до 90 днів наперед';end if;
 if p_request->>'p_frequency' not in ('once','weekly','biweekly','monthly') then raise exception 'Некоректна періодичність';end if;
 if length(p_request->>'p_access_notes')>500 or length(p_request->>'p_apartment')>30 or length(p_request->>'p_entrance')>30 or length(p_request->>'p_floor')>20 then raise exception 'Занадто довгі примітки';end if;
 if private.irbi_quote_total(p_request->>'p_service',(p_request->>'p_rooms')::integer,p_request->'p_addons') is not null then raise exception 'individual_quote_not_required';end if;
 insert into public.prelaunch_leads(full_name,contact,source,service_code,rooms,marketing_consent,privacy_notice_accepted,idempotency_key)
 values(btrim(p_name),btrim(p_request->>'p_phone'),'individual_quote',p_request->>'p_service',(p_request->>'p_rooms')::integer,false,true,gen_random_uuid()) returning id into new_lead;
 insert into private.irbi_quote_requests(customer_id,request_id,lead_id,full_name,details) values(actor,p_request_id,new_lead,btrim(p_name),p_request);
 return new_lead;
end $$;
revoke all on function public.irbi_customer_quote_request_once(uuid,jsonb,text) from public,anon;
grant execute on function public.irbi_customer_quote_request_once(uuid,jsonb,text) to authenticated;

create or replace function public.irbi_customer_quote_requests()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and role='customer') then raise exception 'customer_required' using errcode='42501';end if;
 return coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at desc,t.id desc) from
 (select q.lead_id as id,q.created_at,q.details,l.processing_status from private.irbi_quote_requests q join public.prelaunch_leads l on l.id=q.lead_id where q.customer_id=auth.uid() order by q.created_at desc,q.lead_id desc limit 100)t),'[]'::jsonb);
end $$;
revoke all on function public.irbi_customer_quote_requests() from public,anon;
grant execute on function public.irbi_customer_quote_requests() to authenticated;
