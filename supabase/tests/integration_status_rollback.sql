begin;
do $test$
declare customer uuid:=gen_random_uuid();cleaner uuid:=gen_random_uuid();dispatcher uuid:=gen_random_uuid();admin_user uuid:=gen_random_uuid();actor uuid;denied boolean;snapshot jsonb;
begin
 insert into auth.users(id,raw_user_meta_data) values(customer,'{"full_name":"IRBI integration rollback customer"}'),(cleaner,'{"full_name":"IRBI integration rollback cleaner"}'),(dispatcher,'{"full_name":"IRBI integration rollback dispatcher"}'),(admin_user,'{"full_name":"IRBI integration rollback admin"}');
 update public.profiles set role='cleaner' where id=cleaner;
 update public.profiles set role='dispatcher' where id=dispatcher;
 update public.profiles set role='admin' where id=admin_user;
 execute 'set local role authenticated';
 foreach actor in array array[customer,cleaner,dispatcher] loop
  perform set_config('request.jwt.claim.sub',actor::text,true);
  denied:=false;begin perform public.irbi_integration_status();exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'non-admin reads integration status';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',admin_user::text,true);
 snapshot:=public.irbi_integration_status();
 if jsonb_typeof(snapshot->'entities')<>'array' or jsonb_typeof(snapshot->'jobs')<>'array' or not snapshot ? 'checked_at' then raise exception 'invalid status shape';end if;
 if snapshot::text ~* 'decrypted_secret|authorization|access_token|@|object_path' then raise exception 'sensitive fields in administrative projection';end if;
 execute 'reset role';
 if has_function_privilege('anon','public.irbi_integration_status()','EXECUTE') then raise exception 'anon can read integration status';end if;
end $test$;
rollback;
