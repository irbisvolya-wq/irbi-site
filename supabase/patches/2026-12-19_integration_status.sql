-- Administrative, read-only projection. No tokens, contacts or outbox payloads.
create or replace function public.irbi_integration_status()
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and role='admin')
 then raise exception 'admin_required' using errcode='42501';end if;
 return jsonb_build_object(
  'checked_at',now(),
  'crm',(select jsonb_build_object('last_started_at',h.last_started_at,'last_finished_at',h.last_finished_at,
   'last_success_at',h.last_success_at,'failures',h.failures,'has_error',h.last_error is not null)
   from private.irbi_crm_sync_health h where h.singleton),
  'entities',coalesce((select jsonb_agg(t) from
   (select source_kind,phase,count(*) as count from private.irbi_hubspot_entity_links group by source_kind,phase order by source_kind,phase)t),'[]'::jsonb),
  'leads',coalesce((select jsonb_agg(t) from
   (select sync_status,count(*) as count from public.prelaunch_leads group by sync_status order by sync_status)t),'[]'::jsonb),
  'deliveries',coalesce((select jsonb_agg(t) from
   (select channel,status,count(*) as count from public.notification_outbox group by channel,status order by channel,status)t),'[]'::jsonb),
  'jobs',coalesce((select jsonb_agg(t) from
   (select jobname,schedule,active from cron.job where jobname in ('irbi-hubspot-prelaunch-sync','irbi-crm-sync-monitor') order by jobname)t),'[]'::jsonb)
 );
end $$;
revoke all on function public.irbi_integration_status() from public,anon;
grant execute on function public.irbi_integration_status() to authenticated;
