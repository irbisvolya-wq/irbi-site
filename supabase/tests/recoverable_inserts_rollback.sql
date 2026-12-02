BEGIN;
DO $test$
DECLARE
 a uuid:=gen_random_uuid();c uuid:=gen_random_uuid();k uuid:=gen_random_uuid();
 item uuid:=gen_random_uuid();movement uuid:=gen_random_uuid();direct uuid:=gen_random_uuid();fixed uuid:=gen_random_uuid();bid uuid;duplicate_seen boolean;
BEGIN
 INSERT INTO auth.users(id,raw_user_meta_data) VALUES(a,'{"full_name":"IRBI rollback recovery admin"}'),(c,'{"full_name":"IRBI rollback recovery customer"}'),(k,'{"full_name":"IRBI rollback recovery cleaner"}');
 UPDATE public.profiles SET role='admin' WHERE id=a;
 UPDATE public.profiles SET role='cleaner' WHERE id=k;
 PERFORM set_config('request.jwt.claim.sub',c::text,true);
 PERFORM set_config('request.jwt.claims',json_build_object('sub',c,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 bid:=public.irbi_customer_request_once(gen_random_uuid(),jsonb_build_object('p_service','regular','p_rooms',1,'p_scheduled_at',now()+interval '70 days','p_address','IRBI rollback recovery booking','p_property_type','apartment','p_bathrooms',1,'p_area_m2',35,'p_phone','+380000000000','p_apartment','','p_entrance','','p_floor','','p_access_notes','','p_frequency','once','p_addons','{}'::jsonb));
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 PERFORM set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);
 INSERT INTO public.inventory_items(id,name,category,unit,unit_cost,reorder_level) VALUES(item,'IRBI rollback receipt item','chemical','ml',10,0);
 INSERT INTO public.inventory_movements(id,item_id,movement_type,quantity,purchase_unit_price,recorded_by) VALUES(movement,item,'purchase',10,10,a);
 duplicate_seen:=false;
 BEGIN INSERT INTO public.inventory_movements(id,item_id,movement_type,quantity,purchase_unit_price,recorded_by) VALUES(movement,item,'purchase',10,10,a);EXCEPTION WHEN unique_violation THEN duplicate_seen:=true;END;
 IF NOT duplicate_seen OR (SELECT count(*) FROM public.inventory_movements WHERE id=movement)<>1 THEN RAISE EXCEPTION 'Inventory duplicate or invisible receipt';END IF;
 IF (SELECT balance FROM public.irbi_inventory_balance WHERE id=item)<>10 THEN RAISE EXCEPTION 'Stock was counted twice';END IF;
 INSERT INTO public.booking_expenses(id,booking_id,category,amount,description,recorded_by) VALUES(direct,bid,'transport',50,'IRBI rollback transport',a);
 duplicate_seen:=false;
 BEGIN INSERT INTO public.booking_expenses(id,booking_id,category,amount,description,recorded_by) VALUES(direct,bid,'transport',50,'IRBI rollback transport',a);EXCEPTION WHEN unique_violation THEN duplicate_seen:=true;END;
 IF NOT duplicate_seen OR (SELECT count(*) FROM public.booking_expenses WHERE id=direct)<>1 THEN RAISE EXCEPTION 'Direct expense duplicate or invisible receipt';END IF;
 INSERT INTO public.operating_expenses(id,expense_date,category,amount,description,recorded_by) VALUES(fixed,current_date,'other',100,'IRBI rollback fixed expense',a);
 duplicate_seen:=false;
 BEGIN INSERT INTO public.operating_expenses(id,expense_date,category,amount,description,recorded_by) VALUES(fixed,current_date,'other',100,'IRBI rollback fixed expense',a);EXCEPTION WHEN unique_violation THEN duplicate_seen:=true;END;
 IF NOT duplicate_seen OR (SELECT count(*) FROM public.operating_expenses WHERE id=fixed)<>1 THEN RAISE EXCEPTION 'Operating expense duplicate or invisible receipt';END IF;
 PERFORM set_config('request.jwt.claim.sub',k::text,true);
 IF EXISTS(SELECT 1 FROM public.booking_expenses WHERE id=direct) OR EXISTS(SELECT 1 FROM public.operating_expenses WHERE id=fixed) THEN RAISE EXCEPTION 'Cleaner reads admin expenses';END IF;
 RESET ROLE;
END $test$;
SELECT 'PASS: stable write IDs, stock counted once, expense receipts visible to admin and hidden from cleaner' AS result;
ROLLBACK;
