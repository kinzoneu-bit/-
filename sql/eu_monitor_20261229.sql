begin;
create table public.eu_monitor_feed(
 kind text not null, report_day date not null, revision int not null,
 received_at timestamptz not null default now(), items jsonb not null,
 primary key(kind,report_day,revision)
);
create table public.eu_monitor_key(id int primary key check(id=1), fingerprint bytea not null);
create table public.eu_monitor_scope(asin text primary key, own boolean not null);
alter table public.eu_monitor_feed enable row level security;
alter table public.eu_monitor_key enable row level security;
alter table public.eu_monitor_scope enable row level security;
revoke all on public.eu_monitor_feed, public.eu_monitor_key, public.eu_monitor_scope from public, anon, authenticated;
grant select on public.eu_monitor_feed to authenticated;
create policy eu_feed_read on public.eu_monitor_feed for select to authenticated
 using (exists(select 1 from public.user_profiles where user_id=auth.uid() and role in ('admin','fr','cd_promotion','cd_link','cd_supplier','cd_procurement')));
create function public.eu_monitor_receive(batch jsonb) returns jsonb
language plpgsql security definer set search_path=''
as $$
declare
 token text:=current_setting('request.headers',true)::jsonb->>'x-monitor-key';
 k text:=batch->>'kind'; d date; v integer; n integer; r jsonb; normalized jsonb;
 current_day_fr date:=(now() at time zone 'Europe/Paris')::date;
begin
 if token is null or not exists(select 1 from public.eu_monitor_key where id=1 and fingerprint=extensions.digest(token,'sha256')) then
  return '{"error":"unauthorized"}'::jsonb;
 end if;
 if batch='{"kind":"probe"}'::jsonb then return '{"ok":true,"probe":true,"stored":0}'::jsonb; end if;
 if k is null or k not in ('daily','organic') or (batch->>'date') is null or (batch->>'date') !~ '^\d{4}-\d{2}-\d{2}$'
 or batch ? 'demo' or jsonb_typeof(batch->'items') is distinct from 'array' or octet_length(batch::text)>300000 then
  return '{"error":"invalid_batch"}'::jsonb;
 end if;
 d:=(batch->>'date')::date;v:=coalesce((batch->>'revision')::int,1);n:=jsonb_array_length(batch->'items');
 if d not between current_day_fr-14 and current_day_fr or v not between 1 and 20 or n not between 1 and 300 then return '{"error":"invalid_range"}'::jsonb;end if;
 for r in select value from jsonb_array_elements(batch->'items') loop
  if jsonb_typeof(r)<>'object' or r ? 'demo' or r->>'site' is distinct from 'amazon.fr'
   or not exists(select 1 from public.eu_monitor_scope s where s.asin=r->>'asin' and (s.own or k='daily'))
   or (r ? 'date' and r->>'date' is distinct from d::text)
   or coalesce(r->>'observed_at','') !~ 'T.*(Z|[+-][0-9]{2}:[0-9]{2})$'
   or ((r->>'observed_at')::timestamptz at time zone 'Europe/Paris')::date<>d
   or octet_length(r::text)>5000 then return '{"error":"invalid_identity_or_time"}'::jsonb;end if;
  if k='daily' then
   if coalesce(r->>'page','') not in ('ok','http_404','unknown','blocked','skipped')
    or coalesce(r->>'return_state','') not in ('present','absent','unknown')
    or coalesce(r->>'purchase_state','') not in ('present','absent','unknown')
    or coalesce(r->>'availability','') not in ('available','unavailable','no_offer','unknown')
    or (r->>'page'<>'ok' and (r->>'return_state'<>'unknown' or r->>'purchase_state'<>'unknown' or r->>'availability'<>'unknown'))
    or (r->>'stars' is not null and (r->>'stars') !~ '^[1-5](\.[0-9])?$') or (r->>'stars')::numeric>5
    or (r->>'ratings' is not null and (r->>'ratings') !~ '^[0-9]{1,9}$')
   then return '{"error":"invalid_daily"}'::jsonb;end if;
  else
   if length(trim(coalesce(r->>'keyword',''))) not between 1 and 180 or coalesce(r->>'state','') not in ('found','not_found','unknown')
   or coalesce((r->>'depth')::int,0) not between 1 and 500
   or (r->>'state'='found' and coalesce((r->>'rank')::int,0) not between 1 and (r->>'depth')::int)
   or (r->>'state'<>'found' and r->>'rank' is not null) then return '{"error":"invalid_organic"}'::jsonb;end if;
  end if;
 end loop;
 if n<>(select count(distinct (value->>'asin',case when k='organic' then lower(trim(value->>'keyword')) else '' end)) from jsonb_array_elements(batch->'items')) then return '{"error":"duplicate_item"}'::jsonb;end if;
 select jsonb_agg(value order by value->>'asin',value->>'keyword') into normalized from jsonb_array_elements(batch->'items');
 insert into public.eu_monitor_feed(kind,report_day,revision,items) values(k,d,v,normalized) on conflict do nothing;
 if not found then
  if not exists(select 1 from public.eu_monitor_feed where kind=k and report_day=d and revision=v and items=normalized) then return '{"error":"revision_conflict"}'::jsonb; end if;
  return jsonb_build_object('ok',true,'duplicate',true,'stored',0,'count',n);
 end if;
 return jsonb_build_object('ok',true,'stored',n,'date',d,'revision',v);
exception when data_exception then return '{"error":"invalid_value"}'::jsonb;
end $$;
revoke all on function public.eu_monitor_receive(jsonb) from public;
grant execute on function public.eu_monitor_receive(jsonb) to anon;
commit;
