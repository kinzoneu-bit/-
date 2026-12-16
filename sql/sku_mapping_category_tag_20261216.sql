-- 2026-12-16: SKU 映射表新增「类目」「标记」两列
alter table public.sku_mapping
  add column if not exists category text not null default '',
  add column if not exists tag text not null default '';
