-- 月度核算 · 平台维度（KK 2026-11-30）
-- 背景：月度核算原来只有店铺列。CD 的店叫「梦想」不在 6 店里进不来；
--       ManoMano 的店也叫「飞鸟」，和亚马逊飞鸟同名，混在一列会把两个平台的钱加在一起。
-- 定案：顶部切 amz / CD / Mano，一次看一个平台。
-- 已在 hsyuopmmndpcabhegics 执行（exec_sql），此文件仅留档 / 新环境重建用。

-- ① 两张手工录入表补 platform，历史数据全部归 amazon
ALTER TABLE public.store_monthly_costs ADD COLUMN IF NOT EXISTS platform text NOT NULL DEFAULT 'amazon';
ALTER TABLE public.store_other_expense ADD COLUMN IF NOT EXISTS platform text NOT NULL DEFAULT 'amazon';

-- ② 查询索引
CREATE INDEX IF NOT EXISTS idx_smc_platform ON public.store_monthly_costs (platform, store, month);
CREATE INDEX IF NOT EXISTS idx_soe_platform ON public.store_other_expense (platform, store, exp_date);

-- ③ 说明
COMMENT ON COLUMN public.store_monthly_costs.platform IS 'amazon/cdiscount/manomano，2026-11-30 前的老数据默认 amazon';
COMMENT ON COLUMN public.store_other_expense.platform IS 'amazon/cdiscount/manomano，2026-11-30 前的老数据默认 amazon';

-- 已验证：同名店铺「飞鸟」可以在 amazon 与 manomano 下各存一行（无唯一约束冲突）
-- opsfee_monthly 本来就有 platform 列，不用动
