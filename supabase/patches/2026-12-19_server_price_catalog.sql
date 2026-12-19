create table private.irbi_price_catalog(
 singleton boolean primary key default true check(singleton),
 catalog jsonb not null check(jsonb_typeof(catalog)='object'),
 updated_at timestamptz not null default now()
);
alter table private.irbi_price_catalog enable row level security;
revoke all on private.irbi_price_catalog from public,anon,authenticated;
insert into private.irbi_price_catalog(catalog) values($catalog$
{"version":1,"currency":"UAH","services":{"regular":{"name":"Підтримувальне","prices":{"1":1200,"2":1500,"3":1800,"4":2200}},"general":{"name":"Генеральне","prices":{"1":2500,"2":3200,"3":3900,"4":4700}},"move":{"name":"Заселення / виселення","prices":{"1":2900,"2":3700,"3":4500,"4":5400}},"repair":{"name":"Після ремонту","prices":{"1":3000,"2":4000,"3":5000,"4":null}}},"addons":{"balcony":300,"fridge":250,"oven":300,"cabinets":300}}
$catalog$::jsonb);

create or replace function public.irbi_public_price_catalog()
returns jsonb language sql stable security definer set search_path='' as $$
 select catalog from private.irbi_price_catalog where singleton
$$;
revoke all on function public.irbi_public_price_catalog() from public;
grant execute on function public.irbi_public_price_catalog() to anon,authenticated;

create or replace function private.irbi_quote_total(p_service text,p_rooms integer,p_addons jsonb)
returns numeric language plpgsql stable set search_path='' as $$
declare catalog jsonb;base numeric;extra numeric:=0;addon text;
begin
 select c.catalog into catalog from private.irbi_price_catalog c where singleton;
 if catalog is null then raise exception 'price_catalog_unavailable';end if;
 if p_service is null or not (catalog->'services') ? p_service or p_rooms is null or p_rooms not between 1 and 4
 then raise exception 'Некоректна послуга або кількість кімнат';end if;
 if p_addons is null or jsonb_typeof(p_addons)<>'object' then raise exception 'Некоректні додаткові роботи';end if;
 for addon in select jsonb_object_keys(p_addons) loop
  if not (catalog->'addons') ? addon or jsonb_typeof(p_addons->addon)<>'boolean' then raise exception 'Некоректна додаткова робота';end if;
  if p_addons->>addon='true' and not (p_service='move' and addon='balcony') then extra:=extra+(catalog->'addons'->>addon)::numeric;end if;
 end loop;
 base:=(catalog#>>array['services',p_service,'prices',p_rooms::text])::numeric;
 if base is null then return null;end if;
 return base+extra;
end $$;
revoke all on function private.irbi_quote_total(text,integer,jsonb) from public,anon,authenticated;
