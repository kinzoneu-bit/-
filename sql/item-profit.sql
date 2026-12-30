begin;
create table public.item_profit_history(
 store text not null, asin text not null, week_start date not null,
 spend numeric not null check(spend>=0), skus text[] not null,
 primary key(store,asin,week_start)
);
alter table public.item_profit_history enable row level security;
revoke all on public.item_profit_history from anon,authenticated;
grant select on public.item_profit_history to authenticated;
create policy read_item_history on public.item_profit_history for select to authenticated using(true);

-- Only expose reduced ad totals through the same read policies as the analysis tab.
create view public.item_profit_ads with (security_invoker=true) as
with snapshots as (
 select version::bigint v,data::jsonb d from public.ad_analysis_snapshot_versions
 union all select 9007199254740991::bigint,data::jsonb from public.ad_analysis_snapshot where id='current'
), reports as (
 select v, p->>'id' pid,p->>'code' code,p->>'name' label,p->>'currency' currency,
 case p->>'shop' when 'cd' then 'cdiscount' when 'mano' then 'manomano' else 'amazon' end platform,
 case p->>'shop' when 'cd' then '梦想' when 'mano' then '飞鸟' else s->>'name' end store,
 d->'windows'->(case when p->>'shop' in ('cd','mano') then p->>'shop' else 'amazon' end) period,
 costs
 from snapshots
 cross join lateral (
  select product,jsonb_object_agg(dt,amt) costs from (
   select f->>'product' product,coalesce(nullif(f->>'day',''),'weekly') dt,sum((f->>'cost')::numeric) amt
   from jsonb_array_elements(d->'facts') f group by 1,2
  ) byday group by product
 ) facts
 join lateral jsonb_array_elements(d->'products') p on p->>'id'=product
 join lateral jsonb_array_elements(d->'shops') s on s->>'id'=p->>'shop'
)
select distinct on(pid,period) * from reports where period is not null order by pid,period,v desc;
revoke all on public.item_profit_ads from anon,authenticated;
grant select on public.item_profit_ads to authenticated;
commit;
