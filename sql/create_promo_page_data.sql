-- ============================================================
-- 运营推广页面 · 诗琪可自助配置的数据表  (KK 2026-12-14 定)
-- 覆盖四个 Tab: score 链接评分 / track 日级跟进 / asinlife ASIN / adanalysis 广告分析
-- 一行 = 一个页面 × 一个平台 的整体配置（标题/说明 + 有序区块 blocks），整页 JSON 整体读写
-- 平台维度(2026-12-14 加): platform = amz | cd | mano，四个页各自独立三份
-- blocks: [{id,type:'table|note|kpi',title,width:'full|half',...}] 页面设计器
--   table: {columns:[{k,label,type}],rows:[{k:val,...}]}
--   note:  {text}
--   kpi:   {items:[{label,value,note}]}
-- columns/rows 保留为「第一个表格区块」的兼容镜像，老页面/老代码仍可读
-- 读: 所有登录用户;  写: admin + fr + cd_promotion(诗琪)
-- 幂等, 可重复执行
-- ============================================================

CREATE TABLE IF NOT EXISTS public.promo_page_data (
  page        TEXT NOT NULL,
  platform    TEXT NOT NULL DEFAULT 'amz',       -- amz / cd / mano
  PRIMARY KEY (page, platform),
  title       TEXT,
  subtitle    TEXT,
  columns     JSONB NOT NULL DEFAULT '[]'::jsonb,   -- 兼容镜像: 第一个表格的列定义
  rows        JSONB NOT NULL DEFAULT '[]'::jsonb,   -- 兼容镜像: 第一个表格的数据行
  blocks      JSONB NOT NULL DEFAULT '[]'::jsonb,   -- 页面区块(有序), 空的按 columns/rows 生成一个表格区块
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by  TEXT
);

ALTER TABLE public.promo_page_data ADD COLUMN IF NOT EXISTS blocks JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 平台维度: 加列 + 主键从 (page) 升级为 (page, platform)
ALTER TABLE public.promo_page_data ADD COLUMN IF NOT EXISTS platform TEXT NOT NULL DEFAULT 'amz';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'promo_page_data_pkey'
               AND conrelid = 'public.promo_page_data'::regclass) THEN
    ALTER TABLE public.promo_page_data DROP CONSTRAINT promo_page_data_pkey;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint c
                   JOIN pg_class t ON t.oid = c.conrelid
                  WHERE t.relname = 'promo_page_data' AND c.contype = 'p') THEN
    ALTER TABLE public.promo_page_data ADD CONSTRAINT promo_page_data_pkey PRIMARY KEY (page, platform);
  END IF;
END $$;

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
