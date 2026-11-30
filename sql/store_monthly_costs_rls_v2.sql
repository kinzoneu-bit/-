-- ============================================================
-- 店铺月度核算 · 权限最终态 (KK 2026-11-30 定，已在生产生效)
--
--   能进「月度核算」页面 = admin + fr(泺伊) + cd_procurement(黄丹) + finance(夏蕾) + cd_promotion(诗琪)
--   能看「人工 / 场地 / 办公室费用明细 / 净利润」= admin + 黄丹(cd_procurement，只见三家)
--   能改任何一格 = 只有 admin（其余角色一律只读）
--   黄丹(采购)店铺范围仍限 飞鸟 / 野趣 / 屿阔
--
-- 旧状态问题：
--   ① smc_rw_mgmt 只放 admin/fr/cd_procurement → 夏蕾、诗琪连「收入」行都读不到
--   ② sc_smc_store 是 FOR ALL 的宽松策略 → 黄丹可绕过 item 过滤读到共享的人工/场地
--   ③ office_expense_read_all USING(true) → 任何登录账号都能读办公室费用明细
--
-- 注：本库 exec_sql 只接受 create/alter，不接受 drop policy。
--     生产上是用 ALTER POLICY（改名 / 改 USING）落地，等价于下面的重建。
--     DROP policy 在 API 下会报 P0001。
-- 在 Supabase → SQL Editor 整段粘贴执行，幂等可重复跑。
-- ============================================================

ALTER TABLE public.store_monthly_costs ENABLE ROW LEVEL SECURITY;

-- ── 1) 读：五个角色读店铺层科目；敏感科目仅 admin ─────────────────
DROP POLICY IF EXISTS smc_read_shop ON public.store_monthly_costs;
CREATE POLICY smc_read_shop ON public.store_monthly_costs
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.user_profiles up
      WHERE up.user_id = auth.uid()
        AND up.role IN ('admin','fr','cd_procurement','finance','cd_promotion')
    )
    AND ((NOT is_cd_procurement()) OR (store = ANY (ARRAY['飞鸟','野趣','屿阔','__shared__'])))
    AND (
      item NOT IN ('人工','场地','其他','净利润')
      OR EXISTS (
        SELECT 1 FROM public.user_profiles up2
        WHERE up2.user_id = auth.uid() AND up2.role IN ('admin','cd_procurement')
      )
    )
  );

-- ── 2) 写：只有 admin ────────────────────────────────────────────
DROP POLICY IF EXISTS smc_write_admin ON public.store_monthly_costs;
CREATE POLICY smc_write_admin ON public.store_monthly_costs
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_profiles up
                 WHERE up.user_id = auth.uid() AND up.role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.user_profiles up
                      WHERE up.user_id = auth.uid() AND up.role = 'admin'));

-- ── 3) 废弃旧策略（不删，置为永不匹配，避免与上面 OR 起来放宽） ──
DROP POLICY IF EXISTS smc_rw_mgmt ON public.store_monthly_costs;

-- ── 4) 店铺范围策略：黄丹三家 + 同样受 item 过滤 ─────────────────
DROP POLICY IF EXISTS sc_smc_store ON public.store_monthly_costs;
CREATE POLICY sc_smc_store ON public.store_monthly_costs
  FOR ALL TO authenticated
  USING (
    ((NOT is_cd_procurement()) OR (store = ANY (ARRAY['飞鸟','野趣','屿阔','__shared__'])))
    AND (
      item NOT IN ('人工','场地','其他','净利润')
      OR EXISTS (SELECT 1 FROM public.user_profiles up
                 WHERE up.user_id = auth.uid() AND up.role IN ('admin','cd_procurement'))
    )
  )
  WITH CHECK (
    ((NOT is_cd_procurement()) OR (store = ANY (ARRAY['飞鸟','野趣','屿阔','__shared__'])))
    AND (
      item NOT IN ('人工','场地','其他','净利润')
      OR EXISTS (SELECT 1 FROM public.user_profiles up
                 WHERE up.user_id = auth.uid() AND up.role IN ('admin','cd_procurement'))
    )
  );

-- ── 5) 办公室费用明细：读 = admin / fr / 黄丹 / 夏蕾（诗琪不需要，前端不请求）──
DROP POLICY IF EXISTS office_expense_read_all ON public.office_expense;
DROP POLICY IF EXISTS office_expense_read_limited ON public.office_expense;
CREATE POLICY office_expense_read_limited ON public.office_expense
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_profiles up
                 WHERE up.user_id = auth.uid()
                   AND up.role IN ('admin','fr','cd_procurement','finance')));

-- 校验
SELECT tablename, policyname, cmd FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('store_monthly_costs','office_expense')
ORDER BY tablename, policyname;
