-- ================================================================
-- 标准箱规数量（2026-12-31 KK）：每箱装多少件单品
-- ================================================================
alter table public.sku_mapping
  add column if not exists carton_qty integer;

comment on column public.sku_mapping.carton_qty is '标准箱规数量（件/箱）';
