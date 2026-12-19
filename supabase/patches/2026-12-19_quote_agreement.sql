-- Each proposal is an immutable set of terms. State transitions share the lead row lock.
create table private.irbi_quote_offers(
 id uuid primary key default gen_random_uuid(),
 revision bigint generated always as identity unique,
 lead_id uuid not null references public.prelaunch_leads(id),
 actor uuid not null references public.profiles(id),
 request_id uuid not null,
 request_payload jsonb not null,
 amount numeric not null check(amount between 1 and 1000000 and amount=round(amount,2)),
 scheduled_at timestamptz not null,
 duration_minutes integer not null check(duration_minutes between 30 and 1440),
 scope text not null check(length(scope) between 10 and 2000),
 expires_at timestamptz not null,
 created_at timestamptz not null default clock_timestamp(),
 state text not null default 'offered' check(state in ('offered','superseded','accepted')),
 accepted_at timestamptz,
 booking_id uuid unique references public.bookings(id),
 unique(actor,request_id),
 check((state='accepted')=(booking_id is not null and accepted_at is not null))
);
create unique index irbi_quote_one_active on private.irbi_quote_offers(lead_id) where state='offered';
create unique index irbi_quote_one_accepted on private.irbi_quote_offers(lead_id) where state='accepted';
create index irbi_quote_latest on private.irbi_quote_offers(lead_id,revision desc);
alter table private.irbi_quote_offers enable row level security;
revoke all on private.irbi_quote_offers from public,anon,authenticated;

create function private.irbi_quote_offer_snapshot(p_lead uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',id,'amount',amount,'scheduled_at',scheduled_at,'duration_minutes',duration_minutes,
 'scope',scope,'expires_at',expires_at,'created_at',created_at,'state',state,'accepted_at',accepted_at,'booking_id',booking_id)
 from private.irbi_quote_offers where lead_id=p_lead order by revision desc limit 1
$$;
revoke all on function private.irbi_quote_offer_snapshot(uuid) from public,anon,authenticated;

create function public.irbi_propose_quote(p_request uuid,p_lead uuid,p_expected_updated_at timestamptz,p_amount numeric,p_scheduled_at timestamptz,p_duration integer,p_scope text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=auth.uid();actor_role text;l public.prelaunch_leads;previous private.irbi_quote_offers;payload jsonb;offer_id uuid;
begin
 select role into actor_role from public.profiles where id=actor_id;
 if actor_id is null or actor_role is null or actor_role not in ('admin','dispatcher') then raise exception 'staff_required' using errcode='42501';end if;
 if p_request is null or p_lead is null or p_expected_updated_at is null then raise exception 'invalid_quote_offer';end if;
 payload:=jsonb_build_object('lead',p_lead,'version',p_expected_updated_at,'amount',p_amount,'scheduled_at',p_scheduled_at,'duration',p_duration,'scope',btrim(p_scope));
 perform pg_advisory_xact_lock(hashtextextended('quote-offer:'||actor_id::text||':'||p_request::text,0));
 select * into previous from private.irbi_quote_offers where actor=actor_id and request_id=p_request;
 if found then
  if previous.request_payload is distinct from payload then raise exception 'quote_attempt_changed';end if;
  return previous.id;
 end if;
 if p_amount is null or p_amount::text in ('NaN','Infinity','-Infinity') or p_amount not between 1 and 1000000 or p_amount<>round(p_amount,2)
 or p_duration is null or p_duration not between 30 and 1440 or length(btrim(coalesce(p_scope,''))) not between 10 and 2000
 or p_scheduled_at is null or not isfinite(p_scheduled_at) or p_scheduled_at<=now()+interval '12 hours' or p_scheduled_at>now()+interval '90 days' then raise exception 'invalid_quote_offer';end if;
 select * into l from public.prelaunch_leads where id=p_lead for update;
 if not found or not exists(select 1 from private.irbi_quote_requests where lead_id=p_lead) then raise exception 'quote_not_found';end if;
 if l.processing_updated_at is distinct from p_expected_updated_at then raise exception 'lead_changed';end if;
 if l.processing_owner is null or l.processing_status<>'in_progress' then raise exception 'take_first';end if;
 if l.processing_owner<>actor_id and actor_role<>'admin' then raise exception 'lead_owned';end if;
 if exists(select 1 from private.irbi_quote_offers where lead_id=p_lead and state='accepted') then raise exception 'quote_already_accepted';end if;
 update private.irbi_quote_offers set state='superseded' where lead_id=p_lead and state='offered';
 insert into private.irbi_quote_offers(lead_id,actor,request_id,request_payload,amount,scheduled_at,duration_minutes,scope,expires_at)
 values(p_lead,actor_id,p_request,payload,p_amount,p_scheduled_at,p_duration,btrim(p_scope),least(now()+interval '7 days',p_scheduled_at-interval '12 hours')) returning id into offer_id;
 update public.prelaunch_leads set processing_updated_at=greatest(clock_timestamp(),l.processing_updated_at+interval '1 microsecond') where id=p_lead;
 return offer_id;
end $$;
revoke all on function public.irbi_propose_quote(uuid,uuid,timestamptz,numeric,timestamptz,integer,text) from public,anon;
grant execute on function public.irbi_propose_quote(uuid,uuid,timestamptz,numeric,timestamptz,integer,text) to authenticated;

create function public.irbi_accept_quote(p_offer uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=auth.uid();lead uuid;l public.prelaunch_leads;q private.irbi_quote_requests;o private.irbi_quote_offers;d jsonb;new_booking uuid;
begin
 if actor_id is null or not exists(select 1 from public.profiles where id=actor_id and role='customer') then raise exception 'customer_required' using errcode='42501';end if;
 select f.lead_id into lead from private.irbi_quote_offers f join private.irbi_quote_requests r on r.lead_id=f.lead_id where f.id=p_offer and r.customer_id=actor_id;
 if lead is null then raise exception 'quote_not_found' using errcode='42501';end if;
 select * into l from public.prelaunch_leads where id=lead for update;
 select * into o from private.irbi_quote_offers where id=p_offer;
 select * into q from private.irbi_quote_requests where lead_id=lead and customer_id=actor_id;
 if o.state='accepted' then return o.booking_id;end if;
 if o.state<>'offered' then raise exception 'quote_superseded';end if;
 if l.processing_status<>'in_progress' then raise exception 'quote_closed';end if;
 if o.expires_at<=now() or o.scheduled_at<=now()+interval '12 hours' then raise exception 'quote_expired';end if;
 d:=q.details;
 insert into public.bookings(customer_id,status,scheduled_at,duration_minutes,frequency,service_type,property_type,rooms,bathrooms,area_m2,address,apartment,entrance,floor,access_notes,contact_phone,subtotal,discount,total,cleaning_features)
 values(actor_id,'confirmed',o.scheduled_at,o.duration_minutes,d->>'p_frequency',d->>'p_service',d->>'p_property_type',(d->>'p_rooms')::integer,(d->>'p_bathrooms')::integer,(d->>'p_area_m2')::numeric,btrim(d->>'p_address'),nullif(btrim(d->>'p_apartment'),''),nullif(btrim(d->>'p_entrance'),''),nullif(btrim(d->>'p_floor'),''),nullif(btrim(d->>'p_access_notes'),''),btrim(d->>'p_phone'),o.amount,0,o.amount,
 jsonb_build_object('requested_addons',d->'p_addons','quote_is_preliminary',false,'individual_quote_id',lead,'quote_offer_id',o.id,'agreed_scope',o.scope,'customer_agreed_at',clock_timestamp())) returning id into new_booking;
 update private.irbi_quote_offers set state='accepted',booking_id=new_booking,accepted_at=clock_timestamp() where id=o.id;
 update public.prelaunch_leads set processing_status='closed',processing_updated_at=greatest(clock_timestamp(),l.processing_updated_at+interval '1 microsecond') where id=lead;
 return new_booking;
end $$;
revoke all on function public.irbi_accept_quote(uuid) from public,anon;
grant execute on function public.irbi_accept_quote(uuid) to authenticated;

create or replace function public.irbi_customer_quote_requests()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and role='customer') then raise exception 'customer_required' using errcode='42501';end if;
 return coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at desc,t.id desc) from
 (select q.lead_id as id,q.created_at,q.details,l.processing_status,private.irbi_quote_offer_snapshot(q.lead_id) as quote_offer from private.irbi_quote_requests q join public.prelaunch_leads l on l.id=q.lead_id where q.customer_id=auth.uid() order by q.created_at desc,q.lead_id desc limit 100)t),'[]'::jsonb);
