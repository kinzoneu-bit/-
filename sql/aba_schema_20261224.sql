begin;
do $$begin
if exists(select 1 from pg_namespace where nspname='aba') then raise exception '已有 aba 库，请先核对，勿覆盖';end if;
end$$;
-- 仅用于首次安装。独立非公开 schema，冲突时回滚。

create schema aba;
revoke all on schema aba from public,anon,authenticated;
create table aba.watch(
 product_id text not null, site text not null check(site in ('FR','GB','DE','IT','ES')),
 term text not null check(term<>'' and term=lower(btrim(term))),
 enabled boolean not null default false,
 primary key(product_id,site,term));
create index watch_lookup on aba.watch(site,term) where enabled;
create table aba.jobs(
 site text not null, week_start date not null check(extract(dow from week_start)=0),
 report_id text, state text not null, updated_at timestamptz default now(),
 primary key(site,week_start));
create table aba.ranks(
 site text not null, week_start date not null, term text not null,
 frequency_rank int check(frequency_rank>0),
 primary key(site,week_start,term),
 foreign key(site,week_start) references aba.jobs(site,week_start));
create index trend_lookup on aba.ranks(site,term,week_start desc);
create table aba.top_items(
 site text not null, week_start date not null, term text not null,
 position smallint check(position between 1 and 3), asin text not null,
 title text, click_share numeric check(click_share between 0 and 1),
 conversion_share numeric check(conversion_share between 0 and 1),
 primary key(site,week_start,term,position),
 foreign key(site,week_start,term) references aba.ranks(site,week_start,term) on delete cascade);
alter table aba.watch enable row level security;
alter table aba.jobs enable row level security;
alter table aba.ranks enable row level security;
alter table aba.top_items enable row level security;
revoke all on all tables in schema aba from public,anon,authenticated;
create view aba.trends with (security_invoker=true) as
 select w.product_id,r.*,t.position,t.asin,t.title,t.click_share,t.conversion_share
 from aba.watch w join aba.ranks r using(site,term)
 join aba.jobs j using(site,week_start)
 left join aba.top_items t using(site,week_start,term)
 where w.enabled and j.state='SAVED';


create table aba.variants(
 site text not null, term text not null, variant text not null,
 primary key(site,term,variant),check(term<>variant and variant<>'' and variant=lower(btrim(variant))));
alter table aba.variants enable row level security;
revoke all on aba.variants from public,anon,authenticated;
create view aba.request_terms with (security_invoker=true) as
 select site,term from aba.watch where enabled
 union select v.site,v.variant from aba.variants v join aba.watch w using(site,term) where w.enabled;
create view aba.best with (security_invoker=true) as
 with candidates as (
 select product_id,site,term,term matched_term from aba.watch where enabled
 union all select w.product_id,w.site,w.term,v.variant from aba.watch w join aba.variants v using(site,term) where enabled
 ), chosen as (
 select distinct on (product_id,c.site,c.term,week_start) c.*,week_start,frequency_rank
 from candidates c join aba.ranks r on c.site=r.site and c.matched_term=r.term
 join aba.jobs j using(week_start)
 where j.site=c.site and j.state='SAVED'
 order by product_id,c.site,c.term,week_start,frequency_rank nulls last,(c.term=c.matched_term) desc,c.matched_term)
 select c.*,t.position,t.asin,t.title,t.click_share,t.conversion_share
 from chosen c left join aba.top_items t on (c.site,c.week_start,c.matched_term)=(t.site,t.week_start,t.term);
