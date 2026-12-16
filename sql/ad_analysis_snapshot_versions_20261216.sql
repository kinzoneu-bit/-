-- 广告分析快照版本记录（最小版） 2026-12-16
-- 设计：快照版本记录设计_20261216.md
-- 说明：本脚本幂等，可重复执行；不修改 ad_analysis_actions 与 current.data 内容。
-- 执行方式：Supabase 管理接口 / database/query（需要创建函数、触发器、收回权限）。

begin;

-- 1) 现有快照表增加版本与更新人
alter table public.ad_analysis_snapshot
  add column if not exists version integer not null default 1,
  add column if not exists updated_by text;

-- 2) 版本表
create table if not exists public.ad_analysis_snapshot_versions (
  version integer primary key,
  data jsonb not null,
  checksum text not null,
  as_of date not null,
  windows jsonb not null,
  note text not null default '',
  source_files jsonb not null default '[]'::jsonb,
  based_on integer null references public.ad_analysis_snapshot_versions(version),
  created_at timestamptz not null default now(),
  created_by text not null
);

create index if not exists ad_analysis_snapshot_versions_created_at_idx
  on public.ad_analysis_snapshot_versions (created_at desc);

alter table public.ad_analysis_snapshot_versions enable row level security;
drop policy if exists ad_analysis_snapshot_versions_read on public.ad_analysis_snapshot_versions;
create policy ad_analysis_snapshot_versions_read on public.ad_analysis_snapshot_versions
  for select to authenticated using (true);

-- 3) 权限：版本表只增不改不删，写入只走函数
revoke insert, update, delete, truncate, references, trigger on public.ad_analysis_snapshot_versions from public, anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.ad_analysis_snapshot_versions from service_role;
grant select on public.ad_analysis_snapshot_versions to authenticated, service_role;
revoke insert, update, delete, truncate on public.ad_analysis_snapshot from anon, authenticated;

-- 4) 版本表禁止 UPDATE / DELETE / TRUNCATE（含 service_role）
create or replace function public.adx_versions_immutable()
returns trigger language plpgsql as $$
begin
  raise exception 'ad_analysis_snapshot_versions 只增不改不删' using errcode = '42501';
end $$;

drop trigger if exists trg_ad_analysis_versions_immutable on public.ad_analysis_snapshot_versions;
create trigger trg_ad_analysis_versions_immutable
  before update or delete on public.ad_analysis_snapshot_versions
  for each row execute function public.adx_versions_immutable();

drop trigger if exists trg_ad_analysis_versions_no_truncate on public.ad_analysis_snapshot_versions;
create trigger trg_ad_analysis_versions_no_truncate
  before truncate on public.ad_analysis_snapshot_versions
  for each statement execute function public.adx_versions_immutable();

-- 5) 校验辅助
create or replace function public.adx_is_date(s text)
returns boolean language plpgsql immutable as $$
begin
  if s is null or s !~ '^\d{4}-\d{2}-\d{2}$' then return false; end if;
  perform s::date;
  return to_char(s::date, 'YYYY-MM-DD') = s;
exception when others then
  return false;
end $$;

-- 与前端 adxValidate 同规则；返回 null 表示通过，否则返回第一条失败原因
create or replace function public.adx_validate_snapshot_data(d jsonb)
returns text language plpgsql immutable as $$
declare
  k text;
  w jsonb;
  it jsonb;
  v_id text;
  shop_ids text[] := '{}';
  prod_ids text[] := '{}';
  act_ids text[] := '{}';
