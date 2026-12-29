begin;
create table public.eu_ops_snapshot (
 id text primary key check (id='current'),
 payload jsonb not null check(jsonb_typeof(payload->'xs')='array' and jsonb_typeof(payload->'days')='array'),
 updated_at timestamptz not null default now()
);
create table public.eu_ops_notes (
 id uuid primary key,
 author uuid not null default auth.uid(),
 created_at timestamptz not null default now(),
 entry jsonb not null check(jsonb_typeof(entry)='object' and entry ?& array['key','date','text','kind'] and length(entry->>'text') between 1 and 8000)
);
create index eu_ops_notes_time on public.eu_ops_notes(created_at,id);
alter table public.eu_ops_snapshot enable row level security;
alter table public.eu_ops_notes enable row level security;
revoke all on public.eu_ops_snapshot, public.eu_ops_notes from anon,authenticated,public;
grant select on public.eu_ops_snapshot,public.eu_ops_notes to authenticated;
grant insert(id,payload,updated_at),update(payload,updated_at) on public.eu_ops_snapshot to authenticated;
grant insert(id,entry) on public.eu_ops_notes to authenticated;
create policy eu_snapshot_read on public.eu_ops_snapshot for select to authenticated
 using (exists(select 1 from public.user_profiles where user_id=auth.uid() and role in ('admin','fr','cd_promotion','cd_link','cd_supplier','cd_procurement')));
create policy eu_snapshot_manage on public.eu_ops_snapshot for all to authenticated
 using (exists(select 1 from public.user_profiles where user_id=auth.uid() and role in ('admin','fr','cd_promotion')));
create policy eu_notes_read on public.eu_ops_notes for select to authenticated
 using (exists(select 1 from public.user_profiles where user_id=auth.uid() and role in ('admin','fr','cd_promotion','cd_link','cd_supplier','cd_procurement')));
create policy eu_notes_append on public.eu_ops_notes for insert to authenticated
 with check (author=auth.uid() and exists(select 1 from public.user_profiles where user_id=auth.uid() and role in ('admin','fr','cd_promotion')));
commit;
