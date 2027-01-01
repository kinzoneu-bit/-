-- 采购收货质检拆分（KK 2027-01-01）：良品 / 数量差异 / 质检问题
-- 口径：实收总数 received_qty = 良品 good_qty + 质检问题 damaged_qty
--       数量差异 diff_qty = 与采购数 qty 的差额（少件/多发/错发件数，填绝对值）
--       damaged_qty 沿用原字段，作为「质检问题（破损/不良）」数量
alter table public.purchase_records
  add column if not exists good_qty integer,
  add column if not exists diff_qty integer;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'purchase_good_qty_chk') then
    alter table public.purchase_records
      add constraint purchase_good_qty_chk check (good_qty is null or good_qty >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'purchase_diff_qty_chk') then
    alter table public.purchase_records
      add constraint purchase_diff_qty_chk check (diff_qty is null or diff_qty >= 0);
  end if;
end $$;

-- 历史已收货行回填：良品 = 实收 − 破损（diff_qty 留空，不臆造差异归因）
update public.purchase_records
   set good_qty = greatest(0, coalesce(received_qty, 0) - coalesce(damaged_qty, 0))
 where coalesce(received_qty, 0) > 0 and good_qty is null;
