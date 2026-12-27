-- Prepared channel; no outgoing traffic until explicitly enabled after bot setup.
alter table public.notification_outbox drop constraint notification_outbox_channel_check;
alter table public.notification_outbox add constraint notification_outbox_channel_check check(channel in ('push','email','sms','in_app','telegram'));
alter table public.notification_outbox drop constraint notification_outbox_status_check;
alter table public.notification_outbox add constraint notification_outbox_status_check check(status in ('pending','processing','sent','failed','cancelled','uncertain'));
alter table public.notification_outbox add column attempt_started_at timestamptz,add column provider_message_id text;
create index irbi_telegram_pending on public.notification_outbox(scheduled_at,id) where channel='telegram' and status='pending';
create table private.irbi_telegram_settings(singleton boolean primary key default true check(singleton),enabled boolean not null default false);
alter table private.irbi_telegram_settings enable row level security;
revoke all on private.irbi_telegram_settings from public,anon,authenticated;
insert into private.irbi_telegram_settings(singleton,enabled) values(true,false);
do $$begin
 if not exists(select 1 from vault.secrets where name='irbi_telegram_worker_token') then
  perform vault.create_secret(gen_random_uuid()::text||gen_random_uuid()::text,'irbi_telegram_worker_token','Server-only coordinator notification worker');
 end if;
end $$;

create function private.irbi_queue_coordinator_event() returns trigger language plpgsql security definer set search_path='' as $$
declare event text;booking uuid;source_id uuid;recipient uuid;
begin
 if not exists(select 1 from private.irbi_telegram_settings where singleton and enabled) then return new;end if;
 if tg_table_name='bookings' then
  if new.status<>'pending' then return new;end if;event:='booking_received';booking:=new.id;source_id:=new.id;
 elsif tg_table_name='irbi_booking_reports' then event:='change_report';booking:=new.booking_id;source_id:=new.id;
 elsif tg_table_name='irbi_booking_amendments' then
  if new.state is not distinct from old.state or new.state not in ('accepted','declined') then return new;end if;
  event:='amendment_'||new.state;booking:=new.booking_id;source_id:=new.id;
 elsif tg_table_name='prelaunch_leads' then event:='lead_received';source_id:=new.id;
 else return new;end if;
 select id into recipient from public.profiles where role in ('dispatcher','admin') order by (role='dispatcher') desc,created_at,id limit 1;
 if recipient is null then return new;end if;
 insert into public.notification_outbox(recipient_id,booking_id,event_type,channel,payload,idempotency_key)
 values(recipient,booking,event,'telegram',jsonb_strip_nulls(jsonb_build_object('event',event,'booking_id',booking)),'irbi:telegram:'||event||':'||source_id::text)
 on conflict(idempotency_key) do nothing;
 return new;
end $$;
revoke all on function private.irbi_queue_coordinator_event() from public,anon,authenticated;
create trigger irbi_telegram_new_booking after insert on public.bookings for each row execute function private.irbi_queue_coordinator_event();
create trigger irbi_telegram_change_report after insert on private.irbi_booking_reports for each row execute function private.irbi_queue_coordinator_event();
create trigger irbi_telegram_amendment_decision after update of state on private.irbi_booking_amendments for each row execute function private.irbi_queue_coordinator_event();
create trigger irbi_telegram_new_lead after insert on public.prelaunch_leads for each row execute function private.irbi_queue_coordinator_event();

do $$declare job bigint;begin
 select cron.schedule('irbi-telegram-coordinator-send','* * * * *',$job$
  select net.http_post(url:='https://xcfbzlyososeetbnrvhf.supabase.co/functions/v1/irbi-telegram-send',headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='irbi_telegram_worker_token')),body:='{}'::jsonb,timeout_milliseconds:=50000);
 $job$) into job;
 perform cron.alter_job(job,active:=false);
end $$;

create or replace function public.irbi_integration_status() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and role='admin') then raise exception 'admin_required' using errcode='42501';end if;
 return jsonb_build_object(
 'checked_at',now(),
 'crm',(select jsonb_build_object('last_started_at',h.last_started_at,'last_finished_at',h.last_finished_at,'last_success_at',h.last_success_at,'failures',h.failures,'has_error',h.last_error is not null) from private.irbi_crm_sync_health h where h.singleton),
 'entities',coalesce((select jsonb_agg(t) from (select source_kind,phase,count(*) as count from private.irbi_hubspot_entity_links group by source_kind,phase order by source_kind,phase)t),'[]'::jsonb),
 'leads',coalesce((select jsonb_agg(t) from (select sync_status,count(*) as count from public.prelaunch_leads group by sync_status order by sync_status)t),'[]'::jsonb),
 'deliveries',coalesce((select jsonb_agg(t) from (select channel,status,count(*) as count from public.notification_outbox group by channel,status order by channel,status)t),'[]'::jsonb),
 'telegram',jsonb_build_object('enabled',coalesce((select enabled from private.irbi_telegram_settings where singleton),false)),
 'jobs',coalesce((select jsonb_agg(t) from (select jobname,schedule,active from cron.job where jobname in ('irbi-hubspot-prelaunch-sync','irbi-crm-sync-monitor','irbi-telegram-coordinator-send') order by jobname)t),'[]'::jsonb));
end $$;
revoke all on function public.irbi_integration_status() from public,anon,authenticated;
grant execute on function public.irbi_integration_status() to authenticated;
