-- ================================================================
-- 商品平台等级评定：A/B/C/D 四级，按平台分别评（2026-12-31 KK）
-- 对应平台 ID：amazon_asin -> amz_grade，cd_id -> cd_grade，mano_ean -> mano_grade
-- ================================================================
alter table public.sku_mapping
  add column if not exists amz_grade text not null default '',
  add column if not exists cd_grade text not null default '',
  add column if not exists mano_grade text not null default '';

comment on column public.sku_mapping.amz_grade is '亚马逊平台等级 A/B/C/D';
comment on column public.sku_mapping.cd_grade is 'Cdiscount 平台等级 A/B/C/D';
comment on column public.sku_mapping.mano_grade is 'ManoMano 平台等级 A/B/C/D';