create function aba.save_week(s text,w date,rid text,batch jsonb) returns void
language plpgsql security invoker set search_path=pg_catalog,aba as $$
begin
 if batch is null or jsonb_typeof(batch)<>'object' or batch='{}'::jsonb then raise exception 'empty payload'; end if;
 perform 1 from aba.jobs where site=s and week_start=w and report_id=rid for update;
 if not found then raise exception 'report mismatch'; end if;
 if exists(select term from aba.request_terms where site=s except select jsonb_object_keys(batch))
 or exists(select jsonb_object_keys(batch) except select term from aba.request_terms where site=s)
 then raise exception 'watch list changed'; end if;
 if exists(select 1 from jsonb_each(batch) where value<>'null'::jsonb and
 (jsonb_typeof(value)<>'array' or value->>0 is null or jsonb_typeof(value->1) is distinct from 'object' or value->1='{}'::jsonb)) then raise exception 'bad rank'; end if;
 delete from aba.ranks where site=s and week_start=w and batch ? term;
 insert into aba.ranks select s,w,key,(value->>0)::int from jsonb_each(batch);
 insert into aba.top_items
 select s,w,x.key,p.key::smallint,p.value->>0,p.value->>1,(p.value->>2)::numeric,(p.value->>3)::numeric
 from jsonb_each(batch) x cross join lateral jsonb_each(x.value->1) p;
 update aba.jobs set state='SAVED',updated_at=now() where site=s and week_start=w;
end $$;
revoke execute on function aba.save_week(text,date,text,jsonb) from public,anon,authenticated;

