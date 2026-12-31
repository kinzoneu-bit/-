-- ================================================================
-- 平台在售判定视图（2026-12-31 KK）：按库存/订单实际记录判定某 SKU 是否在该平台有卖
-- 前端据此外观亮/灰平台标签，不再只凭「有没有填映射 ID」
-- ================================================================
create or replace view public.sku_platform_sales as
select 'amazon'::text as platform, asin as plat_key
  from public.inventory where platform = 'amazon' and asin is not null and asin <> ''
union
select 'cdiscount'::text, sku
  from public.inventory where platform = 'cdiscount' and sku is not null and sku <> ''
union
select 'manomano'::text, sku
  from public.inventory where platform = 'manomano' and sku is not null and sku <> ''
union
select 'amazon'::text, plat_sku
  from public.order_records where platform = 'amazon' and plat_sku is not null and plat_sku <> ''
union
select 'cdiscount'::text, plat_sku
  from public.order_records where platform = 'cdiscount' and plat_sku is not null and plat_sku <> ''
union
select 'manomano'::text, plat_sku
  from public.order_records where platform = 'manomano' and plat_sku is not null and plat_sku <> '';

grant select on public.sku_platform_sales to authenticated;
