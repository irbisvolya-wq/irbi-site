begin;
do $test$
declare customer uuid:=gen_random_uuid();outsider uuid:=gen_random_uuid();staff uuid:=gen_random_uuid();request_id uuid:=gen_random_uuid();quote_id uuid;booking uuid;payload jsonb;quotes jsonb;inbox jsonb;denied boolean;before_count integer;service text;rooms integer;mask integer;base numeric;expected numeric;extra_args jsonb;catalog jsonb;
begin
 catalog:=public.irbi_public_price_catalog();
 foreach service in array array['regular','general','move','repair'] loop
  for rooms in 1..4 loop
   for mask in 0..15 loop
    extra_args:=jsonb_build_object('balcony',(mask&1)<>0,'fridge',(mask&2)<>0,'oven',(mask&4)<>0,'cabinets',(mask&8)<>0);
    base:=(catalog#>>array['services',service,'prices',rooms::text])::numeric;
    expected:=base+case when (mask&1)<>0 and service<>'move' then (catalog#>>'{addons,balcony}')::numeric else 0 end
     +case when (mask&2)<>0 then (catalog#>>'{addons,fridge}')::numeric else 0 end
     +case when (mask&4)<>0 then (catalog#>>'{addons,oven}')::numeric else 0 end
     +case when (mask&8)<>0 then (catalog#>>'{addons,cabinets}')::numeric else 0 end;
    if private.irbi_quote_total(service,rooms,extra_args) is distinct from expected then raise exception 'catalog combination mismatch';end if;
   end loop;
  end loop;
 end loop;
 insert into auth.users(id,raw_user_meta_data) values(customer,'{"full_name":"IRBI catalog rollback customer"}'),(outsider,'{"full_name":"IRBI catalog rollback outsider"}'),(staff,'{"full_name":"IRBI catalog rollback dispatcher"}');
 update public.profiles set role='dispatcher' where id=staff;
 perform set_config('request.jwt.claim.sub',customer::text,true);
 execute 'set local role authenticated';
 payload:=jsonb_build_object('p_service','repair','p_rooms',4,'p_scheduled_at',now()+interval '80 days','p_address','IRBI rollback full quote address','p_property_type','apartment','p_bathrooms',2,'p_area_m2',100,'p_phone','+380000000000','p_apartment','7','p_entrance','2','p_floor','3','p_access_notes','Rollback quote wishes','p_frequency','once','p_addons','{"oven":true}'::jsonb);
 select count(*) into before_count from public.bookings;
 quote_id:=public.irbi_customer_quote_request_once(request_id,payload,'IRBI test customer');
 if public.irbi_customer_quote_request_once(request_id,payload,'IRBI test customer')<>quote_id then raise exception 'quote duplicate';end if;
 if (select count(*) from public.bookings)<>before_count then raise exception 'quote fabricated a booking';end if;
 quotes:=public.irbi_customer_quote_requests();
 if not exists(select 1 from jsonb_array_elements(quotes) q where q->>'id'=quote_id::text and q->'details'=payload) then raise exception 'quote details lost';end if;
 denied:=false;begin perform public.irbi_customer_quote_request_once(request_id,payload||'{"p_area_m2":110}','IRBI test customer');exception when others then denied:=true;end;
 if not denied then raise exception 'changed quote retry accepted';end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 if exists(select 1 from jsonb_array_elements(public.irbi_customer_quote_requests()) q where q->>'id'=quote_id::text) then raise exception 'other customer reads quote';end if;
 denied:=false;begin perform public.irbi_prelaunch_inbox();exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'customer reads staff inbox';end if;
 perform set_config('request.jwt.claim.sub',staff::text,true);
 inbox:=public.irbi_prelaunch_inbox('all',null,null,100);
 if not exists(select 1 from jsonb_array_elements(inbox->'items') q where q->>'id'=quote_id::text and q->'request_details'=payload) then raise exception 'staff quote details missing';end if;
 execute 'reset role';
 if not exists(select 1 from public.prelaunch_leads where id=quote_id and estimated_price is null and marketing_consent=false and privacy_notice_accepted=true) then raise exception 'quote price or consent wrong';end if;
 update private.irbi_price_catalog pc set catalog=jsonb_set(pc.catalog,'{services,regular,prices,1}','1350') where singleton;
 perform set_config('request.jwt.claim.sub',customer::text,true);
 execute 'set local role authenticated';
 if (public.irbi_public_price_catalog()#>>'{services,regular,prices,1}')::numeric<>1350 then raise exception 'public price catalog stale';end if;
 payload:=payload||'{"p_service":"regular","p_rooms":1,"p_addons":{"balcony":false,"fridge":false,"oven":false,"cabinets":false}}';
 booking:=public.irbi_customer_request_once(gen_random_uuid(),payload);
 if (select total from public.bookings where id=booking)<>1350 then raise exception 'booking ignored server catalog';end if;
 denied:=false;begin perform public.irbi_customer_quote_request_once(gen_random_uuid(),payload,'IRBI test customer');exception when others then denied:=true;end;
 if not denied then raise exception 'priced request sent as individual quote';end if;
 execute 'reset role';
 execute 'set local role anon';
 if public.irbi_public_price_catalog()->>'currency'<>'UAH' then raise exception 'public catalog unavailable';end if;
 execute 'reset role';
 if has_function_privilege('anon','public.irbi_customer_quote_request_once(uuid,jsonb,text)','EXECUTE') then raise exception 'anon can submit private quote';end if;
end $test$;
rollback;
