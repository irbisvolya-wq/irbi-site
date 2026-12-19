begin;
do $test$
declare customer uuid:=gen_random_uuid(); cleaner uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
 booking uuid; request_id uuid:=gen_random_uuid(); msg uuid; photo uuid; object_name text; stamp timestamptz; denied boolean;
begin
 insert into auth.users(id,raw_user_meta_data) values
 (customer,'{"full_name":"IRBI retry rollback customer"}'),(cleaner,'{"full_name":"IRBI retry rollback cleaner"}'),
 (staff,'{"full_name":"IRBI retry rollback coordinator"}'),(outsider,'{"full_name":"IRBI retry rollback outsider"}');
 update public.profiles set role='cleaner' where id=cleaner;
 update public.profiles set role='dispatcher' where id=staff;
 perform set_config('request.jwt.claim.sub',customer::text,true);
 booking:=public.irbi_customer_request_once(gen_random_uuid(),jsonb_build_object('p_service','regular','p_rooms',1,'p_scheduled_at',now()+interval '80 days','p_address','IRBI rollback only retry fixture','p_property_type','apartment','p_bathrooms',1,'p_area_m2',35,'p_phone','+380000000000','p_apartment','','p_entrance','','p_floor','','p_access_notes','','p_frequency','once','p_addons','{}'::jsonb));
 execute 'set local role authenticated';
 msg:=public.irbi_send_booking_message_once(request_id,booking,'Rollback-only message');
 if public.irbi_send_booking_message_once(request_id,booking,'Rollback-only message')<>msg then raise exception 'message retry changed identity';end if;
 if (select count(*) from public.irbi_booking_messages where id=msg)<>1 then raise exception 'message missing';end if;
 denied:=false;begin perform public.irbi_send_booking_message_once(request_id,booking,'Changed');exception when others then denied:=true;end;
 if not denied then raise exception 'changed message accepted';end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 denied:=false;begin perform public.irbi_send_booking_message_once(request_id,booking,'Rollback-only message');exception when others then denied:=true;end;
 if not denied then raise exception 'outsider message accepted';end if;
 perform set_config('request.jwt.claim.sub',staff::text,true);
 request_id:=gen_random_uuid();
 msg:=public.irbi_send_booking_message_once(request_id,booking,'Rollback-only coordinator reply');
 if public.irbi_send_booking_message_once(request_id,booking,'Rollback-only coordinator reply')<>msg then raise exception 'staff retry changed identity';end if;
 execute 'reset role';
 if (select count(*) from public.irbi_notifications where booking_id=booking and body='Rollback-only coordinator reply')<>1 then raise exception 'staff notification duplicated';end if;
 execute 'set local role authenticated';
 perform public.irbi_photo_consent(booking,true);
 select updated_at into stamp from public.bookings where id=booking;
 perform public.irbi_staff_confirm_request(booking,now()+interval '80 days',120,1200,stamp);
 perform public.irbi_staff_action(booking,'assign',cleaner,'Rollback only');
 perform set_config('request.jwt.claim.sub',cleaner::text,true);
 perform public.irbi_staff_action(booking,'accept',null,null);
 perform public.irbi_staff_action(booking,'depart',null,null);
 perform public.irbi_staff_action(booking,'arrive',null,null);
 object_name:=booking::text||'/'||gen_random_uuid()::text||'.jpg';
 denied:=false;begin perform public.irbi_register_photo_once(booking,object_name,'before','Rollback only',null);exception when others then
  if sqlerrm<>'file_not_uploaded' then raise;end if;denied:=true;end;
 if not denied then raise exception 'missing file registered';end if;
 execute 'reset role';
 insert into storage.objects(bucket_id,name) values('irbi-job-photos',object_name);
 execute 'set local role authenticated';
 photo:=public.irbi_register_photo_once(booking,object_name,'before','Rollback only',null);
 if public.irbi_register_photo_once(booking,object_name,'before','Rollback only',null)<>photo then raise exception 'photo retry changed identity';end if;
 if (select count(*) from public.booking_photos where object_path=object_name)<>1 then raise exception 'photo duplicated';end if;
 denied:=false;begin perform public.irbi_register_photo_once(booking,object_name,'after','Changed',null);exception when others then denied:=true;end;
 if not denied then raise exception 'changed photo metadata accepted';end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 denied:=false;begin perform public.irbi_register_photo_once(booking,object_name,'before','Rollback only',null);exception when others then denied:=true;end;
 if not denied then raise exception 'outsider photo accepted';end if;
 execute 'reset role';
 if has_function_privilege('anon','public.irbi_register_photo_once(uuid,text,text,text,uuid)','EXECUTE')
 or has_function_privilege('anon','public.irbi_send_booking_message_once(uuid,uuid,text)','EXECUTE')
 then raise exception 'anon can execute retry endpoints';end if;
end $test$;
rollback;
