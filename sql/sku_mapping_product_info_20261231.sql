-- ================================================================
-- 商品信息升级：sku_mapping 扩列（2026-12-31 KK）
-- 图片 / 规格尺寸 / 采购信息 / 条码 / 申报信息，全部 nullable，不动现有 53 条数据
-- ================================================================
alter table public.sku_mapping
  add column if not exists image_url text not null default '',
  add column if not exists length_cm numeric,
  add column if not exists width_cm numeric,
  add column if not exists height_cm numeric,
  add column if not exists weight_kg numeric,
  add column if not exists supplier text not null default '',
  add column if not exists purchase_url text not null default '',
  add column if not exists purchase_price numeric,
  add column if not exists barcode text not null default '',
  add column if not exists hs_code text not null default '',
  add column if not exists customs_desc_en text not null default '',
  add column if not exists origin_country text not null default '',
  add column if not exists customs_value numeric,
  add column if not exists flags text not null default '';

comment on column public.sku_mapping.image_url is '商品图片 URL（Storage cd-products 或外链）';
comment on column public.sku_mapping.hs_code is '海关 HS 编码';