begin
  if d is null or jsonb_typeof(d) <> 'object' then return 'data 必须是对象'; end if;
  if not (d ? 'version') or coalesce(jsonb_typeof(d->'version'), '') <> 'number' or (d->'version') <> '1'::jsonb then
    return 'version 必须为 1';
  end if;
  if coalesce(jsonb_typeof(d->'asOf'), '') <> 'string' or not public.adx_is_date(d->>'asOf') then
    return 'asOf 不是合法日期';
  end if;
  if coalesce(jsonb_typeof(d->'windows'), '') <> 'object' then return 'windows 必须是对象'; end if;
  foreach k in array array['amazon','cd','mano','prev','now'] loop
    w := d->'windows'->k;
    if w is null or jsonb_typeof(w) <> 'array' or jsonb_array_length(w) <> 2 then
      return format('windows.%s 必须是 [起,止]', k);
    end if;
    if coalesce(jsonb_typeof(w->0), '') <> 'string' or coalesce(jsonb_typeof(w->1), '') <> 'string'
       or not public.adx_is_date(w->>0) or not public.adx_is_date(w->>1) then
      return format('windows.%s 日期不合法', k);
    end if;
    if (w->>0) > (w->>1) then return format('windows.%s 起不能晚于止', k); end if;
  end loop;
  if coalesce(jsonb_typeof(d->'shops'), '') <> 'array' then return 'shops 必须是数组'; end if;
  if coalesce(jsonb_typeof(d->'products'), '') <> 'array' then return 'products 必须是数组'; end if;
  if coalesce(jsonb_typeof(d->'facts'), '') <> 'array' then return 'facts 必须是数组'; end if;
  if coalesce(jsonb_typeof(d->'actions'), '') <> 'array' then return 'actions 必须是数组'; end if;

  for it in select value from jsonb_array_elements(d->'shops') loop
    if jsonb_typeof(it) <> 'object' then return 'shops 项必须是对象'; end if;
    v_id := it->>'id';
    if coalesce(v_id, '') = '' or coalesce(it->>'name', '') = '' then return 'shops 项缺 id 或 name'; end if;
    if v_id = any(shop_ids) then return format('shops id 重复: %s', v_id); end if;
    if coalesce(it->>'platform', '') not in ('amazon', 'cd', 'mano') then
      return format('shops %s platform 不合法', v_id);
    end if;
    shop_ids := array_append(shop_ids, v_id);
  end loop;

  for it in select value from jsonb_array_elements(d->'products') loop
    if jsonb_typeof(it) <> 'object' then return 'products 项必须是对象'; end if;
    v_id := it->>'id';
    if coalesce(v_id, '') = '' or coalesce(it->>'name', '') = '' or coalesce(it->>'code', '') = ''
       or coalesce(it->>'site', '') = '' then
      return 'products 项缺 id/name/code/site';
    end if;
    if v_id = any(prod_ids) then return format('products id 重复: %s', v_id); end if;
    if not (coalesce(it->>'shop', '') = any(shop_ids)) then return format('products %s 的 shop 不存在', v_id); end if;
    if coalesce(it->>'currency', '') !~ '^[A-Z]{3}$' then return format('products %s currency 不合法', v_id); end if;
    if it->'plan' is not null and jsonb_typeof(it->'plan') = 'object' then
      if (it->'plan' ? 'review') and coalesce(jsonb_typeof(it->'plan'->'review'), '') <> 'null' then
        if coalesce(jsonb_typeof(it->'plan'->'review'), '') <> 'string' or not public.adx_is_date(it->'plan'->>'review') then
          return format('products %s plan.review 不合法', v_id);
        end if;
      end if;
    end if;
    prod_ids := array_append(prod_ids, v_id);
  end loop;

  for it in select value from jsonb_array_elements(d->'facts') loop
    if jsonb_typeof(it) <> 'object' then return 'facts 项必须是对象'; end if;
    if coalesce(it->>'product', '') = '' or not ((it->>'product') = any(prod_ids)) then
      return format('facts 引用了不存在的商品: %s', coalesce(it->>'product', ''));
    end if;
    if coalesce(it->>'campaign', '') = '' then return format('facts 商品 %s 缺 campaign', it->>'product'); end if;
    foreach k in array array['impressions','clicks','cost','orders','sales'] loop
      if not (it ? k) or coalesce(jsonb_typeof(it->k), '') <> 'number' or (it->>k)::numeric < 0 then
        return format('facts 商品 %s 的 %s 不是非负数字', it->>'product', k);
      end if;
    end loop;
  end loop;

  for it in select value from jsonb_array_elements(d->'actions') loop
    if jsonb_typeof(it) <> 'object' then return 'actions 项必须是对象'; end if;
    v_id := it->>'id';
    if coalesce(v_id, '') = '' then return 'actions 项缺 id'; end if;
    if v_id = any(act_ids) then return format('actions id 重复: %s', v_id); end if;
    if coalesce(it->>'shop', '') = '' or not ((it->>'shop') = any(shop_ids)) then
      return format('actions %s 的 shop 不存在', v_id);
    end if;
    if coalesce(it->>'state', '') not in ('planned', 'executed', 'verified') then
      return format('actions %s state 不合法', v_id);
    end if;
    if coalesce(jsonb_typeof(it->'day'), '') <> 'string' or not public.adx_is_date(it->>'day') then
      return format('actions %s day 不合法', v_id);
    end if;
    act_ids := array_append(act_ids, v_id);
  end loop;

  return null;
