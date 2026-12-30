begin;
-- Daily reference signatures from reconciled Amazon order lists. No customer fields.
create table public.item_order_checks (
 platform text not null, store text not null, business_day date not null,
 signature text not null, primary key(platform,store,business_day)
);
alter table public.item_order_checks enable row level security;
revoke all on public.item_order_checks from anon,authenticated;
grant select on public.item_order_checks to authenticated;
create policy read_item_order_checks on public.item_order_checks for select to authenticated using(true);

-- Only record days inside the audited MMF interval for the verified contract.
with days as (select generate_series(date '2026-12-02',date '2026-12-28','1 day')::date dt)
insert into public.item_order_checks
select 'manomano','飞鸟',dt,md5(coalesce(string_agg(order_reference||':'||sku||':'||trim_scale(qty)::text,',' order by order_reference,sku),''))
from days left join public.mm_order on (created_at at time zone 'Europe/Paris')::date=dt
 and contract_id=43644023 and is_mmf and order_status='SHIPPED'
group by dt on conflict(platform,store,business_day) do update set signature=excluded.signature;
create or replace view public.item_order_coverage with (security_invoker=true) as
with ledger as (
 select platform,store,order_date::date dt,order_no,plat_sku sku,qty from public.order_records where not coalesce(pnl_exclude,false)
), cd as (
 select p.platform,p.store,(p.purchased_at at time zone 'Europe/Paris')::date dt,p.order_id,p.sku,p.quantity
 from public.platform_orders p where p.platform='cdiscount' and p.supply_mode='Fulfillment' and p.status not in ('Cancelled','Canceled')
)
select s.platform,s.store,s.dt as business_day from cd s left join ledger l
 on l.platform=s.platform and l.store=s.store and l.dt=s.dt and l.order_no=s.order_id and l.sku=s.sku
where s.dt<(now() at time zone 'Europe/Paris')::date
group by s.platform,s.store,s.dt
having bool_and(l.order_no is not null and coalesce(s.quantity>0 and l.qty=s.quantity and length(trim(s.sku))>0,false))
union all
select c.platform,c.store,c.business_day from public.item_order_checks c left join ledger l
 on c.platform=l.platform and c.store=l.store and c.business_day=l.dt
group by c.platform,c.store,c.business_day,c.signature
having bool_and(l.dt is null or (l.order_no is not null and nullif(trim(l.sku),'') is not null and coalesce(l.qty>0,false)))
and c.signature=md5(coalesce(string_agg(l.order_no||':'||l.sku||':'||l.qty::text,',' order by l.order_no,l.sku),''));
revoke all on public.item_order_coverage from anon,authenticated;
grant select on public.item_order_coverage to authenticated;
commit;
