-- 在途进度 · 批次级周记录（KK 2026-11-29）
-- 背景：发货记录只有「发货日」和「上架日」两头，中间 20~40 天（货代在途）是黑洞，
--       只能每周挨个问货代「到哪了」。这张表把这个动作落成数据：一个批次一周一条。
--       不复制任何发货数据（店/数量/金额仍在 shipments），只存「批次 + 节点 + 日期 + 备注」。
-- 已通过 exec_sql 在 hsyuopmmndpcabhegics 建好，此文件仅作留档 / 新环境重建用。

CREATE TABLE IF NOT EXISTS public.ship_tracking (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ship_batch  text NOT NULL,                     -- 对应 shipments.ship_batch
  platform    text,                              -- amazon / cdiscount / manomano
  node        text NOT NULL,                     -- 已提货/已起运/到口岸/清关中/已放行/派送中/已入仓
  eta         date,                              -- 货代给的口头到仓日，可空
  note        text,                              -- 货代原话，一句即可
  tracked_at  date NOT NULL DEFAULT CURRENT_DATE, -- 询问日（默认今天）
  tracked_by  text,                              -- 谁问的
  created_at  timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ship_tracking_batch
  ON public.ship_tracking (ship_batch, tracked_at DESC);

ALTER TABLE public.ship_tracking ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ship_tracking_all ON public.ship_tracking;
CREATE POLICY ship_tracking_all ON public.ship_tracking
  FOR ALL USING (true) WITH CHECK (true);

-- 在途批次视图（KK 2026-11-29）：前端面板和数据库用同一套口径
-- 口径：还有行没点「↑上架」的批次 = 还在途；last_* 取该批次最近一次跟进
CREATE OR REPLACE VIEW public.v_ship_transit AS
SELECT s.platform, s.store, s.ship_batch,
       max(s.ship_date) AS ship_date,
       max(s.logistics_provider) AS logistics_provider,
       count(*) AS rows_cnt,
       sum(CASE WHEN COALESCE(s.listed, false) THEN 0 ELSE 1 END) AS unlisted_rows,
       (CURRENT_DATE - max(s.ship_date)) AS transit_days,
       t.node AS last_node, t.tracked_at AS last_track_at, t.note AS last_note,
       (CURRENT_DATE - t.tracked_at) AS since_track_days
FROM public.shipments s
LEFT JOIN LATERAL (
  SELECT node, tracked_at, note FROM public.ship_tracking k
  WHERE k.ship_batch = s.ship_batch ORDER BY tracked_at DESC LIMIT 1
) t ON true
WHERE s.ship_batch IS NOT NULL
GROUP BY s.platform, s.store, s.ship_batch, t.node, t.tracked_at, t.note
HAVING sum(CASE WHEN COALESCE(s.listed, false) THEN 0 ELSE 1 END) > 0;