exception when others then
  return '校验异常: ' || sqlerrm;
end $$;

-- 6) 写快照权限检查：admin / cd_promotion 或 service_role；返回 created_by
create or replace function public.adx_snapshot_writer()
returns text language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_role text;
begin
  if coalesce(auth.role(), '') = 'service_role' then return 'service_role'; end if;
  select up.role into v_role from public.user_profiles up where up.user_id = auth.uid();
  if v_role is null or v_role not in ('admin', 'cd_promotion') then
    raise exception '无权限：仅 admin / cd_promotion 或服务端可写快照' using errcode = '42501';
  end if;
  return coalesce(nullif(auth.email(), ''), 'unknown');
end $$;

-- 7) 写入：校验 → 同 checksum 跳过 → 锁 current → 新版本 → 更新 current
create or replace function public.save_ad_snapshot(
  p_data jsonb,
  p_note text default '',
  p_source_files jsonb default '[]'::jsonb
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_by text;
  v_err text;
  v_cur record;
  v_chk text;
  v_prev_chk text;
  v_new integer;
  v_now timestamptz := now();
  v_src jsonb := coalesce(p_source_files, '[]'::jsonb);
  v_it jsonb;
begin
  v_by := public.adx_snapshot_writer();
  if jsonb_typeof(v_src) <> 'array' then raise exception 'source_files 必须是文件名数组'; end if;
  for v_it in select value from jsonb_array_elements(v_src) loop
    if jsonb_typeof(v_it) <> 'string' then raise exception 'source_files 只能包含文件名字符串'; end if;
  end loop;
  v_err := public.adx_validate_snapshot_data(p_data);
  if v_err is not null then raise exception '快照校验失败：%', v_err; end if;
  v_chk := encode(sha256(convert_to(p_data::text, 'UTF8')), 'hex');

  select * into v_cur from public.ad_analysis_snapshot where id = 'current' for update;
  if not found then raise exception 'ad_analysis_snapshot current 行不存在'; end if;

  select checksum into v_prev_chk from public.ad_analysis_snapshot_versions where version = v_cur.version;
  if v_prev_chk is null then
    v_prev_chk := encode(sha256(convert_to(v_cur.data::text, 'UTF8')), 'hex');
  end if;
  if v_prev_chk = v_chk then
    return jsonb_build_object('version', v_cur.version, 'updated_at', v_cur.updated_at, 'checksum', v_chk, 'unchanged', true);
  end if;

  v_new := v_cur.version + 1;
  insert into public.ad_analysis_snapshot_versions
    (version, data, checksum, as_of, windows, note, source_files, based_on, created_by, created_at)
  values
    (v_new, p_data, v_chk, (p_data->>'asOf')::date, p_data->'windows', coalesce(trim(coalesce(p_note, '')), ''),
     v_src, null, v_by, v_now);

  update public.ad_analysis_snapshot
    set data = p_data, version = v_new, updated_at = v_now, updated_by = v_by
    where id = 'current';

  return jsonb_build_object('version', v_new, 'updated_at', v_now, 'checksum', v_chk, 'unchanged', false);
end $$;

-- 8) 回滚：以目标版本 data 走同一写入流程，新版本 based_on = target
create or replace function public.rollback_ad_snapshot(
  p_target_version integer,
  p_note text default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_by text;
  v_err text;
  v_cur record;
  v_tgt record;
  v_chk text;
  v_new integer;
  v_now timestamptz := now();
  v_note text;
begin
  v_by := public.adx_snapshot_writer();
  if p_target_version is null then raise exception '目标版本不能为空'; end if;

  select * into v_cur from public.ad_analysis_snapshot where id = 'current' for update;
  if not found then raise exception 'ad_analysis_snapshot current 行不存在'; end if;

  select * into v_tgt from public.ad_analysis_snapshot_versions where version = p_target_version;
  if not found then raise exception '目标版本 v% 不存在', p_target_version; end if;
  if v_tgt.version = v_cur.version then
    return jsonb_build_object('version', v_cur.version, 'updated_at', v_cur.updated_at, 'unchanged', true, 'rollback', false);
  end if;

  v_err := public.adx_validate_snapshot_data(v_tgt.data);
  if v_err is not null then raise exception '目标版本数据校验失败：%', v_err; end if;

  v_chk := encode(sha256(convert_to(v_tgt.data::text, 'UTF8')), 'hex');
  v_new := v_cur.version + 1;
  v_note := coalesce(nullif(trim(coalesce(p_note, '')), ''), '回滚到 v' || p_target_version);

  insert into public.ad_analysis_snapshot_versions
    (version, data, checksum, as_of, windows, note, source_files, based_on, created_by, created_at)
  values
    (v_new, v_tgt.data, v_chk, v_tgt.as_of, v_tgt.windows, v_note, '[]'::jsonb, p_target_version, v_by, v_now);

  update public.ad_analysis_snapshot
    set data = v_tgt.data, version = v_new, updated_at = v_now, updated_by = v_by
    where id = 'current';

  return jsonb_build_object('version', v_new, 'updated_at', v_now, 'checksum', v_chk, 'unchanged', false, 'rollback', true, 'based_on', p_target_version);
end $$;

-- 9) 函数权限：收回公共/匿名；仅登录用户与服务端可调
revoke all on function public.adx_is_date(text) from public, anon, authenticated;
revoke all on function public.adx_validate_snapshot_data(jsonb) from public, anon, authenticated;
revoke all on function public.adx_snapshot_writer() from public, anon, authenticated;
revoke all on function public.save_ad_snapshot(jsonb, text, jsonb) from public, anon;
grant execute on function public.save_ad_snapshot(jsonb, text, jsonb) to authenticated, service_role;
revoke all on function public.rollback_ad_snapshot(integer, text) from public, anon;
grant execute on function public.rollback_ad_snapshot(integer, text) to authenticated, service_role;

-- 10) 初始化 v1：把当前 current.data 完整复制进版本表（只在版本表为空时）
insert into public.ad_analysis_snapshot_versions
  (version, data, checksum, as_of, windows, note, source_files, based_on, created_by, created_at)
select 1, s.data,
       encode(sha256(convert_to(s.data::text, 'UTF8')), 'hex'),
       (s.data->>'asOf')::date,
       coalesce(s.data->'windows', '{}'::jsonb),
       '初始化：纳入版本管理',
       '[]'::jsonb,
       null,
       'system',
       now()
from public.ad_analysis_snapshot s
where s.id = 'current'
  and not exists (select 1 from public.ad_analysis_snapshot_versions);

update public.ad_analysis_snapshot
  set version = 1
  where id = 'current' and (version is null or version < 1);

commit;