end $$;

CREATE OR REPLACE FUNCTION public.irbi_prelaunch_inbox(p_status text DEFAULT 'all'::text, p_after_created_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_after_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE items jsonb;counts jsonb;more boolean;cursor jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND role IN ('admin','dispatcher')) THEN RAISE EXCEPTION 'staff_required' USING ERRCODE='42501';END IF;
 IF p_status IS NULL OR p_status NOT IN ('all','new','in_progress','notified','closed') OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100
 OR (p_after_created_at IS NULL)<>(p_after_id IS NULL) OR (p_after_created_at IS NOT NULL AND NOT isfinite(p_after_created_at)) THEN RAISE EXCEPTION 'invalid_page';END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY page.created_at,page.id),'[]'::jsonb) INTO items FROM (
  SELECT l.id,l.created_at,l.full_name,l.contact,l.service_code,l.rooms,l.marketing_consent,l.privacy_notice_accepted,l.sync_status,
   l.processing_status,l.processing_owner,l.processing_note,l.processing_updated_at,l.processing_notified_at,p.full_name AS owner_name,q.details AS request_details,private.irbi_quote_offer_snapshot(l.id) AS quote_offer
  FROM public.prelaunch_leads l LEFT JOIN public.profiles p ON p.id=l.processing_owner LEFT JOIN private.irbi_quote_requests q ON q.lead_id=l.id
  WHERE (p_status='all' OR l.processing_status=p_status)
   AND (p_after_id IS NULL OR (l.created_at,l.id)>(p_after_created_at,p_after_id))
  ORDER BY l.created_at,l.id LIMIT p_limit+1
 )page;
 more:=jsonb_array_length(items)>p_limit;
 IF more THEN items:=items-p_limit;END IF;
 IF more THEN cursor:=jsonb_build_object('created_at',items->(jsonb_array_length(items)-1)->>'created_at','id',items->(jsonb_array_length(items)-1)->>'id');END IF;
 SELECT coalesce(jsonb_object_agg(processing_status,n),'{}'::jsonb) INTO counts FROM (SELECT processing_status,count(*) AS n FROM public.prelaunch_leads GROUP BY processing_status)c;
 RETURN jsonb_build_object('items',items,'counts',counts,'has_more',more,'next_cursor',cursor);
END $function$;
