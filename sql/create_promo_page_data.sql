-- ============================================================
-- 运营推广页面 · 诗琪可自助配置的数据表  (KK 2026-12-14 定)
-- 覆盖四个 Tab: score 链接评分 / track 日级跟进 / asinlife ASIN / adanalysis 广告分析
-- 一行 = 一个页面的整体配置（列定义 + 数据行 + 标题/说明），整页 JSON 整体读写
-- 读: 所有登录用户;  写: admin + fr + cd_promotion(诗琪)
-- 幂等, 可重复执行
-- ============================================================

CREATE TABLE IF NOT EXISTS public.promo_page_data (
  page        TEXT PRIMARY KEY,
  title       TEXT,
  subtitle    TEXT,
  columns     JSONB NOT NULL DEFAULT '[]'::jsonb,   -- [{k,label,type,w?}] 列定义
  rows        JSONB NOT NULL DEFAULT '[]'::jsonb,   -- [{k:val,...}] 数据行
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by  TEXT
);

ALTER TABLE public.promo_page_data ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.promo_page_data TO authenticated;
GRANT ALL ON public.promo_page_data TO service_role;

DROP POLICY IF EXISTS promo_page_read_all ON public.promo_page_data;
CREATE POLICY promo_page_read_all ON public.promo_page_data FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS promo_page_write_promotion ON public.promo_page_data;
CREATE POLICY promo_page_write_promotion ON public.promo_page_data FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_profiles up
                 WHERE up.user_id = auth.uid()
                   AND up.role IN ('admin','fr','cd_promotion')))
  WITH CHECK (EXISTS (SELECT 1 FROM public.user_profiles up
                      WHERE up.user_id = auth.uid()
                        AND up.role IN ('admin','fr','cd_promotion')));

-- 校验
SELECT column_name, data_type FROM information_schema.columns
 WHERE table_schema='public' AND table_name='promo_page_data' ORDER BY ordinal_position;
SELECT policyname, cmd FROM pg_policies WHERE tablename='promo_page_data' ORDER BY policyname;