create table aba.members(uid uuid primary key,can_edit boolean not null default false);
create table aba.subjects(id text primary key,group_name text not null,planning boolean not null default false,shops text not null default '');
alter table aba.members enable row level security;
alter table aba.subjects enable row level security;
revoke all on aba.members,aba.subjects from public,anon,authenticated;
create function public.kinzon_aba_v1(args jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,aba as $$
declare
 edit boolean; a text:=coalesce(args->>'action','read'); scope boolean:=coalesce((args->>'plan')::boolean,false);
 k text:=trim(args->>'group'); c text:=args->>'site'; t text:=lower(trim(args->>'term'));
 d date:=(args->>'week')::date; result jsonb;
begin
 if auth.uid() is null then raise exception '请先登录看板' using errcode='42501';end if;
 select exists(select 1 from aba.members where uid=auth.uid() and can_edit) into edit;
 if a<>'read' then
  if not edit then raise exception '只读账号' using errcode='42501';end if;
  if a not in ('add','pause','plan') or coalesce(length(k),0) not between 1 and 100 or coalesce(c,'') not in ('FR','DE','GB','IT','ES') or coalesce(length(t),0) not between 1 and 180 or t ~ '[[:cntrl:]]|^[=+@-]' then raise exception '请检查分组、站点和关键词';end if;
  if a='plan' then
   if k ~ '[[:cntrl:]]|^[=+@-]' or exists(select 1 from aba.subjects where group_name=k) then raise exception '请更换选品方向名称';end if;
   scope:=true;
   insert into aba.subjects(id,group_name,planning) values('plan-'||gen_random_uuid()::text,k,true);
  end if;
  if not exists(select 1 from aba.subjects where group_name=k and planning=scope) then raise exception '词组不存在';end if;
  if a='pause' then
   update aba.watch set enabled=false where site=c and term=t and product_id in (select id from aba.subjects where group_name=k and planning=scope);
  else
   insert into aba.watch(product_id,site,term,enabled)
    select id,c,t,true from aba.subjects where group_name=k and planning=scope
    on conflict(product_id,site,term) do update set enabled=true;
  end if;
  return jsonb_build_object('ok',true);
 end if;
 if d is null and scope then select max(week_start) into d from aba.ranks r join aba.watch w using(site,term) join aba.subjects on id=w.product_id where planning and enabled;end if;
 if d is null then
  select week_start into d from aba.jobs where state='SAVED' group by week_start order by count(*) desc,week_start desc limit 1;
 end if;
 with sub as (
 select s.id,s.group_name,s.shops,coalesce(p.name_std,s.group_name) nm,
 coalesce((select jsonb_agg(distinct x.asin) from public.product_keys x where x.product_id::text=s.id and x.platform='amazon' and x.asin is not null),'[]') codes
 from aba.subjects s left join public.product_catalog p on p.product_id::text=s.id where s.planning=scope
 ), w as (select product_id,site,term from aba.watch join sub on product_id=id where enabled),
 r as (select r.* from aba.ranks r join (select distinct site,term from w) x using(site,term)
 join aba.jobs j using(site,week_start) where j.state='SAVED' and r.week_start between d-84 and d)
 select jsonb_build_object('edit',edit,'week',d,'data',jsonb_build_array(
 coalesce((select jsonb_agg(jsonb_build_array(id,nm,shops) order by nm) from sub),'[]'),
 coalesce((select jsonb_agg(jsonb_build_array(product_id,site,term) order by term) from w),'[]'),
 coalesce((select jsonb_agg(jsonb_build_array(r.site,r.week_start,r.term,r.frequency_rank,coalesce(i.position,1),i.asin,i.click_share,i.conversion_share,i.title) order by r.week_start,i.position)
 from r left join aba.top_items i on (i.site,i.week_start,i.term)=(r.site,r.week_start,r.term) and r.week_start=d where r.frequency_rank is not null),'[]'),
 coalesce((select jsonb_agg(jsonb_build_array(site,week_start)) from aba.jobs where state='SAVED'),'[]'),
 coalesce((select jsonb_object_agg(id,group_name) from sub),'{}'),
 coalesce((select jsonb_object_agg(id,codes) from sub),'{}'),
 coalesce((select jsonb_agg(jsonb_build_array(site,term)) from r where week_start=d),'[]'))) into result;
 return result;
end $$;
revoke all on function public.kinzon_aba_v1(jsonb) from public,anon,authenticated;
grant execute on function public.kinzon_aba_v1(jsonb) to authenticated;
-- Business data omitted. Import subjects and watch lists separately.
create role aba_worker nologin nosuperuser nocreatedb nocreaterole;
grant usage on schema aba to aba_worker;

grant select on aba.variants,aba.request_terms to aba_worker;
grant execute on function aba.save_week(text,date,text,jsonb) to aba_worker;
create policy worker_variants on aba.variants for select to aba_worker using(true);
grant select on aba.watch to aba_worker;
grant select,insert,update on aba.jobs to aba_worker;
grant select,insert,delete on aba.ranks to aba_worker;
grant select,insert on aba.top_items to aba_worker;
create policy worker_watch on aba.watch for select to aba_worker using(true);
create policy worker_jobs on aba.jobs to aba_worker using(true) with check(true);
create policy worker_ranks on aba.ranks to aba_worker using(true) with check(true);
create policy worker_items on aba.top_items to aba_worker using(true) with check(true);

notify pgrst,'reload schema';
commit;
begin;
alter table aba.jobs add column if not exists failures integer not null default 0,
 add column if not exists issue text,
 add column if not exists queued_at timestamptz;
update aba.jobs set queued_at=updated_at where queued_at is null and state in ('IN_QUEUE','IN_PROGRESS');
create or replace function public.kinzon_aba_v1(args jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,aba as $$
declare
 edit boolean; a text:=coalesce(args->>'action','read'); scope boolean:=coalesce((args->>'plan')::boolean,false);
 k text:=trim(args->>'group'); c text:=args->>'site'; t text:=lower(trim(args->>'term'));
 d date:=(args->>'week')::date; result jsonb;
begin
 if auth.uid() is null then raise exception '请先登录看板' using errcode='42501';end if;
 select exists(select 1 from aba.members where uid=auth.uid() and can_edit) into edit;
 if a<>'read' then
  if not edit then raise exception '只读账号' using errcode='42501';end if;
  if a not in ('add','pause','plan') or coalesce(length(k),0) not between 1 and 100 or coalesce(c,'') not in ('FR','DE','GB','IT','ES') or coalesce(length(t),0) not between 1 and 180 or t ~ '[[:cntrl:]]|^[=+@-]' then raise exception '请检查分组、站点和关键词';end if;
  if a='plan' then
   if k ~ '[[:cntrl:]]|^[=+@-]' or exists(select 1 from aba.subjects where group_name=k) then raise exception '请更换选品方向名称';end if;
   scope:=true;
   insert into aba.subjects(id,group_name,planning) values('plan-'||gen_random_uuid()::text,k,true);
  end if;
  if not exists(select 1 from aba.subjects where group_name=k and planning=scope) then raise exception '词组不存在';end if;
  if a='pause' then
   update aba.watch set enabled=false where site=c and term=t and product_id in (select id from aba.subjects where group_name=k and planning=scope);
  else
   insert into aba.watch(product_id,site,term,enabled)
    select id,c,t,true from aba.subjects where group_name=k and planning=scope
    on conflict(product_id,site,term) do update set enabled=true;
  end if;
  return jsonb_build_object('ok',true);
 end if;
 if d is null and scope then select max(week_start) into d from aba.ranks r join aba.watch w using(site,term) join aba.subjects on id=w.product_id where planning and enabled;end if;
 if d is null then
  select week_start into d from aba.jobs where state='SAVED' group by week_start order by count(*) desc,week_start desc limit 1;
 end if;
 with sub as (
 select s.id,s.group_name,s.shops,coalesce(p.name_std,s.group_name) nm,
 coalesce((select jsonb_agg(distinct x.asin) from public.product_keys x where x.product_id::text=s.id and x.platform='amazon' and x.asin is not null),'[]') codes
 from aba.subjects s left join public.product_catalog p on p.product_id::text=s.id where s.planning=scope
 ), w as (select product_id,site,term from aba.watch join sub on product_id=id where enabled),
 r as (select r.* from aba.ranks r join (select distinct site,term from w) x using(site,term)
 join aba.jobs j using(site,week_start) where j.state='SAVED' and r.week_start between d-84 and d)
 select jsonb_build_object('edit',edit,
 'sync',(select jsonb_agg(jsonb_build_array(codes.market,dates.sun,coalesce(j.state,'MISSING'),j.updated_at,j.failures,j.issue) order by codes.market)
 from (values ('FR'),('DE'),('GB'),('IT'),('ES')) codes(market)
 cross join lateral (select (now() at time zone case when codes.market='GB' then 'Europe/London' else 'Europe/Paris' end)::date as today) clock
 cross join lateral (select clock.today-extract(dow from clock.today)::int-7 as sun) dates
 left join aba.jobs j on j.site=codes.market and j.week_start=dates.sun),
 'reviews',(select count(*) from aba.jobs where state in ('REVIEW','FATAL','CANCELLED')),
 'week',d,'data',jsonb_build_array(
 coalesce((select jsonb_agg(jsonb_build_array(id,nm,shops) order by nm) from sub),'[]'),
 coalesce((select jsonb_agg(jsonb_build_array(product_id,site,term) order by term) from w),'[]'),
 coalesce((select jsonb_agg(jsonb_build_array(r.site,r.week_start,r.term,r.frequency_rank,coalesce(i.position,1),i.asin,i.click_share,i.conversion_share,i.title) order by r.week_start,i.position)
 from r left join aba.top_items i on (i.site,i.week_start,i.term)=(r.site,r.week_start,r.term) and r.week_start=d where r.frequency_rank is not null),'[]'),
 coalesce((select jsonb_agg(jsonb_build_array(site,week_start)) from aba.jobs where state='SAVED'),'[]'),
 coalesce((select jsonb_object_agg(id,group_name) from sub),'{}'),
 coalesce((select jsonb_object_agg(id,codes) from sub),'{}'),
 coalesce((select jsonb_agg(jsonb_build_array(site,term)) from r where week_start=d),'[]'))) into result;
 return result;
end $$;
revoke all on function public.kinzon_aba_v1(jsonb) from public,anon;
grant execute on function public.kinzon_aba_v1(jsonb) to authenticated;
commit;
