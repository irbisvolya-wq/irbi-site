CREATE OR REPLACE FUNCTION public.irbi_customer_request(p_service text, p_rooms integer, p_scheduled_at timestamp with time zone, p_address text, p_property_type text, p_bathrooms integer, p_area_m2 numeric, p_phone text, p_apartment text, p_entrance text, p_floor text, p_access_notes text, p_frequency text, p_addons jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 actor uuid:=(select auth.uid());
 base numeric;
 extra numeric:=0;
 total_quote numeric;
 new_id uuid;
 feature jsonb:='{}'::jsonb;
 addon text;
begin
 if actor is null or not exists (select 1 from public.profiles where id=actor and role='customer')
 then raise exception 'Увійдіть у клієнтський кабінет'; end if;
 if p_service not in ('regular','general','move','repair') or p_rooms not between 1 and 4 then
  raise exception 'Некоректна послуга або кількість кімнат';end if;
 if p_property_type not in ('apartment','house','office','other') then
  raise exception 'Вкажіть тип приміщення';end if;
 if p_bathrooms is null or p_bathrooms not between 1 and 8 then raise exception 'Некоректна кількість санвузлів';end if;
 if p_area_m2 is null or p_area_m2<10 or p_area_m2>1500 then raise exception 'Некоректна площа';end if;
 if length(btrim(coalesce(p_address,''))) not between 8 and 250 then raise exception 'Вкажіть повну адресу';end if;
 if length(btrim(coalesce(p_phone,''))) not between 9 and 24 then raise exception 'Вкажіть контактний номер телефону';end if;
 if p_scheduled_at is null or p_scheduled_at < now()+interval '12 hours' or p_scheduled_at > now()+interval '90 days' then
  raise exception 'Оберіть час від 12 годин до 90 днів наперед';end if;
 if p_frequency not in ('once','weekly','biweekly','monthly') then raise exception 'Некоректна періодичність';end if;
 if length(coalesce(p_access_notes,''))>500
 or length(coalesce(p_apartment,''))>30 or length(coalesce(p_floor,''))>20 or length(coalesce(p_entrance,''))>30
 then raise exception 'Занадто довгі примітки';end if;
 if p_addons is null or jsonb_typeof(p_addons)<>'object' then raise exception 'Некоректні додаткові роботи';end if;
 for addon in select jsonb_object_keys(p_addons) loop
  if addon not in ('balcony','fridge','oven','cabinets') or jsonb_typeof(p_addons->addon)<>'boolean' then
   raise exception 'Некоректна додаткова робота';end if;
 end loop;
 total_quote:=private.irbi_quote_total(p_service,p_rooms,p_addons);
 if total_quote is null then raise exception 'Для цього обсягу потрібен індивідуальний розрахунок. Залиште заявку через форму на головній';end if;
 feature:=jsonb_build_object('requested_addons',p_addons,'quote_is_preliminary',true);
 insert into public.bookings (
 customer_id,status,scheduled_at,frequency,service_type,property_type,rooms,
 bathrooms,area_m2,address,apartment,entrance,floor,access_notes,contact_phone,
 subtotal,discount,total,cleaning_features
 ) values (
 actor,'pending',p_scheduled_at,p_frequency,p_service,p_property_type,p_rooms,
 p_bathrooms,p_area_m2,btrim(p_address),nullif(btrim(p_apartment),''),
 nullif(btrim(p_entrance),''),nullif(btrim(p_floor),''),nullif(btrim(p_access_notes),''),
 btrim(p_phone),total_quote,0,total_quote,feature
 ) returning id into new_id;
 return new_id;
end $function$;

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
   l.processing_status,l.processing_owner,l.processing_note,l.processing_updated_at,l.processing_notified_at,p.full_name AS owner_name,q.details AS request_details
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
