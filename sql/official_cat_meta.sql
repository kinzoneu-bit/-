-- 第三方平台官方类目树（ManoMano / Cdiscount）节点侧栏数据
-- 2026-12-22：官方类目树行尾加三角 → 弹出栏（判断 / 调研报告 / 分析记录），
-- 官方树本身是静态 json（public/mm_cats.json、cd_cats.json），不在 shelf_cats 里，故单建表存。
-- 主键 (platform, cat_id)；platform 取 'manomano' / 'cd'（与前端 plat 值一致）
create table if not exists official_cat_meta (
  platform    text not null,
  cat_id      text not null,
  cat_name    text,
  cat_path    text,
  st          text not null default 'ready',   -- 复用亚马逊类目状态值: selling/ready/idle/skip
  reports     jsonb not null default '[]'::jsonb,
  analysis    jsonb not null default '[]'::jsonb,
  updated_by  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (platform, cat_id)
);

alter table official_cat_meta enable row level security;

grant select, insert, update, delete on table official_cat_meta to authenticated;

drop policy if exists ocm_read on official_cat_meta;
create policy ocm_read on official_cat_meta for select to authenticated using (true);

drop policy if exists ocm_write on official_cat_meta;
create policy ocm_write on official_cat_meta for all to authenticated using (true) with check (true);
