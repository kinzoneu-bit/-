-- 在线 SKU 映射管理（2026-12-16 KK）
-- 一表多平台编码映射：产品名字 / 仓库SKU / 亚马逊ASIN / CD ID / Mano EAN
create table if not exists public.sku_mapping (
  id uuid primary key default gen_random_uuid(),
  product_name text not null default '',
  warehouse_sku text not null default '',
  amazon_asin text not null default '',
  cd_id text not null default '',
  mano_ean text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists sku_mapping_product_name_idx on public.sku_mapping (product_name);

alter table public.sku_mapping enable row level security;

drop policy if exists sku_mapping_read on public.sku_mapping;
create policy sku_mapping_read on public.sku_mapping
  for select to authenticated using (true);

drop policy if exists sku_mapping_write on public.sku_mapping;
create policy sku_mapping_write on public.sku_mapping
  for all to authenticated using (true) with check (true);

revoke all on public.sku_mapping from public, anon;
grant select, insert, update, delete on public.sku_mapping to authenticated;
grant all on public.sku_mapping to service_role;
