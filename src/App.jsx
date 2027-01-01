import {verifiedDays,refundInfo,displayProfit,displayRate,grossRate,prepareAds,summarize,productIndex,matchesProduct} from "./itemProfit.js";
import OperationsPage from './OperationsPage';
import { manoSku, FREIGHT, commission as manoComm, beforeDelivery, estimateOrders, monthResult, orderProfit, priceMap } from "./manoFreight.js";
import React, { useState, useMemo, useEffect, useRef } from "react";
import { supabase } from "./lib/supabase";

// =============================================================
// 西欧运营体系 · KinZon 选品管理（KK 2026-11-26 改名）
// 假数据取自法国站现有产品, 并给部分产品加了 DE/UK 评估行以演示跨站
// =============================================================

const SITES = ["FR", "DE", "UK"];

// ---- 假数据 ----
const PRODUCTS = [
  {
    id: "p1", code: "BLOW-01", name: "吹叶机/吸叶机 双电池无刷套装", brand: "wild", store: "野趣",
    dev: "developing",
    eval: {
      FR: { node: "Souffleurs de feuilles", status: "launched", concl: "recommend", owner: "KK", report: "#" },
      DE: { node: "Laubbläser", status: "analyzing", concl: null, owner: "团队", report: null },
      UK: { node: "Leaf Blowers", status: "pending", concl: null, owner: null, report: null },
    },
    skus: [
      { id: "s1", code: "SKU-1 双电池无刷套装", site: "FR", asin: "—", price: 99.99, exec: "developing", brand: "wild" },
    ],
  },
  {
    id: "p2", code: "PUMP-AIRPRO", name: "电动充气泵 Air Pro 60PSI", brand: "Vercoryx", store: "乾数擎",
    dev: "shipping",
    eval: {
      FR: { node: "Gonfleurs et pompes électriques", status: "launched", concl: "recommend", owner: "KK", report: "#" },
      DE: { node: "Reifendruckkompressoren", status: "concluded", concl: "recommend", owner: "团队", report: "#" },
      UK: { node: "Tyre Inflators", status: "pending", concl: null, owner: null, report: null },
    },
    skus: [
      { id: "s2", code: "SKU-01 Air Pro 60PSI", site: "FR", asin: "B0GLWV84HC", price: 99.99, exec: "live", brand: "Vercoryx" },
      { id: "s3", code: "SKU-06 Air SUP 20", site: "FR", asin: "—", price: 79.99, exec: "developing", brand: "Vercoryx" },
      { id: "s4", code: "SKU-05 Air Bike Pro", site: "FR", asin: "—", price: 44.99, exec: "shipping", brand: "Vercoryx" },
      { id: "s5", code: "Gonfleur 150PSI mini", site: "DE", asin: "—", price: 39.99, exec: "planning", brand: "kinzon" },
    ],
  },
  {
    id: "p3", code: "IRRIG-01", name: "WiFi 智能灌溉控制器", brand: "wild", store: "野趣",
    dev: "researching",
    eval: {
      FR: { node: "Programmateurs d'arrosage", status: "concluded", concl: "watch", owner: "KK", report: "#" },
      DE: { node: "Bewässerungscomputer", status: "concluded", concl: "recommend", owner: "团队", report: "#" },
      UK: { node: "Water Timers", status: "pending", concl: null, owner: null, report: null },
    },
    skus: [],
  },
  {
    id: "p4", code: "FAN-01", name: "带灯吸顶风扇", brand: "kila", store: "胤顺",
    dev: "developing",
    eval: {
      FR: { node: "Ventilateurs de plafond avec lampe", status: "launched", concl: "recommend", owner: "KK", report: "#" },
      DE: { node: "Deckenventilatoren mit Lampe", status: "pending", concl: null, owner: null, report: null },
      UK: { node: "Ceiling Fans with Lights", status: "pending", concl: null, owner: null, report: null },
    },
    skus: [
      { id: "s6", code: "SKU-01 带灯吸顶风扇", site: "FR", asin: "—", price: 129.99, exec: "planning", brand: "kila" },
    ],
  },
];

// 假的跟踪时序 (仅给已 live 的 SKU)
const TRACKING = {
  s2: [
    { d: "07-28", bsr: 1420, rating: 4.3, rev: 86 },
    { d: "07-29", bsr: 1310, rating: 4.3, rev: 88 },
    { d: "07-30", bsr: 1180, rating: 4.4, rev: 91 },
    { d: "07-31", bsr: 1240, rating: 4.4, rev: 93 },
    { d: "08-01", bsr: 990, rating: 4.4, rev: 97 },
    { d: "08-02", bsr: 1050, rating: 4.4, rev: 99 },
    { d: "08-03", bsr: 870, rating: 4.5, rev: 104 },
  ],
};

// 品牌货架数据 (由 fetchShelfData 从 Supabase 拉取后填充)
let BRAND_SHELF = {};
let CAT_DETAIL = {};
// id → { kind, name, path } 名称映射 (供总览/site_evals 解析目标名称)
let ID_NAME = {};
// 调研中的 leaf 列表 (供总览看板"目前在调研的产品"栏目使用)
let IDLE_LEAVES = [];

// 作业交接框模板 (5 个阶段 · 4 个交接节点 · 核算每个阶段时间)
// items 由 Overview 从 monitor_handoff + shelf_leaves 实时组装
const HANDOFF_BOXES = [
  { id: "h1", title: "调研期间（调研到定款）", color: "#5b6670", sub: "" },
  { id: "h2", title: "链接制作期间（定款到上架完成）", color: "#b07414", sub: "" },
  { id: "h3", title: "采购备货期间", color: "#3498db", sub: "" },
  { id: "h4", title: "进入可售状态", color: "#9b59b6", sub: "" },
];
// 交接框 → 类目明细里显示的阶段标签 (覆盖原"在调研-XX")
const HANDOFF_STEP_LABEL = {
  h1: "定款中",
  h2: "链接制作中",
  h3: "链接制作完成",
  h4: "备货运营推广",
};

// ---- 权限模型 ----
// 角色 → 拖拽规则
//   fromAny/toAny: true = 该方向不受限
//   否则按 from/to 数组匹配
// admin / fr 都给全权限 (KK 确认: admin + 法国成员都全权限)
const ROLE_PERMISSIONS = {
  admin:        { fromAny: true, toAny: true, label: "管理员" },
  fr:           { fromAny: true, toAny: true, label: "法国成员" },
  cd_supplier:  { from: ["h1"], to: ["h2"], label: "成都·供应链" },
  cd_link:      { from: ["h2"], to: ["h3"], label: "成都·链接" },
  cd_promotion: { from: ["h3"], to: ["h4"], label: "成都·推广" },
  cd_procurement: { from: [], to: [], label: "成都·采购" },
  finance:      { from: [], to: [], label: "财务专员" },   // KK 2026-09-18 新增: 六家店全可见可写, 不参与产品交接拖拽
};
// 邮箱 → 角色
const EMAIL_TO_ROLE = {
  "kinzon.eu@gmail.com":  "admin",          // KK
  "qianlin20222@163.com": "fr",             // 法国成员 (2026-08-07 确认, 全权限)
  "503279601@qq.com":     "cd_promotion",   // 成都·推广 (已确认)
  "2386332469@qq.com":    "cd_link",        // 成都·链接 (2026-08-07 确认)
  "2990206556@qq.com":    "cd_supplier",    // 成都·供应链 (2026-08-07 确认)
  "yellowdashi@sina.com": "cd_procurement", // 成都·采购 (财务核对, 2026-08-08 确认)
  "1416952931@qq.com":    "finance",        // 财务专员 (2026-09-18 确认)
  "xiefuguang@kinzon.eu": "warehouse",      // 仓储管理·谢福光 (2026-11-23 确认, 采购入库+发货录入)
};
const getUserRole = (email) => EMAIL_TO_ROLE[email] || null;
const getRoleLabel = (role) => (ROLE_PERMISSIONS[role] && ROLE_PERMISSIONS[role].label) || (role ? "未授权" : "未登录");

// ---------------- 店铺口径常量 (全局唯一来源) ----------------
// 所有财务/运营表的 store 一律用这 6 家中文店名 (不是品牌!)
// 「三家共享店」= 飞鸟 / 野趣 / 屿阔, 固定排最前, 保证月度核算的合并格连续
const OPS_FIXED_STORES = ["飞鸟", "野趣", "屿阔", "俊业", "乾霖", "胤顺"];   // KK 2026-09-17 定

// KK 2026-11-25: 三平台分割, 库存记录页顶部按平台切换 (Cdiscount 走 FBC 仓, ManoMano 先占位)
const PLATFORMS = [
  { key: "amazon",    label: "亚马逊" },
  { key: "cdiscount", label: "Cdiscount" },
  { key: "manomano",  label: "ManoMano" },
];
const PLATFORM_LABEL = Object.fromEntries(PLATFORMS.map(p => [p.key, p.label]));
// 发货分配标签用的短名（表格里一行能塞下 3 个平台）
const PLAT_SHORT = { amazon: "amz", cdiscount: "CD", manomano: "Mano" };
// 在途跟进（KK 2026-11-29 定版）：不细分节点，只回答一句话 —— 这批货在路上正常吗？
// 一问一答都留痕，一周一条；系统每周自动把「该问的批次」摆出来，人只管问 + 点一下。
const SHIP_NODES = ["正常在途", "未回复·要催", "异常"];
const NODE_COLOR = { "正常在途": "#2f9e5e", "未回复·要催": "#b07414", "异常": "#b8433a" };
// 超过这个天数没跟进 = 该问了（一周 7 天，留 1 天缓冲）
const TRACK_GAP_DAYS = 7;
// 平台 → 账号(店铺) 口径：与订单记录页完全一致 — KK 2026-11-26
const PLAT_ACCOUNTS = { amazon: OPS_FIXED_STORES, cdiscount: ["梦想"], manomano: ["飞鸟"] };
// ManoMano 只有一个店，店名就叫「飞鸟」（与亚马逊的飞鸟是两个平台的同名店，分开各算各的）— KK 2026-12-11 定
// ===== 亚马逊订单新口径配置 — 订单记录改造说明 2026-12-11 KK 定 =====
// 税率做成配置表，不写死在计算里：含税价 ÷ (1+税率) × 税率；平台已代扣取实际值、不反算。
const AMZ_VAT = { FR: 0.20, BE: 0.20, DE: 0.19, IT: 0.22, ES: 0.21, NL: 0.21, IE: 0.23, SE: 0.25, GB: 0.20 };
const AMZ_VAT_DEFAULT = 0.20;
const AMZ_FEINIAO_VAT = 0.167;        // 飞鸟店自报税 16.7%，不适用站点标准税率
const AMZ_DIGITAL_FEE_RATE = 0.03;    // 法国数字服务费 = 3% × 佣金（GAFA 数字服务税基数；真实值取 API DigitalServicesFee）
// 汇率快照：优先读订单行 fx_snapshot；无则按币种回退。GBP 必须 GBP→CNY，严禁套欧元汇率。
const AMZ_GBP_CNY = 9.6;              // 占位值，待 KK 定取值方式（固定/月均/ECB）
const AMZ_EUR_CNY = 7.2;
// 采购单不分平台（KK 2026-11-28）：一张采购单只记「买了什么、多少、给哪个店」，
// 平台不落在采购单上，而是落在「发货批次」的每一行（一批货可以拆给亚马逊/CD/Mano 三个平台）。
// 所以采购单的店铺下拉 = 全平台店铺并集，未分配批次的数量就是「在库」。
const PUR_STORES = [...new Set([
  ...OPS_FIXED_STORES, ...PLAT_ACCOUNTS.cdiscount, ...PLAT_ACCOUNTS.manomano,
])];
// 采购单的「店铺」= 付款体系（KK 2026-11-28）：只认乾霖、野趣两个付款主体，
// 与「货发到哪个平台店」无关 —— 发货去向归发货分配（purchase_batches）。
const PUR_PAY_ENTITIES = ["乾霖", "野趣"];
const SHARE_GROUP = ["飞鸟", "野趣", "屿阔"];                                // 三家共享 (人工/场地)
const ALL_STORES = OPS_FIXED_STORES;
// 角色 → 可见店铺范围 (不在此表内的角色 = 全部 6 家)
const ROLE_STORES = { cd_procurement: SHARE_GROUP };

// 是否能拖动指定框里的项
const canDrag = (boxId, role) => {
  if (!role) return false;
  const p = ROLE_PERMISSIONS[role];
  if (!p) return false;
  if (p.fromAny) return true;
  return (p.from || []).includes(boxId);
};
// 是否能从 fromBox 拖到 toBox
const canDrop = (fromBox, toBox, role) => {
  if (!role) return false;
  const p = ROLE_PERMISSIONS[role];
  if (!p) return false;
  // admin / fr: 双向全开
  if (p.fromAny && p.toAny) return true;
  // 仅 fromAny: 任意框可拖出, 但只能放进 to 列表里的框
  if (p.fromAny) return (p.to || []).includes(toBox);
  // 仅 toAny: 任意框可放进, 但只能从 from 列表里的框拖出
  if (p.toAny) return (p.from || []).includes(fromBox);
  // 严格双向: from/to 都必须命中
  return (p.from || []).includes(fromBox) && (p.to || []).includes(toBox);
};

// 时间统计的空盒
const emptyBoxStat = () => ({
  total: 0, current: 0, historical: 0,
  avg: 0, median: 0, max: 0, min: 0,
  dist: { lt3: 0, d3_7: 0, d7_14: 0, gte14: 0 },
  byGroup: {},
});
// 友好时长 (天)
const fmtDays = (d) => d == null ? "—" : (d < 1 ? `${Math.max(1, Math.round(d * 24))} 小时` : `${d.toFixed(1)} 天`);

// 链接日级跟进 demo 数据 (按运营体系 v1: 以末端类目为单位组织, 四档警报)
// 真库版会从 monitor_categories / monitor_asins / monitor_daily 等表拉取
const ALERT_LEVEL = {
  critical: { label: "警戒", color: "#e74c3c", icon: "🔴" },
  warning:  { label: "预警", color: "#f4b400", icon: "🟡" },
  optimize: { label: "可优化", color: "#3498db", icon: "🔵" },
  normal:   { label: "正常", color: "#2ecc71", icon: "🟢" },
};
const MONITOR_CATEGORIES = [
  {
    id: "mc1", name: "Cuisine et Maison › Rangement et organisation", site: "FR",
    level: "warning", updated: "2026-08-06",
    self: [{ asin: "B0HC9Z7KRY", title: "Housses de rangement sous vide", price: 19.99, bsr: 1240, rating: 4.4, reviews: 87, stock: "in_stock" }],
    fixed: [
      { asin: "B0RXCOMP01", title: "Lot de 10 housses sous vide", price: 14.99, bsr: 980, rating: 4.3, reviews: 215, stock: "in_stock" },
      { asin: "B0RXCOMP02", title: "Housses sous vide XXL 60L", price: 22.50, bsr: 1530, rating: 4.5, reviews: 142, stock: "in_stock" },
      { asin: "B0RXCOMP03", title: "Rangement sous vide premium", price: 28.90, bsr: 720, rating: 4.2, reviews: 304, stock: "in_stock" },
    ],
    dynamic: [
      { asin: "B0RXDYN001", title: "Sacs sous vide épais", price: 16.49, bsr: 1110, rating: 4.4, reviews: 178, stock: "in_stock" },
      { asin: "B0RXDYN002", title: "Housses rangement voyage", price: 12.99, bsr: 2200, rating: 4.1, reviews: 89, stock: "in_stock" },
    ],
    alerts: [{ rule: "BSR 日波动 +18%", level: "warning", detail: "排名较昨日下降超过阈值" }],
  },
  {
    id: "mc2", name: "Auto et Moto › Outils de dépannage", site: "FR",
    level: "optimize", updated: "2026-08-06",
    self: [{ asin: "B0HC9Z7KRY", title: "Chargeurs de batterie 01", price: 49.99, bsr: 870, rating: 4.5, reviews: 104, stock: "in_stock" }],
    fixed: [
      { asin: "B0RXCOMP04", title: "Chargeur batterie intelligent", price: 45.99, bsr: 720, rating: 4.4, reviews: 256, stock: "in_stock" },
      { asin: "B0RXCOMP05", title: "Chargeur batterie 12V pro", price: 62.50, bsr: 1100, rating: 4.6, reviews: 178, stock: "low_stock" },
    ],
    dynamic: [
      { asin: "B0RXDYN003", title: "Chargeur batterie USB-C", price: 39.99, bsr: 1500, rating: 4.2, reviews: 67, stock: "in_stock" },
      { asin: "B0RXDYN004", title: "Booster batterie portable", price: 79.00, bsr: 920, rating: 4.5, reviews: 412, stock: "in_stock" },
    ],
    alerts: [{ rule: "竞品评论激增 +24", level: "optimize", detail: "固定竞品单日新增 24 条评论" }],
  },
  {
    id: "mc3", name: "Animalerie › Chiens › Colliers anti-aboiement", site: "FR",
    level: "critical", updated: "2026-08-06",
    self: [{ asin: "B0RXOWN01", title: "Collier anti-aboiement A", price: 39.99, bsr: 320, rating: 3.8, reviews: 256, stock: "out_of_stock" }],
    fixed: [
      { asin: "B0RXCOMP06", title: "Collier anti-aboiement B", price: 45.00, bsr: 180, rating: 4.4, reviews: 1024, stock: "in_stock" },
      { asin: "B0RXCOMP07", title: "Collier dressage chien", price: 52.00, bsr: 240, rating: 4.3, reviews: 612, stock: "in_stock" },
    ],
    dynamic: [
      { asin: "B0RXDYN005", title: "Collier anti-aboiement v2", price: 35.00, bsr: 410, rating: 4.2, reviews: 89, stock: "in_stock" },
      { asin: "B0RXDYN006", title: "Harnais dressage", price: 28.50, bsr: 560, rating: 4.0, reviews: 134, stock: "in_stock" },
    ],
    alerts: [
      { rule: "自有库存缺货", level: "critical", detail: "B0RXOWN01 当前显示缺货" },
      { rule: "新增 1-3 星评论 × 2", level: "critical", detail: "近 24h 新增 2 条差评" },
    ],
  },
  {
    id: "mc4", name: "Bricolage DIY › Électricité", site: "FR",
    level: "normal", updated: "2026-08-05",
    self: [{ asin: "B0RXOWN02", title: "Prises connectées et intelligentes", price: 24.99, bsr: 1850, rating: 4.6, reviews: 312, stock: "in_stock" }],
    fixed: [
      { asin: "B0RXCOMP08", title: "Pack 4 prises WiFi", price: 32.00, bsr: 920, rating: 4.5, reviews: 845, stock: "in_stock" },
      { asin: "B0RXCOMP09", title: "Prise connectée Alexa", price: 19.99, bsr: 1230, rating: 4.4, reviews: 567, stock: "in_stock" },
    ],
    dynamic: [
      { asin: "B0RXDYN007", title: "Mini prise WiFi", price: 12.99, bsr: 2100, rating: 4.3, reviews: 234, stock: "in_stock" },
      { asin: "B0RXDYN008", title: "Prise extérieure étanche", price: 28.00, bsr: 1450, rating: 4.5, reviews: 156, stock: "in_stock" },
    ],
    alerts: [],
  },
];

// 从 Supabase 并行拉取 6 张表, 组装成 BRAND_SHELF / CAT_DETAIL
// 形状与旧硬编码一致, 货架/跨站组件无需改动
// 顶层: 新模型递归统计 (KK 2026-08-10, 必须放在顶层, 防 Vite mangle)
function tallyCatDeepV2(cat) {
  let sell = 0, idle = 0;
  const visit = (c) => {
    const d = CAT_DETAIL[c.id];
    if (d && d.products) for (let i = 0; i < d.products.length; i++) {
      const p = d.products[i];
      if (p.st === "selling") sell++;
      else if (p.st === "idle") idle++;
    }
    // cat 自身的 st 也计入 (KK 2026-08-10, 之前只算 products 漏了 cat 自身)
    if (c.st === "selling") sell++;
    else if (c.st === "idle") idle++;
    if (c.children) for (let j = 0; j < c.children.length; j++) visit(c.children[j]);
  };
  visit(cat);
  return { sell, idle };
}

// 子类目排序: 在售 → 在调研 → 还没动 → 不做 (KK 2026-08-10)
const CAT_ST_ORDER = { selling: 0, idle: 1, ready: 2, skip: 3, researched_skip: 3 };
const sortCatsBySt = (cats) => {
  const arr = [...(cats || [])];
  arr.sort((a, b) => (CAT_ST_ORDER[a.st] !== undefined ? CAT_ST_ORDER[a.st] : 1) - (CAT_ST_ORDER[b.st] !== undefined ? CAT_ST_ORDER[b.st] : 1) || (a.sort_order || 0) - (b.sort_order || 0));
  return arr;
};

async function fetchShelfData() {
  const [br, gr, ca, le, pr, su] = await Promise.all([
    supabase.from("brands").select("*").order("sort_order"),
    supabase.from("shelf_groups").select("*").order("sort_order"),
    supabase.from("shelf_cats").select("*").order("sort_order"),
    supabase.from("shelf_leaves").select("*").order("sort_order"),
    supabase.from("products").select("*").order("sort_order"),
    supabase.from("suppliers").select("*").order("sort_order"),
  ]);
  if (br.error) throw br.error;
  const brands = br.data || [];
  const groups = gr.data || [];
  const cats = ca.data || [];
  const leaves = le.data || [];
  const products = pr.data || [];
  const suppliers = su.data || [];

  const groupsByBrand = {};
  groups.forEach(g => { (groupsByBrand[g.brand_code] = groupsByBrand[g.brand_code] || []).push(g); });
  const catsByGroup = {};
  cats.forEach(c => { (catsByGroup[c.group_id] = catsByGroup[c.group_id] || []).push(c); });
  const leavesByCat = {};
  leaves.forEach(l => { (leavesByCat[l.cat_id] = leavesByCat[l.cat_id] || []).push(l); });
  const productsByLeaf = {};
  products.forEach(p => { (productsByLeaf[p.leaf_id] = productsByLeaf[p.leaf_id] || []).push(p); });
  // 产品直接挂 cat (新模型, KK 2026-08-10)
  const productsByCat = {};
  products.forEach(p => { if (p.cat_id) (productsByCat[p.cat_id] = productsByCat[p.cat_id] || []).push(p); });
  const suppliersByLeaf = {};
  suppliers.forEach(s => { (suppliersByLeaf[s.leaf_id] = suppliersByLeaf[s.leaf_id] || []).push(s); });

  const buildProducts = (leafId) => (productsByLeaf[leafId] || []).map(p => ({
    id: p.id, name: p.name, st: p.st || "idle", asin: p.asin || null,
    spu: p.spu || null,
    variant_count: p.variant_count || 0,
    variants: p.variants || [],
    variant_colors: p.variant_colors || [],
    variant_sizes: p.variant_sizes || [],
    phase: p.phase || null,
  }));
  const buildSuppliers = (leafId) => (suppliersByLeaf[leafId] || []).map(s => ({ id: s.id, factory: s.factory, contact: s.contact, products: s.main_products }));
  const buildLeaves = (catId) => (leavesByCat[catId] || []).map(l => ({ id: l.id, leaf: l.leaf_name, path: l.path, st: l.st || "idle", phase: l.phase || null, chatName: l.chat_name || null, chatUrl: l.chat_url || null, products: buildProducts(l.id), suppliers: buildSuppliers(l.id) }));

  // CAT_DETAIL: 三重 key 兼容旧 catDetail(name, group) 查找
  CAT_DETAIL = {};
  cats.forEach(c => {
    const g = groups.find(x => x.id === c.group_id);
    const gName = g ? g.name : "";
    const entry = { leaves: buildLeaves(c.id), products: (productsByCat[c.id] || []).map(p => ({ id: p.id, name: p.name, st: p.st || "idle", asin: p.asin || null, spu: p.spu || null, variant_count: p.variant_count || 0, variants: p.variants || [], variant_colors: p.variant_colors || [], variant_sizes: p.variant_sizes || [] })) };
    CAT_DETAIL[gName + " || " + c.name] = entry;
    CAT_DETAIL[c.id] = entry;
    if (!CAT_DETAIL[c.name]) CAT_DETAIL[c.name] = entry;
  });

  // BRAND_SHELF: flat 品牌把所有组的类目拍平进一个 __flat__ 组
  BRAND_SHELF = {};
  // cat 嵌套树: parent_cat_id → children
  const catsByParent = {};
  cats.forEach(c => {
    if (c.parent_cat_id) (catsByParent[c.parent_cat_id] = catsByParent[c.parent_cat_id] || []).push(c);
  });
  // 侧栏记录: 报告外链 / 分析记录 都存 shelf_cats 上的 jsonb 数组 (KK 2026-11-27)
  const arr = (v) => (Array.isArray(v) ? v : []);
  const buildCatTree = (parentId) => (catsByParent[parentId] || [])
    .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
    .map(c => ({
      id: c.id, name: c.name, st: c.st || "idle",
      phase: c.phase || null,
      chatName: c.chat_name || null, chatUrl: c.chat_url || null,
      reports: arr(c.cat_reports), analysis: arr(c.cat_analysis),
      children: buildCatTree(c.id),
    }));
  const mapRootCat = (c) => ({
    id: c.id, name: c.name, st: c.st || "idle",
    phase: c.phase || null,
    chatName: c.chat_name || null, chatUrl: c.chat_url || null,
    reports: arr(c.cat_reports), analysis: arr(c.cat_analysis),
    children: buildCatTree(c.id),
  });
  brands.forEach(b => {
    const bs = { store: b.store, fullName: b.full_name, flat: !!b.flat, groups: [] };
    const myGroups = groupsByBrand[b.code] || [];
    if (b.flat) {
      const allCats = myGroups.flatMap(g => (catsByGroup[g.id] || []).filter(c => !c.parent_cat_id).map(mapRootCat));
      bs.groups = [{ name: "__flat__", cats: allCats }];
    } else {
      bs.groups = myGroups.map(g => ({
        name: g.name,
        cats: (catsByGroup[g.id] || []).filter(c => !c.parent_cat_id).map(mapRootCat),
      }));
    }
    BRAND_SHELF[b.code] = bs;
  });

  // ID_NAME: 全量 id → 名称映射
  ID_NAME = {};
  cats.forEach(c => { const g = groups.find(x => x.id === c.group_id); ID_NAME[c.id] = { kind: "cat", name: c.name, path: (g ? g.name : "") + " / " + c.name }; });
  leaves.forEach(l => { ID_NAME[l.id] = { kind: "leaf", name: l.leaf_name, path: l.path || l.leaf_name, phase: l.phase || null, st: l.st || "idle" }; });
  products.forEach(p => { ID_NAME[p.id] = { kind: "product", name: p.name, path: p.name }; });

  // IDLE_LEAVES: 调研中的 leaf (st=idle), 按 phase 分组
  IDLE_LEAVES = leaves.filter(l => (l.st || "idle") === "idle").map(l => ({
    id: l.id,
    name: l.leaf_name,
    phase: l.phase || null,
    path: l.path || l.leaf_name,
    updatedAt: l.updated_at || null,
  }));
}
const SHELF_ST = {
  selling:  { label: "在售",     color: "#16A34A", bg: "#DCFCE7", fg: "#166534" },
  ready:    { label: "还没动",   color: "#64748B", bg: "#F1F5F9", fg: "#334155" },
  idle:     { label: "在调研",   color: "#2563EB", bg: "#DBEAFE", fg: "#1D4ED8" },
  skip:     { label: "不做",     color: "#DC2626", bg: "#FEE2E2", fg: "#991B1B" },
  researched_skip: { label: "不做", color: "#DC2626", bg: "#FEE2E2", fg: "#991B1B" },
};

// 交接框 ↔ 允许的类目状态 (KK 确认 2026-08-07: 状态与阶段必须一致, 否则报错)
//   h1 调研期间 / h2 链接制作 / h3 采购备货 → 只能 idle (还没动/开发中)
//   h4 进入可售 → 只能 selling (在售)
//   不在交接框 → 4 档自由 (货架老数据)
const BOX_ALLOWED_ST = {
  h1: ["idle"],
  h2: ["idle"],
  h3: ["idle"],
  h4: ["selling"],
};

// 调研阶段 (leaf 的 idle 细分): 1 拉数据 → 2 出报告 → 3 1688供应链 → 4 看样品
// 中文显示为 "在调研-拉数据" 等, 挂在 st=idle 的 leaf 上, phase 为空 = 笼统"在调研"
// 注: DB 里的 phase 键仍是 planning / pre_research / supplier / spec(不改键, 防历史数据丢), 只改显示名 — KK 2026-10-22
const LEAF_PHASE = {
  planning:    { label: "在调研-拉数据", color: "#b07414" },
  pre_research:{ label: "在调研-出报告", color: "#b07414" },
  supplier:    { label: "在调研-1688供应链", color: "#b07414" },
  spec:        { label: "在调研-看样品", color: "#b07414" },
};

// CAT_DETAIL 由 fetchShelfData() 填充 (见上)
function catDetail(name, groupName) {
  if (groupName) {
    const scoped = `${groupName} || ${name}`;
    if (CAT_DETAIL[scoped]) return CAT_DETAIL[scoped];
  }
  if (CAT_DETAIL[name]) return CAT_DETAIL[name];
  const key = Object.keys(CAT_DETAIL).find(k => !k.includes(" || ") && (name.startsWith(k) || name.includes(k)));
  return key ? CAT_DETAIL[key] : null;
}

// ── 侧栏计数 (KK 2026-11-27 定口径) ─────────────────────────────
// 本节点自己的在售款数: 只算直接挂在该类目上的产品, 不含子类目
function catOwnProducts(catId) {
  const d = CAT_DETAIL[catId];
  return d && Array.isArray(d.products) ? d.products : [];
}
function catOwnSelling(catId) {
  return catOwnProducts(catId).filter(p => p.st === "selling").length;
}
// 含子类目合计
function catDeepSelling(cat) {
  let n = catOwnSelling(cat.id);
  (cat.children || []).forEach(c => { n += catDeepSelling(c); });
  return n;
}

// 判断选项 (侧栏第三块): 直接复用类目状态的 5 值, 不另立口径
const CAT_VERDICT_OPTS = [
  { k: "selling", label: "在售", desc: "已上架在卖" },
  { k: "idle", label: "在调研", desc: "正在研究要不要做" },
  { k: "ready", label: "还没动", desc: "先放着, 未启动" },
  { k: "skip", label: "不做", desc: "已判定不做" },
];
// 报告结论胶囊
const REPORT_VERDICT = {
  fit: { label: "适合做", color: "#0f8b7e" },
  hold: { label: "待定", color: "#b07414" },
  unfit: { label: "已否掉", color: "#dc6b6b" },
};



const FUNNEL = [
  { key: "pending", label: "待分析" },
  { key: "analyzing", label: "分析中" },
  { key: "concluded", label: "已出结论" },
  { key: "launched", label: "已立项" },
];
const EXEC = [
  { key: "planning", label: "规划" },
  { key: "developing", label: "开发" },
  { key: "shipping", label: "在途" },
  { key: "live", label: "已上架" },
  { key: "tracking", label: "跟踪" },
];

const C = {
  // 浅色（清爽）套系：白卡片 + 极浅蓝灰底 + 深墨字
  bg: "#eef2f7", panel: "#ffffff", panel2: "#f5f8fc", line: "#dbe3ec",
  ink: "#18222e", sub: "#56657a", faint: "#8e9cae",
  brand: "#0f8b7e", // 主色 teal（比旧值深，浅底当文字也读得清）
  rec: "#0f8b7e", watch: "#b07414", drop: "#b8433a",
  ref: "#d93a2f", refBg: "rgba(217,58,47,0.08)", // 退款高亮（浅红底 + 左侧红条）
  fr: "#0f8b7e", de: "#3f63c4", uk: "#7c53c3",
};

const conclColor = (c) => c === "recommend" ? C.rec : c === "watch" ? C.watch : c === "drop" ? C.drop : C.faint;
const conclText = (c) => c === "recommend" ? "推荐" : c === "watch" ? "观望" : c === "drop" ? "放弃" : "—";
const statusText = (s) => (FUNNEL.find(f => f.key === s) || {}).label || s;
const execText = (s) => (EXEC.find(f => f.key === s) || {}).label || s;

// ---- 登录页 ----
function Login() {
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const go = async () => {
    setBusy(true); setErr("");
    const { error } = await supabase.auth.signInWithPassword({ email, password: pw });
    if (error) setErr(error.message);
    setBusy(false);
  };

  return (
    <div style={{ background: C.bg, color: C.ink, minHeight: "100vh", fontFamily: "'Inter',system-ui,sans-serif", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ width: 360, background: C.panel, border: `1px solid ${C.line}`, borderRadius: 14, padding: 32 }}>
        <div style={{ fontSize: 20, fontWeight: 700, marginBottom: 4 }}>西欧运营体系</div>
        <div style={{ fontSize: 12, color: C.sub, marginBottom: 28 }}>KinZon SAS · 登录</div>
        <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>邮箱</div>
          <input value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com"
            style={{ width: "100%", padding: "10px 12px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, color: C.ink, fontSize: 13, outline: "none" }} />
        </div>
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>密码</div>
          <input value={pw} onChange={e => setPw(e.target.value)} type="password" placeholder="••••••"
            onKeyDown={e => e.key === "Enter" && go()}
            style={{ width: "100%", padding: "10px 12px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, color: C.ink, fontSize: 13, outline: "none" }} />
        </div>
        {err && <div style={{ fontSize: 12, color: "#b8433a", marginBottom: 14 }}>{err}</div>}
        <button onClick={go} disabled={busy}
          style={{ width: "100%", padding: "10px", background: C.brand, color: "#fff", border: "none", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: busy ? "wait" : "pointer", opacity: busy ? 0.6 : 1 }}>
          {busy ? "登录中…" : "登 录"}
        </button>
      </div>
    </div>
  );
}

// 页面级错误兜底: 捕获子组件渲染异常, 把报错显示出来而不是整页白屏
class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { err: null }; }
  static getDerivedStateFromError(err) { return { err }; }
  componentDidCatch(err, info) { console.error("[页面渲染出错]", err, info); }
  render() {
    if (this.state.err) {
      const e = this.state.err;
      return (
        <div style={{ background: C.panel, border: "1px solid #b8433a", borderRadius: 12, padding: 18 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#b8433a", marginBottom: 6 }}>这个页面渲染出错了</div>
          <div style={{ fontSize: 12, color: C.sub, marginBottom: 10 }}>
            把下面这段文字发给 KK 就能定位问题; 也可以先点「重试」。
          </div>
          <pre style={{ whiteSpace: "pre-wrap", wordBreak: "break-all", fontSize: 11, color: C.ink, background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, padding: 12, maxHeight: 260, overflow: "auto", margin: 0 }}>
            {String((e && (e.stack || e.message)) || e)}
          </pre>
          <button onClick={() => this.setState({ err: null })}
            style={{ marginTop: 12, padding: "6px 14px", background: C.panel2, color: C.ink, border: `1px solid ${C.line}`, borderRadius: 6, fontSize: 12, cursor: "pointer" }}>
            重试
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const KeywordTrendsPage = React.lazy(() => import("./KeywordTrendsPage"));

export default function App() {
  const [session, setSession] = useState(undefined); // undefined=loading, null=not logged in
  const [tab, setTab] = useState("overview");
  // 左侧竖栏导航（KK 2027-01-01）：大模块点开 → 细分 Tab，点中细分后竖栏自动收起
  const [navOpen, setNavOpen] = useState(true);
  const [navGroup, setNavGroup] = useState("dev");
  const [sel, setSel] = useState(null);
  const [selSku, setSelSku] = useState("s2");
  const [shelfReady, setShelfReady] = useState(false);
  const [shelfErr, setShelfErr] = useState(null);
  const [siteEvals, setSiteEvals] = useState([]);
  // 当前用户角色 (财务 Tab 仅 admin 可见)
  const [curRole, setCurRole] = useState(null);
  // 财务专员只有一个板块: 发货记录 → 办公室费用明细 (产品侧 Tab 全部隐藏) — KK 2026-09-18
  const FINANCE_TAB_KEYS = ["keywordtrends", "shipments", "inventory", "afterstock", "orderrecords", "purchase", "opsfee", "storeother", "ordersummary", "storemonthly", "finance", "officeexpense"];
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data && data.user) setCurRole(getUserRole(data.user.email || ""));
    });
  }, []);
  // 角色取回后, 若当前 Tab 不在该角色可见范围内 → 落到第一个可见 Tab
  useEffect(() => {
    if (curRole === "finance" && !FINANCE_TAB_KEYS.includes(tab)) setTab("shipments");
    // 仓储管理可查看采购入库、发货记录和关键词趋势 — 2026-11-23
    if (curRole === "warehouse" && !["purchase", "shipments", "keywordtrends"].includes(tab)) setTab("shipments");
  }, [curRole, tab]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => setSession(session));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_ev, s) => setSession(s));
    return () => subscription.unsubscribe();
  }, []);

  // 登录后拉取货架数据 (拉到前显示加载态, 避免渲染空壳)
  useEffect(() => {
    if (!session) { setShelfReady(false); setShelfErr(null); return; }
    let on = true;
    setShelfErr(null);
    fetchShelfData()
      .then(() => { if (on) setShelfReady(true); })
      .catch(e => { if (on) setShelfErr(e); });
    return () => { on = false; };
  }, [session]);

  // 登录后拉取跨站评估数据 (总览看板用)
  useEffect(() => {
    if (!session) return;
    let on = true;
    supabase.from("site_evals").select("*").order("site")
      .then(({ data, error }) => { if (on && !error) setSiteEvals(data || []); })
      .catch(() => {});
    return () => { on = false; };
  }, [session]);

  // 加载中
  if (session === undefined) return (
    <div style={{ background: C.bg, color: C.sub, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Inter',system-ui,sans-serif" }}>
      加载中…
    </div>
  );

  // 未登录 → 登录页
  if (!session) return <Login />;

  // 已登录但货架数据未就绪 → 加载/错误态
  if (shelfErr) return (
    <div style={{ background: C.bg, color: C.sub, minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, fontFamily: "'Inter',system-ui,sans-serif" }}>
      <div style={{ color: C.drop }}>货架数据加载失败：{String(shelfErr.message || shelfErr)}</div>
      <button onClick={() => { setShelfErr(null); fetchShelfData().then(() => setShelfReady(true)).catch(e => setShelfErr(e)); }}
        style={{ fontSize: 12, color: C.ink, background: C.panel2, border: `1px solid ${C.line}`, padding: "6px 16px", borderRadius: 8, cursor: "pointer" }}>重试</button>
    </div>
  );
  if (!shelfReady) return (
    <div style={{ background: C.bg, color: C.sub, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Inter',system-ui,sans-serif" }}>
      加载货架数据…
    </div>
  );

  return (
    <div style={{ background: C.bg, color: C.ink, minHeight: "100vh", fontFamily: "'Inter',system-ui,sans-serif", display: "flex", flexWrap: "wrap", alignItems: "stretch" }}>
      <style>{`
        * { box-sizing: border-box; }
        .tab { padding:5px 8px; border-radius:6px; cursor:pointer; font-size:12px; letter-spacing:0; border:1px solid transparent; white-space:nowrap; }
        .tab:hover { background:#e2eaf3; }
        .cell:hover { background:#f2f7fc; }
        .prow:hover { background:#f2f7fc; cursor:pointer; }
      `}</style>

      {/* header */}
      <div style={{ background: C.panel, borderBottom: `1px solid ${C.line}`, padding: "16px 28px", display: "flex", alignItems: "center", gap: 16, boxShadow: "0 1px 2px rgba(24,34,46,.04)", flexBasis: "100%" }}>
        <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: ".01em" }}>西欧运营体系</div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ fontSize: 11, color: C.faint }}>{session.user.email}</span>
          <button onClick={() => supabase.auth.signOut()}
            style={{ fontSize: 11, color: C.sub, background: "transparent", border: `1px solid ${C.line}`, padding: "3px 10px", borderRadius: 6, cursor: "pointer" }}>
            退出
          </button>
        </div>
      </div>

      {/* 左侧竖栏导航（KK 2027-01-01）：大模块点开细分，点中细分后竖栏自动收起
          模块：监控指标(独立·仅KK) / 开发 / 广告推广 / 供应链(采购→单品统计) / 财务(运维费用→现金账) */}
      {(() => {
        const navTabs = [
          // 仓储管理: 只看采购入库 + 发货记录 — 2026-11-23 KK 定
          ...(curRole === "warehouse" ? [["purchase", "采购管理"], ["shipments", "发货记录"], ["keywordtrends", "关键词趋势"]] : [
          // 监控指标体系: 第一页 + 仅 KK 本人可见 (按邮箱锁, 其他 admin 也看不到) — KK 2026-11-23 定
          ...(session?.user?.email === KPI_OWNER_EMAIL ? [["kpi", "监控指标体系"]] : []),
          // 产品侧 Tab (类目/链接/监控): 财务专员不需要, 全部隐藏 — KK 2026-09-18
          ...(curRole === "finance" ? [] : [["shelf", "类目明细"], ["overview", "开发进度"], ["progress", "链接进度"], ["score", "链接判定"], ["skumap", "商品信息以及平台SKU映射"], ["track", "日级跟进"], ["asinlife", "ASIN"]]),
          ["keywordtrends", "关键词趋势"],
          ...(curRole === "finance" ? [] : [["adanalysis", "广告分析"]]),
          ["purchase", "采购管理"], ["shipments", "发货记录"], ["inventory", "库存统计"],
          // 库存对账: 库存减少 vs 订单出单，运营/财务/供应链可见 — KK 2026-11-26 定
          ...(["admin", "fr", "cd_supplier", "cd_procurement", "cd_promotion", "finance"].includes(curRole) ? [["stockrecon", "库存对账"]] : []),
          ["afterstock", "售后库存"], ["orderrecords", "订单记录"],
          // 单品月度订单统计: 紧跟「订单记录」+ admin/黄丹/财务专员 — 2026-09-18 KK 定；2026-12-28 KK 开放给诗琪(cd_promotion)+雪梅(cd_supplier)
          ...(["admin", "cd_procurement", "finance", "cd_promotion", "cd_supplier"].includes(curRole) ? [["ordersummary", "单品统计"]] : []),
          // 店铺运维费用: admin + 成都·供应链 + 成都·采购(黄丹) + 财务专员 + 成都·推广(诗琪) — 2026-10-20 KK 定
          ...(["admin", "cd_supplier", "cd_procurement", "finance", "cd_promotion"].includes(curRole) ? [["opsfee", "运维费用"]] : []),
          // 成本台账: 所有成本项归集与缺失情况一目了然 — KK 2026-11-25 定
          ...(["admin", "fr", "cd_procurement", "finance", "cd_supplier"].includes(curRole) ? [["costbook", "成本台账"]] : []),
          // 店铺其他费用: 全部成员 — 2026-09-17 KK 定
          ["storeother", "其他费用"],
          // 店铺月度核算: admin + fr + 黄丹(仅三家) + 夏蕾 + 诗琪 — KK 2026-11-30 开放诗琪
          // 注: 能进页面 ≠ 能看全部。人工/场地/办公室费用明细/净利润 四行只 admin 可见 (组件内过滤)
          ...(["admin", "fr", "cd_procurement", "finance", "cd_promotion"].includes(curRole) ? [["storemonthly", "月度核算"]] : []),
          // 财务核算: admin + 成都采购(黄丹) + 财务专员 — 2026-09-18 KK 定
          ...(["admin", "cd_procurement", "finance"].includes(curRole) ? [["finance", "财务核算"]] : []),
          // 办公室费用明细: 可见 = admin(你) + fr(泺伊) + 黄丹 + 财务专员(夏蕾); 登记只有黄丹 — KK 2026-09-18 定
          ...(["admin", "fr", "cd_procurement", "finance"].includes(curRole) ? [["officeexpense", "办公室费用"]] : []),
          // 现金账: 只有 KK 本人可见 — 按邮箱锁, 其他 admin(bot) 看不到 — KK 2026-11-22 定
          ...(session?.user?.email === CASH_OWNER_EMAIL ? [["cashbook", "现金账"]] : [])
          ])
        ];
        const DEFS = [
          ["kpi", "监控指标", ["kpi"]],
          ["dev", "开发", ["shelf", "overview", "progress"]],
          ["promo", "广告推广", ["score", "skumap", "track", "asinlife", "keywordtrends", "adanalysis"]],
          ["supply", "供应链", ["purchase", "shipments", "inventory", "stockrecon", "afterstock", "orderrecords", "ordersummary"]],
          ["fin", "财务", ["opsfee", "costbook", "storeother", "storemonthly", "finance", "officeexpense", "cashbook"]],
        ];
        const groups = DEFS
          .map(([key, label, keys]) => ({ key, label, items: navTabs.filter(t => keys.includes(t[0])) }))
          .filter(g => g.items.length);
        const groupOfTab = {};
        groups.forEach(g => g.items.forEach(t => { groupOfTab[t[0]] = g.key; }));
        return (
          <div style={{ width: navOpen ? 192 : 46, flexShrink: 0, background: C.panel, borderRight: `1px solid ${C.line}`,
            padding: navOpen ? "10px 8px" : "10px 5px", transition: "width .15s ease",
            position: "sticky", top: 0, alignSelf: "flex-start", maxHeight: "100vh", overflowY: "auto" }}>
            <div className="tab" onClick={() => { if (!navOpen) setNavGroup(groupOfTab[tab] || groups[0]?.key || ""); setNavOpen(o => !o); }}
              title={navOpen ? "收起导航" : "展开导航"}
              style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 700, color: C.sub, padding: "6px 8px" }}>
              <span style={{ fontSize: 15, lineHeight: 1 }}>☰</span>
              {navOpen && <span>导航</span>}
            </div>
            {navOpen && groups.map(g => {
              const hasActive = g.items.some(t => t[0] === tab);
              const open = navGroup === g.key;
              return (
                <div key={g.key}>
                  <div onClick={() => setNavGroup(open ? "" : g.key)}
                    style={{ display: "flex", alignItems: "center", gap: 7, padding: "8px 10px", marginTop: 3, borderRadius: 6,
                      cursor: "pointer", background: hasActive ? C.brand + "0f" : "transparent",
                      color: hasActive ? C.brand : C.ink, fontSize: 12.5, fontWeight: 700 }}>
                    <span style={{ fontSize: 9.5, color: C.faint, width: 10 }}>{open ? "▾" : "▸"}</span>
                    {g.label}
                    {hasActive && <span style={{ marginLeft: "auto", width: 6, height: 6, borderRadius: "50%", background: C.brand }} />}
                  </div>
                  {open && g.items.map(([k, l]) => (
                    <div key={k} className="tab" onClick={() => { setTab(k); setNavOpen(false); }}
                      style={{ display: "block", margin: "2px 0 2px 20px", padding: "6px 10px", whiteSpace: "normal",
                        background: tab === k ? C.brand + "14" : "transparent",
                        color: tab === k ? C.brand : C.sub, fontWeight: tab === k ? 700 : 500,
                        border: tab === k ? `1px solid ${C.brand}55` : "1px solid transparent",
                        boxShadow: "none" }}>
                      {l}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        );
      })()}

      <div style={{ padding: "20px 24px 60px", flex: "1 1 0", minWidth: 0 }}>
        {/* 页面级错误兜底: 任何页面渲染报错都不再白屏, 而是把原因显示出来 (便于排查) */}
        <ErrorBoundary key={tab}>
        {tab === "kpi" && <KpiDashboard />}
        {tab === "shelf" && <Shelf />}
        {tab === "overview" && <Overview siteEvals={siteEvals} onPick={(p) => { setSel(p); setTab("progress"); }} />}
        {tab === "skumap" && <SkuMapping />}
        {tab === "track" && <OperationsPage page="track" role={curRole} />}
        {tab === "progress" && <LinkProgress />}
        {tab === "purchase" && <Purchase />}
        {tab === "shipments" && <Shipments />}
        {tab === "inventory" && <InventoryStats />}
        {tab === "stockrecon" && <StockRecon />}
        {tab === "afterstock" && <AfterStock />}
        {tab === "orderrecords" && <OrderRecords />}
        {tab === "asinlife" && <OperationsPage page="asinlife" role={curRole} />}
        {tab === "keywordtrends" && (
          <React.Suspense fallback={<div>正在加载关键词趋势…</div>}>
            <KeywordTrendsPage userId={session.user.id} />
          </React.Suspense>
        )}
        {tab === "adanalysis" && <AdAnalysisPage />}
        {tab === "score" && <PromoConfigTable page="score" />}
        {tab === "ordersummary" && <OrderSummary />}
        {tab === "opsfee" && <OpsFee />}
        {tab === "costbook" && <CostBook />}
        {tab === "storeother" && <StoreOtherExpense />}
        {tab === "storemonthly" && <StoreMonthly />}
        {tab === "finance" && <Finance />}
        {tab === "officeexpense" && <OfficeExpense />}
        {tab === "cashbook" && <CashBook />}
        </ErrorBoundary>
      </div>
    </div>
  );
}

// ---------------- 开发进度: 调研阶段 + 作业交接 (可拖拽) ----------------
function Overview({ siteEvals, onPick }) {
  // 作业交接: monitor_handoff 数据 (leaf_id → {box_key, start_at})
  const [handoffs, setHandoffs] = useState([]);
  // 交接历史 log (时间统计用)
  const [handoffLog, setHandoffLog] = useState([]);
  const [dragId, setDragId] = useState(null);
  const [hoverBox, setHoverBox] = useState(null);
  // 当前用户 + 角色 (从 EMAIL_TO_ROLE 解析)
  const [currentEmail, setCurrentEmail] = useState("");
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => { if (data && data.user) setCurrentEmail(data.user.email || ""); });
  }, []);
  const userRole = getUserRole(currentEmail);
  const roleLabel = getRoleLabel(userRole);
  // admin / 法国成员 → 阶段转化分析可见
  const isAdmin = userRole === "admin";
  const isFullAccess = userRole === "admin" || userRole === "fr";
  const [openPhases, setOpenPhases] = useState({});
  // 调研 4 阶段框的拖拽高亮 (按 phase key 索引, 修复前误用 useState-in-map 导致 hooks 违规)
  const [phaseDrag, setPhaseDrag] = useState({});
  // 调研阶段顺序 (拖拽流转: planning → pre_research → supplier → spec)
  const PHASE_ORDER = ["planning", "pre_research", "supplier", "spec"];
  // 调研阶段进度 (leaf_id+phase → start_at) - 显示进入时间 + 持续时长
  const [progress, setProgress] = useState([]);
  const [tick2, setTick2] = useState(0); // 拖拽换 phase 后强制刷新
  // 阶段转化分析: 起止日期 + 转化统计
  const [fromDate, setFromDate] = useState("2026-07-01");
  const [toDate, setToDate] = useState("2026-08-07");
  // leaf → 一级类目 (group 名) - 用于聚合显示
  const [lToGroup, setLToGroup] = useState({});

  const loadHandoffs = async () => {
    const { data, error } = await supabase.from("monitor_handoff").select("*");
    if (!error) setHandoffs(data || []);
  };
  useEffect(() => {
    (async () => {
      const [{ data: ls }, { data: cs }, { data: gs }, { data: bs }] = await Promise.all([
        supabase.from("shelf_leaves").select("id, leaf_name, cat_id"),
        supabase.from("shelf_cats").select("id, name, group_id"),
        supabase.from("shelf_groups").select("id, name, brand_code"),
        supabase.from("brands").select("code, full_name"),
      ]);
      const gById = {}; (gs || []).forEach(g => gById[g.id] = g);
      const cById = {}; (cs || []).forEach(c => cById[c.id] = c);
      const bByCode = {}; (bs || []).forEach(b => bByCode[b.code] = b);
      const m = {};
      (ls || []).forEach(l => {
        const c = cById[l.cat_id];
        const g = c && gById[c.group_id];
        const b = g && bByCode[g.brand_code];
        m[l.id] = {
          group: g ? g.name : null,
          groupId: g ? g.id : null,
          brand: b ? (b.full_name || b.code) : null,
          cat: c ? c.name : null,
        };
      });
      setLToGroup(m);
    })();
  }, []);
  useEffect(() => { loadHandoffs(); }, []);

  // 拉取交接历史 log (用于 h2/h3 时间统计, 需要 KK 先建表 monitor_handoff_log)
  const loadHandoffLog = async () => {
    try {
      const { data, error } = await supabase.from("monitor_handoff_log").select("*").order("moved_at");
      if (error) { setHandoffLog([]); return; }
      setHandoffLog(data || []);
    } catch (e) {
      setHandoffLog([]);
    }
  };
  useEffect(() => { loadHandoffLog(); }, []);

  // 组装: 每个框按 brand 聚合 (一级类目), 数量为 leaf 总数
  const boxMap = useMemo(() => {
    const m = {};
    HANDOFF_BOXES.forEach(b => { m[b.id] = { total: 0, byGroup: {} }; });
    (handoffs || []).forEach(h => {
      const info = h.cat_id ? (ID_NAME[h.cat_id] || null) : (ID_NAME[h.leaf_id] || null);
      if (!info) return;
      // 旧 leaf: h1 只显示 phase=planning; 新 cat: 全部显示
      if (h.box_key === "h1" && !h.cat_id && info.phase !== "planning") return;
      const start = h.start_at ? new Date(h.start_at) : null;
      const dur = start ? ((Date.now() - start.getTime()) / 86400000) : null;
      const durText = dur == null ? "—" : (dur < 1 ? `${Math.max(1, Math.round(dur * 24))} 小时` : `${Math.floor(dur)} 天 ${Math.round((dur % 1) * 24)} 小时`);
      // cat 卡的 group: 用 ID_NAME 查 path 拼出大类名, 否则 "未分类"
      const catInfo = h.cat_id ? ID_NAME[h.cat_id] : null;
      const lg = h.cat_id ? { group: (catInfo && catInfo.path) ? catInfo.path.split("/")[0].trim() : "未分类" } : (lToGroup[h.leaf_id] || {});
      const group = lg.group || "未分类";
      if (!m[h.box_key].byGroup[group]) m[h.box_key].byGroup[group] = [];
      m[h.box_key].byGroup[group].push({
        leafId: h.leaf_id,
        catId: h.cat_id,
        name: info.name,
        start: start ? start.toLocaleDateString("zh-CN") : "—",
        duration: durText,
      });
      m[h.box_key].total++;
    });
    return m;
  }, [handoffs, lToGroup]);

  // 拖拽换框: 权限检查 + 一致性校验 + 写历史 log + 重置计时
  // 规则:
  //   h1 → h2: 仅 成都供应链 + admin/fr
  //   h2 → h3: 仅 成都链接 + admin/fr
  //   h3 → h4: 仅 成都推广 + admin/fr
  //   admin/fr: 任意方向; 拖出 h1 → 其他框 (非 h2) 移出流程并标 researched_skip
  //   一致性: 目标框要求的状态与类目当前状态必须匹配 (BOX_ALLOWED_ST), 否则报错
  const moveTo = async (itemId, targetBox, isCat) => {
    if (!itemId || !targetBox) return;
    const isCatItem = !!isCat;
    // 找当前 box
    const cur = (handoffs || []).find(h => isCatItem ? h.cat_id === itemId : h.leaf_id === itemId);
    const fromBox = cur ? cur.box_key : null;
    // 权限检查
    if (!canDrop(fromBox, targetBox, userRole)) {
      const fromTitle = fromBox ? (HANDOFF_BOXES.find(b => b.id === fromBox) || {}).title : "(无)";
      const toTitle = (HANDOFF_BOXES.find(b => b.id === targetBox) || {}).title || targetBox;
      alert(`无权操作：${roleLabel} 不能把类目从「${fromTitle}」拖到「${toTitle}」`);
      return;
    }
    const now = new Date().toISOString();
    const info2 = ID_NAME[itemId];
    // admin/fr 拖出 h1 (到非 h2 框) → 移出交接流程 + 标 researched_skip
    if (isFullAccess && fromBox === "h1" && targetBox !== "h2") {
      const ok = confirm(`放弃此调研：将 "${info2 ? info2.name : itemId}" 标记为「已调研不做」并移出交接流程？`);
      if (!ok) return;
      if (isCatItem) {
        await supabase.from("shelf_cats").update({ st: "researched_skip" }).eq("id", itemId);
        await supabase.from("monitor_handoff").delete().eq("cat_id", itemId);
      } else {
        await supabase.from("shelf_leaves").update({ st: "researched_skip", phase: null }).eq("id", itemId);
        await supabase.from("monitor_handoff").delete().eq("leaf_id", itemId);
      }
      try {
        await supabase.from("monitor_handoff_log").insert({
          leaf_id: isCatItem ? null : itemId, cat_id: isCatItem ? itemId : null,
          from_box: fromBox, to_box: null, moved_at: now,
          moved_by_email: currentEmail, note: "researched_skip",
        });
      } catch (e) { /* 表可能未建 */ }
      await Promise.all([loadHandoffs(), loadHandoffLog()]);
      try { await fetchShelfData(); } catch (e) {}
      return;
    }
    // 一致性校验: 目标框要求的状态与类目当前状态匹配 (KK: 不一致弹报错框)
    // cat 跳过校验: 拖到 h4 自动变在售, 拖到 h2/h3 自动在调研 (KK 2026-08-10)
    const curSt = info2 ? info2.st : null;
    const allowedSt = BOX_ALLOWED_ST[targetBox];
    if (!isCatItem && allowedSt && curSt && !allowedSt.includes(curSt)) {
      const boxTitle = (HANDOFF_BOXES.find(b => b.id === targetBox) || {}).title || targetBox;
      const stLabel = SHELF_ST[curSt] ? SHELF_ST[curSt].label : curSt;
      const needLabel = allowedSt.map(s => (SHELF_ST[s] || {}).label || s).join(" / ");
      alert(`状态不一致：该类目当前是「${stLabel}」，不能拖到「${boxTitle}」（此阶段要求「${needLabel}」）。\n请先在类目明细把状态改为「${needLabel}」（或由管理员操作）。`);
      return;
    }
    // 规则: 类目必须完成调研闭环(定款 spec) 才能从调研期间(h1)拖到作业交接 (KK 2026-08-10)
    if (isCatItem && fromBox === "h1" && targetBox !== "h1" && info2 && info2.phase !== "spec") {
      alert("该类目还在调研阶段，未到「看样品」，不能进入作业交接。请先在「在调研」4 阶段中拖到「看样品」后再交接。");
      return;
    }
    // 写主表
    const payload = isCatItem
      ? { cat_id: itemId, leaf_id: null, box_key: targetBox, start_at: now }
      : { leaf_id: itemId, box_key: targetBox, start_at: now };
    const { error } = await supabase.from("monitor_handoff").upsert(payload, { onConflict: isCatItem ? "cat_id" : "leaf_id" });
    if (error) { alert("保存失败: " + error.message); return; }
    // 联动: cat 拖到 h4 → 类目明细变在售; h2/h3 → 在调研 (KK 2026-08-10)
    if (isCatItem) {
      if (targetBox === "h4") await supabase.from("shelf_cats").update({ st: "selling" }).eq("id", itemId);
      else if (targetBox === "h2" || targetBox === "h3") await supabase.from("shelf_cats").update({ st: "idle" }).eq("id", itemId);
    }
    // 写历史 log
    try {
      await supabase.from("monitor_handoff_log").insert({
        leaf_id: isCatItem ? null : itemId,
        cat_id: isCatItem ? itemId : null,
        from_box: fromBox,
        to_box: targetBox,
        moved_at: now,
        moved_by_email: currentEmail,
      });
    } catch (e) { /* 表可能未建, 不影响主流程 */ }
    await Promise.all([loadHandoffs(), loadHandoffLog()]);
    try { await fetchShelfData(); } catch (e) {}
  };

  // 拖拽换调研阶段: 更新 shelf_leaves.phase + 记录 monitor_research_progress + 刷新
  // 权限: 默认全部登录用户可操作 (KK: 除交接拖拽外其他全开)
  const movePhase = async (itemId, targetPhase, isCat) => {
    if (!itemId || !targetPhase) return;
    if (isCat) { console.log("[movePhase] cat=", itemId, "→", targetPhase);
      // 类目: 更新 shelf_cats.phase (类目明细不显示 phase, 只影响开发进度)
      const { error: e1 } = await supabase.from("shelf_cats").update({ phase: targetPhase }).eq("id", itemId);
      if (e1) { alert("保存失败: " + e1.message); return; }
      await loadHandoffs();
      try { await fetchShelfData(); } catch (e) {}
      setTick2(t => t + 1);
      return;
    }
    const { error: e1 } = await supabase.from("shelf_leaves").update({ phase: targetPhase }).eq("id", itemId);
    if (e1) { alert("保存失败: " + e1.message); return; }
    try {
      const { error: e2 } = await supabase.from("monitor_research_progress")
        .upsert({ leaf_id: itemId, phase: targetPhase, start_at: new Date().toISOString() }, { onConflict: "leaf_id, phase" });
      if (e2) alert("进度记录失败(请确认已建表 monitor_research_progress): " + e2.message);
    } catch (err) {
      alert("进度记录失败(请确认已建表 monitor_research_progress): " + err.message);
    }
    // 刷新: 重新拉 progress + shelf 数据 + handoff, 触发界面重渲染
    const { data: p } = await supabase.from("monitor_research_progress").select("*");
    if (p) setProgress(p);
    await loadHandoffs();
    await fetchShelfData();
    setTick2(t => t + 1);
  };

  const resolve = (e) => {
    const info = ID_NAME[e.target_id];
    return info ? info.name : `${e.target_kind || ""}#${(e.target_id || "").slice(0, 8)}`;
  };

  // 调研 4 阶段按 brand (一级类目) 聚合, 默认折叠
  // 调研阶段进度: leaf_id+phase → start_at (供 phaseMap 显示持续时间)
  useEffect(() => {
    (async () => {
      const { data } = await supabase.from("monitor_research_progress").select("*");
      setProgress(data || []);
    })();
  }, []);

  // 拖动源 box (用于视觉提示哪些目标框可放置)
  const dragFromBox = useMemo(() => {
    if (!dragId) return null;
    const h = (handoffs || []).find(x => dragId.isCat ? x.cat_id === dragId.id : x.leaf_id === dragId.id);
    return h ? h.box_key : null;
  }, [dragId, handoffs]);

  // 交接时间统计: h1 / h2 / h3 各自的时长分析
  //   - historical: 从 monitor_handoff_log 计算"曾在该框停留过"的时长
  //   - current: 当前在框中的项 + 累计时长
  //   - dist: 时长分布 (<3 / 3-7 / 7-14 / >=14 天)
  //   - byGroup: 按一级类目聚合 (平均时长)
  const handoffStats = useMemo(() => {
    const result = { h1: emptyBoxStat(), h2: emptyBoxStat(), h3: emptyBoxStat() };
    // 按 leaf_id 排序的 log
    const logsByLeaf = {};
    (handoffLog || []).forEach(l => {
      if (!logsByLeaf[l.leaf_id]) logsByLeaf[l.leaf_id] = [];
      logsByLeaf[l.leaf_id].push(l);
    });
    // 从 log 算历史停留时长
    const histDurs = { h1: [], h2: [], h3: [] };
    Object.entries(logsByLeaf).forEach(([leafId, logs]) => {
      for (let i = 1; i < logs.length; i++) {
        const cur = logs[i];
        const prev = logs[i - 1];
        const box = cur.from_box;
        if (!box || (box !== "h1" && box !== "h2" && box !== "h3")) continue;
        const dur = (new Date(cur.moved_at) - new Date(prev.moved_at)) / 86400000;
        if (dur < 0 || dur > 365) continue; // 异常数据
        const group = (lToGroup[leafId] || {}).group || "未分类";
        histDurs[box].push({ leafId, dur, group, source: "historical" });
      }
    });
    // 当前 in-box 累计 (从主表 start_at 到 now)
    const curDurs = { h1: [], h2: [], h3: [] };
    (handoffs || []).forEach(h => {
      if (!h.start_at) return;
      if (h.box_key !== "h1" && h.box_key !== "h2" && h.box_key !== "h3") return;
      const dur = (Date.now() - new Date(h.start_at).getTime()) / 86400000;
      const group = (lToGroup[h.leaf_id] || {}).group || "未分类";
      curDurs[h.box_key].push({ leafId: h.leaf_id, dur, group, source: "current" });
    });
    // 聚合
    ["h1", "h2", "h3"].forEach(boxId => {
      const all = [...histDurs[boxId], ...curDurs[boxId]];
      const byGroup = {};
      all.forEach(a => {
        if (!byGroup[a.group]) byGroup[a.group] = { count: 0, durs: [] };
        byGroup[a.group].count++;
        byGroup[a.group].durs.push(a.dur);
      });
      const durs = all.map(a => a.dur).sort((a, b) => a - b);
      const sum = durs.reduce((s, x) => s + x, 0);
      result[boxId] = {
        total: all.length,
        current: curDurs[boxId].length,
        historical: histDurs[boxId].length,
        avg: durs.length ? sum / durs.length : 0,
        median: durs.length ? durs[Math.floor(durs.length / 2)] : 0,
        max: durs.length ? durs[durs.length - 1] : 0,
        min: durs.length ? durs[0] : 0,
        dist: {
          lt3: all.filter(a => a.dur < 3).length,
          d3_7: all.filter(a => a.dur >= 3 && a.dur < 7).length,
          d7_14: all.filter(a => a.dur >= 7 && a.dur < 14).length,
          gte14: all.filter(a => a.dur >= 14).length,
        },
        byGroup,
      };
    });
    return result;
  }, [handoffs, handoffLog, lToGroup]);

  // 调研 4 阶段按 一级类目 (group) 聚合, 显示移动时间 + 持续时长
  const phaseMap = useMemo(() => {
    const m = {};
    Object.keys(LEAF_PHASE).forEach(k => { m[k] = { total: 0, byGroup: {} }; });
    (IDLE_LEAVES || []).forEach(l => {
      const k = l.phase || "未细分";
      if (!m[k]) m[k] = { total: 0, byGroup: {} };
      const group = lToGroup[l.id]?.group || "未分类";
      const prog = (progress || []).find(p => p.leaf_id === l.id && p.phase === k);
      const start = prog ? new Date(prog.start_at) : null;
      const dur = start ? ((Date.now() - start.getTime()) / 86400000) : null;
      const durText = dur == null ? "—" : (dur < 1 ? `${Math.max(1, Math.round(dur * 24))} 小时` : `${Math.floor(dur)} 天 ${Math.round((dur % 1) * 24)} 小时`);
      if (!m[k].byGroup[group]) m[k].byGroup[group] = [];
      m[k].byGroup[group].push({ ...l, isCat: false, enterAt: prog ? prog.start_at : null, duration: durText });
      m[k].total++;
    });
    // 类目 (st=idle 的 cat): 默认 phase=planning, group=大类名 (KK 2026-08-10)
    Object.entries(BRAND_SHELF).forEach(([b, info]) => {
      (info.groups || []).forEach(g => {
        const walk = (c) => {
          if (c.st === "idle") {
            const k = c.phase || "planning";
            if (!m[k]) m[k] = { total: 0, byGroup: {} };
            const group = (g.name && g.name !== "__flat__") ? g.name : ((info.fullName || b) + " / 未分类");
            if (!m[k].byGroup[group]) m[k].byGroup[group] = [];
            m[k].byGroup[group].push({ id: c.id, name: c.name, isCat: true, phase: k, enterAt: null, duration: "—" });
            m[k].total++;
          }
          (c.children || []).forEach(s => walk(s));
        };
        (g.cats || []).forEach(c => walk(c));
      });
    });
    return m;
  }, [lToGroup, progress, tick2, BRAND_SHELF]);

  // 阶段转化统计: 时间段内进入某 phase 的 leaf, 按最终 phase 分布
  const phaseTrans = useMemo(() => {
    const res = {};
    PHASE_ORDER.forEach(p => res[p] = { total: 0, dist: {} });
    if (!fromDate || !toDate) return res;
    const from = new Date(fromDate + "T00:00:00");
    const to = new Date(toDate + "T23:59:59");
    // leaf_id → 所有 phase 记录
    const byLeaf = {};
    (progress || []).forEach(p => {
      const st = new Date(p.start_at);
      if (st < from || st > to) return;
      if (!byLeaf[p.leaf_id]) byLeaf[p.leaf_id] = [];
      byLeaf[p.leaf_id].push(p.phase);
    });
    // 每个起点 phase: 时间段内进入该 phase 的 leaf, 最终 phase = 其所有记录中顺序最大的
    PHASE_ORDER.forEach(fromP => {
      Object.entries(byLeaf).forEach(([leafId, phases]) => {
        if (phases.includes(fromP)) {
          res[fromP].total++;
          const idxs = PHASE_ORDER.map((p, i) => phases.includes(p) ? i : -1).filter(i => i >= 0);
          const finalIdx = Math.max(...idxs);
          const finalP = PHASE_ORDER[finalIdx];
          res[fromP].dist[finalP] = (res[fromP].dist[finalP] || 0) + 1;
        }
      });
    });
    return res;
  }, [progress, fromDate, toDate]);

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>目前在调研的产品</div>
          <div style={{ fontSize: 12, color: C.sub, marginTop: 3 }}>按 4 个调研阶段分组 · 一级类目聚合 · 点开品牌查看具体 leaf</div>
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 1, background: C.line, border: `1px solid ${C.line}`, borderRadius: 10, overflow: "hidden" }}>
        {Object.entries(LEAF_PHASE).map(([k, v]) => {
          const data = phaseMap[k] || { total: 0, byBrand: {} };
          const isOpen = !!openPhases[k];
          const isPhaseDragging = !!phaseDrag[k];
          return (
            <div key={k}
              onDragOver={(e) => { e.preventDefault(); setPhaseDrag(s => ({ ...s, [k]: true })); }}
              onDragLeave={() => setPhaseDrag(s => ({ ...s, [k]: false }))}
              onDrop={(e) => { e.preventDefault(); setPhaseDrag(s => ({ ...s, [k]: false })); if (dragId) movePhase(dragId.id, k, dragId.isCat); }}
              style={{ background: C.panel, padding: "14px 12px", minHeight: 60, border: isPhaseDragging ? `2px dashed ${v.color}` : "2px solid transparent", borderRadius: 6 }}>
              <div onClick={() => setOpenPhases(s => ({ ...s, [k]: !s[k] }))}
                style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", userSelect: "none" }}>
                <span style={{ width: 10, height: 10, borderRadius: 3, background: v.color, display: "inline-block" }} />
                <span style={{ fontSize: 12, color: C.ink, fontWeight: 600 }}>{v.label}</span>
                <span style={{ marginLeft: "auto", fontSize: 11, color: C.sub }}>{data.total}</span>
              </div>
              {isOpen && (
                <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
                  {Object.entries(data.byGroup).sort((a, b) => b[1].length - a[1].length).map(([group, items]) => (
                    <details key={group} style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, padding: "5px 7px" }}>
                      <summary style={{ fontSize: 11, fontWeight: 600, color: C.ink, cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}>
                        <span>{group}</span>
                        <span style={{ marginLeft: "auto", fontSize: 10, color: C.sub, fontWeight: 500 }}>{items.length}</span>
                      </summary>
                      <div style={{ marginTop: 5, paddingLeft: 6, borderLeft: `2px solid ${v.color}` }}>
                        {items.map(l => (
                          <div key={l.id} draggable
                            onDragStart={(e) => { e.dataTransfer.setData("text/plain", l.id); setDragId({ id: l.id, isCat: !!l.isCat }); }}
                            onDragEnd={() => setDragId(null)}
                            style={{ padding: "3px 0", fontSize: 12, cursor: "grab" }}>
                            <div style={{ color: C.ink }}>{l.name}{l.isCat && <span style={{ fontSize: 10, color: C.faint, marginLeft: 4 }}>· 类目</span>}</div>
                            <div style={{ fontSize: 10, color: C.faint, marginTop: 2, display: "flex", gap: 8 }}>
                              <span>{l.enterAt ? "入: " + new Date(l.enterAt).toLocaleDateString("zh-CN") : "入: —"}</span>
                              <span>· {l.duration}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </details>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* 作业交接框: 5 个阶段 4 个交接点, 按品牌聚合 + 下拉查看具体 leaf */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>作业交接</div>
          <div style={{ fontSize: 12, color: C.sub, marginTop: 3 }}>5 个阶段 · 4 个交接节点 · 拖拽类目到目标框即交接并重新计时 · 一级类目聚合显示</div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          <span style={{ fontSize: 11, color: C.faint }}>当前角色</span>
          <span style={{ fontSize: 12, color: C.ink, fontWeight: 600, padding: "3px 10px", borderRadius: 6,
            background: (userRole === "admin" || userRole === "fr") ? `${C.brand}22` : (userRole ? `${C.line}` : "#e9eef5"),
            border: `1px solid ${(userRole === "admin" || userRole === "fr") ? C.brand : (userRole ? C.line : "#fdecea")}` }}>
            {roleLabel}
          </span>
          {userRole && !isFullAccess && (
            <span style={{ fontSize: 10, color: C.faint }}>
              {userRole === "cd_supplier" && "(调研期间 → 链接制作)"}
              {userRole === "cd_link" && "(链接制作期间 → 采购备货)"}
              {userRole === "cd_promotion" && "(采购备货 → 进入可售)"}
            </span>
          )}
          {isFullAccess && <span style={{ fontSize: 10, color: C.faint }}>(全权限 · 拖出 h1 非 h2 自动标记为「已调研不做」)</span>}
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 12 }}>
        {HANDOFF_BOXES.map(box => {
          const data = boxMap[box.id] || { total: 0, byGroup: {} };
          const groupList = Object.entries(data.byGroup).sort((a, b) => b[1].length - a[1].length);
          // 权限计算
          const canDragFrom = canDrag(box.id, userRole);
          const isDragging = !!dragId;
          // 拖动时, 该框对当前用户来说是否是合法放置目标
          const dropAllowed = isDragging && dragFromBox !== box.id ? canDrop(dragFromBox, box.id, userRole) : true;
          const dropDenied = isDragging && dragFromBox !== box.id && !dropAllowed;
          // 边框 / 背景
          const borderColor = dropDenied ? "#b8433a"
            : hoverBox === box.id ? box.color
            : (isDragging && !canDragFrom) ? "#e9eef5"  // 当前用户不能从这框拖, 整体置灰
            : C.line;
          return (
            <div key={box.id}
              onDragOver={(e) => {
                e.preventDefault();
                if (!dragFromBox || dragFromBox === box.id) { setHoverBox(box.id); return; }
                if (canDrop(dragFromBox, box.id, userRole)) setHoverBox(box.id);
                else setHoverBox("__denied__");
              }}
              onDragLeave={() => setHoverBox(null)}
              onDrop={(e) => { e.preventDefault(); setHoverBox(null); if (dragId) moveTo(dragId.id, box.id, dragId.isCat); }}
              style={{ background: C.panel, border: `1px solid ${borderColor}`, borderRadius: 12, padding: "16px 18px", minHeight: 180, transition: "border .15s", opacity: (isDragging && !canDragFrom && !dropAllowed) ? 0.55 : 1 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
                <span style={{ width: 10, height: 10, borderRadius: 3, background: box.color, display: "inline-block" }} />
                <span style={{ fontSize: 13, fontWeight: 700, color: C.ink }}>{box.title}</span>
                <span style={{ marginLeft: "auto", fontSize: 11, color: C.faint }}>{data.total} 项</span>
              </div>
              {box.sub && <div style={{ fontSize: 11, color: C.sub, marginBottom: 12 }}>{box.sub}</div>}
              {dropDenied && <div style={{ fontSize: 11, color: "#b8433a", marginBottom: 8 }}>⚠ {roleLabel} 无权放入此框</div>}
              {data.total ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {groupList.map(([group, items]) => (
                    <div key={group} style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, padding: "6px 8px", marginBottom: 4 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: C.ink, display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                        <span>{group}</span>
                        <span style={{ marginLeft: "auto", fontSize: 10, color: C.sub, fontWeight: 500 }}>{items.length} 项</span>
                      </div>
                      <div style={{ paddingLeft: 8, borderLeft: `2px solid ${box.color}` }}>
                        {items.map((it, i) => (
                          <div key={it.catId || it.leafId} draggable={canDragFrom}
                            onDragStart={(e) => {
                              if (!canDragFrom) { e.preventDefault(); return; }
                              const did = it.catId || it.leafId;
                              e.dataTransfer.setData("text/plain", did);
                              setDragId({ id: did, isCat: !!it.catId });
                            }}
                            onDragEnd={() => setDragId(null)}
                            style={{ padding: "5px 0", borderTop: i ? `1px solid ${C.line}` : "none", fontSize: 12, cursor: canDragFrom ? "grab" : "not-allowed" }}>
                            <div style={{ color: canDragFrom ? C.ink : C.faint, fontWeight: 600 }}>{it.name}{it.catId && <span style={{ fontSize: 10, color: C.faint, marginLeft: 4 }}>· 类目</span>}{!canDragFrom && <span style={{ fontSize: 10, color: C.faint, marginLeft: 6 }}>🔒</span>}</div>
                            <div style={{ fontSize: 10, color: C.faint, marginTop: 2, display: "flex", gap: 8 }}>
                              <span>起: {it.start}</span>
                              <span>· 时长: {it.duration}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : <div style={{ fontSize: 11, color: C.faint }}>暂无交接中</div>}
            </div>
          );
        })}
      </div>

      {/* 交接时间统计: h1 / h2 / h3 各自时长分析 (历史 + 当前) */}
      <div style={{ marginTop: 28 }}>
        <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 14, fontWeight: 700 }}>交接时间统计</div>
          <div style={{ fontSize: 12, color: C.sub, marginTop: 3 }}>
            h1 / h2 / h3 框的时长分布 · 数据来自 monitor_handoff_log (历史) + monitor_handoff (当前) · KK 需先建 log 表
          </div>
        </div>
        {handoffLog.length === 0 && (
          <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 10, padding: "14px 18px", fontSize: 12, color: C.faint, marginBottom: 12 }}>
            提示：monitor_handoff_log 表未建或暂无历史数据. 请在 Supabase SQL Editor 跑 <code style={{ background: C.panel2, padding: "1px 5px", borderRadius: 3, color: C.brand }}>sql/monitor_handoff_log.sql</code> 创建表, 之后所有交接移动会自动写 log.
          </div>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 14 }}>
          {["h1", "h2", "h3"].map(boxId => {
            const box = HANDOFF_BOXES.find(b => b.id === boxId);
            const s = handoffStats[boxId];
            const hasData = s.total > 0;
            const distPct = (n) => s.total ? Math.round((n / s.total) * 100) : 0;
            const grpList = Object.entries(s.byGroup).sort((a, b) => b[1].count - a[1].count);
            return (
              <div key={boxId} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: "16px 18px" }}>
                {/* 标题 */}
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
                  <span style={{ width: 10, height: 10, borderRadius: 3, background: box.color, display: "inline-block" }} />
                  <span style={{ fontSize: 13, fontWeight: 700, color: C.ink }}>{box.title}</span>
                  <span style={{ marginLeft: "auto", fontSize: 11, color: C.faint }}>共 {s.total} 项 (当前 {s.current} / 历史 {s.historical})</span>
                </div>

                {/* 概览: 平均/中位/最长 */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10, marginBottom: 14 }}>
                  <div>
                    <div style={{ fontSize: 10, color: C.sub }}>平均</div>
                    <div style={{ fontSize: 18, fontWeight: 700, color: hasData ? C.ink : C.faint, marginTop: 2 }}>{hasData ? fmtDays(s.avg) : "—"}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 10, color: C.sub }}>中位</div>
                    <div style={{ fontSize: 18, fontWeight: 700, color: hasData ? C.ink : C.faint, marginTop: 2 }}>{hasData ? fmtDays(s.median) : "—"}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 10, color: C.sub }}>最长 / 最短</div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: hasData ? C.ink : C.faint, marginTop: 4 }}>{hasData ? `${fmtDays(s.max)} / ${fmtDays(s.min)}` : "—"}</div>
                  </div>
                </div>

                {/* 时长分布 */}
                <div style={{ fontSize: 11, color: C.sub, fontWeight: 600, marginBottom: 6 }}>时长分布</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, marginBottom: 14 }}>
                  {[
                    { k: "lt3", label: "< 3 天", c: "#2ecc71" },
                    { k: "d3_7", label: "3-7 天", c: "#3498db" },
                    { k: "d7_14", label: "7-14 天", c: "#b07414" },
                    { k: "gte14", label: "≥ 14 天", c: "#b8433a" },
                  ].map(b => {
                    const n = s.dist[b.k];
                    return (
                      <div key={b.k} style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, padding: "8px 10px" }}>
                        <div style={{ fontSize: 10, color: b.c, fontWeight: 600 }}>{b.label}</div>
                        <div style={{ fontSize: 16, fontWeight: 700, color: n ? C.ink : C.faint, marginTop: 2 }}>{n}</div>
                        <div style={{ fontSize: 10, color: C.faint, marginTop: 2 }}>{distPct(n)}%</div>
                      </div>
                    );
                  })}
                </div>

                {/* 按一级类目 */}
                <div style={{ fontSize: 11, color: C.sub, fontWeight: 600, marginBottom: 6 }}>按一级类目 (项数 · 平均时长)</div>
                {grpList.length ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    {grpList.map(([g, info]) => {
                      const avg = info.durs.reduce((s, x) => s + x, 0) / info.durs.length;
                      return (
                        <div key={g} style={{ display: "flex", alignItems: "center", fontSize: 12, padding: "4px 8px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 4 }}>
                          <span style={{ color: C.ink, fontWeight: 600 }}>{g}</span>
                          <span style={{ marginLeft: 10, color: C.faint }}>{info.count} 项</span>
                          <span style={{ marginLeft: "auto", color: C.ink, fontWeight: 600 }}>{fmtDays(avg)}</span>
                        </div>
                      );
                    })}
                  </div>
                ) : <div style={{ fontSize: 11, color: C.faint, padding: "6px 0" }}>暂无数据</div>}
              </div>
            );
          })}
        </div>
      </div>

      {isFullAccess && (
        <>
          {/* 阶段转化分析: 任意时间段内 状态转换统计 (仅 admin/法国 可见) */}
          <SectionTitle t="阶段转化分析" sub="统计任意时间段内进入某阶段, 并最终到达后续阶段的类目数量（仅管理员/法国可见）" />
      <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: "16px 18px" }}>
        <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 14 }}>
          <span style={{ fontSize: 12, color: C.sub }}>从</span>
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)}
            style={{ padding: "6px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12 }} />
          <span style={{ fontSize: 12, color: C.sub }}>到</span>
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)}
            style={{ padding: "6px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12 }} />
        </div>

        {/* 转化表: 行=起点阶段, 列=最终阶段 */}
        <div style={{ border: `1px solid ${C.line}`, borderRadius: 8, overflow: "hidden" }}>
          <div style={{ display: "grid", gridTemplateColumns: `1.2fr repeat(${PHASE_ORDER.length + 1},1fr)`, background: "#1f3a68", fontSize: 11, color: "#fff", fontWeight: 600 }}>
            <div style={{ padding: "9px 12px" }}>起点阶段 (时间段内进入)</div>
            {PHASE_ORDER.map(p => <div key={p} style={{ padding: "9px 12px", textAlign: "center" }}>{LEAF_PHASE[p] ? LEAF_PHASE[p].label.replace("在调研-", "") : p}</div>)}
            <div style={{ padding: "9px 12px", textAlign: "center" }}>合计</div>
          </div>
          {PHASE_ORDER.map(fromP => {
            const row = phaseTrans[fromP] || { total: 0, dist: {} };
            return (
              <div key={fromP} style={{ display: "grid", gridTemplateColumns: `1.2fr repeat(${PHASE_ORDER.length + 1},1fr)`, borderTop: `1px solid ${C.line}`, fontSize: 12, background: C.panel }}>
                <div style={{ padding: "9px 12px", color: C.ink, fontWeight: 600 }}>
                  {LEAF_PHASE[fromP] ? LEAF_PHASE[fromP].label.replace("在调研-", "") : fromP}
                </div>
                {PHASE_ORDER.map(toP => (
                  <div key={toP} style={{ padding: "9px 12px", textAlign: "center", color: row.dist[toP] ? C.ink : C.sub, fontWeight: row.dist[toP] ? 700 : 500 }}>
                    {row.dist[toP] || "—"}
                  </div>
                ))}
                <div style={{ padding: "9px 12px", textAlign: "center", color: C.ink, fontWeight: 700, fontSize: 13 }}>{row.total || "—"}</div>
              </div>
            );
          })}
        </div>
        <div style={{ fontSize: 11, color: C.faint, marginTop: 10 }}>
          例: 选中 2026-07-01 ~ 2026-07-31, 「拉数据」行 + 「看样品」列 = 7月进入拉数据且最终到达看样品的类目数
        </div>
      </div>
        </>
      )}
    </div>
  );
}

// ---------------- 产品跨站对比 ----------------
// 从货架聚合出可搜索的条目: 产品 + 末端类目
function collectSearchable() {
  const items = [];
  Object.keys(BRAND_SHELF).forEach(brandKey => {
    const brand = BRAND_SHELF[brandKey];
    if (brand.flat) return;
    brand.groups.forEach(g => {
      g.cats.forEach(c => {
        if (c.st === "skip") return;
        const detail = catDetail(c.name, g.name);
        if (!detail || !detail.leaves) return;
        detail.leaves.forEach(lf => {
          // 末端类目本身作为一条
          items.push({
            type: "leaf",
            name: lf.leaf,
            path: lf.path,
            brand: brand.fullName || brandKey,
            store: brand.store,
            group: g.name,
            parentCat: c.name,
            frStatus: lf.products && lf.products.some(p => p.st === "selling") ? "已立项" : (lf.st === "idle" ? "分析中" : "已出结论"),
            frConclusion: lf.products && lf.products.some(p => p.st === "selling") ? "recommend" : null,
            products: lf.products || [],
            suppliers: lf.suppliers || [],
          });
          // 每个产品也作为一条
          (lf.products || []).forEach(p => {
            items.push({
              type: "product",
              name: p.name,
              path: lf.path,
              leafName: lf.leaf,
              brand: brand.fullName || brandKey,
              store: brand.store,
              group: g.name,
              parentCat: c.name,
              frStatus: p.st === "selling" ? "已立项" : "分析中",
              frConclusion: p.st === "selling" ? "recommend" : null,
              productStatus: p.st,
              suppliers: lf.suppliers || [],
            });
          });
        });
      });
    });
  });
  return items;
}

// ---------------- SKU 跟踪 ----------------
function Track({ selSku, setSelSku }) {
  const [openId, setOpenId] = useState(null);
  const [filterLevel, setFilterLevel] = useState("all"); // all | critical | warning | optimize | normal
  const [alertFilter, setAlertFilter] = useState(false); // 只看有警报的类目

  // 等级排序 + 过滤
  const order = { critical: 0, warning: 1, optimize: 2, normal: 3 };
  const visible = MONITOR_CATEGORIES
    .filter(c => filterLevel === "all" || c.level === filterLevel)
    .filter(c => !alertFilter || c.alerts.length > 0)
    .sort((a, b) => order[a.level] - order[b.level]);

  // 警报统计
  const tally = MONITOR_CATEGORIES.reduce((acc, c) => { acc[c.level]++; return acc; }, { critical: 0, warning: 0, optimize: 0, normal: 0 });

  // 表格配色 (仿截图 2)
  const H_BG = "#1f3a68", H_FG = "#ffffff";
  const ROW_A = "#f4f8fd", ROW_B = "#ffffff";
  const CELL_NUM = "#eaf2fb", CELL_RATING = "#fff3d6", CELL_PRICE = "#fff7e0", CELL_REV = "#eaf6ec";

  const AsinRow = ({ a, i, kind, self }) => {
    const rowBg = i % 2 === 0 ? ROW_A : ROW_B;
    const stockColor = a.stock === "out_of_stock" ? "#e74c3c" : a.stock === "low_stock" ? "#f4b400" : "#2ecc71";
    const stockText = a.stock === "out_of_stock" ? "缺货" : a.stock === "low_stock" ? "低库存" : "在售";
    return (
      <div key={a.asin} style={{ display: "grid", gridTemplateColumns: "1.4fr .8fr 1fr 1fr 1fr 1fr 1fr 0.8fr",
        background: rowBg, fontSize: 12, color: "#172033", borderTop: i ? `1px solid #d9e1ec` : "none" }}>
        <div style={{ padding: "8px 12px" }}>
          <a href={`https://amazon.fr/dp/${a.asin}`} target="_blank" rel="noreferrer"
            style={{ color: "#0f5e9c", fontWeight: 600, textDecoration: "none" }}>
            {a.asin}
          </a>
          <div style={{ fontSize: 10, color: "#5f6b7a", marginTop: 2 }}>{a.title}</div>
        </div>
        <div style={{ padding: "8px 12px", color: "#5f6b7a" }}>
          <span style={{ padding: "1px 6px", borderRadius: 8, fontSize: 10,
            background: self ? "#eaf6ec" : kind === "fixed" ? "#fff3d6" : "#eaf2fb",
            color: self ? "#1a7a3a" : kind === "fixed" ? "#a06b00" : "#0f5e9c" }}>
            {self ? "自有" : kind === "fixed" ? "固定竞品" : "动态"}
          </span>
        </div>
        <div style={{ padding: "8px 12px", color: stockColor, fontWeight: 600 }}>{stockText}</div>
        <div style={{ padding: "8px 12px", background: CELL_PRICE, fontWeight: 600 }}>€{a.price}</div>
        <div style={{ padding: "8px 12px", background: CELL_NUM, fontWeight: 600 }}>#{a.bsr.toLocaleString()}</div>
        <div style={{ padding: "8px 12px", background: CELL_RATING, fontWeight: 600 }}>{a.rating}</div>
        <div style={{ padding: "8px 12px", background: CELL_REV, fontWeight: 600 }}>{a.reviews}</div>
        <div style={{ padding: "8px 12px", color: "#5f6b7a", fontSize: 11 }}>{kind === "dynamic" ? "—" : "—"}</div>
      </div>
    );
  };

  return (
    <div>
      <SectionTitle t="链接日级跟进" sub="按末端类目组织 · 四档警报等级 · 自有/固定竞品/动态竞品日级数据" />

      {/* 警报统计 + 过滤 */}
      <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap", alignItems: "center" }}>
        <div onClick={() => setFilterLevel("all")}
          style={{ padding: "6px 12px", borderRadius: 8, fontSize: 12, cursor: "pointer",
            border: `1px solid ${filterLevel === "all" ? "#0f5e9c" : "#d9e1ec"}`,
            background: filterLevel === "all" ? "#0f5e9c" : "transparent", color: filterLevel === "all" ? "#fff" : "#172033" }}>
          全部 {MONITOR_CATEGORIES.length}
        </div>
        {Object.entries(ALERT_LEVEL).map(([k, v]) => (
          <div key={k} onClick={() => setFilterLevel(filterLevel === k ? "all" : k)}
            style={{ padding: "6px 12px", borderRadius: 8, fontSize: 12, cursor: "pointer",
              border: `1px solid ${filterLevel === k ? v.color : "#d9e1ec"}`,
              background: filterLevel === k ? `${v.color}22` : "transparent", color: v.color, fontWeight: 600 }}>
            {v.icon} {v.label} {tally[k]}
          </div>
        ))}
        <label style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "#5f6b7a", cursor: "pointer" }}>
          <input type="checkbox" checked={alertFilter} onChange={(e) => setAlertFilter(e.target.checked)} />
          只看有警报
        </label>
      </div>

      {/* 类目卡片列表 */}
      {visible.length === 0 ? (
        <div style={{ padding: 40, textAlign: "center", color: "#5f6b7a", fontSize: 13, border: "1px dashed #d9e1ec", borderRadius: 12 }}>
          当前筛选下没有监控类目
        </div>
      ) : visible.map(cat => {
        const lvl = ALERT_LEVEL[cat.level];
        const allAsins = [
          ...cat.self.map(a => ({ ...a, kind: "self" })),
          ...cat.fixed.map(a => ({ ...a, kind: "fixed" })),
          ...cat.dynamic.map(a => ({ ...a, kind: "dynamic" })),
        ];
        const selfStock = cat.self[0];
        const stockWarn = selfStock && selfStock.stock !== "in_stock";
        const isOpen = openId === cat.id;
        return (
          <div key={cat.id} style={{ background: "#fff", border: "1px solid #d9e1ec", borderRadius: 12, marginBottom: 14, overflow: "hidden" }}>
            {/* 卡片顶栏 */}
            <div onClick={() => setOpenId(isOpen ? null : cat.id)}
              style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 18px", cursor: "pointer" }}>
              {/* 左侧等级色条 */}
              <div style={{ width: 6, alignSelf: "stretch", background: lvl.color, borderRadius: 3 }} />
              <div style={{ fontSize: 11, color: lvl.color, fontWeight: 700, minWidth: 60 }}>{lvl.icon} {lvl.label}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: "#172033" }}>{cat.name}</div>
                <div style={{ fontSize: 11, color: "#5f6b7a", marginTop: 2 }}>
                  {cat.site} · 自有 {cat.self.length} · 固定竞品 {cat.fixed.length} · 动态 {cat.dynamic.length}
                  {cat.alerts.length > 0 && <span style={{ marginLeft: 8, color: lvl.color }}>· {cat.alerts.length} 项预警</span>}
                </div>
              </div>
              {selfStock && (
                <div style={{ fontSize: 11, color: stockWarn ? "#e74c3c" : "#5f6b7a" }}>
                  自有: #{selfStock.bsr.toLocaleString()} · €{selfStock.price} · ★{selfStock.rating} · {selfStock.reviews}评论
                </div>
              )}
              <div style={{ fontSize: 11, color: "#5f6b7a" }}>更新 {cat.updated}</div>
            </div>

            {/* 预警条 */}
            {cat.alerts.length > 0 && (
              <div style={{ background: `${lvl.color}0d`, padding: "8px 18px", borderTop: "1px solid #d9e1ec", fontSize: 11 }}>
                {cat.alerts.map((a, i) => (
                  <div key={i} style={{ color: "#172033", marginBottom: 2 }}>
                    <span style={{ color: ALERT_LEVEL[a.level].color, fontWeight: 600 }}>{ALERT_LEVEL[a.level].icon} {a.rule}</span>
                    <span style={{ color: "#5f6b7a", marginLeft: 8 }}>· {a.detail}</span>
                  </div>
                ))}
              </div>
            )}

            {/* 展开区: 核心数据表 */}
            {isOpen && (
              <div style={{ borderTop: "1px solid #d9e1ec" }}>
                <div style={{ background: H_BG, padding: "8px 16px", fontSize: 12, color: H_FG, fontWeight: 600 }}>
                  核心数据 · {allAsins.length} 个 ASIN (含 {cat.self.length} 自有 + {cat.fixed.length} 固定竞品 + {cat.dynamic.length} 动态)
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1.4fr .8fr 1fr 1fr 1fr 1fr 1fr 0.8fr",
                  background: H_BG, fontSize: 11, color: H_FG, fontWeight: 600 }}>
                  {["ASIN / 标题", "角色", "库存", "价格", "BSR", "评分", "评论数", "较昨日"].map((h, i) => (
                    <div key={i} style={{ padding: "9px 12px", borderRight: i < 7 ? `1px solid #2c4a82` : "none" }}>{h}</div>
                  ))}
                </div>
                {allAsins.map((a, i) => <AsinRow key={a.asin} a={a} i={i} kind={a.kind} self={a.kind === "self"} />)}

                {/* 操作日志 */}
                <div style={{ background: "#f6f8fb", padding: "10px 16px", fontSize: 11, color: "#5f6b7a", borderTop: "1px solid #d9e1ec" }}>
                  <div style={{ fontWeight: 600, color: "#172033", marginBottom: 4 }}>操作日志</div>
                  <div>暂无处理记录 · 成都团队负责执行（选择动作 + 写备注）</div>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ---------------- 财务核算 (空骨架, 完整版含 4 大模块) ----------------
// TODO: 完整财务体系
//   1) 库存视角: 周转效率 / 库存天数 / 备货周期 / 滞销预警
//   2) 利润体系: 单品利润 / 末端类目毛利 / 平台费 / 税费 / 净利
//   3) 现金流体系: 月度流入流出 / 应收回款 / 应付账期
//   4) 资本占用 & 资金成本: 在途库存金额 / 资金占用 / 未来 90 天资金需求预测
// 数据来源建议:
//   - 采购成本: 手动录入 (新建表 finance_unit_cost)
//   - 售价 / 订单: 接 Amazon SP-API
//   - 平台费 / 广告费: 财务月度导入
// ---------------- 发货记录 ----------------
// 全员可见; 录入/编辑 = admin + 成都·供应链(cd_supplier) — KK 2026-09-18 锁死
// 例外: 财务专员(夏蕾)负责复核与双方确认; 成都·采购(黄丹)保留「运费已付」勾选
// 2026-11-20 KK 定: 「账单核对」环节取消(整列移除, DB 字段保留); 「运费已付」收走雪梅, 归 admin + 黄丹
// RLS 同步: sql/shipments_entry_lock.sql
function Shipments() {
  const [shipRole, setShipRole] = useState(null);
  const [myEmail, setMyEmail] = useState("");
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data && data.user) { setShipRole(getUserRole(data.user.email || "")); setMyEmail(data.user.email || ""); }
    });
  }, []);
  const isAdmin = shipRole === "admin";
  // 录入/编辑数据: admin + 成都·供应链(陈雪梅) + 仓储管理(谢福光) — 2026-11-23 加仓储
  const canEdit = shipRole === "admin" || shipRole === "cd_supplier" || shipRole === "warehouse";
  // 「运费已付」勾选: admin + 成都·采购(黄丹) + 财务(夏蕾) — 2026-11-20 KK 定, 收走雪梅
  const canCheck = shipRole === "admin" || shipRole === "cd_procurement" || shipRole === "finance";
  // 数据按角色收窄: 黄丹(采购)只看三家 — 2026-09-18 KK 定
  const myStores = (shipRole && ROLE_STORES[shipRole]) || null;

  // ===== 复核流程 (KK 2026-09-18 定 → 2026-11-02 升级为「双人确认」) =====
  // 1) 复核按批次, 「复核」列夏蕾(财务专员)直接点; KK(admin)也能点(兜底)
  // 2) 复核之后, 该批次「任何」数据改动(金额 + 非金额)都不能直接改
  //    → 必须走「申请修改 → 另一方签字」; 两个人固定是 夏蕾(财务) + 雪梅(供应链)
  //    → 若申请人在这两人之外(如 admin), 则夏蕾、雪梅两个人都要签
  const FINANCE_EMAIL  = "1416952931@qq.com";   // 财务专员 · 夏蕾
  const SUPPLIER_EMAIL = "2990206556@qq.com";   // 成都·供应链 · 陈雪梅
  const SIGNER_PAIR = [FINANCE_EMAIL, SUPPLIER_EMAIL];
  const canReview = shipRole === "finance" || shipRole === "admin";
  // 复核后锁定的字段 = 批次级 + 行级全部可编辑字段 (金额与非金额一律锁)
  const CHG_BATCH = [
    { k: "ship_date", l: "发货日期", ty: "date" },
    { k: "ship_warehouse", l: "发货仓库", ty: "text" },
    { k: "ship_batch", l: "发货批次", ty: "text" },
    { k: "logistics_provider", l: "物流商", ty: "text" },
    { k: "channel", l: "渠道", ty: "text" },
    { k: "freight", l: "头程", ty: "num" },
    { k: "misc_fee", l: "杂费", ty: "num" },
    { k: "duty", l: "关税", ty: "num" },
    { k: "insurance_fee", l: "保险费", ty: "num" },
  ];
  const CHG_ROW = [
    { k: "product_name", l: "名称", ty: "text" },
    { k: "asin", l: "ASIN", ty: "text" },
    { k: "qty", l: "数量", ty: "num" },
    { k: "purchase_price", l: "采购价", ty: "num" },
    { k: "goods_value", l: "货值", ty: "num" },
    { k: "share_fee", l: "分摊费", ty: "num" },
    { k: "landed_cost", l: "到仓价", ty: "num" },
    { k: "unit_price", l: "单价", ty: "num" },
    { k: "last_mile_no", l: "尾程单号", ty: "text" },
    { k: "listed_date", l: "上架日期", ty: "date" },
    { k: "listed_qty", l: "上架数量", ty: "num" },
    { k: "loss_qty", l: "损耗", ty: "num" },
    { k: "compensation_eur", l: "赔付", ty: "num" },
    { k: "loss_amount", l: "亏损", ty: "num" },
    { k: "insurance_no", l: "保险单号", ty: "text" },
    { k: "insured_amount", l: "投保金额", ty: "num" },
    { k: "note", l: "备注", ty: "text" },
  ];
  const LOCK_BATCH_FIELDS = CHG_BATCH.map(c => c.k);
  const LOCK_ROW_FIELDS = CHG_ROW.map(c => c.k);
  const LOCKED_STATUS = ["approved", "change_requested"];   // 这两种状态下所有数据字段都不能直接改
  // 谁能发起修改申请 = 能编辑的(admin/供应链) + 财务专员(夏蕾)
  const canPropose = canEdit || shipRole === "finance";
  // 我是「另一半」→ 单人签; 我在这两人之外(如 admin) → 两人都要签
  const otherSigner = (email) => (email === FINANCE_EMAIL ? SUPPLIER_EMAIL : email === SUPPLIER_EMAIL ? FINANCE_EMAIL : null);
  const nameOf = (email) => (email === FINANCE_EMAIL ? "夏蕾" : email === SUPPLIER_EMAIL ? "雪梅" : (String(email || "").split("@")[0] || "?"));

  const [rows, setRows] = useState([]);
  // KK 2026-11-28：跟库存统计一致 —— 先选平台，再选店铺，同名店铺(飞鸟)不再混淆
  const [filterPlatform, setFilterPlatform] = useState("amazon");   // 默认亚马逊，保持现有习惯
  const platView = myStores ? "amazon" : filterPlatform;            // 黄丹(采购)锁死亚马逊
  const [filterStore, setFilterStore] = useState("");
  const [filterBatch, setFilterBatch] = useState([]);     // 多选: 发货批次(可同时选几个)
  const [batchOpts, setBatchOpts] = useState([]);
  // 初始就给当前平台的店铺：加载期间下拉不再是空的
  const [storeOpts, setStoreOpts] = useState(myStores || PLAT_ACCOUNTS[filterPlatform] || []);
  const [loaded, setLoaded] = useState(false);
  // 在途跟踪（KK 2026-11-29）：ship_batch → 记录[] 倒序；只存「批次 + 节点 + 日期」，不复制发货数据
  const [track, setTrack] = useState({});
  const [onlyUnasked, setOnlyUnasked] = useState(false);   // 只看「本周还没问过」的批次
  const [trkAsk, setTrkAsk] = useState(null);
  // 半自动问货代（KK 2026-11-29）：askAll = 按货代分组的本周问话清单；pasteIn = 粘货代回复自动入库
  const [askAll, setAskAll] = useState(null);
  const [pasteIn, setPasteIn] = useState(null);
  const [pasteBusy, setPasteBusy] = useState(false);

  // 切平台/店铺/批次时可能有多条请求在飞：只认最后一次，晚到的旧响应直接丢弃
  // 否则切到 ManoMano 后，亚马逊那条慢请求（2000 行发货 + 4000 条跟踪）晚到会把店铺下拉和在途面板
  // 又刷回亚马逊的 6 家店 + FBA 批次，看起来像「ManoMano 有一堆店」— KK 2026-12-11
  const loadSeq = useRef(0);
  const load = async () => {
    const seq = ++loadSeq.current;
    let q = supabase.from("shipments").select("*").eq("platform", platView);
    if (myStores) q = q.in("store", myStores);
    if (filterStore) q = q.eq("store", filterStore);
    if (filterBatch.length) q = q.in("ship_batch", filterBatch);
    // 倒序：越新的发货越靠前（KK 2026-11-30）
    const { data, error } = await q.order("ship_date", { ascending: false }).limit(2000);
    if (seq !== loadSeq.current) return;          // 已经有更新的请求 → 本次结果作废
    if (error) { alert("读取失败(请先建表 shipments): " + error.message); return; }
    setRows(data || []);
    // 下拉选项每次都按当前平台重算 —— 切平台后店铺/批次列表必须跟着变
    {
      let qa = supabase.from("shipments").select("store, ship_batch, ship_date").eq("platform", platView);
      if (myStores) qa = qa.in("store", myStores);
      const { data: all } = await qa;
      if (seq !== loadSeq.current) return;
      // 店铺下拉 = 该平台固定账号 + 库里实际出现过的店 (即使没发货记录也要能选到)
      // 亚马逊固定 6 家；CD 固定「梦想」；Mano 固定「飞鸟」— 与订单记录页同一口径
      const dataStores = [...new Set((all || []).map(r => r.store).filter(Boolean))];
      const base = myStores ? myStores.slice() : (PLAT_ACCOUNTS[platView] || []).slice();
      const st = [...base, ...dataStores.filter(s => !base.includes(s))];
      setStoreOpts(st);
      const m = {};
      (all || []).forEach(r => { if (r.ship_batch) m[r.ship_batch] = m[r.ship_batch] && m[r.ship_batch] > r.ship_date ? m[r.ship_batch] : (r.ship_date || ""); });
      setBatchOpts(Object.keys(m).sort((a, b) => String(m[b]).localeCompare(String(m[a]))));
      // 在途节点：按批次聚合成「最新一条打头」的历史
      const { data: tk } = await supabase.from("ship_tracking").select("*").order("tracked_at", { ascending: false }).limit(4000);
      if (seq !== loadSeq.current) return;
      const tm = {};
      (tk || []).forEach(x => { (tm[x.ship_batch] = tm[x.ship_batch] || []).push(x); });
      setTrack(tm);
      setLoaded(true);
    }
  };
  useEffect(() => { if (shipRole) load(); }, [shipRole]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!shipRole || !loaded) return;
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [filterStore, filterBatch, filterPlatform]);

  // —— 采购单 → 发货行（KK 2026-11-28）——
  // 一批发货 = 多张采购单各拿一部分凑成一批（多对多）；每行记自己的来源采购单，
  // 采购发起日随行带过来 → 库存里算「采购发起日 → 发货日 = 准备周期」，全部自动。
  const [poInfo, setPoInfo] = useState({});     // purchase_id → 采购单
  const [poAlloc, setPoAlloc] = useState({});   // purchase_id → 已分配件数（purchase_batches 合计）
  const loadPo = async () => {
    const [pr, pb] = await Promise.all([
      supabase.from("purchase_records")
        .select("id,po_no,product_name,sku,asin,qty,unit_price,order_date,pay_date,warehouse_in_date,supplier,platform")
        .limit(3000),
      supabase.from("purchase_batches").select("purchase_id,qty,ship_batch").limit(6000),
    ]);
    const pm = {};
    (pr.data || []).forEach(x => { pm[x.id] = x; });
    setPoInfo(pm);
    const am = {};
    (pb.data || []).forEach(x => { am[x.purchase_id] = (am[x.purchase_id] || 0) + Number(x.qty || 0); });
    setPoAlloc(am);
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (shipRole) loadPo(); }, [shipRole]);
  // 发货行的采购单（只用于凑批弹窗显示来源单，不再在列表里重复显示采购日/付款日）
  const poOf = (r) => (r && r.purchase_id ? poInfo[r.purchase_id] : null);

  // —— 批次发货：多张采购单各拿一部分凑成一批（KK 2026-11-28 的业务场景）——
  const TODAY_S = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();
  const [newShip, setNewShip] = useState(null);
  const [nbBusy, setNbBusy] = useState(false);
  const leftOf = (pid) => Math.max(0, Number((poInfo[pid] || {}).qty || 0) - Number(poAlloc[pid] || 0));
  const openNewShip = () => {
    setNewShip({
      platform: platView, store: filterStore || storeOpts[0] || (PLAT_ACCOUNTS[platView] || [])[0] || "",
      ship_date: TODAY_S, ship_batch: "", ship_warehouse: "", logistics_provider: "", tracking_no: "",
      rows: [{ purchase_id: "", qty: "" }],
    });
  };
  const submitNewShip = async () => {
    const d = newShip;
    if (!d) return;
    const batch = String(d.ship_batch || "").trim();
    const use = (d.rows || []).filter(x => x.purchase_id && Number(x.qty) > 0);
    if (!batch) return alert("请填发货批次 / 货件号");
    if (!d.ship_date) return alert("请填发货日期");
    if (!d.store) return alert("请选店铺");
    if (!use.length) return alert("请至少选一张采购单并填本次发货数量");
    const ids = use.map(x => x.purchase_id);
    if (new Set(ids).size !== ids.length) return alert("同一张采购单在一批里只能出现一行");
    for (const x of use) {
      const po = poInfo[x.purchase_id] || {};
      if (Number(x.qty) > leftOf(x.purchase_id)) {
        return alert(`「${po.product_name || "?"}」最多只能发 ${leftOf(x.purchase_id)} 件（采购 ${po.qty || 0}，已分配 ${poAlloc[x.purchase_id] || 0}）`);
      }
    }
    const totalQty = use.reduce((a, x) => a + Number(x.qty), 0);
    const totalGoods = use.reduce((a, x) => {
      const up = poInfo[x.purchase_id] && poInfo[x.purchase_id].unit_price;
      return a + (up != null ? Number(x.qty) * Number(up) : 0);
    }, 0);
    if (!confirm(`确认发出批次「${batch}」？\n\n${use.length} 个产品 · 共 ${totalQty} 件 · 货值 ¥${totalGoods.toFixed(2)}\n发货日 ${d.ship_date} · ${d.store}\n\n写入后：发货记录生成 ${use.length} 行，采购单已分配数量同步 +${totalQty}。`)) return;
    setNbBusy(true);
    const payload = use.map(x => {
      const po = poInfo[x.purchase_id] || {};
      const qty = Number(x.qty);
      const up = po.unit_price != null ? Number(po.unit_price) : null;
      return {
        store: d.store || null, platform: d.platform || "amazon",
        ship_date: d.ship_date, ship_warehouse: d.ship_warehouse || null,
        ship_batch: batch, product_name: po.product_name || null,
        asin: po.asin || null, qty, purchase_price: up,
        goods_value: up != null ? Number((qty * up).toFixed(2)) : null,
        logistics_provider: d.logistics_provider || null,
        last_mile_no: d.tracking_no || null,
        purchase_id: x.purchase_id,
      };
    });
    const { error } = await supabase.from("shipments").insert(payload);
    if (error) { setNbBusy(false); return alert("写入发货记录失败: " + error.message); }
    // 采购批次分配同步（采购页的「已分配 / 在库」跟着变）
    const bres = await supabase.from("purchase_batches").insert(use.map(x => ({
      purchase_id: x.purchase_id, platform: d.platform || "amazon", store: d.store || null,
      ship_batch: batch, qty: Number(x.qty), ship_date: d.ship_date, tracking_no: d.tracking_no || null,
    })));
    setNbBusy(false);
    setNewShip(null);
    if (bres.error) alert("发货记录已写入，但采购批次分配没写进去: " + bres.error.message + "\n（采购页的「已分配」会少这部分，请补录）");
    await load(); await loadPo();
  };

  // 勾选切换 (运费已付) · admin + 采购(黄丹)
  const toggleField = async (rowId, field, current) => {
    if (!canCheck) return;
    const { error } = await supabase.from("shipments").update({ [field]: !current }).eq("id", rowId);
    if (error) { alert("更新失败: " + error.message); return; }
    setRows(prev => prev.map(r => r.id === rowId ? { ...r, [field]: !current } : r));
  };

  // —— 编辑记录 (admin/cd_promotion) ——
  const [editShip, setEditShip] = useState(null);   // { id } 或 null
  const [shipForm, setShipForm] = useState({});
  const SHIP_TEXT = ["store", "ship_warehouse", "ship_batch", "product_name", "asin", "logistics_provider", "channel", "last_mile_no", "insurance_no", "note"];
  const SHIP_DATE = ["ship_date", "listed_date"];
  const SHIP_NUM  = ["qty", "listed_qty", "loss_qty", "purchase_price", "goods_value", "share_fee", "landed_cost", "unit_price", "compensation_eur", "loss_amount", "insured_amount"];
  // 批次级字段(整批合并显示): 在编辑弹窗里只读, 改要到表格上点合并格 → 整批生效
  const SHIP_BATCH_FIELDS = ["ship_date", "ship_warehouse", "ship_batch", "freight", "misc_fee", "duty", "insurance_fee", "logistics_provider", "channel"];
  const SHIP_LABEL = {
    store: "店铺", ship_date: "发货日期", ship_warehouse: "发货仓库", ship_batch: "发货批次",
    product_name: "名称", asin: "ASIN", qty: "数量", purchase_price: "采购价", goods_value: "货值",
    total_value: "总值", freight: "头程", misc_fee: "杂费", duty: "关税", insurance_fee: "保险费",
    share_fee: "分摊费", landed_cost: "到仓价", logistics_provider: "物流商", channel: "渠道",
    unit_price: "单价", last_mile_no: "尾程单号", listed_date: "上架日期", listed_qty: "上架数量",
    loss_qty: "损耗", compensation_eur: "赔付(€)", loss_amount: "亏损", insurance_no: "保险单号",
    insured_amount: "投保金额", note: "备注",
  };
  // ManoMano 的商品编码是 EAN，亚马逊是 ASIN，Cdiscount 仍用 ASIN 口径 — KK 2026-11-30
  const idLabel = platView === "manomano" ? "EAN" : "ASIN";
  const openEditShip = (row) => {
    const f = {};
    SHIP_TEXT.concat(SHIP_DATE).concat(SHIP_NUM).forEach(k => f[k] = row[k] != null ? String(row[k]) : "");
    f.purchase_id = row.purchase_id || "";
    setShipForm(f); setEditShip({ id: row.id });
  };
  const saveShip = async () => {
    if (!editShip) return;
    const g = batchOfRow(editShip.id);
    const locked = !!g && isLocked(g);
    // 已复核批次整行锁定 (KK 2026-11-02) —— 只能走「申请修改 + 双人签字」
    if (locked) { alert("该批次已复核, 整行数据已锁定。\n改动请在「复核」列点「申请修改」, 由 夏蕾 + 雪梅 双方签字后才生效。"); return; }
    const clean = {};
    SHIP_TEXT.concat(SHIP_DATE).concat(SHIP_NUM).forEach(k => {
      // 已复核批次的金额字段(数量/采购价/货值/分摊费/到仓价)不在这里改 —— 走「申请修改」
      if (locked && LOCK_ROW_FIELDS.includes(k)) return;
      const v = (shipForm[k] || "").trim();
      if (k === "product_name" && !v) { alert("名称必填"); return; }
      if (v === "") { clean[k] = null; return; }
      if (SHIP_DATE.includes(k)) { clean[k] = v; return; }
      if (SHIP_NUM.includes(k)) { clean[k] = Number(v); return; }
      clean[k] = v;
    });
    // 平台跟随该行原值，不因当前筛选变化（KK 2026-11-28）
    clean.platform = (rows.find(r => r.id === editShip.id) || {}).platform || platView;
    // 来源采购单（改了它，带过去的采购发起日跟着重算）
    if (!locked) clean.purchase_id = shipForm.purchase_id || null;
    // 记「录入人」; 若该批已复核, 非金额字段的改动把它打回「待复核」
    Object.assign(clean, g ? ownerPatch(g) : { batch_owner: myEmail, batch_owner_at: new Date().toISOString() });
    const { error } = await writeShip(clean, [editShip.id]);
    if (error) { alert("保存失败: " + error.message); return; }
    setEditShip(null); load();
  };

  // —— 标记已上架: 写库存表 inventory (每条发货一条) ——
  const markListed = async (r) => {
    if (!canEdit) return;
    const gL = batchOfRow(r.id);
    if (gL && isLocked(gL)) {
      alert("该批次已复核, 上架日期/上架数量已锁定。\n请在「复核」列点「申请修改」, 由 夏蕾 + 雪梅 双方签字后才生效。");
      return;
    }
    const avail = Math.max(0, Number(r.qty || 0) - Number(r.loss_qty || 0));
    const today = new Date().toISOString().slice(0, 10);
    if (!confirm(`确认将「${r.product_name}」标记为已上架？\n\n上架数量 = 发货 ${r.qty} − 损耗 ${r.loss_qty || 0} = ${avail}\n上架日期 = ${today}（可之后编辑修改）`)) return;
    const po = poOf(r);
    const rec = {
      store: r.store || null,
      // 库存页按 platform 过滤，这里必须带上，否则「标记已上架」写进去的行在库存里查不到
      platform: r.platform || "amazon",
      ship_date: r.ship_date || null,
      ship_warehouse: r.ship_warehouse || null,
      ship_batch: r.ship_batch || null,
      asin: r.asin || null, product_name: r.product_name,
      listed_date: today, listed_qty: avail,
      landed_cost: r.landed_cost != null ? Number(r.landed_cost) : null,
      // 采购链路随行带进库存（KK 2026-11-30）：采购发起日 → 发货日 = 准备周期
      purchase_date: (po && po.order_date) || null,
    };
    const { error: e1 } = await supabase.from("inventory").upsert({ shipment_id: r.id, ...rec }, { onConflict: "shipment_id" });
    if (e1) { alert("写入库存失败(请先建表 inventory): " + e1.message); return; }
    const { error: e2 } = await supabase.from("shipments").update({ listed: true }).eq("id", r.id);
    if (e2) { alert("更新发货标记失败: " + e2.message); return; }
    load();
  };

  // —— 批次分组: 同一批次合并显示 (KK 2026-09-16) ——
  // 列类型: batch=批次级(整批合并成一格) / sum=自动算 / row=逐行
  const BCOLS = [
    { k: "ship_date", l: "发货日期", w: 85, t: "batch", ty: "text" },
    { k: "ship_warehouse", l: "发货仓库", w: 110, t: "batch", ty: "text" },
    { k: "ship_batch", l: "发货批次", w: 120, t: "batch", ty: "text" },
    // 在途跟进（KK 2026-11-29）：批次级一格；每周问一次货代，点这里记「正常 / 没回 / 异常」
    { k: "track_node", l: "在途跟进", w: 140, t: "batch", ty: "text" },
    { k: "review", l: "复核", w: 136, t: "batch", ty: "text" },   // 批次级: 复核状态 / 双人确认入口 (KK 2026-09-18)
    { k: "product_name", l: "名称", w: 130, t: "row" },
    // 采购时间/准备周期统一在「库存统计」里看，发货记录不再重复显示 — KK 2026-11-30
    { k: "asin", l: "ASIN", w: 100, t: "row" },
    { k: "qty", l: "数量", w: 60, t: "row" },
    { k: "purchase_price", l: "采购价", w: 80, t: "row" },
    { k: "goods_value", l: "货值", w: 80, t: "row" },
    { k: "total_value", l: "总值", w: 95, t: "sum" },
    { k: "freight", l: "头程", w: 80, t: "batch", ty: "num" },
    { k: "misc_fee", l: "杂费", w: 70, t: "batch", ty: "num" },
    { k: "duty", l: "关税", w: 70, t: "batch", ty: "num" },
    { k: "insurance_fee", l: "保险费", w: 70, t: "batch", ty: "num" },
    { k: "share_fee", l: "分摊费", w: 80, t: "row" },
    { k: "landed_cost", l: "到仓价", w: 85, t: "row" },
    { k: "logistics_provider", l: "物流商", w: 80, t: "batch", ty: "text" },
    { k: "channel", l: "渠道", w: 90, t: "batch", ty: "text" },
    { k: "unit_price", l: "单价", w: 60, t: "row" },
    { k: "last_mile_no", l: "尾程单号", w: 130, t: "row" },
    { k: "listed_date", l: "上架日期", w: 90, t: "row" },
    { k: "listed_qty", l: "上架数量", w: 80, t: "row" },
    { k: "loss_qty", l: "损耗", w: 60, t: "row" },
    { k: "compensation_eur", l: "赔付", w: 70, t: "row" },
    { k: "loss_amount", l: "亏损", w: 70, t: "row" },
    { k: "insurance_no", l: "保险单号", w: 90, t: "row" },
    { k: "insured_amount", l: "投保金额", w: 90, t: "row" },
    { k: "days", l: "累计天数", w: 80, t: "row" },
    { k: "freight_paid", l: "运费已付", w: 70, t: "row" },
    { k: "note", l: "备注", w: 90, t: "row" },
    { k: "ops", l: "操作", w: 90, t: "row" },
  ];
  const GRID_T = BCOLS.map(c => `${c.w}px`).join(" ");
  const colIdx = (k) => BCOLS.findIndex(c => c.k === k) + 1;
  const BATCH_COLS = BCOLS.filter(c => c.t === "batch");
  const SUM_COLS = BCOLS.filter(c => c.t === "sum");
  const ROW_COLS = BCOLS.filter(c => c.t === "row");

  // 批次分组 (ship_batch 为空则继承上一个非空批次; 完全没有批次的单行独立成组)
  const batches = useMemo(() => {
    // 先按发货日升序分组（保证「无批次的单行」能归到上一批），最后整体倒序 → 最新的批次在最前面
    const asc = [...rows].sort((a, b) => {
      const d = String(a.ship_date || "").localeCompare(String(b.ship_date || ""));
      return d !== 0 ? d : String(a.id || "").localeCompare(String(b.id || ""));
    });
    const list = [], map = {};
    let lastBatch = null;
    asc.forEach(r => {
      let key;
      if (r.ship_batch) { lastBatch = r.ship_batch; key = r.ship_batch; }
      else key = lastBatch || `__single_${r.id}`;
      if (!map[key]) { map[key] = { key, rows: [] }; list.push(map[key]); }
      map[key].rows.push(r);
    });
    list.forEach((g, i) => {
      g.color = BATCH_PALETTE[i % BATCH_PALETTE.length];
      g.total = g.rows.reduce((s, r) => s + Number(r.goods_value || 0), 0);   // 总值 = Σ货值
    });
    return list.reverse();
  }, [rows]);

  // 批次级字段取整批第一个非空值
  const batchVal = (g, k) => {
    const hit = g.rows.find(r => r[k] !== null && r[k] !== undefined && r[k] !== "");
    return hit ? hit[k] : null;
  };

  // ===== 复核状态读取 / 动作 =====
  const revOf = (g) => {
    const r0 = g.rows[0] || {};
    return {
      status: r0.review_status || "pending",
      by: r0.reviewed_by || "",
      at: r0.reviewed_at || "",
      owner: r0.batch_owner || "",
      req: r0.change_req || null,
    };
  };
  const isLocked = (g) => LOCKED_STATUS.includes(revOf(g).status);
  const lockBatchField = (g, k) => isLocked(g) && LOCK_BATCH_FIELDS.includes(k);
  const lockRowField = (g, k) => isLocked(g) && LOCK_ROW_FIELDS.includes(k);
  // —— 双人签字: 一笔申请需要谁签、还差谁 ——
  const reqApprovers = (req) => {
    if (!req) return [];
    if (Array.isArray(req.approvers) && req.approvers.length) return req.approvers;
    if (req.approver) return [req.approver];      // 兼容旧数据(单人同意)
    return [];
  };
  const reqSigned   = (req) => (req && req.signed) || {};
  const reqRemaining = (req) => reqApprovers(req).filter(e => !reqSigned(req)[e]);
  const iAmApprover  = (req) => !!myEmail && reqApprovers(req).includes(myEmail);
  const batchOfRow = (rowId) => batches.find(g => g.rows.some(r => r.id === rowId)) || null;
  const fmtAt = (s) => (s ? String(s).slice(5, 16).replace("T", " ") : "");
  // 若还没跑 sql/shipments_review.sql (列不存在), 自动剥掉复核列重试一次 —— 保证普通录入不被卡住
  const REVIEW_KEYS = ["review_status", "reviewed_by", "reviewed_at", "batch_owner", "batch_owner_at", "change_req"];
  const writeShip = async (patch, ids) => {
    let res = await supabase.from("shipments").update(patch).in("id", ids);
    if (res.error && /column|schema cache|does not exist/i.test(res.error.message || "")) {
      const p2 = { ...patch };
      REVIEW_KEYS.forEach(k => delete p2[k]);
      if (Object.keys(p2).length) res = await supabase.from("shipments").update(p2).in("id", ids);
      if (!res.error) console.warn("shipments 缺复核列, 本次已跳过复核字段。请跑 sql/shipments_review.sql 启用复核流程");
    }
    return res;
  };
  // 写整批 (复核相关字段)
  const patchBatch = async (g, patch) => {
    const ids = g.rows.map(r => r.id);
    const { error } = await supabase.from("shipments").update(patch).in("id", ids);
    if (error) { alert("操作失败: " + error.message + "\n(若提示列不存在, 请先在 Supabase 跑 sql/shipments_review.sql)"); return false; }
    setRows(prev => prev.map(r => ids.includes(r.id) ? { ...r, ...patch } : r));
    return true;
  };
  // 夏蕾点「复核」
  const doReview = async (g) => {
    if (!canReview) return;
    if (!confirm(`确认复核批次「${batchVal(g, "ship_batch") || "(无批次)"}」的 ${g.rows.length} 行?\n\n复核后该批次整行数据锁定, 任何改动都要「夏蕾 + 雪梅」双人签字才能写入。`)) return;
    await patchBatch(g, {
      review_status: "approved",
      reviewed_by: myEmail,
      reviewed_at: new Date().toISOString(),
      change_req: null,
    });
  };
  // 记「录入人」= 最后提交该批改动的人; 非金额字段变动时把该批打回「待复核」
  const ownerPatch = (g) => {
    const rev = revOf(g);
    const patch = { batch_owner: myEmail, batch_owner_at: new Date().toISOString() };
    if (rev.status !== "pending") { patch.review_status = "pending"; patch.reviewed_by = null; patch.reviewed_at = null; patch.change_req = null; }
    return patch;
  };

  // —— 修改申请 (已复核批次要改任何数据时) ——
  // 2026-11-02 KK 定: 复核后「整行数据」都要双人确认 —— 夏蕾 + 雪梅
  const [chgOpen, setChgOpen] = useState(null);        // 批次分组
  const [chgForm, setChgForm] = useState({ batch: {}, rows: {} });
  const [chgBusy, setChgBusy] = useState(false);
  const openChange = (g) => {
    if (!canPropose) return;
    const rev = revOf(g);
    if (rev.req) { alert("该批次已有一笔待签字的修改申请, 处理完再发起"); return; }
    const batch = {}, rws = {};
    CHG_BATCH.forEach(c => { const v = batchVal(g, c.k); batch[c.k] = v === null || v === undefined ? "" : String(v); });
    g.rows.forEach(r => {
      const o = {};
      CHG_ROW.forEach(c => { o[c.k] = r[c.k] === null || r[c.k] === undefined ? "" : String(r[c.k]); });
      rws[r.id] = o;
    });
    setChgForm({ batch, rows: rws });
    setChgOpen(g);
  };
  // 我要发起 → 需要谁签
  const approversFor = () => { const o = otherSigner(myEmail); return o ? [o] : SIGNER_PAIR.slice(); };
  const submitChange = async () => {
    if (!chgOpen) return;
    const approvers = approversFor();
    if (approvers.includes(myEmail)) { alert("「另一方」是你自己, 无法双人确认"); return; }
    if (!approvers.length) { alert("无法确定签字人"); return; }
    // 只提交真正变化的字段
    const fields = {}, rowEdits = {};
    let badNum = "";
    CHG_BATCH.forEach(c => {
      const nv = String(chgForm.batch[c.k] ?? "").trim();
      const ov = batchVal(chgOpen, c.k);
      const ovs = ov === null || ov === undefined ? "" : String(ov);
      if (nv === ovs) return;
      if (c.ty === "num" && nv !== "" && isNaN(Number(nv))) { badNum = c.l; return; }
      fields[c.k] = nv === "" ? null : (c.ty === "num" ? Number(nv) : nv);
    });
    if (badNum) { alert(`「${badNum}」必须是数字`); return; }
    chgOpen.rows.forEach(r => {
      const o = chgForm.rows[r.id] || {};
      const diff = {};
      CHG_ROW.forEach(c => {
        const nv = String(o[c.k] ?? "").trim();
        const ovs = r[c.k] === null || r[c.k] === undefined ? "" : String(r[c.k]);
        if (nv === ovs) return;
        if (c.ty === "num" && nv !== "" && isNaN(Number(nv))) { badNum = c.l; return; }
        diff[c.k] = nv === "" ? null : (c.ty === "num" ? Number(nv) : nv);
      });
      if (Object.keys(diff).length) rowEdits[r.id] = diff;
    });
    if (badNum) { alert(`「${badNum}」必须是数字`); return; }
    if (!Object.keys(fields).length && !Object.keys(rowEdits).length) { alert("没有任何改动"); return; }
    setChgBusy(true);
    const req = { by: myEmail, at: new Date().toISOString(), approvers, signed: {}, fields, rows: rowEdits };
    const ok = await patchBatch(chgOpen, { review_status: "change_requested", change_req: req });
    setChgBusy(false);
    if (ok) {
      setChgOpen(null);
      alert(`修改申请已提交。\n需 ${approvers.map(nameOf).join(" + ")} 签字后才写入。`);
    }
  };
  // 签字 → 全部签完才真正入库
  const signChange = async (g) => {
    const req = revOf(g).req;
    if (!req || !iAmApprover(req)) return;
    const signed = { ...reqSigned(req), [myEmail]: new Date().toISOString() };
    const next = { ...req, signed };
    const remain = reqApprovers(next).filter(e => !signed[e]);
    if (remain.length) {
      if (!confirm(`签字确认「${nameOf(req.by)}」的修改?\n还差 ${remain.map(nameOf).join(" + ")} 签字才写入。`)) return;
      await patchBatch(g, { change_req: next });
      return;
    }
    if (!confirm(`签字确认「${nameOf(req.by)}」的修改?\n你是最后一位, 签完立即写入该批次。`)) return;
    let errMsg = "";
    for (const [k, v] of Object.entries(req.fields || {})) {
      const { error } = await supabase.from("shipments").update({ [k]: v }).in("id", g.rows.map(r => r.id));
      if (error) { errMsg = error.message; break; }
    }
    if (!errMsg) for (const [rowId, diff] of Object.entries(req.rows || {})) {
      const { error } = await supabase.from("shipments").update(diff).eq("id", rowId);
      if (error) { errMsg = error.message; break; }
    }
    if (errMsg) { alert("写入失败: " + errMsg); return; }
    await patchBatch(g, { review_status: "approved", reviewed_at: new Date().toISOString(), change_req: null });
    load();
  };
  // 拒绝 → 改动作废, 保留原值, 该批回到「已复核」
  const rejectChange = async (g) => {
    const req = revOf(g).req;
    if (!req || !iAmApprover(req)) return;
    if (!confirm(`拒绝「${nameOf(req.by)}」的修改申请? 该批保持原值, 回到「已复核」。`)) return;
    await patchBatch(g, { review_status: "approved", change_req: null });
  };
  // —— 批次级录入: 点合并格 → 输入 → 失焦入待提交 → 底部确认提交 → 输密码 → 整批写库 ——
  const [bEditKey, setBEditKey] = useState(null);
  const [bVal, setBVal] = useState("");
  const [bPending, setBPending] = useState({});
  const [bPwdOpen, setBPwdOpen] = useState(false);
  const [bPwd, setBPwd] = useState("");
  const [bPwdErr, setBPwdErr] = useState("");
  const bPendingCount = Object.keys(bPending).length;
  const openBatchCell = (g, c) => {
    // 已复核/待签字批次的任意字段: 不能直接改 → 走「申请修改」
    if (lockBatchField(g, c.k)) { if (canPropose) openChange(g); return; }
    if (!canEdit) return;
    const v = batchVal(g, c.k);
    setBVal(v === null ? "" : String(v));
    setBEditKey(`${g.key}|${c.k}`);
  };
  const commitBatchCell = (g, c) => {
    const key = `${g.key}|${c.k}`;
    if (bEditKey !== key) return;
    const raw = bVal.trim();
    const oldV = batchVal(g, c.k);
    const val = raw === "" ? null : (c.ty === "num" ? Number(raw) : raw);
    if (c.ty === "num" && raw !== "" && isNaN(Number(raw))) { alert("必须是数字"); setBEditKey(null); return; }
    const same = (val === null && (oldV === null || oldV === undefined)) || String(val) === String(oldV === null ? "" : oldV);
    setBEditKey(null);
    if (same) { setBPending(p => { const n = { ...p }; delete n[key]; return n; }); return; }
    setBPending(p => ({ ...p, [key]: { key, groupKey: g.key, field: c.k, label: c.l, val, oldV, ty: c.ty, ids: g.rows.map(r => r.id), batchName: batchVal(g, "ship_batch") || "(无批次)" } }));
  };
  const writeBatchAll = async () => {
    const list = Object.values(bPending);
    if (!list.length) return;
    let errMsg = "";
    const done = [];
    // 按批次聚合: 一次 update 写整批 (字段 + 录入人; 非金额字段改动会把该批打回「待复核」)
    const byGroup = {};
    list.forEach(it => { (byGroup[it.groupKey] = byGroup[it.groupKey] || []).push(it); });
    for (const [gkey, items] of Object.entries(byGroup)) {
      const g = batches.find(x => x.key === gkey);
      if (!g) continue;
      const patch = {};
      items.forEach(it => { patch[it.field] = it.val; });
      // 记录入人 (已复核批次不会走到这里 —— 走了「申请修改」双签通道)
      Object.assign(patch, ownerPatch(g));
      const ids = items[0].ids;
      const { error } = await writeShip(patch, ids);
      if (error) { errMsg = error.message; continue; }
      done.push(...items);
      setRows(prev => prev.map(r => ids.includes(r.id) ? { ...r, ...patch } : r));
    }
    setBPending(p => { const n = { ...p }; done.forEach(o => delete n[o.key]); return n; });
    setBPwdOpen(false); setBPwd(""); setBPwdErr("");
    if (errMsg) alert("部分保存失败: " + errMsg);
  };
  const submitBatchAll = () => { if (!bPendingCount) return; setBPwd(""); setBPwdErr(""); setBPwdOpen(true); };
  const confirmBatchAll = () => {
    if (bPwd.trim() !== "852963") { setBPwdErr("密码不正确, 请重新输入"); return; }
    writeBatchAll();
  };
  const discardBatchAll = () => { setBPending({}); setBPwdOpen(false); setBPwd(""); setBPwdErr(""); };

  // —— 按货值占比摊分 (KK 2026-11-19): 批次级 头程/杂费/关税/保险 → 逐行到仓价 ——
  // 口径: 行到仓价 = (该行货值 + 该行按货值占比摊到的头程+杂费+关税+保险 + 该行分摊费) ÷ 该行数量
  const [spreadAsk, setSpreadAsk] = useState(null);
  const [spreadPwd, setSpreadPwd] = useState("");
  const [spreadErr, setSpreadErr] = useState("");
  const [spreadBusy, setSpreadBusy] = useState(false);

  const openSpread = (g) => {
    if (lockRowField(g, "landed_cost")) { if (canPropose) openChange(g); return; }
    const gF = Number(batchVal(g, "freight") || 0);
    const gM = Number(batchVal(g, "misc_fee") || 0);
    const gD = Number(batchVal(g, "duty") || 0);
    const gI = Number(batchVal(g, "insurance_fee") || 0);
    if (gF + gM + gD + gI <= 0) { alert("该批次还没填「头程 / 杂费 / 关税 / 保险费」，先在批次头填了再摊。"); return; }
    const base = g.rows.map(r => ({ r, goods: Number(r.goods_value) || (Number(r.qty || 0) * Number(r.purchase_price || 0)) }));
    const totalGoods = base.reduce((a, x) => a + x.goods, 0);
    if (totalGoods <= 0) { alert("该批次各行都缺「货值」（也没有 采购价×数量 可兜底），没法按货值摊。"); return; }
    const plan = base.map(({ r, goods }) => {
      const w = goods / totalGoods;
      const f = +(gF * w).toFixed(2), m = +(gM * w).toFixed(2), d = +(gD * w).toFixed(2), i = +(gI * w).toFixed(2);
      const qty = Number(r.qty || 0);
      const landed = qty > 0 ? +(((goods + f + m + d + i + Number(r.share_fee || 0)) / qty).toFixed(2)) : null;
      return { id: r.id, name: r.product_name, qty, goods: +goods.toFixed(2), f, m, d, i, landed, pct: +(w * 100).toFixed(1) };
    });
    setSpreadPwd(""); setSpreadErr("");
    setSpreadAsk({ groupKey: g.key, name: batchVal(g, "ship_batch") || "(无批次号)", plan, gF, gM, gD, gI, totalGoods });
  };

  const applySpread = async () => {
    if (spreadPwd.trim() !== "852963") { setSpreadErr("密码不正确, 请重新输入"); return; }
    const p = spreadAsk;
    if (!p) return;
    setSpreadBusy(true);
    let bad = "";
    const written = [];
    for (const it of p.plan) {
      if (it.landed == null) continue;
      const { error } = await supabase.from("shipments").update({ landed_cost: it.landed }).eq("id", it.id);
      if (error) { bad = error.message; break; }
      written.push(it);
    }
    if (written.length) setRows(prev => prev.map(r => { const hit = written.find(w => w.id === r.id); return hit ? { ...r, landed_cost: hit.landed } : r; }));
    setSpreadBusy(false);
    if (bad) { setSpreadErr("写入失败: " + bad + (written.length ? `（已成功 ${written.length} 行）` : "")); return; }
    setSpreadAsk(null);
    setSpreadPwd("");
  };

  // 待我处理: 财务专员待复核的批次 + 等我签字的修改申请 (KK 2026-09-18 / 2026-11-02)
  const isMyTodo = (g) => {
    const rev = revOf(g);
    if (canReview && rev.status === "pending") return true;
    return rev.status === "change_requested" && iAmApprover(rev.req);
  };
  const myTodoCount = batches.filter(isMyTodo).length;
  const [onlyMine, setOnlyMine] = useState(false);
  // 在途跟进（KK 2026-11-29）：一个批次一周问一次货代，只记「正常 / 没回 / 异常」。
  // 系统只干一件事 —— 把「超过 7 天没跟进的在途批次」自动摆到最前面，人只管问 + 点一下。
  const isRealBatch = (g) => !!g && !String(g.key).startsWith("__single_");
  const trkHist = (g) => (isRealBatch(g) ? (track[g.key] || []) : []);
  const trkOf = (g) => trkHist(g)[0] || null;
  const staleDays = (g) => {
    const t = trkOf(g);
    return t && t.tracked_at ? Math.floor((Date.now() - new Date(t.tracked_at).getTime()) / 86400000) : null;
  };
  // 货已到仓（整批都点过「↑上架」）→ 不用再问
  const doneBatch = (g) => !!g && g.rows.length > 0 && g.rows.every(r => r.listed);
  // 已跟进 = 最近 TRACK_GAP_DAYS 天内有记录
  const askedWeek = (g) => { const s = staleDays(g); return s != null && s <= TRACK_GAP_DAYS; };
  // 该问 = 还在途 + 没有近期记录（从没问过也算）
  const needAsk = (g) => isRealBatch(g) && !doneBatch(g) && !askedWeek(g);
  // 全部在途 = 还有行没点「↑上架」的批次（不管几天没问）—— KK 2026-11-29：全部摆到面板上
  const inTransit = (g) => isRealBatch(g) && !doneBatch(g);
  const inTransitBatches = batches.filter(inTransit);
  const unaskedCount = inTransitBatches.filter(g => !askedWeek(g)).length;
  // 发货到现在多少天（在途天数）
  const transitDays = (g) => {
    const d = batchVal(g, "ship_date");
    return d ? Math.floor((Date.now() - new Date(d).getTime()) / 86400000) : null;
  };
  // 现成问话：批次号 + 运单号 + 发货日，复制即可发给货代
  const msgOf = (g) => {
    const lm = (g.rows.find(r => r.last_mile_no) || {}).last_mile_no || "";
    const prov = batchVal(g, "logistics_provider") || "";
    const sd = batchVal(g, "ship_date") || "";
    return `您好${prov ? `（${prov}）` : ""}，麻烦帮查一下这批货现在到哪了：\n批次号 ${g.key}${lm ? `\n运单号 ${lm}` : ""}${sd ? `\n发货日 ${sd}` : ""}\n有没有异常？大概什么时候能到仓？`;
  };
  const copyMsg = (g) => {
    const txt = msgOf(g);
    if (navigator.clipboard) navigator.clipboard.writeText(txt).then(() => alert("问话已复制，粘给货代即可：\n\n" + txt));
    else alert(txt);
  };
  const canTrk = canEdit;
  const openTrk = (g) => {
    if (!isRealBatch(g)) return;
    const t = trkOf(g);
    setTrkAsk({
      batch: g.key, node: t ? t.node : "", eta: "", note: "",
      date: TODAY_S, hist: trkHist(g).slice(0, 5),
      prov: batchVal(g, "logistics_provider") || "",
      shipDate: batchVal(g, "ship_date") || "",
      lm: g.rows.find(r => r.last_mile_no) ? g.rows.find(r => r.last_mile_no).last_mile_no : "",
    });
  };
  const trkMsg = (a) => `您好，麻烦帮查一下这批货现在到哪了：\n批次号 ${a.batch}${a.lm ? `\n运单号 ${a.lm}` : ""}${a.shipDate ? `\n发货日 ${a.shipDate}` : ""}\n有没有异常？大概什么时候能到仓？`;
  const saveTrk = async () => {
    const a = trkAsk;
    if (!a.node) return alert("先点一下：正常 / 未回复 / 异常");
    const { data, error } = await supabase.from("ship_tracking").insert({
      ship_batch: a.batch, platform: platView, node: a.node,
      eta: a.eta || null, note: String(a.note || "").trim() || null,
      tracked_at: a.date || TODAY_S, tracked_by: myEmail || null,
    }).select("*").single();
    if (error) return alert("写入失败(请先建 ship_tracking 表): " + error.message);
    setTrack(p => ({ ...p, [a.batch]: [data, ...(p[a.batch] || [])] }));
    setTrkAsk(null);
  };

  // ── 半自动问货代（KK 2026-11-29）─────────────────────────────────────
  // 每周一：把「该问」的批次按物流商分组，一段话一个货代，复制粘到对应的群；
  // 货代回复整段粘回来，自动按批次号切段 + 猜结论，改一下点入库。
  const copyTxt = (txt, ok) => {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(txt).then(() => alert(ok)).catch(() => alert(txt));
    } else alert(txt);
  };
  const askGroupsOf = () => {
    const due = inTransitBatches.filter(needAsk);
    const src = due.length ? due : inTransitBatches;
    const map = {};
    src.forEach(g => {
      const p = String(batchVal(g, "logistics_provider") || "").trim() || "（未填物流商）";
      (map[p] = map[p] || []).push(g);
    });
    return Object.entries(map).map(([prov, gs]) => {
      const body = gs.map((g, i) => {
        const lm = (g.rows.find(r => r.last_mile_no) || {}).last_mile_no || "";
        const sd = batchVal(g, "ship_date") || "";
        const dd = transitDays(g);
        return `${i + 1}. ${g.key}${lm ? ` / 运单 ${lm}` : ""}${sd ? ` / ${sd} 发出` : ""}${dd != null ? `（已 ${dd} 天）` : ""}`;
      }).join("\n");
      const txt = `您好，麻烦帮查一下下面 ${gs.length} 批货现在到哪了：\n\n${body}\n\n有异常的麻烦单独说一下，都正常也回一句“正常”，辛苦！`;
      return { prov, gs, txt };
    }).sort((a, b) => b.gs.length - a.gs.length);
  };
  const openAskAll = () => setAskAll({ at: TODAY_S });
  // 猜结论：异常关键词 > 要催关键词 > 默认「正常在途」
  const guessNode = (s) => {
    const t = String(s || "");
    if (/异常|延误|查扣|扣关|查验|退运|丢失|破损|delay|retard|bloqu|perdu/i.test(t)) return "异常";
    if (/稍等|确认一下|核实|待查|明天回|回头问|要问一下/i.test(t)) return "未回复·要催";
    return "正常在途";
  };
  const parseReply = (raw) => {
    const text = String(raw || "");
    const up = text.toUpperCase();
    const keys = inTransitBatches.map(g => g.key);
    const items = [];
    keys.forEach(k => {
      const idx = up.indexOf(k.toUpperCase());
      if (idx < 0) return;
      let end = text.length;
      keys.forEach(k2 => {
        if (k2 === k) return;
        const j = up.indexOf(k2.toUpperCase(), idx + k.length);
        if (j > 0 && j < end) end = j;
      });
      const seg = text.slice(idx + k.length, end).replace(/^[\s:：,，、\-—.。]+/, "").replace(/\s+/g, " ").trim();
      items.push({ batch: k, note: seg.slice(0, 140), node: guessNode(seg), pick: true });
    });
    return items;
  };
  const openPaste = () => setPasteIn({ raw: "", items: [] });
  const savePaste = async () => {
    const items = (pasteIn.items || []).filter(i => i.pick);
    if (!items.length) return alert("没有勾选任何批次");
    setPasteBusy(true);
    const payload = items.map(i => ({
      ship_batch: i.batch, platform: platView, node: i.node,
      eta: null, note: i.note || null,
      tracked_at: TODAY_S, tracked_by: myEmail || null,
    }));
    const { data, error } = await supabase.from("ship_tracking").insert(payload).select("*");
    setPasteBusy(false);
    if (error) return alert("写入失败: " + error.message);
    setTrack(p => {
      const n = { ...p };
      (data || []).forEach(d => { n[d.ship_batch] = [d, ...(n[d.ship_batch] || [])]; });
      return n;
    });
    setPasteIn(null);
    alert(`已入库 ${items.length} 批`);
  };

  const shownBatches = (onlyMine ? batches.filter(isMyTodo) : batches)
    .filter(g => !onlyUnasked || inTransit(g));

  // 汇总: 各店铺发货数 + 数量合计 + 到仓成本
  const summary = useMemo(() => {
    const byStore = {};
    rows.forEach(r => {
      if (!byStore[r.store]) byStore[r.store] = { count: 0, qty: 0, cost: 0 };
      byStore[r.store].count++;
      byStore[r.store].qty += Number(r.qty || 0);
      byStore[r.store].cost += Number(r.landed_cost || 0) * Number(r.qty || 0);
    });
    return byStore;
  }, [rows]);

  // 未补字段警告 (推给成都推广, 打开看板即见):
  //   65 天规则 (红): 发货>65天 缺 上架日期/上架数量/损耗/赔付/亏损
  //   14 天规则 (黄): 发货>14天 缺 头程/杂费/关税/保险费/分摊费/到仓价/物流商/渠道/单价/尾程单号
  const FIELDS_65 = ["listed_date", "listed_qty", "loss_qty", "compensation_eur", "loss_amount"];
  const FIELDS_14 = ["freight", "misc_fee", "duty", "insurance_fee", "share_fee", "landed_cost", "logistics_provider", "channel", "unit_price", "last_mile_no"];
  const checkOverdue = useMemo(() => {
    const today = Date.now();
    const r65 = [], r14 = [];
    rows.forEach(r => {
      if (!r.ship_date) return;
      const days = (today - new Date(r.ship_date).getTime()) / 86400000;
      if (days > 65) {
        const missing = FIELDS_65.filter(f => f === "listed_date" ? !r[f] : (r[f] == null || r[f] === ""));
        if (missing.length) r65.push({ row: r, days: Math.floor(days), missing });
      }
      if (days > 14) {
        const missing = FIELDS_14.filter(f => {
          if (["logistics_provider", "channel", "last_mile_no"].includes(f)) return !r[f];
          return r[f] == null || r[f] === "";
        });
        if (missing.length) r14.push({ row: r, days: Math.floor(days), missing });
      }
    });
    return { r65, r14 };
  }, [rows]);

  if (shipRole === null) return <div style={{ color: C.faint, padding: 40 }}>加载中…</div>;

  // 编辑弹窗里: 若该行所属批次已复核 → 金额字段只读, 提示走「申请修改」
  const gEdit = editShip ? batchOfRow(editShip.id) : null;
  const lockEdit = !!gEdit && isLocked(gEdit);

  return (
    <div>
      {/* 顶部 */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>发货记录</div>
          <div style={{ fontSize: 12, color: C.sub, marginTop: 3 }}>
            按批次分组 · 批次级字段(日期/仓库/批次/头程/杂费/关税/保险费/物流商/渠道)整批合并, 点格子即改整批 · 总值=Σ货值(自动) · 金额¥ · 全员可见 · {canEdit ? "成都推广/供应链/采购/管理员可更新" : "只读"}
          </div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
          {canEdit && (
            <button onClick={openNewShip}
              title="多张采购单各拿一部分 → 凑成一批发出去；采购发起日自动带给库存，算准备周期"
              style={{ padding: "7px 16px", background: C.brand, color: "#fff", border: "none", borderRadius: 6, fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
              + 批次发货（凑批）
            </button>
          )}
          <span style={{ fontSize: 11, color: C.faint }}>数据更新于</span>
          <span style={{ fontSize: 12, color: C.ink, fontWeight: 600, padding: "3px 10px", borderRadius: 6, background: C.panel, border: `1px solid ${C.line}` }}>尚未录入</span>
        </div>
      </div>

      {/* 筛选: 平台 → 店铺 → 批次（与库存统计同一套顺序） */}
      <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: "16px 18px", marginBottom: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {/* 收窄角色(黄丹)只给亚马逊, 平台下拉不显示 */}
          {!myStores && <>
            <span style={{ fontSize: 12, color: C.sub }}>平台:</span>
          <select value={filterPlatform}
            onChange={e => {
              const v = e.target.value;
              setFilterPlatform(v); setFilterStore(""); setFilterBatch([]);
              // 不等异步: 店铺下拉立刻收窄成新平台自己的账号, 行也清掉 —
              // 否则切 ManoMano 的瞬间会残留亚马逊 6 家店 + 亚马逊批次 (KK 2026-12-11)
              setStoreOpts(myStores || (PLAT_ACCOUNTS[v] || []));
              setRows([]); setBatchOpts([]);
            }}
              style={{ padding: "6px 10px", background: C.bg, border: `1px solid ${filterPlatform !== "amazon" ? C.brand : C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, fontWeight: filterPlatform !== "amazon" ? 700 : 400 }}>
              {PLATFORMS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          </>}
          <span style={{ fontSize: 12, color: C.sub }}>店铺:</span>
          <select value={filterStore} onChange={e => setFilterStore(e.target.value)}
            style={{ padding: "6px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12 }}>
            <option value="">全部店铺</option>
            {storeOpts.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <span style={{ fontSize: 12, color: C.sub }}>发货批次:</span>
          <MultiSelect label="批次" options={batchOpts} value={filterBatch} onChange={setFilterBatch} width={280} allText="全部批次" />
          {(filterStore || filterBatch.length > 0) && (
            <span onClick={() => { setFilterStore(""); setFilterBatch([]); }}
              style={{ fontSize: 12, color: C.brand, cursor: "pointer", fontWeight: 600 }}>重置</span>
          )}
          <span style={{ marginLeft: "auto", fontSize: 11, color: C.faint }}>
            {rows.length} 条{filterBatch.length ? ` · 已选 ${filterBatch.length} 个批次` : ""} · 共 {batches.length} 批
          </span>
          {/* 待我处理: 待复核(夏蕾) / 待我同意(任何人都可能) */}
          {(myTodoCount > 0 || onlyMine) && (
            <span onClick={() => setOnlyMine(v => !v)} title="只看需要我处理的批次"
              style={{
                fontSize: 11, fontWeight: 600, cursor: "pointer", borderRadius: 6, padding: "4px 10px",
                border: `1px solid ${myTodoCount ? "#b07414" : C.line}`,
                background: onlyMine ? "#b0741420" : "transparent",
                color: myTodoCount ? "#b07414" : C.faint,
              }}>
              待我处理 {myTodoCount}{onlyMine ? " · 只看这些" : ""}
            </span>
          )}
          {/* 本周还没问货代的批次（KK 2026-11-29）：点一下只看这些，逐批点「在途进度」填 */}
          <span onClick={() => setOnlyUnasked(v => !v)} title="只看还在途的批次（陆运/海运没到仓的）；「该问」= 超过 7 天没跟进，或从没问过"
            style={{
              fontSize: 11, fontWeight: 600, cursor: "pointer", borderRadius: 6, padding: "4px 10px",
              border: `1px solid ${unaskedCount ? "#b07414" : C.line}`,
              background: onlyUnasked ? "#b0741420" : "transparent",
              color: unaskedCount ? "#b07414" : C.faint,
            }}>
            在途 {inTransitBatches.length}{unaskedCount ? ` · 该问 ${unaskedCount}` : ""}{onlyUnasked ? " · 只看这些" : ""}
          </span>
        </div>
      </div>

      {/* 在途清单（KK 2026-11-29）：全部在途批次常驻面板，不用点筛选也能看到「谁在路上、几天了、上次问过没」 */}
      {inTransitBatches.length > 0 && (
        <div style={{ background: C.panel, border: `1px solid ${unaskedCount ? "#b07414" : C.line}`, borderRadius: 10, padding: "12px 16px", marginBottom: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: C.ink }}>在途 {inTransitBatches.length} 批</span>
            <span style={{ fontSize: 11, color: unaskedCount ? "#b07414" : "#2f9e5e", fontWeight: 600 }}>
              {unaskedCount ? `${unaskedCount} 批该问了` : "全部跟过了"}
            </span>
            <span style={{ fontSize: 10.5, color: C.faint }}>货还没到仓的都在这；问完点「记录」记一句就行</span>
            {canTrk && (
              <>
                <button onClick={openAskAll}
                  title="把该问的批次按货代分组拼好，一个货代一段话，复制粘到对应的微信群"
                  style={{ padding: "4px 11px", background: C.brand + "1a", border: `1px dashed ${C.brand}88`, borderRadius: 6, color: C.brand, fontSize: 11, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
                  ⧉ 本周问话 · {unaskedCount || inTransitBatches.length} 批 / {askGroupsOf().length} 个货代
                </button>
                <button onClick={openPaste}
                  title="货代在群里回完之后，把整段回复粘进来，自动按批次号切段 + 猜结论，确认后批量入库"
                  style={{ padding: "4px 11px", background: "transparent", border: `1px solid ${C.line}`, borderRadius: 6, color: C.sub, fontSize: 11, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
                  📋 粘贴回复
                </button>
              </>
            )}
            <span onClick={() => setOnlyUnasked(v => !v)} style={{ marginLeft: "auto", fontSize: 11, color: C.brand, cursor: "pointer", fontWeight: 600 }}>
              {onlyUnasked ? "显示全部批次" : "只看在途 →"}
            </span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(292px, 1fr))", gap: 8 }}>
            {inTransitBatches.map(g => {
              const t = trkOf(g);
              const st = staleDays(g);
              const due = !askedWeek(g);
              const days = transitDays(g);
              const nc = t ? (NODE_COLOR[t.node] || C.sub) : C.faint;
              return (
                <div key={g.key} style={{
                  border: `1px solid ${due ? "#b0741466" : C.line}`, borderRadius: 8, padding: "8px 10px",
                  background: due ? "#b074140d" : "transparent",
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={{ fontSize: 11.5, fontWeight: 700, color: C.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{g.key}</span>
                    <span style={{ fontSize: 10, color: C.faint, whiteSpace: "nowrap" }}>{batchVal(g, "logistics_provider") || "物流商空"}</span>
                    {t && <span style={{ marginLeft: "auto", fontSize: 9.5, fontWeight: 700, color: nc, padding: "0 5px", borderRadius: 3, background: nc + "22", whiteSpace: "nowrap" }}>{t.node}</span>}
                    {!t && <span style={{ marginLeft: "auto", fontSize: 9.5, color: "#b07414", fontWeight: 700, whiteSpace: "nowrap" }}>没问过</span>}
                  </div>
                  <div style={{ fontSize: 10, color: C.faint, marginTop: 3 }}>
                    {batchVal(g, "ship_date") || "—"} 发出
                    {days != null ? ` · 已在途 ${days} 天` : ""}
                    {t ? ` · 上次 ${String(t.tracked_at || "").slice(5)}（${st} 天前）` : ""}
                  </div>
                  {t && t.note && (
                    <div style={{ fontSize: 10, color: C.sub, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={t.note}>{t.note}</div>
                  )}
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 7 }}>
                    <button onClick={() => copyMsg(g)}
                      style={{ padding: "3px 9px", background: C.brand + "1a", border: `1px dashed ${C.brand}77`, borderRadius: 5, color: C.brand, fontSize: 10.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
                      ⧉ 复制问话
                    </button>
                    {canTrk && (
                      <button onClick={() => openTrk(g)}
                        style={{ padding: "3px 9px", background: "transparent", border: `1px solid ${C.line}`, borderRadius: 5, color: C.sub, fontSize: 10.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
                        记录
                      </button>
                    )}
                    {due && <span style={{ marginLeft: "auto", fontSize: 10, color: "#b07414", fontWeight: 700 }}>该问了</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 汇总: 各店铺 */}
      {Object.keys(summary).length ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10, marginBottom: 14 }}>
          {Object.entries(summary).map(([s, v]) => (
            <div key={s} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 8, padding: "12px 14px" }}>
              <div style={{ fontSize: 11, color: C.sub }}>{s}</div>
              <div style={{ fontSize: 16, fontWeight: 700, color: C.ink, marginTop: 2 }}>{v.count} 条 · {v.qty} 件</div>
              <div style={{ fontSize: 11, color: C.faint, marginTop: 4 }}>到仓成本 ¥{v.cost.toFixed(2)}</div>
            </div>
          ))}
        </div>
      ) : null}

      {/* 未上架货值 (KK 2026-09-20): 只统计还没标记「已上架」的行 */}
      {rows.length > 0 && (() => {
        const un = rows.filter(r => !r.listed);
        const unAmt = un.reduce((a, r) => a + Number(r.goods_value || 0), 0);
        const unQty = un.reduce((a, r) => a + Number(r.qty || 0), 0);
        const allAmt = rows.reduce((a, r) => a + Number(r.goods_value || 0), 0);
        const pct = allAmt > 0 ? (unAmt / allAmt * 100).toFixed(1) : "—";
        const byStore = {};
        un.forEach(r => { byStore[r.store] = (byStore[r.store] || 0) + Number(r.goods_value || 0); });
        return (
          <div style={{ background: C.panel, border: "1px solid #b07414", borderRadius: 8, padding: "12px 16px", marginBottom: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 20, flexWrap: "wrap" }}>
              <div>
                <div style={{ fontSize: 11, color: C.sub }}>未上架货值 · 未标记「已上架」的行</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: "#b07414", marginTop: 2 }}>¥{unAmt.toFixed(2)}</div>
              </div>
              <div style={{ fontSize: 12, color: C.sub, lineHeight: 1.9 }}>
                <div><b>{un.length}</b> 条 · <b>{unQty}</b> 件 未上架</div>
                <div style={{ fontSize: 11, color: C.faint }}>占全部货值 {pct}%（全部 ¥{allAmt.toFixed(2)}）</div>
              </div>
              <div style={{ marginLeft: "auto", fontSize: 11, color: C.faint, textAlign: "right", lineHeight: 1.9 }}>
                {Object.entries(byStore).length ? (
                  Object.entries(byStore).sort((a, b) => b[1] - a[1]).map(([st, amt]) => (
                    <div key={st}>{st} ¥{amt.toFixed(2)}</div>
                  ))
                ) : <div>全部已上架 ✅</div>}
              </div>
            </div>
            <div style={{ marginTop: 6, fontSize: 11, color: C.faint }}>
              口径：行上没有点「↑上架」（= 还没写入库存）的，按「货值」累加；点了「✓已上架」后自动从本口径扣除。
            </div>
          </div>
        );
      })()}

      {/* 未补字段警告条 (仅 admin/cd_promotion 可见) */}
      {canEdit && checkOverdue.r65.length > 0 && (
        <div style={{ background: "#b8433a22", border: "1px solid #b8433a", borderRadius: 8, padding: "10px 14px", marginBottom: 10, fontSize: 12, color: "#b8433a" }}>
          🔴 <b>{checkOverdue.r65.length} 条</b>发货已超 65 天, 缺上架字段 (上架日期/上架数量/损耗/赔付/亏损), 需成都推广尽快补全
        </div>
      )}
      {canEdit && checkOverdue.r14.length > 0 && (
        <div style={{ background: "#b0741422", border: "1px solid #b07414", borderRadius: 8, padding: "10px 14px", marginBottom: 14, fontSize: 12, color: "#b07414" }}>
          🟡 <b>{checkOverdue.r14.length} 条</b>发货已超 14 天, 缺费用/物流字段 (头程/杂费/关税/保险费/分摊费/到仓价/物流商/渠道/单价/尾程单号), 需成都推广尽快补全
        </div>
      )}

      {/* 表格: 按批次分组, 批次级列整批合并显示一个值 */}
      {batches.length ? (
        <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 8, overflow: "auto" }}>
          <div style={{ minWidth: 2638, padding: "0 6px 4px" }}>
            <div style={{ display: "grid", gridTemplateColumns: GRID_T, background: "#1f3a68", fontSize: 10, color: "#fff", fontWeight: 600, position: "sticky", top: 0, zIndex: 2, margin: "0 -6px" }}>
              {BCOLS.map(c => (
                <div key={c.k} title={c.t === "batch" ? "批次级字段: 点合并格按批次修改" : (c.t === "sum" ? "自动 = 本批次各行货值之和" : "")}
                  style={{ padding: "8px 6px", borderRight: `1px solid #2a4a78` }}>
                  {c.k === "asin" ? idLabel : c.l}{c.t === "sum" && <span style={{ fontWeight: 500, color: "#9FE1CB" }}> 自动</span>}
                </div>
              ))}
            </div>
            {shownBatches.map(g => {
              const N = g.rows.length;
              // 逐行告警 (超 65 天缺上架字段 / 超 14 天缺费用物流字段)
              const rowWarn = g.rows.map(r => {
                const o65 = checkOverdue.r65.find(o => o.row.id === r.id);
                const o14 = checkOverdue.r14.find(o => o.row.id === r.id);
                return o65 ? { ...o65, color: "#b8433a" } : (o14 ? { ...o14, color: "#b07414" } : null);
              });
              const anyWarn = rowWarn.find(Boolean);
              const blockColor = anyWarn ? anyWarn.color : null;
              return (
                <div key={g.key} style={{
                  display: "grid", gridTemplateColumns: GRID_T,
                  gridTemplateRows: `repeat(${N}, minmax(34px, auto))`,
                  margin: "0 0 6px 0",
                  background: blockColor ? `${blockColor}26` : `${g.color}22`,
                  border: `1px solid ${blockColor || g.color}`,
                  borderLeft: `4px solid ${blockColor || g.color}`,
                  borderRadius: 4,
                }}>
                  {/* 批次级列: 跨整批 */}
                  {BATCH_COLS.map(c => {
                    // 在途跟进列（KK 2026-11-29）：批次级一格，点开记一次「正常 / 没回 / 异常」
                    if (c.k === "track_node") {
                      const t = trkOf(g);
                      const asked = askedWeek(g);
                      const done = doneBatch(g);
                      const stale = staleDays(g);
                      const nc = t ? (NODE_COLOR[t.node] || C.sub) : C.faint;
                      const clickable = canTrk && isRealBatch(g);
                      const due = needAsk(g);
                      return (
                        <div key={c.k}
                          onClick={e => { e.stopPropagation(); if (clickable) openTrk(g); }}
                          title={clickable ? "每周问一次货代，回来点一下：正常 / 未回复 / 异常（可附货代原话）" : (isRealBatch(g) ? "" : "没有批次号的行不记跟进")}
                          style={{
                            gridColumn: colIdx(c.k), gridRow: `span ${N}`, padding: "6px 8px",
                            borderRight: `1px solid ${C.line}`, display: "flex", flexDirection: "column",
                            gap: 3, justifyContent: "center", alignItems: "flex-start",
                            cursor: clickable ? "pointer" : "default",
                            background: due ? "#b0741418" : "transparent",
                          }}>
                          {t ? (
                            <>
                              <span style={{
                                fontSize: 10.5, fontWeight: 700, padding: "1px 7px", borderRadius: 4,
                                color: nc, background: nc + "22", border: `1px solid ${nc}66`, whiteSpace: "nowrap",
                              }}>{t.node}</span>
                              <span style={{ fontSize: 9.5, color: stale > TRACK_GAP_DAYS ? "#b8433a" : C.faint, whiteSpace: "nowrap" }}>
                                {String(t.tracked_at || "").slice(5)} 跟进 · {stale} 天前
                              </span>
                              {t.note && <span style={{ fontSize: 9, color: C.faint, maxWidth: 134, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={t.note}>{t.note}</span>}
                            </>
                          ) : (
                            <span style={{ fontSize: 10.5, color: done ? "#2f9e5e" : (clickable ? C.brand : C.faint), fontWeight: clickable && !done ? 600 : 400, whiteSpace: "nowrap" }}>
                              {done ? "✓ 已到仓" : (clickable ? "＋ 记一次跟进" : "未问")}
                            </span>
                          )}
                          {due && (
                            <span style={{ fontSize: 9, color: "#b07414", fontWeight: 700, whiteSpace: "nowrap" }}>
                              {t ? "该问了" : "没问过"}
                            </span>
                          )}
                        </div>
                      );
                    }
                    // 「复核」列: 夏蕾直接点复核; 复核后改动要 夏蕾+雪梅 双签 (KK 2026-11-02)
                    if (c.k === "review") {
                      const rev = revOf(g);
                      const req = rev.req;
                      const remain = req ? reqRemaining(req) : [];
                      const signedList = req ? reqApprovers(req).filter(e => reqSigned(req)[e]) : [];
                      const canSign = !!req && iAmApprover(req) && remain.includes(myEmail);
                      const btn = { fontSize: 10, padding: "2px 8px", borderRadius: 5, cursor: "pointer", border: "1px solid", background: "transparent" };
                      return (
                        <div key={c.k} style={{
                          gridColumn: colIdx(c.k), gridRow: `span ${N}`, padding: "6px 8px",
                          borderRight: `1px solid ${C.line}`, display: "flex", flexDirection: "column",
                          gap: 4, justifyContent: "center", alignItems: "flex-start",
                          background: rev.status === "approved" ? "#0f8b7e0d" : rev.status === "change_requested" ? "#b074140d" : "transparent",
                        }}>
                          {rev.status === "pending" && (
                            <>
                              <span style={{ fontSize: 11, color: C.sub }}>待复核</span>
                              {canReview ? (
                                <button onClick={(e) => { e.stopPropagation(); doReview(g); }}
                                  title="财务专员复核该批次 · 复核后任何数据改动都要 夏蕾 + 雪梅 双人签字"
                                  style={{ ...btn, borderColor: "#0f8b7e", color: "#0f8b7e", fontWeight: 700 }}>点此复核</button>
                              ) : (
                                <span style={{ fontSize: 10, color: C.faint }}>等夏蕾复核</span>
                              )}
                            </>
                          )}
                          {rev.status === "approved" && (
                            <>
                              <span style={{ fontSize: 11, color: "#0f8b7e", fontWeight: 600 }}>✓ 已复核</span>
                              <span style={{ fontSize: 10, color: C.faint }}>{nameOf(rev.by)} {fmtAt(rev.at)}</span>
                              <span style={{ fontSize: 9, color: C.faint, lineHeight: 1.4 }}>🔒 改动需 夏蕾 + 雪梅 双签</span>
                              {canPropose && (
                                <button onClick={(e) => { e.stopPropagation(); openChange(g); }} style={{ ...btn, borderColor: C.line, color: C.sub }}>申请修改</button>
                              )}
                            </>
                          )}
                          {rev.status === "change_requested" && req && (
                            <>
                              <span style={{ fontSize: 11, color: "#b07414", fontWeight: 700 }}>待签字</span>
                              <span style={{ fontSize: 10, color: C.faint, lineHeight: 1.45 }}>
                                {nameOf(req.by)} 申请<br />
                                已签 {signedList.length ? signedList.map(nameOf).join("、") : "无"}
                                {remain.length ? ` · 差 ${remain.map(nameOf).join("、")}` : ""}
                              </span>
                              {canSign ? (
                                <div style={{ display: "flex", gap: 4 }}>
                                  <button onClick={(e) => { e.stopPropagation(); signChange(g); }} style={{ ...btn, borderColor: "#0f8b7e", color: "#0f8b7e", fontWeight: 700 }}>
                                    {remain.length > 1 ? "签字" : "签字生效"}
                                  </button>
                                  <button onClick={(e) => { e.stopPropagation(); rejectChange(g); }} style={{ ...btn, borderColor: "#b8433a", color: "#b8433a" }}>拒绝</button>
                                </div>
                              ) : (
                                <span style={{ fontSize: 10, color: C.faint }}>等 {remain.map(nameOf).join("、") || "对方"} 签字</span>
                              )}
                            </>
                          )}
                        </div>
                      );
                    }
                    const key = `${g.key}|${c.k}`;
                    const editing = bEditKey === key;
                    const v = batchVal(g, c.k);
                    const changed = !!bPending[key];
                    const locked = lockBatchField(g, c.k);
                    return (
                      <div key={c.k}
                        onClick={() => !editing && openBatchCell(g, c)}
                        title={!canEdit ? "" : (editing ? "" : (locked ? "已复核 · 点这里发起修改申请(需对方同意)" : "点一下按整批修改"))}
                        style={{
                          gridColumn: colIdx(c.k), gridRow: `span ${N}`,
                          display: "flex", alignItems: "center", gap: 4,
                          padding: "6px", borderRight: `1px solid ${C.line}`,
                          cursor: canEdit && !editing ? "pointer" : "default",
                          background: changed ? "#b0741420" : (locked ? "#5b667010" : "transparent"),
                          boxShadow: changed ? "inset 0 0 0 1px #b07414" : "none",
                          fontSize: c.k === "ship_batch" ? 10 : 11, color: c.k === "ship_batch" ? C.sub : (locked ? C.sub : C.ink),
                          fontFamily: "inherit", textAlign: "left", overflow: "hidden",
                        }}>
                        {editing ? (
                          <input autoFocus value={bVal}
                            onChange={e => setBVal(e.target.value)}
                            onBlur={() => commitBatchCell(g, c)}
                            onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setBEditKey(null); } }}
                            style={{ width: "100%", padding: "5px 6px", background: C.bg, border: `1px solid ${C.brand}`, borderRadius: 5, color: C.ink, fontSize: 11, outline: "none" }} />
                        ) : (
                          <>
                            {locked && <span title="已复核" style={{ fontSize: 10, color: "#b07414" }}>🔒</span>}
                            {v === null || v === undefined || v === "" ? <span style={{ color: C.faint }}>—</span> : String(v)}
                            {c.k === "freight" && canEdit && (
                              <span
                                onClick={e => { e.stopPropagation(); openSpread(g); }}
                                title="按货值占比把 头程+杂费+关税+保险 摊到每行，自动算出「到仓价」"
                                style={{ marginLeft: "auto", flexShrink: 0, fontSize: 9, padding: "1px 5px", borderRadius: 4, border: `1px solid ${locked ? C.faint : C.brand}66`, color: locked ? C.faint : C.brand, cursor: "pointer", fontWeight: 700, lineHeight: 1.4 }}>摊</span>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })}
                  {/* 自动列: 总值 = Σ货值 */}
                  {SUM_COLS.map(c => (
                    <div key={c.k} style={{
                      gridColumn: colIdx(c.k), gridRow: `span ${N}`, display: "flex", alignItems: "center",
                      padding: "6px", borderRight: `1px solid ${C.line}`, fontWeight: 700, color: C.brand, fontSize: 12,
                    }}>
                      {g.total ? g.total.toFixed(2) : "—"}
                    </div>
                  ))}
                  {/* 逐行列 */}
                  {g.rows.map((r, ri) => {
                    const warn = rowWarn[ri];
                    const cumDays = r.ship_date ? Math.floor((Date.now() - new Date(r.ship_date).getTime()) / 86400000) : null;
                    const cell = (k) => ({
                      gridColumn: colIdx(k), gridRow: ri + 1, padding: "6px",
                      borderRight: `1px solid ${C.line}`, borderTop: ri ? `1px solid ${C.line}` : "none",
                      fontSize: 11, color: C.ink, display: "flex", alignItems: "center", overflow: "hidden",
                      whiteSpace: "nowrap", textOverflow: "ellipsis",
                      // 已复核批次的金额列: 变暗 + 提示需双人确认 (KK 2026-09-18)
                      ...(lockRowField(g, k) ? { opacity: 0.55, background: "#5b667010" } : {}),
                    });
                    return ROW_COLS.map(c => {
                      if (c.k === "product_name") return (
                        <div key={r.id + c.k} style={{ ...cell(c.k), fontWeight: 600, background: warn ? `${warn.color}18` : "transparent" }}>
                          {warn && canEdit && <span title={`已过 ${warn.days} 天, 待填: ${warn.missing.join(", ")}`} style={{ color: warn.color, fontWeight: 700, marginRight: 4, cursor: "help" }}>⚠</span>}
                          {r.product_name}
                        </div>
                      );
                      if (c.k === "asin") return <div key={r.id + c.k} style={{ ...cell(c.k), color: C.sub }}>{r.asin || "—"}</div>;
                      if (c.k === "qty") return <div key={r.id + c.k} style={{ ...cell(c.k), fontWeight: 600 }}>{r.qty}</div>;
                      if (c.k === "purchase_price") return <div key={r.id + c.k} style={cell(c.k)}>{r.purchase_price ? "¥" + Number(r.purchase_price).toFixed(2) : "—"}</div>;
                      if (c.k === "goods_value") return <div key={r.id + c.k} style={cell(c.k)}>{r.goods_value || "—"}</div>;
                      if (c.k === "share_fee") return <div key={r.id + c.k} style={cell(c.k)}>{r.share_fee || "—"}</div>;
                      if (c.k === "landed_cost") return <div key={r.id + c.k} style={{ ...cell(c.k), color: C.brand, fontWeight: 600 }}>{r.landed_cost ? "¥" + Number(r.landed_cost).toFixed(2) : "—"}</div>;
                      if (c.k === "unit_price") return <div key={r.id + c.k} style={cell(c.k)}>{r.unit_price ? "¥" + Number(r.unit_price).toFixed(2) : "—"}</div>;
                      if (c.k === "last_mile_no") return <div key={r.id + c.k} style={{ ...cell(c.k), color: C.faint, fontSize: 10 }}>{r.last_mile_no || "—"}</div>;
                      if (c.k === "listed_date") return <div key={r.id + c.k} style={cell(c.k)}>{r.listed_date || "—"}</div>;
                      if (c.k === "listed_qty") return <div key={r.id + c.k} style={cell(c.k)}>{r.listed_qty || "—"}</div>;
                      if (c.k === "loss_qty") return <div key={r.id + c.k} style={{ ...cell(c.k), color: C.drop }}>{r.loss_qty || "—"}</div>;
                      if (c.k === "compensation_eur") return <div key={r.id + c.k} style={cell(c.k)}>{r.compensation_eur ? "¥" + Number(r.compensation_eur).toFixed(2) : "—"}</div>;
                      if (c.k === "loss_amount") return <div key={r.id + c.k} style={{ ...cell(c.k), color: C.drop }}>{r.loss_amount ? "¥" + Number(r.loss_amount).toFixed(2) : "—"}</div>;
                      if (c.k === "insurance_no") return <div key={r.id + c.k} style={{ ...cell(c.k), color: C.faint, fontSize: 10 }}>{r.insurance_no || "—"}</div>;
                      if (c.k === "insured_amount") return <div key={r.id + c.k} style={cell(c.k)}>{r.insured_amount ? "¥" + Number(r.insured_amount).toFixed(2) : "—"}</div>;
                      if (c.k === "days") return <div key={r.id + c.k} style={{ ...cell(c.k), fontWeight: 600, color: cumDays > 65 ? "#b8433a" : cumDays > 14 ? "#b07414" : C.ink }}>{cumDays != null ? `${cumDays}天` : "—"}</div>;
                      if (c.k === "freight_paid") return (
                        <div key={r.id + c.k} style={{ ...cell(c.k), justifyContent: "center", fontWeight: 600, color: r.freight_paid ? "#0f8b7e" : C.drop, cursor: canCheck ? "pointer" : "default", opacity: canCheck ? 1 : 0.6 }}
                          onClick={canCheck ? () => toggleField(r.id, "freight_paid", r.freight_paid) : undefined}>
                          {r.freight_paid ? "✓ 已付" : "✗ 未付"}
                        </div>
                      );
                      if (c.k === "note") return <div key={r.id + c.k} style={{ ...cell(c.k), color: C.faint, fontSize: 10 }}>{r.note || "—"}</div>;
                      if (c.k === "ops") return (
                        <div key={r.id + c.k} style={{ ...cell(c.k), justifyContent: "center", whiteSpace: "nowrap" }}>
                          {canEdit && !r.listed && (
                            <span onClick={() => markListed(r)} title="标记已上架 → 写入库存"
                              style={{ color: "#0f8b7e", cursor: "pointer", fontWeight: 600, fontSize: 11, marginRight: 6 }}>↑上架</span>
                          )}
                          {canEdit && r.listed && (
                            <span title="已写入库存" style={{ color: "#0f8b7e", fontWeight: 600, fontSize: 11, marginRight: 6 }}>✓已上架</span>
                          )}
                          {canEdit && (
                            <span onClick={() => openEditShip(r)} style={{ color: C.brand, cursor: "pointer", fontWeight: 600, fontSize: 11 }}>✎</span>
                          )}
                        </div>
                      );
                      return <div key={r.id + c.k} style={cell(c.k)}>—</div>;
                    });
                  })}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div style={{ padding: 30, textAlign: "center", color: C.faint, fontSize: 12, border: `1px dashed ${C.line}`, borderRadius: 8 }}>
          暂无发货记录 · Excel 导入: node scripts/import-shipments.mjs {"<文件>"} --store=店铺名
        </div>
      )}

      {/* 批次发货（凑批）：多张采购单各拿一部分 → 一批发出（KK 2026-11-28） */}
      {newShip && (() => {
        const poOptions = Object.values(poInfo).filter(p => leftOf(p.id) > 0);
        const used = newShip.rows.map(r => r.purchase_id).filter(Boolean);
        const pickRow = (i, patch) => setNewShip(s => ({ ...s, rows: s.rows.map((x, j) => (j === i ? { ...x, ...patch } : x)) }));
        const totQty = newShip.rows.reduce((a, x) => a + Number(x.qty || 0), 0);
        const totGoods = newShip.rows.reduce((a, x) => {
          const po = poInfo[x.purchase_id];
          return a + (po && po.unit_price != null ? Number(x.qty || 0) * Number(po.unit_price) : 0);
        }, 0);
        const cellIn = { width: "100%", padding: "5px 8px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 5, color: C.ink, fontSize: 11.5, outline: "none" };
        return (
          <div onClick={() => !nbBusy && setNewShip(null)}
            style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.62)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 124 }}>
            <div onClick={e => e.stopPropagation()}
              style={{ width: "min(1120px, 96vw)", maxHeight: "90vh", overflow: "auto", background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, boxShadow: "0 18px 50px rgba(0,0,0,.4)" }}>
              <div style={{ padding: "14px 18px", borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "flex-start" }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: C.ink }}>批次发货 · 凑批</div>
                  <div style={{ fontSize: 11, color: C.faint, marginTop: 4 }}>
                    多张采购单各拿一部分凑成一批 · 采购日/采购价按行自动带出
                  </div>
                </div>
                <span onClick={() => !nbBusy && setNewShip(null)} style={{ marginLeft: "auto", cursor: "pointer", color: C.faint, fontSize: 14 }}>✕</span>
              </div>

              {/* 批次级 */}
              <div style={{ padding: "12px 18px", display: "grid", gridTemplateColumns: "repeat(4, minmax(0,1fr))", gap: 10 }}>
                {[
                  ["平台", "platform", "select", PLATFORMS.map(p => [p.key, p.label])],
                  ["店铺", "store", "select", [...new Set([...(PLAT_ACCOUNTS[newShip.platform] || []), ...storeOpts])].sort().map(s => [s, s])],
                  ["发货日期", "ship_date", "date"],
                  ["发货批次 / 货件号", "ship_batch", "text"],
                  ["发货仓库", "ship_warehouse", "text"],
                  ["物流商", "logistics_provider", "text"],
                  ["尾程单号", "tracking_no", "text"],
                ].map(([label, k, ty, opts]) => (
                  <div key={k} style={{ gridColumn: k === "ship_batch" ? "span 2" : "auto" }}>
                    <div style={{ fontSize: 10.5, color: C.sub, marginBottom: 3 }}>{label}{k === "ship_batch" && <span style={{ color: C.drop }}> *</span>}</div>
                    {ty === "select" ? (
                      <select value={newShip[k] || ""}
                        onChange={e => {
                          const v = e.target.value;
                          setNewShip(s => k === "platform"
                            ? { ...s, platform: v, store: (PLAT_ACCOUNTS[v] || [])[0] || "" }
                            : { ...s, [k]: v });
                        }} style={cellIn}>
                        {k === "store" && <option value="">选店铺</option>}
                        {(opts || []).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                    ) : (
                      <input type={ty === "date" ? "date" : "text"} value={newShip[k] || ""}
                        onChange={e => setNewShip(s => ({ ...s, [k]: e.target.value }))} style={cellIn} />
                    )}
                  </div>
                ))}
              </div>

              {/* 明细：选采购单 + 本次数量 */}
              <div style={{ padding: "0 18px 12px" }}>
                <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1.7fr) 90px 92px 92px 100px 28px", background: "#1f3a68", fontSize: 10.5, color: "#fff", fontWeight: 600, borderRadius: 6 }}>
                  {["来源采购单（产品 · 单号 · 可发）", "采购日", "可发", "本次发货", "货值", ""].map((h, hi) => (
                    <div key={hi} style={{ padding: "7px 8px", textAlign: hi === 0 ? "left" : "right", borderRight: hi < 5 ? "1px solid #2a4a78" : "none" }}>{h}</div>
                  ))}
                </div>
                {newShip.rows.map((x, i) => {
                  const po = poInfo[x.purchase_id];
                  const goods = po && po.unit_price != null ? Number(x.qty || 0) * Number(po.unit_price) : null;
                  return (
                    <div key={i} style={{ display: "grid", gridTemplateColumns: "minmax(0,1.7fr) 90px 92px 92px 100px 28px", borderTop: `1px solid ${C.line}`, fontSize: 11.5, color: C.ink, alignItems: "center" }}>
                      <div style={{ padding: 4, borderRight: `1px solid ${C.line}` }}>
                        <select value={x.purchase_id} onChange={e => pickRow(i, { purchase_id: e.target.value })}
                          style={{ ...cellIn, color: x.purchase_id ? C.ink : C.faint }}>
                          <option value="">— 选采购单 —</option>
                          {poOptions.map(p => (
                            <option key={p.id} value={p.id} disabled={used.includes(p.id) && p.id !== x.purchase_id}>
                              {p.product_name || "(无名)"} · {p.po_no || "无单号"} · 可发 {leftOf(p.id)}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div style={{ padding: "6px 8px", textAlign: "right", color: po && po.order_date ? C.sub : C.faint, borderRight: `1px solid ${C.line}` }}>{(po && po.order_date) || "—"}</div>
                      <div style={{ padding: "6px 8px", textAlign: "right", color: C.brand, fontWeight: 600, borderRight: `1px solid ${C.line}` }}>{po ? leftOf(po.id) : "—"}</div>
                      <div style={{ padding: "3px 4px", borderRight: `1px solid ${C.line}` }}>
                        <input value={x.qty} inputMode="decimal" placeholder="0"
                          onChange={e => pickRow(i, { qty: e.target.value })}
                          style={{ ...cellIn, textAlign: "right", borderColor: po && Number(x.qty) > leftOf(po.id) ? C.drop : C.line }} />
                      </div>
                      <div style={{ padding: "6px 8px", textAlign: "right", color: goods == null ? C.faint : C.ink }}>{goods == null ? "—" : "¥" + goods.toFixed(2)}</div>
                      <div style={{ padding: "6px 4px", textAlign: "center" }}>
                        {newShip.rows.length > 1 && (
                          <span onClick={() => setNewShip(s => ({ ...s, rows: s.rows.filter((_, j) => j !== i) }))}
                            style={{ color: C.faint, cursor: "pointer", fontSize: 13 }} title="删除这一行">✕</span>
                        )}
                      </div>
                    </div>
                  );
                })}
                <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 12 }}>
                  <button onClick={() => setNewShip(s => ({ ...s, rows: [...s.rows, { purchase_id: "", qty: "" }] }))}
                    style={{ padding: "6px 12px", background: "transparent", border: `1px dashed ${C.line}`, borderRadius: 6, color: C.sub, fontSize: 11.5, cursor: "pointer" }}>
                    + 再加一个产品
                  </button>
                  <span style={{ fontSize: 11, color: C.faint }}>
                    可发 = 采购数量 − 已分配批次合计；剩余即在库，等下一批发
                  </span>
                  <span style={{ marginLeft: "auto", fontSize: 12, color: C.ink, fontWeight: 600 }}>
                    合计 {totQty} 件 · 货值 ¥{totGoods.toFixed(2)}
                  </span>
                </div>
              </div>

              <div style={{ padding: "12px 18px", borderTop: `1px solid ${C.line}`, display: "flex", gap: 8, justifyContent: "flex-end" }}>
                <button onClick={() => setNewShip(null)} disabled={nbBusy}
                  style={{ padding: "8px 18px", background: "transparent", border: `1px solid ${C.line}`, borderRadius: 7, color: C.sub, fontSize: 12.5, cursor: "pointer" }}>取消</button>
                <button onClick={submitNewShip} disabled={nbBusy}
                  style={{ padding: "8px 20px", background: C.brand, border: "none", borderRadius: 7, color: "#fff", fontSize: 12.5, fontWeight: 700, cursor: nbBusy ? "default" : "pointer", opacity: nbBusy ? 0.6 : 1 }}>
                  {nbBusy ? "写入中…" : "确认发出这一批"}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 本周问话（KK 2026-11-29 半自动）：按货代分组拼好，一段一个货代，复制粘到对应的群 */}
      {askAll && (() => {
        const groups = askGroupsOf();
        const total = groups.reduce((a, g) => a + g.gs.length, 0);
        return (
          <div onClick={() => setAskAll(null)}
            style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.62)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 125 }}>
            <div onClick={e => e.stopPropagation()}
              style={{ width: "min(760px, 95vw)", maxHeight: "90vh", overflow: "auto", background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, boxShadow: "0 18px 50px rgba(0,0,0,.4)" }}>
              <div style={{ padding: "14px 18px", borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "flex-start" }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: C.ink }}>本周问货代 · {total} 批 / {groups.length} 个货代</div>
                  <div style={{ fontSize: 11, color: C.faint, marginTop: 4 }}>
                    按物流商自动分组，一段话一个货代。点「复制这一段」→ 粘到对应微信群 → 回车发出。
                  </div>
                </div>
                <span onClick={() => setAskAll(null)} style={{ marginLeft: "auto", cursor: "pointer", color: C.faint, fontSize: 14 }}>✕</span>
              </div>
              <div style={{ padding: "14px 18px" }}>
                {groups.map((gr, gi) => (
                  <div key={gr.prov} style={{ border: `1px solid ${C.line}`, borderRadius: 9, padding: "10px 12px", marginBottom: 12, background: C.bg }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 8 }}>
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: C.ink }}>{gr.prov}</span>
                      <span style={{ fontSize: 10.5, color: C.faint }}>{gr.gs.length} 批</span>
                      {gr.prov === "（未填物流商）" && (
                        <span style={{ fontSize: 10, color: "#b07414", fontWeight: 700 }}>⚠ 这 {gr.gs.length} 批还没填物流商，先补上才知道问谁</span>
                      )}
                      <button onClick={() => copyTxt(gr.txt, `已复制「${gr.prov}」的 ${gr.gs.length} 批问话，去粘到对应的群`)}
                        style={{ marginLeft: "auto", padding: "4px 12px", background: C.brand + "1a", border: `1px dashed ${C.brand}88`, borderRadius: 6, color: C.brand, fontSize: 11, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
                        ⧉ 复制这一段
                      </button>
                    </div>
                    <pre style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: 11.5, lineHeight: 1.7, color: C.sub, fontFamily: "inherit", background: "transparent" }}>{gr.txt}</pre>
                  </div>
                ))}
                {!groups.length && <div style={{ fontSize: 12, color: C.faint }}>当前没有在途批次，不用问。</div>}
                <div style={{ fontSize: 10.5, color: C.faint, marginTop: 2 }}>
                  问完货代回复后 → 点下面「粘贴回复」，整段粘进来自动入库。
                </div>
                <div style={{ display: "flex", gap: 10, marginTop: 14, justifyContent: "flex-end" }}>
                  <button onClick={() => setAskAll(null)}
                    style={{ padding: "8px 16px", background: "transparent", border: `1px solid ${C.line}`, borderRadius: 6, color: C.sub, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>关掉</button>
                  <button onClick={() => { setAskAll(null); openPaste(); }}
                    style={{ padding: "8px 18px", background: C.brand, border: "none", borderRadius: 6, color: "#fff", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>📋 粘贴货代回复 →</button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 粘贴货代回复（KK 2026-11-29）：整段粘进来 → 按批次号切段 → 猜结论 → 改一下批量入库 */}
      {pasteIn && (() => {
        const items = pasteIn.items || [];
        const picked = items.filter(i => i.pick).length;
        return (
          <div onClick={() => !pasteBusy && setPasteIn(null)}
            style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.62)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 125 }}>
            <div onClick={e => e.stopPropagation()}
              style={{ width: "min(760px, 95vw)", maxHeight: "90vh", overflow: "auto", background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, boxShadow: "0 18px 50px rgba(0,0,0,.4)" }}>
              <div style={{ padding: "14px 18px", borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "flex-start" }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: C.ink }}>粘贴货代回复 · 自动入库</div>
                  <div style={{ fontSize: 11, color: C.faint, marginTop: 4 }}>
                    把群里货代的整段回复粘进来，系统按批次号自动切段、猜结论，你只需要改不对的那几条。
                  </div>
                </div>
                <span onClick={() => !pasteBusy && setPasteIn(null)} style={{ marginLeft: "auto", cursor: "pointer", color: C.faint, fontSize: 14 }}>✕</span>
              </div>
              <div style={{ padding: "14px 18px" }}>
                <textarea value={pasteIn.raw}
                  onChange={e => setPasteIn(p => ({ ...p, raw: e.target.value, items: [] }))}
                  placeholder={"例：\nFBA15MRMZKLZ 还在海上，预计 12/8 到港\nFBA15MSHZR14 已到鹿堡仓，明天派送\nFBA15MW7QLYS 海关查验中，要延几天"}
                  style={{ width: "100%", height: 128, padding: "9px 11px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 7, color: C.ink, fontSize: 12, fontFamily: "inherit", resize: "vertical", lineHeight: 1.6 }} />
                <button onClick={() => {
                  const its = parseReply(pasteIn.raw);
                  if (!its.length) return alert("没识别到任何在途批次的号。\n确认粘的是货代针对「在途批次」的回复，且批次号没被改动。");
                  setPasteIn(p => ({ ...p, items: its }));
                }}
                  style={{ marginTop: 10, padding: "8px 16px", background: C.brand + "1a", border: `1px dashed ${C.brand}88`, borderRadius: 6, color: C.brand, fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
                  🔍 识别批次（识别到 {items.length || 0} 条）
                </button>

                {!!items.length && (
                  <div style={{ marginTop: 14 }}>
                    {items.map((it, ii) => (
                      <div key={it.batch} style={{ border: `1px solid ${C.line}`, borderRadius: 8, padding: "9px 11px", marginBottom: 8, background: C.bg, opacity: it.pick ? 1 : .45 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                          <input type="checkbox" checked={it.pick}
                            onChange={e => setPasteIn(p => { const n = [...p.items]; n[ii] = { ...n[ii], pick: e.target.checked }; return { ...p, items: n }; })} />
                          <span style={{ fontSize: 12, fontWeight: 700, color: C.ink }}>{it.batch}</span>
                          <div style={{ marginLeft: "auto", display: "flex", gap: 5 }}>
                            {SHIP_NODES.map(n => {
                              const on = it.node === n;
                              const nc = NODE_COLOR[n] || C.sub;
                              return (
                                <span key={n}
                                  onClick={() => setPasteIn(p => { const arr = [...p.items]; arr[ii] = { ...arr[ii], node: n }; return { ...p, items: arr }; })}
                                  style={{
                                    cursor: "pointer", fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 5,
                                    color: on ? "#fff" : nc, background: on ? nc : nc + "1a", border: `1px solid ${on ? nc : nc + "55"}`,
                                  }}>{n}</span>
                              );
                            })}
                          </div>
                        </div>
                        <input value={it.note}
                          onChange={e => setPasteIn(p => { const arr = [...p.items]; arr[ii] = { ...arr[ii], note: e.target.value }; return { ...p, items: arr }; })}
                          placeholder="货代原话（可改）"
                          style={{ width: "100%", padding: "6px 9px", background: C.panel, border: `1px solid ${C.line}`, borderRadius: 5, color: C.sub, fontSize: 11.5, fontFamily: "inherit" }} />
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ display: "flex", gap: 10, marginTop: 14, justifyContent: "flex-end", alignItems: "center" }}>
                  <span style={{ fontSize: 10.5, color: C.faint, marginRight: "auto" }}>
                    入库后按今天的日期记一次跟进，7 天内不会再提示「该问」。
                  </span>
                  <button onClick={() => setPasteIn(null)} disabled={pasteBusy}
                    style={{ padding: "8px 16px", background: "transparent", border: `1px solid ${C.line}`, borderRadius: 6, color: C.sub, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>取消</button>
                  <button onClick={savePaste} disabled={!picked || pasteBusy}
                    style={{
                      padding: "8px 20px", borderRadius: 6, fontSize: 12, fontWeight: 700, fontFamily: "inherit",
                      border: "none", cursor: picked && !pasteBusy ? "pointer" : "not-allowed",
                      background: picked && !pasteBusy ? C.brand : C.line, color: picked && !pasteBusy ? "#fff" : C.faint,
                    }}>{pasteBusy ? "入库中…" : `确认入库 ${picked} 批`}</button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 在途进度录入（KK 2026-11-29）：每周问一次货代，问到哪一步点哪个节点，一条一条留痕 */}
      {trkAsk && (
        <div onClick={() => setTrkAsk(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.62)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 124 }}>
          <div onClick={e => e.stopPropagation()}
            style={{ width: "min(620px, 94vw)", maxHeight: "90vh", overflow: "auto", background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, boxShadow: "0 18px 50px rgba(0,0,0,.4)" }}>
            <div style={{ padding: "14px 18px", borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "flex-start" }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: C.ink }}>在途跟进 · 这批货在路上正常吗</div>
                <div style={{ fontSize: 11, color: C.faint, marginTop: 4 }}>
                  批次 <b style={{ color: C.sub }}>{trkAsk.batch}</b>
                  {trkAsk.prov ? ` · ${trkAsk.prov}` : ""}
                  {trkAsk.shipDate ? ` · ${trkAsk.shipDate} 发出` : ""}
                  {" · "}问完点一下结论就行
                </div>
              </div>
              <span onClick={() => setTrkAsk(null)} style={{ marginLeft: "auto", cursor: "pointer", color: C.faint, fontSize: 14 }}>✕</span>
            </div>
            <div style={{ padding: "14px 18px" }}>
              <button onClick={() => {
                const txt = trkMsg(trkAsk);
                if (navigator.clipboard) navigator.clipboard.writeText(txt).then(() => alert("问话已复制，去微信/企微粘给货代即可：\n\n" + txt));
                else alert(txt);
              }}
                style={{ width: "100%", padding: "9px 12px", marginBottom: 14, background: C.brand + "1a", border: `1px dashed ${C.brand}88`, borderRadius: 7, color: C.brand, fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
                ⧉ 复制问话（批次号 + 运单号 + 发货日，直接发给货代）
              </button>
              <div style={{ fontSize: 11, color: C.sub, marginBottom: 6 }}>问完的结论</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 7, marginBottom: 14 }}>
                {SHIP_NODES.map(n => {
                  const on = trkAsk.node === n;
                  const nc = NODE_COLOR[n] || C.sub;
                  return (
                    <span key={n} onClick={() => setTrkAsk(a => ({ ...a, node: n }))}
                      style={{
                        cursor: "pointer", fontSize: 12, fontWeight: 700, padding: "7px 16px", borderRadius: 7,
                        color: on ? "#fff" : nc, background: on ? nc : nc + "1a",
                        border: `1px solid ${on ? nc : nc + "55"}`,
                      }}>{n}</span>
                  );
                })}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 10 }}>
                <div>
                  <div style={{ fontSize: 10.5, color: C.sub, marginBottom: 3 }}>跟进日期（默认今天）</div>
                  <input type="date" value={trkAsk.date} onChange={e => setTrkAsk(a => ({ ...a, date: e.target.value }))}
                    style={{ width: "100%", padding: "7px 9px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, fontFamily: "inherit" }} />
                </div>
                <div>
                  <div style={{ fontSize: 10.5, color: C.sub, marginBottom: 3 }}>货代原话（选填，一句话）</div>
                  <input value={trkAsk.note} onChange={e => setTrkAsk(a => ({ ...a, note: e.target.value }))}
                    placeholder="例：还在海上，预计 12/8 到仓"
                    style={{ width: "100%", padding: "7px 9px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, fontFamily: "inherit" }} />
                </div>
              </div>
              {!!(trkAsk.hist || []).length && (
                <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 10 }}>
                  <div style={{ fontSize: 10.5, color: C.sub, marginBottom: 6 }}>历史（最近 {trkAsk.hist.length} 次）</div>
                  {trkAsk.hist.map(h => (
                    <div key={h.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11, color: C.faint, padding: "3px 0" }}>
                      <span style={{ color: C.sub, minWidth: 62 }}>{String(h.tracked_at || "").slice(5)}</span>
                      <span style={{ color: NODE_COLOR[h.node] || C.sub, fontWeight: 700, minWidth: 54 }}>{h.node}</span>
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{h.note || "—"}</span>
                    </div>
                  ))}
                </div>
              )}
              <div style={{ display: "flex", gap: 10, marginTop: 16, justifyContent: "flex-end" }}>
                <button onClick={() => setTrkAsk(null)}
                  style={{ padding: "8px 16px", background: "transparent", border: `1px solid ${C.line}`, borderRadius: 6, color: C.sub, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>取消</button>
                <button onClick={saveTrk} disabled={!trkAsk.node}
                  style={{
                    padding: "8px 20px", borderRadius: 6, fontSize: 12, fontWeight: 700, fontFamily: "inherit",
                    border: "none", cursor: trkAsk.node ? "pointer" : "not-allowed",
                    background: trkAsk.node ? C.brand : C.line, color: trkAsk.node ? "#fff" : C.faint,
                  }}>保存这条进度</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 按货值摊分: 预览 + 密码确认 (KK 2026-11-19) */}
      {spreadAsk && (
        <div onClick={() => !spreadBusy && setSpreadAsk(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.62)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 123 }}>
          <div onClick={e => e.stopPropagation()}
            style={{ width: "min(1000px, 95vw)", maxHeight: "88vh", overflow: "auto", background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, boxShadow: "0 18px 50px rgba(0,0,0,.4)" }}>
            <div style={{ padding: "14px 18px", borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "flex-start" }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: C.ink }}>按货值占比摊分 → 到仓价</div>
                <div style={{ fontSize: 11, color: C.faint, marginTop: 4 }}>
                  批次 <b style={{ color: C.sub }}>{spreadAsk.name}</b> · 批货值 ¥{spreadAsk.totalGoods.toFixed(2)}
                  {" · "}头程 {spreadAsk.gF} / 杂费 {spreadAsk.gM} / 关税 {spreadAsk.gD} / 保险 {spreadAsk.gI}
                </div>
              </div>
              <span onClick={() => !spreadBusy && setSpreadAsk(null)} style={{ marginLeft: "auto", cursor: "pointer", color: C.faint, fontSize: 14 }}>✕</span>
            </div>

            <div style={{ padding: "12px 18px" }}>
              <div style={{ display: "grid", gridTemplateColumns: "minmax(160px,1.6fr) 56px 92px 56px 84px 76px 76px 76px 92px", background: "#1f3a68", fontSize: 10.5, color: "#fff", fontWeight: 600, borderRadius: 6 }}>
                {["产品", "数量", "货值", "占比", "摊头程", "摊杂费", "摊关税", "摊保险", "到仓价"].map((h, hi) => (
                  <div key={h} style={{ padding: "7px 8px", textAlign: hi === 0 || hi === 3 ? "left" : "right", borderRight: hi < 8 ? "1px solid #2a4a78" : "none" }}>{h}</div>
                ))}
              </div>
              {spreadAsk.plan.map((p, i) => (
                <div key={p.id} style={{ display: "grid", gridTemplateColumns: "minmax(160px,1.6fr) 56px 92px 56px 84px 76px 76px 76px 92px", fontSize: 11.5, color: C.ink, borderTop: `1px solid ${C.line}`, background: i % 2 ? C.bg : "transparent" }}>
                  <div style={{ padding: "6px 8px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", borderRight: `1px solid ${C.line}` }}>{p.name || "—"}</div>
                  <div style={{ padding: "6px 8px", textAlign: "right", borderRight: `1px solid ${C.line}` }}>{p.qty}</div>
                  <div style={{ padding: "6px 8px", textAlign: "right", borderRight: `1px solid ${C.line}` }}>{p.goods.toFixed(2)}</div>
                  <div style={{ padding: "6px 8px", textAlign: "left", color: C.sub, borderRight: `1px solid ${C.line}` }}>{p.pct}%</div>
                  <div style={{ padding: "6px 8px", textAlign: "right", color: C.sub, borderRight: `1px solid ${C.line}` }}>{p.f.toFixed(2)}</div>
                  <div style={{ padding: "6px 8px", textAlign: "right", color: C.sub, borderRight: `1px solid ${C.line}` }}>{p.m.toFixed(2)}</div>
                  <div style={{ padding: "6px 8px", textAlign: "right", color: C.sub, borderRight: `1px solid ${C.line}` }}>{p.d.toFixed(2)}</div>
                  <div style={{ padding: "6px 8px", textAlign: "right", color: C.sub, borderRight: `1px solid ${C.line}` }}>{p.i.toFixed(2)}</div>
                  <div style={{ padding: "6px 8px", textAlign: "right", fontWeight: 700, color: C.brand }}>
                    {p.landed == null ? "—" : "¥" + p.landed.toFixed(2)}
                  </div>
                </div>
              ))}
              <div style={{ marginTop: 10, fontSize: 10.5, color: C.faint, lineHeight: 1.6 }}>
                公式：到仓价 =（该行货值 + 按货值占比摊到的 头程/杂费/关税/保险 + 该行分摊费）÷ 该行数量。写库只改「到仓价」这一列。
              </div>

              <div style={{ marginTop: 14, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <span style={{ fontSize: 12, color: C.sub }}>确认密码</span>
                <input type="password" value={spreadPwd} autoFocus
                  onChange={e => { setSpreadPwd(e.target.value); setSpreadErr(""); }}
                  onKeyDown={e => { if (e.key === "Enter" && !spreadBusy) applySpread(); }}
                  placeholder="输入密码后写入"
                  style={{ width: 180, padding: "7px 10px", background: C.bg, border: `1px solid ${spreadErr ? C.drop : C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, outline: "none" }} />
                {spreadErr && <span style={{ fontSize: 11.5, color: C.drop }}>{spreadErr}</span>}
              </div>
            </div>

            <div style={{ padding: "12px 18px", borderTop: `1px solid ${C.line}`, display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button onClick={() => setSpreadAsk(null)} disabled={spreadBusy}
                style={{ padding: "8px 18px", background: "transparent", border: `1px solid ${C.line}`, borderRadius: 7, color: C.sub, fontSize: 12.5, cursor: "pointer" }}>取消</button>
              <button onClick={applySpread} disabled={spreadBusy}
                style={{ padding: "8px 20px", background: C.brand, border: "none", borderRadius: 7, color: "#fff", fontSize: 12.5, fontWeight: 700, cursor: spreadBusy ? "default" : "pointer", opacity: spreadBusy ? 0.6 : 1 }}>
                {spreadBusy ? "写入中…" : `确认写入 ${spreadAsk.plan.filter(p => p.landed != null).length} 行`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 批次级改动: 待提交浮条 + 密码确认 */}
      {bPendingCount > 0 && !bPwdOpen && (
        <div style={{ position: "fixed", left: "50%", transform: "translateX(-50%)", bottom: 26, zIndex: 110, background: C.panel, border: "1px solid #b07414", boxShadow: "0 10px 30px rgba(0,0,0,.28)", borderRadius: 10, padding: "10px 16px", display: "flex", alignItems: "center", gap: 14 }}>
          <span style={{ fontSize: 12, color: C.ink }}>
            批次级改动 <b style={{ color: C.brand, fontSize: 14 }}>{bPendingCount}</b> 项 · 尚未入库, 点右侧确认提交(需密码)
          </span>
          <button onClick={discardBatchAll} style={{ padding: "6px 12px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 6, fontSize: 12, cursor: "pointer" }}>撤销全部</button>
          <button onClick={submitBatchAll} style={{ padding: "6px 16px", background: C.brand, color: "#fff", border: "none", borderRadius: 6, fontSize: 12, cursor: "pointer", fontWeight: 600 }}>确认提交</button>
        </div>
      )}
      {bPwdOpen && (
        <div onClick={() => { setBPwdOpen(false); setBPwd(""); setBPwdErr(""); }} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 121 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 22, width: 460, maxHeight: "80vh", overflow: "auto" }}>
            <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>确认提交 {bPendingCount} 项批次级改动</div>
            <div style={{ fontSize: 11, color: C.faint, marginBottom: 14 }}>核对无误后输入密码, 一次性写入该批次的所有行</div>
            <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, padding: "8px 12px", fontSize: 12, marginBottom: 14 }}>
              <div style={{ display: "flex", color: C.sub, fontSize: 11, paddingBottom: 6, borderBottom: `1px solid ${C.line}` }}>
                <span style={{ width: 80 }}>字段</span>
                <span style={{ flex: 1 }}>批次</span>
                <span style={{ textAlign: "right" }}>原值 → 新值</span>
              </div>
              {Object.values(bPending).map(it => (
                <div key={it.key} style={{ display: "flex", alignItems: "center", padding: "5px 0", borderBottom: `1px solid ${C.line}` }}>
                  <span style={{ width: 80, color: C.ink }}>{it.label}</span>
                  <span style={{ flex: 1, color: C.sub, fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.batchName}</span>
                  <span style={{ textAlign: "right" }}>
                    <span style={{ color: C.faint }}>{it.oldV === null || it.oldV === undefined || it.oldV === "" ? "—" : String(it.oldV)}</span>
                    <span style={{ margin: "0 6px", color: C.faint }}>→</span>
                    <span style={{ color: C.brand, fontWeight: 700 }}>{it.val === null || it.val === "" ? "清空" : String(it.val)}</span>
                  </span>
                </div>
              ))}
            </div>
            <div style={{ fontSize: 11, color: C.sub, marginBottom: 4 }}>确认密码</div>
            <input type="password" value={bPwd} autoFocus
              onChange={e => { setBPwd(e.target.value); setBPwdErr(""); }}
              onKeyDown={e => { if (e.key === "Enter") confirmBatchAll(); if (e.key === "Escape") { setBPwdOpen(false); setBPwd(""); setBPwdErr(""); } }}
              placeholder="输入密码"
              style={{ width: "100%", padding: "9px 12px", background: C.bg, border: `1px solid ${bPwdErr ? "#b8433a" : C.line}`, borderRadius: 6, color: C.ink, fontSize: 14, marginBottom: 6 }} />
            {bPwdErr && <div style={{ fontSize: 11, color: "#b8433a", marginBottom: 6 }}>{bPwdErr}</div>}
            <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
              <button onClick={() => { setBPwdOpen(false); setBPwd(""); setBPwdErr(""); }} style={{ flex: 1, padding: "9px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 13, cursor: "pointer" }}>返回继续改</button>
              <button onClick={confirmBatchAll} style={{ flex: 1, padding: "9px", background: C.brand, color: "#fff", border: "none", borderRadius: 8, fontSize: 13, cursor: "pointer", fontWeight: 600 }}>确认提交</button>
            </div>
          </div>
        </div>
      )}

      {/* 修改申请弹窗: 已复核批次的金额字段要改 → 提交申请, 等对方同意才入库 */}
      {chgOpen && (
        <div onClick={() => setChgOpen(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 122 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 22, width: 720, maxHeight: "86vh", overflow: "auto" }}>
            <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>
              发起修改申请 · 批次「{batchVal(chgOpen, "ship_batch") || "(无批次)"}」
            </div>
            <div style={{ fontSize: 11, color: C.faint, marginBottom: 14, lineHeight: 1.7 }}>
              该批次已复核, <b>整行数据</b>（金额 + 名称/ASIN/上架等）的改动都要<b>双人确认</b>才生效。<br />
              提交后需 <b style={{ color: C.brand }}>{approversFor().map(nameOf).join(" + ")}</b> 签字; 全部签完才写入, 任一方拒绝则本次改动作废。<br />
              只填需要改的字段, <b>空着 = 不变</b>; 要清空某个值, 请在该格里手动删成空白并告诉我。
            </div>

            <div style={{ fontSize: 12, color: C.sub, marginBottom: 6 }}>批次级字段 (整批生效)</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 10, marginBottom: 16 }}>
              {CHG_BATCH.map(c => (
                <div key={c.k}>
                  <div style={{ fontSize: 11, color: C.faint, marginBottom: 4 }}>
                    {c.l}
                    <span style={{ marginLeft: 4, color: C.faint }}>(现 {(() => { const v = batchVal(chgOpen, c.k); return v === null || v === undefined || v === "" ? "—" : String(v); })()})</span>
                  </div>
                  <input value={chgForm.batch[c.k] ?? ""} inputMode={c.ty === "num" ? "decimal" : undefined} type={c.ty === "date" ? "date" : undefined}
                    onChange={e => setChgForm(s => ({ ...s, batch: { ...s.batch, [c.k]: e.target.value } }))}
                    style={{ width: "100%", padding: "7px 9px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, outline: "none" }} />
                </div>
              ))}
            </div>

            <div style={{ fontSize: 12, color: C.sub, marginBottom: 6 }}>行级字段 (按行生效)</div>
            <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, padding: "10px 12px" }}>
              {chgOpen.rows.map((r, ri) => (
                <div key={r.id} style={{ paddingBottom: ri ? 10 : 0, marginBottom: ri ? 10 : 0, borderBottom: ri ? `1px solid ${C.line}` : "none" }}>
                  <div style={{ fontSize: 11, color: C.sub, marginBottom: 6 }}>
                    #{ri + 1} {r.product_name || "—"} <span style={{ color: C.faint }}>{r.asin || ""}</span>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 8 }}>
                    {CHG_ROW.map(c => (
                      <div key={c.k}>
                        <div style={{ fontSize: 10, color: C.faint, marginBottom: 3 }}>{c.l}</div>
                        <input value={(chgForm.rows[r.id] || {})[c.k] ?? ""} inputMode={c.ty === "num" ? "decimal" : undefined} type={c.ty === "date" ? "date" : undefined}
                          onChange={e => setChgForm(s => ({ ...s, rows: { ...s.rows, [r.id]: { ...(s.rows[r.id] || {}), [c.k]: e.target.value } } }))}
                          style={{ width: "100%", padding: "5px 7px", background: C.panel, border: `1px solid ${C.line}`, borderRadius: 5, color: C.ink, fontSize: 11, outline: "none" }} />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
              <button onClick={() => setChgOpen(null)} disabled={chgBusy}
                style={{ flex: 1, padding: "9px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 13, cursor: "pointer" }}>
                取消
              </button>
              <button onClick={submitChange} disabled={chgBusy}
                style={{ flex: 1, padding: "9px", background: C.brand, color: "#fff", border: "none", borderRadius: 8, fontSize: 13, cursor: chgBusy ? "wait" : "pointer", fontWeight: 600, opacity: chgBusy ? 0.6 : 1 }}>
                {chgBusy ? "提交中…" : "提交修改申请"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 编辑弹窗 */}
      {editShip && (
        <div onClick={() => setEditShip(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 120 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 22, width: 620, maxHeight: "85vh", overflow: "auto" }}>
            <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>编辑发货记录</div>
            <div style={{ fontSize: 11, color: C.faint, marginBottom: 14 }}>带 * 为必填 · 数值留空会清空 · 保存后表格即时更新 · 灰色虚线框 = 批次级字段(表格上点合并格改, 整批生效)</div>
            {lockEdit && (
              <div style={{ background: "#b0741420", border: "1px solid #b07414", borderRadius: 8, padding: "8px 12px", marginBottom: 14, fontSize: 11, color: "#b07414", lineHeight: 1.7 }}>
                ⚠️ 该批次<b>已复核</b>: 整行数据（含金额与名称/ASIN/上架等）<b>全部锁定</b>，此处只能查看。<br />
                要改就在下方点「发起修改申请」，由 <b>夏蕾 + 雪梅</b> 双方签字后才写入。
              </div>
            )}
            {/* 来源采购单：采购发起日从这张单带到库存，准备周期在库存统计里算（KK 2026-11-30） */}
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 11, color: C.sub, marginBottom: 4 }}>
                来源采购单 <span style={{ fontSize: 10, color: C.faint, marginLeft: 4 }}>· 采购发起日从这里带到库存记录</span>
              </div>
              {lockEdit ? (
                <input disabled value={(() => { const p = poInfo[shipForm.purchase_id]; return p ? `${p.product_name || ""} · ${p.po_no || "无单号"} · 采购 ${p.order_date || "—"}` : "未关联"; })()}
                  style={{ width: "100%", padding: "7px 9px", background: C.bg, border: `1px dashed #b07414`, borderRadius: 6, color: C.sub, fontSize: 12, outline: "none" }} />
              ) : (
                <select value={shipForm.purchase_id || ""} onChange={e => setShipForm(s => ({ ...s, purchase_id: e.target.value }))}
                  style={{ width: "100%", padding: "7px 9px", background: C.bg, border: `1px solid ${shipForm.purchase_id ? C.brand : C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, outline: "none" }}>
                  <option value="">— 未关联采购单 —</option>
                  {Object.values(poInfo)
                    .filter(p => !p.product_name || !shipForm.product_name || p.product_name === shipForm.product_name)
                    .map(p => (
                      <option key={p.id} value={p.id}>
                        {p.product_name || "(无名)"} · {p.po_no || "无单号"} · 采购 {p.order_date || "—"} · 共 {p.qty || 0} 件
                      </option>
                    ))}
                </select>
              )}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
              {SHIP_TEXT.concat(SHIP_DATE).concat(SHIP_NUM).map(k => (
                <div key={k}>
                  <div style={{ fontSize: 11, color: C.sub, marginBottom: 4 }}>
                    {(k === "asin" ? idLabel : SHIP_LABEL[k]) || k}{k === "product_name" || k === "qty" ? " *" : ""}
                    {SHIP_BATCH_FIELDS.includes(k) && <span style={{ marginLeft: 4, fontSize: 10, color: C.faint }}>(批次级)</span>}
                  </div>
                  {SHIP_BATCH_FIELDS.includes(k) ? (
                    <input value={shipForm[k] || ""} disabled title="批次级字段: 请在表格上点合并格修改, 整批生效"
                      style={{ width: "100%", padding: "7px 9px", background: C.bg, border: `1px dashed ${C.line}`, borderRadius: 6, color: C.faint, fontSize: 12, outline: "none" }} />
                  ) : lockEdit ? (
                    <input value={shipForm[k] || ""} disabled title="该批次已复核: 整行锁定, 改动需 夏蕾 + 雪梅 双签"
                      style={{ width: "100%", padding: "7px 9px", background: C.bg, border: `1px dashed #b07414`, borderRadius: 6, color: C.sub, fontSize: 12, outline: "none" }} />
                  ) : SHIP_DATE.includes(k) ? (
                    <input type="date" value={shipForm[k] || ""} onChange={(e) => setShipForm(s => ({ ...s, [k]: e.target.value }))}
                      style={{ width: "100%", padding: "7px 9px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, outline: "none" }} />
                  ) : (
                    <input value={shipForm[k] || ""} onChange={(e) => setShipForm(s => ({ ...s, [k]: e.target.value }))}
                      placeholder={(k === "asin" ? idLabel : SHIP_LABEL[k]) || k}
                      style={{ width: "100%", padding: "7px 9px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, outline: "none" }} />
                  )}
                </div>
              ))}
            </div>
            <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
              <button onClick={() => setEditShip(null)}
                style={{ flex: 1, padding: "9px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 13, cursor: "pointer" }}>
                取消
              </button>
              {lockEdit ? (
                <button onClick={() => { const g0 = gEdit; setEditShip(null); if (canPropose && g0) openChange(g0); }} disabled={!canPropose}
                  style={{ flex: 1, padding: "9px", background: canPropose ? "#b07414" : C.line, color: canPropose ? "#fff" : C.sub, border: "none", borderRadius: 8, fontSize: 13, cursor: canPropose ? "pointer" : "not-allowed", fontWeight: 600 }}>
                  发起修改申请
                </button>
              ) : (
                <button onClick={saveShip}
                  style={{ flex: 1, padding: "9px", background: C.brand, color: "#fff", border: "none", borderRadius: 8, fontSize: 13, cursor: "pointer", fontWeight: 600 }}>
                  保存修改
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------- 链接制作进度 (空骨架, 待 KK 定义维度) ----------------
function LinkProgress() {
  const [rows, setRows] = useState([]);
  const [canEdit, setCanEdit] = useState(false);
  const [roleLabel, setRoleLabel] = useState("");
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data && data.user) {
        const r = getUserRole(data.user.email || "");
        setRoleLabel(getRoleLabel(r));
        setCanEdit(r === "fr" || r === "cd_link" || r === "admin");
      }
    });
    loadRows();
  }, []);
  const loadRows = () => {
    supabase.from("link_progress").select("*").order("created_at", { ascending: false })
      .then(({ data }) => { if (data) setRows(data); })
      .catch(e => console.error("LinkProgress fetch err:", e));
  };
  const cols = [
    { key: "product_name",   label: "产品" },
    { key: "receive_date",   label: "接收日期" },
    { key: "asin",           label: "asin" },
    { key: "country",        label: "国家", kind: "country" },
    { key: "sku",            label: "确定sku" },
    { key: "title",          label: "标题" },
    { key: "five_points",    label: "五点" },
    { key: "kit_image",      label: "套图" },
    { key: "a_plus",         label: "a+" },
    { key: "video",          label: "视频" },
    { key: "qa",             label: "q&a" },
    { key: "fba_conversion", label: "fba转化" },
    { key: "deliver_date",   label: "交付日期" },
  ];
  const COUNTRIES = ["", "FR", "DE", "UK", "IT", "ES", "NL", "PL", "SE"];
  // 编辑弹窗状态
  const [editRow, setEditRow] = useState(null);   // null 或 { id, form }
  const [form, setForm] = useState({});
  const openEdit = (row) => {
    const f = {};
    cols.forEach(c => f[c.key] = row ? (row[c.key] || "") : "");
    setForm(f); setEditRow(row ? { id: row.id } : { id: null });
  };
  const saveRow = async () => {
    const clean = {};
    cols.forEach(c => clean[c.key] = (form[c.key] || "").trim() || null);
    if (!clean.product_name) { alert("产品名必填"); return; }
    if (editRow.id) {
      const { error } = await supabase.from("link_progress").update(clean).eq("id", editRow.id);
      if (error) { alert("保存失败: " + error.message); return; }
    } else {
      const { error } = await supabase.from("link_progress").insert(clean);
      if (error) { alert("保存失败: " + error.message); return; }
    }
    setEditRow(null); loadRows();
  };
  const delRow = async (id) => {
    if (!confirm("确认删除该记录？")) return;
    const { error } = await supabase.from("link_progress").delete().eq("id", id);
    if (error) { alert("删除失败: " + error.message); return; }
    loadRows();
  };
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>链接制作进度</div>
          <div style={{ fontSize: 12, color: C.sub, marginTop: 3 }}>
            链接制作各阶段跟踪 · 11 列 · {canEdit ? "法国/成都链接 可编辑" : "只读（法国/成都链接可编辑）"}
          </div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: 11, color: C.faint }}>当前角色: {roleLabel || "未登录"}</span>
          <span style={{ fontSize: 11, color: C.faint }}>共 {rows.length} 行</span>
          {canEdit && (
            <button onClick={() => openEdit(null)}
              style={{ padding: "6px 14px", background: C.brand, color: "#fff", border: "none", borderRadius: 6, fontSize: 12, cursor: "pointer", fontWeight: 600 }}>
              + 新增记录
            </button>
          )}
        </div>
      </div>
      <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, overflow: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead>
            <tr style={{ background: C.bg }}>
              {cols.map(c => (
                <th key={c.key} style={{ padding: "10px 8px", textAlign: "left", fontWeight: 600, color: C.ink, borderBottom: `1px solid ${C.line}`, minWidth: 110 }}>
                  {c.label}
                </th>
              ))}
              {canEdit && <th style={{ padding: "10px 8px", borderBottom: `1px solid ${C.line}`, width: 90 }}>操作</th>}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={cols.length + (canEdit ? 1 : 0)} style={{ padding: 40, textAlign: "center", color: C.faint, fontStyle: "italic" }}>
                  暂无数据 · 等待录入
                </td>
              </tr>
            ) : rows.map(r => (
              <tr key={r.id} style={{ borderBottom: `1px solid ${C.line}` }}>
                {cols.map(c => (
                  <td key={c.key} style={{ padding: "10px 8px", color: C.sub }}>
                    {r[c.key] || "—"}
                  </td>
                ))}
                {canEdit && (
                  <td style={{ padding: "10px 8px" }}>
                    <span onClick={() => openEdit(r)} style={{ color: C.brand, cursor: "pointer", fontSize: 11, marginRight: 8 }}>编辑</span>
                    <span onClick={() => delRow(r.id)} style={{ color: "#b8433a", cursor: "pointer", fontSize: 11 }}>删除</span>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 新增/编辑 弹窗 */}
      {editRow && (
        <div onClick={() => setEditRow(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 120 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 22, width: 560, maxHeight: "85vh", overflow: "auto" }}>
            <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 14 }}>{editRow.id ? "编辑记录" : "新增记录"}</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              {cols.map(c => (
                <div key={c.key}>
                  <div style={{ fontSize: 11, color: C.sub, marginBottom: 4 }}>{c.label}</div>
                  {c.key.endsWith("_date") ? (
                    <input type="date" value={form[c.key] || ""} onChange={(e) => setForm(s => ({ ...s, [c.key]: e.target.value }))}
                      style={{ width: "100%", padding: "8px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, outline: "none" }} />
                  ) : c.kind === "country" ? (
                    <select value={form[c.key] || ""} onChange={(e) => setForm(s => ({ ...s, [c.key]: e.target.value }))}
                      style={{ width: "100%", padding: "8px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, outline: "none" }}>
                      {COUNTRIES.map(x => <option key={x} value={x}>{x || "选择国家"}</option>)}
                    </select>
                  ) : (
                    <input value={form[c.key] || ""} onChange={(e) => setForm(s => ({ ...s, [c.key]: e.target.value }))}
                      placeholder={c.label}
                      style={{ width: "100%", padding: "8px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, outline: "none" }} />
                  )}
                </div>
              ))}
            </div>
            <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
              <button onClick={() => setEditRow(null)}
                style={{ flex: 1, padding: "9px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 13, cursor: "pointer" }}>
                取消
              </button>
              <button onClick={saveRow}
                style={{ flex: 1, padding: "9px", background: C.brand, color: "#fff", border: "none", borderRadius: 8, fontSize: 13, cursor: "pointer", fontWeight: 600 }}>
                保存
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------- 库存统计 (空骨架, 待 KK 提供维度与数据源) ----------------
// 多选下拉筛选器 (可同时选多个值; 同字段内 OR, 跨字段 AND)
function MultiSelect({ label, options, value, onChange, width = 230, allText }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const boxRef = useRef(null);
  useEffect(() => {
    if (!open) return;
    const h = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);
  const kws = q.trim().toLowerCase();
  const shown = kws ? options.filter(o => String(o).toLowerCase().includes(kws)) : options;
  const toggle = (o) => onChange(value.includes(o) ? value.filter(x => x !== o) : [...value, o]);
  return (
    <div ref={boxRef} style={{ position: "relative" }}>
      <button onClick={() => setOpen(o => !o)}
        style={{
          display: "flex", alignItems: "center", gap: 6, minWidth: 120, maxWidth: width,
          padding: "5px 10px", background: C.bg, borderRadius: 6, fontSize: 12, cursor: "pointer",
          border: `1px solid ${value.length ? C.brand : C.line}`, color: value.length ? C.ink : C.sub,
        }}>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {value.length === 0 ? (allText || `全部${label}`) : `${label} (${value.length})${value.length === 1 ? "：" + value[0] : ""}`}
        </span>
        <span style={{ marginLeft: "auto", color: C.faint, fontSize: 10 }}>▼</span>
      </button>
      {open && (
        <div style={{ position: "absolute", top: "100%", left: 0, marginTop: 4, width, maxHeight: 320, display: "flex", flexDirection: "column", background: C.panel, border: `1px solid ${C.line}`, borderRadius: 8, zIndex: 40, boxShadow: "0 10px 30px rgba(0,0,0,.4)" }}>
          <div style={{ padding: 6, borderBottom: `1px solid ${C.line}` }}>
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="搜索选项…" autoFocus
              style={{ width: "100%", padding: "5px 8px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 5, color: C.ink, fontSize: 12, outline: "none" }} />
          </div>
          <div style={{ flex: 1, overflow: "auto", padding: 4 }}>
            {shown.map(o => (
              <label key={o} style={{ display: "flex", alignItems: "center", gap: 7, padding: "5px 7px", borderRadius: 5, cursor: "pointer", fontSize: 12, color: C.ink }}>
                <input type="checkbox" checked={value.includes(o)} onChange={() => toggle(o)} style={{ cursor: "pointer" }} />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{o || "(空)"}</span>
              </label>
            ))}
            {!shown.length && <div style={{ padding: 10, color: C.faint, fontSize: 11, textAlign: "center" }}>无匹配选项</div>}
          </div>
          <div style={{ display: "flex", gap: 8, padding: 6, borderTop: `1px solid ${C.line}` }}>
            <button onClick={() => onChange([])} style={{ flex: 1, padding: "5px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 5, fontSize: 11, cursor: "pointer" }}>清空</button>
            <button onClick={() => setOpen(false)} style={{ flex: 1, padding: "5px", background: C.brand, color: "#fff", border: "none", borderRadius: 5, fontSize: 11, cursor: "pointer", fontWeight: 600 }}>完成</button>
          </div>
        </div>
      )}
    </div>
  );
}

function InventoryStats() {
  const [rows, setRows] = useState([]);
  const [err, setErr] = useState("");
  const [invRole, setInvRole] = useState(null);
  const [edInv, setEdInv] = useState(null);       // { id } 编辑库存行
  const [invForm, setInvForm] = useState({});
  const [edCost, setEdCost] = useState(null);     // { id, field, val } 表格内直改 到仓价/FBC标准费
  const [fbcTip, setFbcTip] = useState("");       // 标准 FBC 费保存后的轻提示
  const [fbcBatch, setFbcBatch] = useState(null); // 批量维护标准 FBC 费的弹窗数据
  const costEscRef = useRef(false);               // Esc 取消标记(避免 blur 又存一次)
  const [filterStore, setFilterStore] = useState("");
  const [filterPlatform, setFilterPlatform] = useState("amazon");   // 默认亚马逊, 保持现有使用习惯不变
  const [storeOpts, setStoreOpts] = useState(["飞鸟","野趣","俊业","乾霖","屿阔","胤顺"]);
  // 每个店铺当下的在库金额（KK 2026-11-30）：库存件数 × 到仓价，不受店铺筛选影响
  const [storeMoney, setStoreMoney] = useState({});
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data && data.user) setInvRole(getUserRole(data.user.email || ""));
    });
  }, []);
  // 可编辑: admin + 成都推广 + 成都供应链(陈雪梅) + 成都采购(黄丹) — 2026-09-18 KK 定
  const canEditInv = invRole === "admin" || invRole === "cd_promotion" || invRole === "cd_supplier" || invRole === "cd_procurement" || invRole === "finance";
  // 款式 / SKU / 到仓价 的更改权只给 雪梅(cd_supplier) + 诗琪(cd_promotion) + admin — KK 2026-11-25 定
  // ⚠️ 授权范围只到「平台仓同步库存」(Cdiscount/ManoMano), 亚马逊发货批次生成的记录不在此列
  const canEditNameSku = ["admin", "cd_supplier", "cd_promotion"].includes(invRole);
  // 数据按角色收窄: 黄丹(采购)只看三家 — 2026-09-18 KK 定
  const myStores = (invRole && ROLE_STORES[invRole]) || null;
  // 收窄角色(黄丹)只给亚马逊, Cdiscount/ManoMano 一律不给看 — KK 2026-11-25 定
  const platView = myStores ? "amazon" : filterPlatform;
  // 平台仓同步(非亚马逊): 当前库存为 0 的 SKU 不展示 — KK 2026-11-25 定
  // ManoMano 再加一层: 在途未上架(上架数量 0 且无上架日期)的批次先不展示, 只看已经上架在库的 — KK 2026-12-11
  const isManom = platView === "manomano";
  const isLive = (r) => Number(r.listed_qty || 0) > 0 || !!r.listed_date;
  const baseRows = useMemo(() => {
    if (!isManom) return platView === "amazon" ? rows : rows.filter(r => Number(r.stock_qty ?? r.listed_qty ?? 0) > 0);
    return rows.filter(r => Number(r.stock_qty ?? r.listed_qty ?? 0) > 0 && isLive(r));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, platView]);
  // 被藏起来的「在途未上架」条数 (ManoMano 专用, 只用于提示)
  const transitHidden = useMemo(
    () => isManom ? rows.filter(r => Number(r.stock_qty ?? r.listed_qty ?? 0) > 0 && !isLive(r)).length : 0,
    [rows, isManom]
  );
  // 同发货记录：只认最后一次请求的结果，防止切平台后旧响应晚到把店铺下拉刷回上一平台 — KK 2026-12-11
  const invSeq = useRef(0);
  const load = () => {
    const seq = ++invSeq.current;
    let q = supabase.from("inventory").select("*").eq("platform", platView).order("ship_date", { ascending: false });
    if (myStores) q = q.in("store", myStores);
    if (filterStore) q = q.eq("store", filterStore);
    q.then(({ data, error }) => {
      if (seq !== invSeq.current) return;
      if (error) { setErr(error.message); setRows([]); return; }
      setRows(data || []); setErr("");
      // 拉当前平台的 store 去重: 亚马逊合并 KK 写死的 6 家, 其他平台用库里实际出现过的
      let qa = supabase.from("inventory").select("store,stock_qty,listed_qty,landed_cost").eq("platform", platView);
      if (myStores) qa = qa.in("store", myStores);
      qa.then(({ data: all }) => {
        if (seq !== invSeq.current) return;
        const fromDb = [...new Set((all || []).map(r => r.store).filter(Boolean))];
        // 各店铺当下在库金额：件数 × 到仓价；条数只数有货的行
        const agg = {};
        (all || []).forEach(r => {
          const st = r.store || "—";
          const q = Number(r.stock_qty ?? r.listed_qty ?? 0);
          const o = agg[st] || { count: 0, qty: 0, amt: 0 };
          if (q > 0) o.count++;
          o.qty += q;
          o.amt += q * Number(r.landed_cost || 0);
          agg[st] = o;
        });
        setStoreMoney(agg);
        if (platView !== "amazon") {
          // 该平台固定账号(CD 梦想 / Mano 飞鸟) + 库里实际出现过的店，别只靠库里的，否则下拉会缺
          const base = PLAT_ACCOUNTS[platView] || [];
          setStoreOpts([...new Set([...base, ...fromDb])].sort());
          return;
        }
        setStoreOpts(() => {
          const merged = myStores ? [...new Set([...myStores, ...fromDb.filter(s => myStores.includes(s))])] : [...new Set([...ALL_STORES, ...fromDb])];
          return merged.sort();
        });
      });
    });
  };
  useEffect(() => { if (invRole) load(); }, [invRole]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (invRole) load(); }, [filterStore, filterPlatform]);
  // 筛选: 仓库 / 发货批次 / 款式 / ASIN —— 均为**多选下拉**(同字段内 OR, 跨字段 AND)
  const [fWh, setFWh] = useState([]);
  const [fBatch, setFBatch] = useState([]);
  const [fStyle, setFStyle] = useState([]);
  const [fAsin, setFAsin] = useState([]);
  const [fAge, setFAge] = useState(0);        // 库龄筛选: 0=不限 / 30 / 60 / 90 / 180 天
  const optsOf = (key, sortDesc) => {
    const s = [...new Set(baseRows.map(r => r[key]).filter(v => v !== null && v !== undefined && v !== ""))];
    return sortDesc ? s.sort((a, b) => String(b).localeCompare(String(a))) : s.sort((a, b) => String(a).localeCompare(String(b)));
  };
  const whOpts = useMemo(() => optsOf("ship_warehouse"), [baseRows]);
  // CD/ManoMano 的 product_name 就是我们的中文命名（KD 2026-11-26 定），亚马逊仍是原始款式名
  const styleOpts = useMemo(() => {
    const s = [...new Set(baseRows.map(r => r.product_name).filter(v => v !== null && v !== undefined && v !== ""))];
    return s.sort((a, b) => String(a).localeCompare(String(b)));
  }, [baseRows]);
  // 亚马逊看 asin, 其他平台看卖家 SKU
  const isAmazon = platView === "amazon";
  // FBC 只有 Cdiscount 走平台仓，亚马逊/ManoMano 没有这套体系 — KK 2026-11-26
  const isCD = platView === "cdiscount";
  const skuOf = (r) => isAmazon ? r.asin : (r.sku || r.asin);
  const skuHead = isAmazon ? "ASIN" : (platView === "manomano" ? "EAN" : "SKU");
  // 平台库存(Cdiscount/ManoMano)专属授权: 只有雪梅/诗琪/admin 能改 款式 / SKU / 到仓价
  const canEditPlat = !isAmazon && canEditNameSku;
  const PLAT_EDIT_KEYS = ["product_name", "asin", "sku", "landed_cost"];
  const asinOpts = useMemo(() => {
    const s = [...new Set(baseRows.map(r => isAmazon ? r.asin : (r.sku || r.asin)).filter(v => v !== null && v !== undefined && v !== ""))];
    return s.sort((a, b) => String(a).localeCompare(String(b)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseRows, platView]);
  // 批次按发货时间倒序, 最近的在上面
  const batchOpts = useMemo(() => {
    const m = {};
    baseRows.forEach(r => { if (r.ship_batch) m[r.ship_batch] = m[r.ship_batch] && m[r.ship_batch] > r.ship_date ? m[r.ship_batch] : (r.ship_date || ""); });
    return Object.keys(m).sort((a, b) => String(m[b]).localeCompare(String(m[a])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseRows]);
  const hit = (sel, v) => sel.length === 0 || sel.includes(v);
  const view = useMemo(() => baseRows.filter(r => {
    if (!(hit(fWh, r.ship_warehouse) && hit(fBatch, r.ship_batch) && hit(fStyle, r.product_name) && hit(fAsin, isAmazon ? r.asin : (r.sku || r.asin)))) return false;
    if (fAge > 0) {                                   // 滞销: 还有库存 且 库龄 > N 天
      if (!(Number(r.stock_qty ?? r.listed_qty ?? 0) > 0)) return false;
      const a = ageDays(r);
      if (a === null || a <= fAge) return false;
    }
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [baseRows, fWh, fBatch, fStyle, fAsin, fAge]);
  const hasFilter = !!(fWh.length || fBatch.length || fStyle.length || fAsin.length || fAge > 0);
  // 非亚马逊平台被隐藏的零库存行数 (仅用于提示)
  const zeroHidden = rows.filter(r => !(Number(r.stock_qty ?? r.listed_qty ?? 0) > 0)).length;
  const resetInvFilter = () => { setFWh([]); setFBatch([]); setFStyle([]); setFAsin([]); setFAge(0); };
  // 导出当前筛选结果为 CSV (Excel 可直接打开)
  const exportInvCsv = () => {
    const esc = (v) => {
      const s = (v === null || v === undefined) ? "" : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const head = ["店铺", "仓库", "发货批次", "款式", skuHead, "货发日期", "上架日期", "库龄(天)", "在仓天数", "上架天数", "上架数量", "当前库存", "到仓价", "库存金额", "售完时间"];
    const body = view.map(r => [
      r.store, r.ship_warehouse, r.ship_batch, r.product_name, skuOf(r), r.ship_date, r.listed_date,
      ageDays(r), daysBetween(r.ship_date, new Date().toISOString().slice(0, 10)), daysBetween(r.listed_date, new Date().toISOString().slice(0, 10)),
      r.listed_qty, stockOf(r), r.landed_cost,
      (stockOf(r) && r.landed_cost) ? (stockOf(r) * Number(r.landed_cost)).toFixed(2) : "",
      r.sold_date,
    ].map(esc).join(","));
    const csv = "\ufeff" + [head.join(","), ...body].join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    a.download = `库存明细_${fAge > 0 ? "超" + fAge + "天_" : ""}${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(a.href);
  };
  const openEditInv = (r) => {
    const f = {
      store: r.store || "", ship_date: r.ship_date || "", ship_warehouse: r.ship_warehouse || "",
      ship_batch: r.ship_batch || "", product_name: r.product_name || "", asin: r.asin || "", sku: r.sku || "",
      listed_qty: r.listed_qty != null ? String(r.listed_qty) : "",
      stock_qty: r.stock_qty != null ? String(r.stock_qty) : "",
      landed_cost: r.landed_cost != null ? String(r.landed_cost) : "",
      purchase_date: r.purchase_date || "", listed_date: r.listed_date || "", sold_date: r.sold_date || "",
    };
    setInvForm(f); setEdInv({ id: r.id });
  };
  const saveInv = async () => {
    if (!edInv) return;
    const allowed = new Set(INV_FIELDS.map(f => f.k));
    const clean = {};
    Object.entries(invForm).forEach(([k, v]) => {
      if (!allowed.has(k)) return;                                  // 只写当前弹窗里出现的字段
      if (!isAmazon && !canEditNameSku && PLAT_EDIT_KEYS.includes(k)) return;  // 平台库存: 款式/SKU/到仓价 无权限不落库
      const s = (v || "").trim();
      if (s === "") { clean[k] = null; return; }
      if (["listed_qty", "stock_qty"].includes(k)) { clean[k] = parseInt(s, 10); return; }
      if (["landed_cost"].includes(k)) { clean[k] = Number(s); return; }
      clean[k] = s;
    });
    const { error } = await supabase.from("inventory").update(clean).eq("id", edInv.id);
    if (error) { alert("保存失败: " + error.message); return; }
    setEdInv(null); load();
  };
  // 表格内直改单元格: 到仓价 / 标准FBC费 (回车/失焦保存, Esc 取消) — KK 2026-11-25
  const saveCostCell = async (id, field, raw) => {
    const label = field === "fbc_fee_std" ? (isManom ? "预估配送费" : "标准 FBC 费用") : "到仓价";
    const s = String(raw ?? "").trim();
    if (s !== "" && !isFinite(Number(s))) { alert(label + "格式不对, 请填数字"); return; }
    const num = s === "" ? null : Number(s);
    if (isManom && field === "fbc_fee_std" && num < 0) return alert("配送费不能为负");
    const old = rows.find(r => r.id === id);
    const oldNum = old && old[field] != null ? Number(old[field]) : null;
    if (oldNum === num) return;                       // 没改动就不写库
    // RLS 无权限时会返回 200 + 空数组, 必须用 select 校验真的改到
    const { data, error } = await supabase.from("inventory").update({ [field]: num }).eq("id", id).select("id");
    if (error) { alert("保存失败: " + error.message); return; }
    if (!data || !data.length) { alert("保存失败: 数据库未返回该行(权限不足或记录不存在)"); return; }
    setRows(rs => rs.map(r => (r.id === id ? { ...r, [field]: num } : r)));
    if (field === "fbc_fee_std") setFbcTip(isManom ? "已保存 · 重新打开订单页按新标准预估配送费" : "已保存 · 订单记录里的预估 FBC 会在下次同步时按新标准重算");
  };
  // 打开标准费维护窗：先查该平台各 SKU 的已售件数（order_records.plat_sku），有订单的排前面并高亮
  const openFbcBatch = async () => {
    let sold = {};
    try {
      const { data } = await supabase.from("order_records")
        .select("plat_sku,qty,refund").eq("platform", platView).limit(5000);
      (data || []).forEach(r => {
        if (String(r.refund || "") === "是" || !r.plat_sku) return;
        sold[r.plat_sku] = (sold[r.plat_sku] || 0) + Number(r.qty || 1);
      });
    } catch (e) { /* 无订单权限或表为空 → 全部按 0 处理 */ }
    const list = baseRows.map(r => ({
      sku: r.sku, name: r.product_name, stock: stockOf(r),
      val: r.fbc_fee_std != null ? String(r.fbc_fee_std) : "",
      sold: sold[r.sku] || 0,
    }));
    list.sort((a, b) => (b.sold - a.sold) || String(a.sku).localeCompare(String(b.sku)));
    setFbcBatch(list);
  };
  // 批量维护标准 FBC 费：一次填完整平台的 SKU，避免一格一格点
  const saveFbcBatch = async () => {
    if (!fbcBatch) return;
    const todo = fbcBatch.filter(x => String(x.val).trim() !== "" && isFinite(Number(x.val)));
    if (!todo.length) { setFbcBatch(null); return; }
    let ok = 0; const fail = [];
    for (const it of todo) {
      const num = Number(it.val);
      const row = rows.find(r => r.sku === it.sku);
      if (row && row.fbc_fee_std != null && Number(row.fbc_fee_std) === num) { ok++; continue; }
      const { data, error } = await supabase.from("inventory").update({ fbc_fee_std: num })
        .eq("platform", platView).eq("sku", it.sku).select("id");
      if (error) { fail.push(it.sku + " " + error.message); continue; }
      if (!data || !data.length) { fail.push(it.sku + " 无权限"); continue; }
      ok++;
    }
    setRows(rs => rs.map(r => {
      const hit = todo.find(x => x.sku === r.sku);
      return hit ? { ...r, fbc_fee_std: Number(hit.val) } : r;
    }));
    setFbcBatch(null);
    setFbcTip(`已保存 ${ok} 个 SKU 的标准 FBC 费${fail.length ? "，失败 " + fail.length + " 个：" + fail.slice(0, 3).join("; ") : ""}`);
  };
  const totalQty = view.reduce((s, r) => s + Number(r.listed_qty || 0), 0);
  const totalStock = view.reduce((s, r) => s + Number(r.stock_qty ?? r.listed_qty ?? 0), 0);
  const totalAmount = view.reduce((s, r) => s + Number(r.stock_qty ?? r.listed_qty ?? 0) * Number(r.landed_cost || 0), 0);
  const daysBetween = (a, b) => {
    if (!a || !b) return null;
    const ms = new Date(b).getTime() - new Date(a).getTime();
    return Math.round(ms / 86400000);
  };
  // 库龄: 有上架日期按「上架 → 今天」, 没有则按「发货 → 今天」(滞销筛选用)
  const ageDays = (r) => {
    const base = r.listed_date || r.ship_date;
    if (!base) return null;
    const d = new Date(base);
    if (isNaN(d)) return null;
    return Math.floor((Date.now() - d.getTime()) / 86400000);
  };
  const stockOf = (r) => Number(r.stock_qty ?? r.listed_qty ?? 0);
  const INV_FIELDS = [
    { k: "ship_date", l: "货发日期", t: "date" }, { k: "ship_warehouse", l: "仓库" },
    { k: "ship_batch", l: "原始批次" },
    // 平台库存的 product_name 即我们的中文命名，亚马逊仍是原始款式名 — KK 2026-11-26
    { k: "product_name", l: isAmazon ? "款式" : "中文名" },
    { k: isAmazon ? "asin" : "sku", l: skuHead }, { k: "listed_qty", l: "上架数量", t: "num" },
    { k: "stock_qty", l: "库存数量", t: "num" }, { k: "landed_cost", l: "到仓价", t: "num" },
    { k: "purchase_date", l: "采购时间", t: "date" }, { k: "listed_date", l: "上架时间", t: "date" },
    { k: "sold_date", l: "售完时间", t: "date" },
  ];
  const COLS = [
    { k: "ship_date",      l: "货发日期" },
    { k: "ship_warehouse", l: "仓库" },
    { k: "ship_batch",     l: "原始批次" },
    { k: "product_name",   l: "款式" },
    { k: "asin",           l: skuHead, disp: r => isAmazon ? r.asin : (r.sku || r.asin) },
    { k: "listed_qty",     l: "上架数量", bold: true },
    { k: "stock_qty",      l: "库存数量", bold: true },
    // 仅 Cdiscount：FBC 仓库 7 状态明细（可用/占用/锁定/争议/退货/在途/移除），只显示非零项
    ...(isCD ? [{
      k: "fbc_detail", l: "FBC明细",
      calc: r => {
        const parts = [
          ["可用", r.qty_available], ["占用", r.qty_allocated], ["锁定", r.qty_blocked],
          ["争议", r.qty_litigation], ["退货", r.qty_return],
          ["在途", r.qty_logistic_operations], ["移除", r.qty_removal],
        ].filter(([, v]) => Number(v) > 0).map(([l, v]) => l + v);
        return parts.length ? parts.join(" · ") : null;
      },
    }] : []),
    { k: "age_days",       l: "库龄(天)", calc: r => ageDays(r) },
    { k: "landed_cost",    l: "到仓价", fmt: "money" },
    // 仅 Cdiscount：标准 FBC 配送费(EUR/件)，运营手填 → 订单按 SKU 自动带入 (KK 2026-11-25)
    ...(isCD || isManom ? [{ k: "fbc_fee_std", l: isManom ? "预估配送€/单" : "FBC标准费", fmt: "eur" }] : []),
    { k: "purchase_date",  l: "采购时间" },
    { k: "ship_date_disp", l: "发货时间", disp: r => r.ship_date },
    // 准备周期 = 采购单发起日 → 发货日（中间付款/入库/查货全算在里面，不分段）— KK 2026-11-30 定
    { k: "prep_days",      l: "准备周期", calc: r => daysBetween(r.purchase_date, r.ship_date) },
    { k: "listed_date",    l: "上架时间" },
    { k: "logistics_days", l: "物流周期", calc: r => daysBetween(r.ship_date, r.listed_date) },
    { k: "sold_date",      l: "售完时间" },
    { k: "sales_days",     l: "销售周期", calc: r => daysBetween(r.listed_date, r.sold_date) },
    { k: "total_days",     l: "全局期次", calc: r => daysBetween(r.ship_date, r.sold_date) },
    { k: "cycle_rate",     l: "全周次率", calc: r => {
        const total = daysBetween(r.ship_date, r.sold_date);
        const sales = daysBetween(r.listed_date, r.sold_date);
        if (!total || total <= 0) return null;
        return Math.round((sales || 0) / total * 100) + "%";
      }
    },
  ];
  const fmt = (col, v, r) => {
    if (col.calc) v = col.calc(r);
    if (col.disp) v = col.disp(r);
    if (v == null || v === "") return "—";
    if (col.fmt === "money" && v != null) return "¥" + Number(v).toFixed(2);
    if (col.fmt === "eur" && v != null) return "€" + Number(v).toFixed(2);
    return v;
  };
  // —— 批次分组显示 (KK 2026-09-16): 每个批次一块底色+描边, 批次级列整批合并 ——
  // 批次级合并只留「原始批次」一列; 仓库/货发日期改为逐行显示 — KK 2026-11-25 定
  const INV_BATCH_KEYS = ["ship_batch"];
  const INV_BATCH_COLS = COLS.filter(c => INV_BATCH_KEYS.includes(c.k));
  const INV_ROW_COLS = COLS.filter(c => !INV_BATCH_KEYS.includes(c.k));
  // 列宽按列 key 映射，COLS 增删列时自动对齐（不再手数数组长度）— KK 2026-11-28
  const W_OF_INV = {
    ship_date: 100, ship_warehouse: 100, ship_batch: 100, product_name: 130, asin: 130,
    listed_qty: 90, stock_qty: 90, fbc_detail: 180, age_days: 95, landed_cost: 100,
    fbc_fee_std: 100, purchase_date: 100, ship_date_disp: 100, prep_days: 90,
    listed_date: 100, logistics_days: 90, sold_date: 100, sales_days: 90, total_days: 90, cycle_rate: 70,
  };
  const W_INV = COLS.map(c => W_OF_INV[c.k] || 90);
  const GRID_INV = (canEditInv ? W_INV : W_INV.slice(0, W_INV.length - 1)).map(w => `${w}px`).join(" ");
  const colIdxInv = (k) => COLS.findIndex(c => c.k === k) + 1;
  const invBatches = useMemo(() => {
    // 先按发货日升序分组（保证「无批次的单行」能归到上一批），最后整体倒序 → 最新批次在最前面
    const ascRows = [...view].sort((a, b) => {
      const d = String(a.ship_date || "").localeCompare(String(b.ship_date || ""));
      return d !== 0 ? d : String(a.id || "").localeCompare(String(b.id || ""));
    });
    // 非亚马逊平台没有发货批次概念, 整表一块即可 (否则每行一个彩块, 视觉灾难)
    if (platView !== "amazon") {
      return ascRows.length ? [{ key: `__${platView}__`, rows: [...ascRows].reverse(), color: C.line }] : [];
    }
    const list = [], map = {};
    let lastBatch = null;
    ascRows.forEach(r => {
      let key;
      if (r.ship_batch) { lastBatch = r.ship_batch; key = r.ship_batch; }
      else key = lastBatch || `__single_${r.id}`;
      if (!map[key]) { map[key] = { key, rows: [] }; list.push(map[key]); }
      map[key].rows.push(r);
    });
    list.forEach((g, i) => { g.color = BATCH_PALETTE[i % BATCH_PALETTE.length]; });
    return list.reverse();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, filterPlatform]);
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>库存记录</div>
          <div style={{ fontSize: 12, color: C.sub, marginTop: 3 }}>
            {isAmazon
              ? "发货记录标记「已上架」自动生成 · 按批次分块(每批一块底色+描边, 原始批次整批合并一格, 仓库/货发日期逐行) · 可按 仓库/发货批次/款式/ASIN 筛选"
              : `${PLATFORM_LABEL[platView]} 店铺库存(平台仓同步) · 款式/SKU/到仓价 由雪梅·诗琪维护: 点格子直接改(到仓价回车保存) · 其他字段点行末「✎ 改」`
                + (isManom ? " · 只显示已上架在库, 在途未上架的批次先不显示" : "")}
          </div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 11, color: C.faint }}>
            {hasFilter ? "筛选后" : "共"} {view.length} 条 · {isAmazon ? "上架合计" : "库存合计"} {totalQty} 件 · 当前库存 {totalStock}
            {transitHidden > 0 && ` · 已隐藏在途未上架 ${transitHidden} 条`}
            {!isAmazon && zeroHidden > 0 && ` · 已隐藏 ${zeroHidden} 个零库存 SKU`}
          </span>
        </div>
      </div>
      {err && <div style={{ background: "#b8433a22", border: "1px solid #b8433a", borderRadius: 8, padding: "10px 14px", marginBottom: 10, fontSize: 12, color: "#b8433a" }}>
        读取失败(请先建表 inventory): {err}
      </div>}

      {/* 各店铺当下在库金额（KK 2026-11-30）：件数 × 到仓价，不受店铺筛选影响 */}
      {(() => {
        const keys = Object.keys(storeMoney).filter(s => storeMoney[s].qty > 0 || storeMoney[s].count > 0);
        if (!keys.length) return null;
        const order = (s) => { const i = ALL_STORES.indexOf(s); return i >= 0 ? i : 99; };
        const sorted = keys.sort((a, b) => order(a) - order(b) || String(a).localeCompare(String(b)));
        const tot = sorted.reduce((a, s) => a + storeMoney[s].amt, 0);
        const totQty = sorted.reduce((a, s) => a + storeMoney[s].qty, 0);
        return (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10, marginBottom: 14 }}>
            {sorted.map(s => {
              const v = storeMoney[s];
              return (
                <div key={s} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 8, padding: "12px 14px" }}>
                  <div style={{ fontSize: 11, color: C.sub }}>{s}</div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: C.ink, marginTop: 2 }}>{v.count} 条 · {v.qty} 件</div>
                  <div style={{ fontSize: 11, color: v.amt ? C.faint : "#b07414", marginTop: 4 }}>
                    在库金额 ¥{v.amt.toFixed(2)}{!v.amt && v.qty > 0 ? "（缺到仓价）" : ""}
                  </div>
                </div>
              );
            })}
            {sorted.length > 1 && (
              <div key="__sum" style={{ background: "#1f3a68", border: `1px solid ${C.line}`, borderRadius: 8, padding: "12px 14px" }}>
                <div style={{ fontSize: 11, color: "#cfe0f5" }}>合计 · {sorted.length} 家店</div>
                <div style={{ fontSize: 16, fontWeight: 700, color: "#fff", marginTop: 2 }}>{totQty} 件</div>
                <div style={{ fontSize: 11, color: "#cfe0f5", marginTop: 4 }}>在库金额 ¥{tot.toFixed(2)}</div>
              </div>
            )}
          </div>
        );
      })()}

      {/* 筛选: 店铺 + 仓库/发货批次/款式/ASIN */}
      <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: "12px 18px", marginBottom: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {/* 收窄角色(黄丹)只给亚马逊, 平台下拉不显示 — KK 2026-11-25 定 */}
          {!myStores && <>
          <span style={{ fontSize: 12, color: C.sub }}>平台:</span>
          <select value={filterPlatform}
            onChange={e => {
              const v = e.target.value;
              setFilterPlatform(v); setFilterStore(""); resetInvFilter();
              // 店铺下拉立刻切到新平台自己的账号，行也清空，避免残留上一平台的数据 — KK 2026-12-11
              setStoreOpts(myStores || (PLAT_ACCOUNTS[v] || []));
              setRows([]);
            }}
            style={{ padding: "5px 10px", background: C.bg, border: `1px solid ${filterPlatform !== "amazon" ? C.brand : C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, fontWeight: filterPlatform !== "amazon" ? 700 : 400 }}>
            {PLATFORMS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
          </>}

          <span style={{ fontSize: 12, color: C.sub }}>店铺:</span>
          <select value={filterStore} onChange={e => setFilterStore(e.target.value)}
            style={{ padding: "5px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12 }}>
            <option value="">全部店铺</option>
            {storeOpts.map(s => <option key={s} value={s}>{s}</option>)}
          </select>

          <span style={{ fontSize: 12, color: C.sub, marginLeft: 6 }}>仓库:</span>
          <MultiSelect label="仓库" options={whOpts} value={fWh} onChange={setFWh} width={200} />

          <span style={{ fontSize: 12, color: C.sub }}>发货批次:</span>
          <MultiSelect label="批次" options={batchOpts} value={fBatch} onChange={setFBatch} width={260} allText="全部批次" />

          <span style={{ fontSize: 12, color: C.sub }}>款式:</span>
          <MultiSelect label="款式" options={styleOpts} value={fStyle} onChange={setFStyle} width={240} />

          <span style={{ fontSize: 12, color: C.sub }}>{skuHead}:</span>
          <MultiSelect label={skuHead} options={asinOpts} value={fAsin} onChange={setFAsin} width={240} />

          <span style={{ fontSize: 12, color: C.sub }} title="库龄 = 上架日期到今天(无上架日期则从发货日期算); 只统计仍有库存的行">库龄:</span>
          <select value={fAge} onChange={e => setFAge(Number(e.target.value))}
            style={{ padding: "5px 10px", background: C.bg, border: `1px solid ${fAge ? C.drop : C.line}`, borderRadius: 6, color: fAge ? C.ink : C.sub, fontSize: 12 }}>
            <option value={0}>不限</option>
            <option value={30}>库存超 30 天</option>
            <option value={60}>库存超 60 天</option>
            <option value={90}>库存超 90 天</option>
            <option value={180}>库存超 180 天</option>
          </select>

          {hasFilter && (
            <span onClick={resetInvFilter} style={{ fontSize: 12, color: C.brand, cursor: "pointer", fontWeight: 600 }}>重置</span>
          )}

          {isCD && canEditPlat && (
            <button onClick={openFbcBatch}
              title="为每个 SKU 填标准 FBC 配送费(欧元/件) — 订单记录会按此自动带入预估，月底再用实际扣款覆盖"
              style={{ marginLeft: "auto", padding: "6px 14px", background: C.panel2, color: C.brand, border: `1px solid ${C.line}`, borderRadius: 6, fontSize: 12, cursor: "pointer", fontWeight: 600, fontFamily: "inherit" }}>
              € FBC标准费
            </button>
          )}
          <button onClick={exportInvCsv} title="把当前筛选结果导出成 Excel 可打开的 CSV"
            style={{ marginLeft: (isCD && canEditPlat) ? 0 : "auto", padding: "6px 14px", background: C.panel2, color: C.ink, border: `1px solid ${C.line}`, borderRadius: 6, fontSize: 12, cursor: "pointer", fontWeight: 600 }}>
            ↓ 导出明细 ({view.length})
          </button>
          <span style={{ fontSize: 11, color: C.faint }}>
            {hasFilter ? `筛选出 ${view.length} / ${rows.length} 条` : `共 ${rows.length} 条`}
          </span>
          <span style={{ fontSize: 12, color: C.brand, fontWeight: 700, padding: "3px 12px", borderRadius: 6, background: C.panel2, border: `1px solid ${C.line}` }}>
            库存金额 ¥{totalAmount.toFixed(2)}
          </span>
        </div>
      </div>

      {fbcTip && (
        <div style={{ background: C.panel2, border: `1px solid ${C.brand}`, borderRadius: 8, padding: "8px 14px", marginBottom: 10, fontSize: 12, color: C.brand, display: "flex", alignItems: "center" }}>
          {fbcTip}
          <span onClick={() => setFbcTip("")} style={{ marginLeft: "auto", cursor: "pointer", color: C.sub }}>✕</span>
        </div>
      )}

      {view.length ? (
        <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, overflow: "auto" }}>
          <div style={{ minWidth: canEditInv ? 1982 : 1902, padding: "0 6px 4px" }}>
            <div style={{ display: "grid", gridTemplateColumns: GRID_INV, background: "#1f3a68", fontSize: 11, color: "#fff", fontWeight: 600, position: "sticky", top: 0, zIndex: 2, margin: "0 -6px" }}>
              {COLS.map(c => (
                <div key={c.k} style={{ padding: "9px 8px", borderRight: `1px solid #2a4a78` }}>
                  {c.l}{INV_BATCH_KEYS.includes(c.k) && <span style={{ fontWeight: 500, color: "#9FE1CB" }}> 批</span>}
                </div>
              ))}
              {canEditInv && <div style={{ padding: "9px 8px" }}>操作</div>}
            </div>
            {invBatches.map(g => {
              const N = g.rows.length;
              return (
                <div key={g.key} style={{
                  display: "grid", gridTemplateColumns: GRID_INV,
                  gridTemplateRows: `repeat(${N}, minmax(34px, auto))`,
                  margin: "0 0 6px 0",
                  background: `${g.color}22`, border: `1px solid ${g.color}`, borderLeft: `4px solid ${g.color}`, borderRadius: 4,
                  fontSize: 11,
                }}>
                  {/* 批次级列: 发货日期 / 仓库 / 发货批次 (整批合并显示一个值) */}
                  {INV_BATCH_COLS.map(c => {
                    const hit = g.rows.find(r => r[c.k] !== null && r[c.k] !== undefined && r[c.k] !== "");
                    return (
                      <div key={c.k} style={{
                        gridColumn: colIdxInv(c.k), gridRow: `span ${N}`, display: "flex", alignItems: "center",
                        padding: "8px", borderRight: `1px solid ${C.line}`, color: C.ink, fontWeight: 600,
                        overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis",
                      }}>
                        {hit ? String(hit[c.k]) : "—"}
                      </div>
                    );
                  })}
                  {/* 逐行列 */}
                  {g.rows.map((r, ri) => {
                    const cell = (k) => ({
                      gridColumn: colIdxInv(k), gridRow: ri + 1, padding: "8px",
                      borderRight: `1px solid ${C.line}`, borderTop: ri ? `1px solid ${C.line}` : "none",
                      color: C.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                    });
                    return (<div key={r.id} style={{ display: "contents" }}>
                    {INV_ROW_COLS.map(c => {
                      const v = fmt(c, r[c.k], r);
                      const isAge = c.k === "age_days";
                      const ageN = isAge ? Number(v) : null;
                      const isCost = c.k === "landed_cost";
                      const isFbc  = c.k === "fbc_fee_std";
                      const editingCost = (isCost || isFbc) && !!edCost && edCost.id === r.id && edCost.field === c.k;
                      // 平台库存(非亚马逊)专属: 款式 / SKU 格子可直接点开改 — 仅雪梅/诗琪/admin
                      const clickEdit = canEditPlat && (c.k === "product_name" || c.k === "asin");
                      // 到仓价 / 标准FBC费: 点格子直接填 — 同样只在平台库存里开放给 雪梅/诗琪/admin
                      const clickCost = (isCost || isFbc) && canEditPlat && !editingCost;
                      const canClick = clickEdit || clickCost;
                      const tip = clickEdit ? "点击修改款式 / SKU"
                        : isCost && clickCost ? "到仓价 = 成本价(人民币)，点格子直接改 (回车保存 / Esc 取消)"
                        : isFbc && clickCost ? isManom ? "每单预估配送费（欧元），同一订单多个SKU取最高标准后按件数分摊" : "标准 FBC 配送费(欧元/件) — 订单按 SKU 自动带入，点格子直接改 (回车保存 / Esc 取消)"
                        : undefined;
                      return (
                        <div key={r.id + c.k}
                          onClick={clickEdit ? () => openEditInv(r)
                            : clickCost ? () => setEdCost({ id: r.id, field: c.k, val: r[c.k] != null ? String(r[c.k]) : "" })
                            : undefined}
                          title={tip}
                          style={{
                          ...cell(c.k), fontWeight: (c.bold || isAge) ? 600 : 400,
                          color: isAge ? (ageN > 90 ? "#b8433a" : ageN > 60 ? C.watch : C.ink) : (isFbc && v !== "—" ? C.brand : C.ink),
                          cursor: canClick ? "pointer" : "default",
                          textDecoration: clickEdit ? "underline dotted rgba(77,182,164,.55)" : "none",
                        }}>
                          {editingCost ? (
                            <input autoFocus type="number" step="0.01" value={edCost.val}
                              onClick={e => e.stopPropagation()}
                              onChange={e => { const val = e.target.value; setEdCost(s => ({ ...s, val })); }}
                              onBlur={() => {
                                if (costEscRef.current) { costEscRef.current = false; return; }
                                const t = edCost; setEdCost(null); saveCostCell(t.id, t.field, t.val);
                              }}
                              onKeyDown={e => {
                                if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
                                if (e.key === "Escape") { costEscRef.current = true; setEdCost(null); }
                              }}
                              style={{ width: "100%", padding: "1px 4px", background: C.bg, border: `1px solid ${C.brand}`, borderRadius: 4, color: C.ink, fontSize: 11, outline: "none" }} />
                          ) : (<>
                            {v}
                            {clickCost && <span style={{ color: C.brand, fontWeight: 600, marginLeft: 3, opacity: .8 }}>✎</span>}
                          </>)}
                        </div>
                      );
                    })}
                    {/* 平台表: 每行一个 ✎, 不用滚到最右找批次按钮 */}
                    {canEditInv && !isAmazon && (
                      <div key={r.id + "__op"} style={{ gridColumn: COLS.length + 1, gridRow: ri + 1, display: "flex", alignItems: "center", justifyContent: "center", padding: "8px", borderTop: ri ? `1px solid ${C.line}` : "none" }}>
                        <span onClick={() => openEditInv(r)} title="修改该行"
                          style={{ color: C.brand, cursor: "pointer", fontWeight: 600, fontSize: 12 }}>✎ 改</span>
                      </div>
                    )}
                    </div>);
                  })}
                  {/* 亚马逊: 操作列整批一个, 点 ✎ 改该批次第一行的记录 */}
                  {canEditInv && isAmazon && (
                    <div style={{ gridColumn: COLS.length + 1, gridRow: `span ${N}`, display: "flex", alignItems: "center", justifyContent: "center", padding: "8px" }}>
                      <span onClick={() => openEditInv(g.rows[0])} title="编辑该批次记录"
                        style={{ color: C.brand, cursor: "pointer", fontWeight: 600, fontSize: 11 }}>✎</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div style={{ background: C.panel, border: `1px dashed ${C.line}`, borderRadius: 12, padding: 50, textAlign: "center", color: C.faint, fontSize: 13 }}>
          {rows.length
            ? (baseRows.length ? "没有符合筛选条件的记录 · 点「重置」看全部"
                               : `${PLATFORM_LABEL[platView]} 当前库存全为 0（${rows.length} 个 SKU 已隐藏），等平台同步补货后再看`)
            : isAmazon ? "暂无库存 · 去「发货记录」里点某条发货的「↑上架」自动生成库存记录"
            : `${PLATFORM_LABEL[platView]} 暂无库存数据 · 等平台同步写入后自动出现`}
        </div>
      )}

      {/* 批量维护标准 FBC 配送费 — 每 SKU 一个欧元标准值 */}
      {fbcBatch && (
        <div onClick={() => setFbcBatch(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 120 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 20, width: 620, maxHeight: "86vh", display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginBottom: 4 }}>
              <div style={{ fontSize: 14, fontWeight: 700 }}>标准 FBC 配送费</div>
              <div style={{ fontSize: 11, color: C.sub }}>欧元 / 件 · {PLATFORM_LABEL[platView]} · 共 {fbcBatch.length} 个 SKU</div>
            </div>
            <div style={{ fontSize: 11, color: C.faint, lineHeight: 1.7, marginBottom: 12 }}>
              填每个 SKU 在平台仓发货的<b>标准运费</b>。有订单的排在前面并标绿（已售列），先填这些即可让订单毛利立刻有数；
              订单记录按 SKU 自动带这个数算毛利（标记为预估），月底运营回传平台实际扣款后，再用实际值覆盖。
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <span style={{ fontSize: 12, color: C.sub }}>一键填全部:</span>
              <input id="fbcAll" type="number" step="0.01" placeholder="€"
                style={{ width: 90, padding: "5px 8px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, outline: "none" }} />
              <button onClick={() => {
                  const el = document.getElementById("fbcAll");
                  const v = el && el.value;
                  if (v === "" || v == null || !isFinite(Number(v))) return;
                  setFbcBatch(list => list.map(x => ({ ...x, val: String(v) })));
                  el.value = "";
                }}
                style={{ padding: "5px 12px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>应用到全部</button>
              <span style={{ fontSize: 11, color: C.faint }}>（填完再个别改）</span>
            </div>

            <div style={{ flex: 1, overflow: "auto", border: `1px solid ${C.line}`, borderRadius: 8 }}>
              <div style={{ display: "grid", gridTemplateColumns: "150px 1fr 64px 64px 100px", background: "#1f3a68", fontSize: 11, color: "#fff", fontWeight: 600, position: "sticky", top: 0 }}>
                <div style={{ padding: "8px" }}>SKU</div>
                <div style={{ padding: "8px" }}>款式</div>
                <div style={{ padding: "8px", textAlign: "right" }}>在库</div>
                <div style={{ padding: "8px", textAlign: "right" }}>已售件</div>
                <div style={{ padding: "8px" }}>标准费 €</div>
              </div>
              {fbcBatch.map((it, i) => (
                <div key={it.sku} style={{ display: "grid", gridTemplateColumns: "150px 1fr 64px 64px 100px", fontSize: 11, borderTop: i ? `1px solid ${C.line}` : "none", background: it.sold > 0 ? "rgba(77,182,164,.07)" : (i % 2 ? C.bg : "transparent") }}>
                  <div style={{ padding: "6px 8px", color: it.sold > 0 ? C.brand : C.ink, fontFamily: "monospace", fontWeight: it.sold > 0 ? 600 : 400 }}>{it.sku}</div>
                  <div style={{ padding: "6px 8px", color: C.sub, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={it.name}>{it.name || "—"}</div>
                  <div style={{ padding: "6px 8px", textAlign: "right", color: C.ink }}>{it.stock}</div>
                  <div style={{ padding: "6px 8px", textAlign: "right", color: it.sold > 0 ? C.brand : C.faint, fontWeight: it.sold > 0 ? 600 : 400 }}>{it.sold || "—"}</div>
                  <div style={{ padding: "4px 8px" }}>
                    <input type="number" step="0.01" value={it.val}
                      onChange={e => { const val = e.target.value; setFbcBatch(list => list.map(x => x.sku === it.sku ? { ...x, val } : x)); }}
                      style={{ width: "100%", padding: "3px 6px", background: C.panel2, border: `1px solid ${it.val !== "" ? C.brand : C.line}`, borderRadius: 4, color: C.ink, fontSize: 11, outline: "none" }} />
                  </div>
                </div>
              ))}
            </div>

            <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
              <div style={{ fontSize: 11, color: C.faint, alignSelf: "center" }}>
                已填 {fbcBatch.filter(x => String(x.val).trim() !== "").length} / {fbcBatch.length}
                {fbcBatch.some(x => x.sold > 0) && (
                  <span style={{ color: C.brand, marginLeft: 8 }}>
                    · 有订单的已填 {fbcBatch.filter(x => x.sold > 0 && String(x.val).trim() !== "").length} / {fbcBatch.filter(x => x.sold > 0).length}
                  </span>
                )}
              </div>
              <button onClick={() => setFbcBatch(null)}
                style={{ marginLeft: "auto", padding: "7px 18px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.sub, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>取消</button>
              <button onClick={saveFbcBatch}
                style={{ padding: "7px 20px", background: C.brand, border: "none", borderRadius: 6, color: "#fff", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>保存</button>
            </div>
          </div>
        </div>
      )}

      {/* 编辑库存弹窗 */}
      {edInv && (
        <div onClick={() => setEdInv(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 120 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 22, width: 560, maxHeight: "85vh", overflow: "auto" }}>
            <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 14 }}>编辑库存记录</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              {INV_FIELDS.map(f => {
                const locked = !isAmazon && !canEditNameSku && PLAT_EDIT_KEYS.includes(f.k);
                return (
                <div key={f.k}>
                  <div style={{ fontSize: 11, color: C.sub, marginBottom: 4 }}>
                    {f.l}{locked && <span style={{ color: C.faint }}>（仅雪梅/诗琪可改）</span>}
                  </div>
                  <input type={f.t === "date" ? "date" : f.t === "num" ? "number" : "text"} value={invForm[f.k] || ""}
                    readOnly={locked} disabled={locked}
                    onChange={(e) => setInvForm(s => ({ ...s, [f.k]: e.target.value }))}
                    style={{ width: "100%", padding: "7px 9px", background: locked ? C.bg : C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: locked ? C.faint : C.ink, fontSize: 12, outline: "none", cursor: locked ? "not-allowed" : "text" }} />
                </div>
                );
              })}
            </div>
            <div style={{ fontSize: 11, color: C.faint, marginTop: 10 }}>
              到仓价 / 采购时间 / 售完时间 / 库存数量 可手填（表格里点到仓价格子也能直接改）；以后接订单后售完时间按批次自动更新
            </div>
            <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
              <button onClick={() => setEdInv(null)}
                style={{ flex: 1, padding: "9px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 13, cursor: "pointer" }}>取消</button>
              <button onClick={saveInv}
                style={{ flex: 1, padding: "9px", background: C.brand, color: "#fff", border: "none", borderRadius: 8, fontSize: 13, cursor: "pointer", fontWeight: 600 }}>保存修改</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------- 类目货架 (简版概览, 只读, 无展开产品) ----------------
function CatDash({ setProjectFor }) {
  const [openB, setOpenB] = useState({});
  const [openG, setOpenG] = useState({});
  const [openC, setOpenC] = useState({});
  

  // 大类/二级 cat 默认全部折叠 (重置历史 state)
  useEffect(() => { setOpenC({}); setOpenG({}); setOpenL({}); }, []);
  const [handoffMap, setHandoffMap] = useState({});
  const [shReady, setShReady] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        await fetchShelfData();
        const { data } = await supabase.from("monitor_handoff").select("leaf_id, box_key");
        const m = {};
        (data || []).forEach(r => { m[r.leaf_id] = r.box_key; });
        setHandoffMap(m);
      } catch (e) { console.error("CatDash load err:", e); }
      setShReady(true);  // 无论成败都解锁, 不卡"加载中"
    })();
  }, []);

  if (!shReady && Object.keys(BRAND_SHELF).length === 0) return <div style={{ color: C.faint, padding: 40 }}>加载中…</div>;
  if (Object.keys(BRAND_SHELF).length === 0) return <div style={{ color: C.faint, padding: 40 }}>暂无货架数据, 检查 fetchShelfData</div>;

  // 递归算 cat (含子 cat) 的 chip 统计 (在售/在调研/已调研不做)
  const tallyCatDeep = (c) => {
    let sell = 0, idleP = 0, skip = 0;
    const collect = (catId) => {
      const d = CAT_DETAIL[catId];
      if (d && d.leaves) d.leaves.forEach(lf => {
        if (lf.st === "researched_skip") skip++;
        else if (lf.products && lf.products.some(p => p.st === "selling")) sell++;
        else if (lf.st === "idle" && (!lf.products || !lf.products.length)) idleP++;
      });
    };
    const walk = (cat) => {
      collect(cat.id);
      if (cat.children) cat.children.forEach(s => walk(s));
    };
    walk(c);
    return { sell, idleP, skip };
  };

  // 新模型递归统计: cat + 子 cat + 产品 (基于 cat_id, KK 2026-08-10)

  const PhaseTag = ({ lid }) => {
    const b = handoffMap[lid];
    if (!b) return null;
    const hc = HANDOFF_BOXES.find(x => x.id === b);
    if (!hc) return null;
    return <span style={{ fontSize: 10, color: hc.color, fontWeight: 600, marginLeft: 6 }}>· {hc.label}</span>;
  };

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>类目货架</div>
          <div style={{ fontSize: 12, color: C.sub, marginTop: 3 }}>
            品牌 → 大类 → 类目 → 末端 · 实时状态 · 只读概览
          </div>
        </div>
        <div style={{ marginLeft: "auto", fontSize: 11, color: C.faint }}>
          数据取自 Supabase · 实时
        </div>
      </div>

      {Object.entries(BRAND_SHELF).map(([b, info]) => {
        const bOpen = !!openB[b];
        return (
          <div key={b} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, marginBottom: 12, overflow: "hidden" }}>
            <div onClick={() => setOpenB(s => ({ ...s, [b]: !s[b] }))}
              style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 16px", cursor: "pointer", background: C.bg }}>
              <Caret open={bOpen} />
              <span style={{ width: 8, height: 8, borderRadius: 4, background: info.fullName ? SHELF_ST.idle.color : C.faint, display: "inline-block" }} />
              <span style={{ fontSize: 15, fontWeight: 700 }}>{info.fullName || b}</span>
              <span style={{ fontSize: 11, color: C.faint }}>{info.store}</span>
              <span style={{ marginLeft: "auto", fontSize: 11, color: C.sub }}>
                {info.groups.length} 大类 · {info.groups.reduce((s, g) => s + (g.cats ? g.cats.length : 0), 0)} 类目
              </span>
            </div>
            {bOpen && info.groups.map((g, gi) => {
              const gkey = `${b}|${gi}`;
              const gOpen = !!openG[gkey];
              const allRootCats = sortCatsBySt((g.cats || []).filter(c => !c.children || c.children.length === 0));
              const nestedCats = sortCatsBySt((g.cats || []).filter(c => c.children && c.children.length > 0));
              const gTally = (g.cats || []).reduce((s, c) => {
                const t = tallyCatDeepV2(c);
                return { sell: s.sell + t.sell, idle: s.idle + t.idle };
              }, { sell: 0, idle: 0 });
              return (
                <div key={gkey} style={{ borderTop: `1px solid ${C.line}` }}>
                  <div onClick={() => { setOpenG(s => ({ ...s, [gkey]: !s[gkey] })); setOpenC(s => { const ns = {...s}; Object.keys(ns).forEach(k => { if (k.startsWith(gkey + "|")) delete ns[k]; }); return ns; }); }}
                    style={{ display: "flex", alignItems: "center", gap: 9, padding: "11px 16px 11px 34px", cursor: "pointer" }}>
                    <Caret open={gOpen} small />
                    <span style={{ fontSize: 13, fontWeight: 600 }}>{g.name}</span>
                    <span style={{ marginLeft: "auto", display: "inline-flex", gap: 10, fontSize: 11 }}>
                      <span style={{ color: "#0f8b7e", fontWeight: 600 }}>在售 {gTally.sell}</span>
                      <span style={{ color: C.sub }}>在调研 {gTally.idleP}</span>
                      <span style={{ color: C.faint }}>已调研不做 {gTally.skip}</span>
                    </span>
                  </div>
                  {gOpen && (
                    <div style={{ background: C.bg, borderTop: `1px solid ${C.line}`, padding: "10px 16px 14px 50px" }}>
                      {allRootCats.map((c, ci) => {
                        const ckey = `${gkey}|root${c.id}`;
                        const cOpen = !!openC[ckey];
                        const t = tallyCatDeep(c);
                        return (
                          <div key={ci} style={{ marginBottom: 6 }}>
                            <div onClick={() => setOpenC(s => ({ ...s, [ckey]: !s[ckey] }))} style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: 12, color: C.ink }}>
                              <Caret open={cOpen} small />
                              <span style={{ fontWeight: 600 }}>{c.name}</span>
                              <span style={{ marginLeft: "auto", display: "inline-flex", gap: 10, fontSize: 11, alignItems: "center" }}>
                                <span style={{ color: "#0f8b7e", fontWeight: 600 }}>在售 {t.sell}</span>
                                <span style={{ color: C.sub }}>在调研 {t.idleP}</span>
                                <span style={{ color: C.faint }}>已调研不做 {t.skip}</span>
                                <span onClick={(e) => { e.stopPropagation(); setProjectFor({ name: c.name, path: c.name, chatName: null }); }}
                                  style={{ color: C.brand, cursor: "pointer", fontSize: 11, fontWeight: 600 }}>
                                  · 进入分析 →
                                </span>
                              </span>
                            </div>
                            {cOpen && c.children && c.children.length > 0 && (
                              <div style={{ marginLeft: 28, marginTop: 4 }}>
                                {sortCatsBySt(c.children).map((sub, si) => {
                                  const st = tallyCatDeep(sub);
                                  return (
                                    <div key={si} style={{ fontSize: 11, color: C.sub, marginBottom: 2, display: "flex", alignItems: "center", gap: 6 }}>
                                      <span>· {sub.name}</span>
                                      <span style={{ marginLeft: "auto", display: "inline-flex", gap: 8, fontSize: 11, alignItems: "center" }}>
                                        <span style={{ color: "#0f8b7e", fontWeight: 600 }}>在售 {st.sell}</span>
                                        <span style={{ color: C.sub }}>在调研 {st.idleP}</span>
                                        <span style={{ color: C.faint }}>已调研不做 {st.skip}</span>
                                        <span onClick={(e) => { e.stopPropagation(); setProjectFor({ name: sub.name, path: sub.name, chatName: null }); }}
                                          style={{ color: C.brand, cursor: "pointer", fontSize: 11, fontWeight: 600 }}>
                                          · 进入分析 →
                                        </span>
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {nestedCats.map((c, ci) => {
                        const ckey = `${gkey}|nest${c.id}`;
                        const cOpen = !!openC[ckey];
                        const t = tallyCatDeep(c);
                        return (
                          <div key={ci} style={{ marginBottom: 4 }}>
                            <div onClick={() => setOpenC(s => {
                              const willOpen = !s[ckey];
                              const ns = { ...s };
                              Object.keys(ns).forEach(k => { if (k.startsWith(gkey + "|")) delete ns[k]; });
                              if (willOpen) ns[ckey] = true;
                              return ns;
                            })} style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: 12, color: C.ink }}>
                              <Caret open={cOpen} small />
                              <span style={{ fontWeight: 600, marginLeft: 4 }}>{c.name}</span>
                              <span style={{ marginLeft: "auto", display: "inline-flex", gap: 10, fontSize: 11, alignItems: "center" }}>
                                <span style={{ color: "#0f8b7e", fontWeight: 600 }}>在售 {t.sell}</span>
                                <span style={{ color: C.sub }}>在调研 {t.idleP}</span>
                                <span style={{ color: C.faint }}>已调研不做 {t.skip}</span>
                                <span onClick={(e) => { e.stopPropagation(); setProjectFor({ name: c.name, path: c.name, chatName: null }); }}
                                  style={{ color: C.brand, cursor: "pointer", fontSize: 11, fontWeight: 600 }}>
                                  · 进入分析 →
                                </span>
                              </span>
                            </div>
                            {cOpen && (
                              <div style={{ marginLeft: 32, marginTop: 4 }}>
                                {(c.children || []).map((sub, si) => {
                                  const st = tallyCatDeep(sub);
                                  return (
                                    <div key={si} style={{ fontSize: 11, color: C.sub, marginBottom: 2, display: "flex", alignItems: "center", gap: 6 }}>
                                      <span>· {sub.name}</span>
                                      <span style={{ marginLeft: "auto", display: "inline-flex", gap: 8, fontSize: 11, alignItems: "center" }}>
                                        <span style={{ color: "#0f8b7e", fontWeight: 600 }}>在售 {st.sell}</span>
                                        <span style={{ color: C.sub }}>在调研 {st.idleP}</span>
                                        <span style={{ color: C.faint }}>已调研不做 {st.skip}</span>
                                        <span onClick={(e) => { e.stopPropagation(); setProjectFor({ name: sub.name, path: sub.name, chatName: null }); }}
                                          style={{ color: C.brand, cursor: "pointer", fontSize: 11, fontWeight: 600 }}>
                                          · 进入分析 →
                                        </span>
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

// ---------------- 链接评分 ----------------
// 界面 v1 (2026-08-07 设计): 在售 ASIN 按品牌统计 → ASIN 卡片(评论数+星级) → 点开看全部评论
// 评论数据当前为演示 (mock), 后续接亚马逊评论 API 每日同步 (review_count/avg_rating/reviews明细)
// 未来: AI 评论分析区
function LinkScore() {
  // 数据: 在售 ASIN (products.st=selling 且有 asin) + 品牌关联
  const [items, setItems] = useState([]);   // { asin, name, brand, reviewCount, avgRating, stars, comments: [] }
  const [brandFilter, setBrandFilter] = useState("全部");
  const [asinKw, setAsinKw] = useState("");
  const [starFilter, setStarFilter] = useState("");
  const [selAsin, setSelAsin] = useState(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    (async () => {
      const [{ data: prods }, { data: leaves }, { data: cats }, { data: groups }, { data: brands }] = await Promise.all([
        supabase.from("products").select("id, name, asin, st, leaf_id"),
        supabase.from("shelf_leaves").select("id, cat_id, leaf_name"),
        supabase.from("shelf_cats").select("id, group_id, name"),
        supabase.from("shelf_groups").select("id, brand_code, name"),
        supabase.from("brands").select("code, full_name"),
      ]);
      // 构建 leaf → brand 映射
      const catOf = {}; (cats || []).forEach(c => { catOf[c.id] = c; });
      const groupOf = {}; (groups || []).forEach(g => { groupOf[g.id] = g; });
      const brandName = {}; (brands || []).forEach(b => { brandName[b.code] = b.full_name || b.code; });
      const brandOfLeaf = {};
      (leaves || []).forEach(l => {
        const cat = catOf[l.cat_id];
        const grp = cat ? groupOf[cat.group_id] : null;
        brandOfLeaf[l.id] = grp ? (brandName[grp.brand_code] || grp.brand_code) : "未归属";
      });
      // 在售 ASIN
      const list = (prods || [])
        .filter(p => p.st === "selling" && p.asin)
        .map(p => ({ asin: p.asin, name: p.name, brand: brandOfLeaf[p.leaf_id] || "未归属" }));
      // 评论数据: 演示 mock (待接亚马逊评论 API)
      const MOCK_REVIEWS = [
        { title: "非常好用, 强烈推荐", rating: 5, date: "2026-08-02", user: "Jean M.", content: "产品质量超出预期, 做工扎实, 用起来很顺手。已经推荐给朋友了。", images: 2, video: false },
        { title: "不错, 但有一点小瑕疵", rating: 4, date: "2026-07-28", user: "Sophie L.", content: "整体满意, 就是包装稍微有点简陋, 其他都很好。", images: 0, video: false },
        { title: "运输有点慢, 产品还行", rating: 3, date: "2026-07-19", user: "Marc D.", content: "等了挺久才收到, 产品本身还行, 性价比可以。", images: 1, video: false },
        { title: "视频开箱测评", rating: 5, date: "2026-07-10", user: "Camille R.", content: "录了个开箱视频, 整体体验很好, 大家可以看看视频再决定。", images: 0, video: true },
        { title: "不太满意, 有点失望", rating: 2, date: "2026-06-30", user: "Pierre T.", content: "用了两周出现了一点问题, 售后处理也比较慢。", images: 0, video: false },
      ];
      // 每个 ASIN 随机生成演示评论 (同一批)
      const withReviews = list.map((it, i) => {
        const count = [3, 5, 8, 12, 24, 40][i % 6];
        const avg = [4.2, 4.6, 3.8, 4.9, 4.1, 3.5][i % 6];
        return { ...it, reviewCount: count, avgRating: avg, comments: MOCK_REVIEWS.slice(0, (i % 3) + 2) };
      });
      setItems(withReviews);
      setLoaded(true);
      if (withReviews.length) setSelAsin(withReviews[0].asin);
    })();
  }, []);

  // 品牌统计
  const brandCounts = useMemo(() => {
    const m = {};
    items.forEach(it => { m[it.brand] = (m[it.brand] || 0) + 1; });
    return m;
  }, [items]);

  // 筛选后的列表
  const filtered = useMemo(() => {
    let l = items;
    if (brandFilter !== "全部") l = l.filter(it => it.brand === brandFilter);
    if (asinKw.trim()) l = l.filter(it => it.asin.toUpperCase().includes(asinKw.trim().toUpperCase()));
    if (starFilter) l = l.filter(it => Math.round(it.avgRating) === Number(starFilter));
    return [...l].sort((a, b) => b.reviewCount - a.reviewCount);
  }, [items, brandFilter, asinKw, starFilter]);

  const sel = items.find(it => it.asin === selAsin) || filtered[0];
  const stars = (n) => "★".repeat(Math.round(n)) + "☆".repeat(5 - Math.round(n));

  // 最近 7 天差评 (演示数据, 待接亚马逊评论 API)
  const RECENT_BAD = [
    { asin: "B0GLWV84HC", brand: "kila", date: "2026-08-05", rating: 1, user: "Marc D.", title: "完全不能用, 浪费钱", content: "买了一个月就坏了, 客服也不理人, 非常失望。", images: 2, video: false },
    { asin: "B0RXOWN01", brand: "woof", date: "2026-08-04", rating: 2, user: "Sophie L.", title: "差评, 不建议买", content: "和图片差异很大, 做工粗糙, 用起来体验差。", images: 1, video: false },
    { asin: "B0MLUUFD", brand: "Vercoryx", date: "2026-08-02", rating: 1, user: "Pierre T.", title: "运输损坏 + 质量差", content: "包装完全没保护, 到手外壳碎了, 退货也麻烦。", images: 3, video: true },
  ];

  return (
    <div>
      {/* 顶部 */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>链接评分</div>
          <div style={{ fontSize: 12, color: C.sub, marginTop: 3 }}>
            在售 ASIN 评论监控 · 评论数据每日同步亚马逊 API (当前演示数据) · 未来 AI 分析
          </div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 11, color: C.faint }}>数据更新于</span>
          <span style={{ fontSize: 12, color: C.faint, fontWeight: 600, padding: "3px 10px", borderRadius: 6, background: C.panel, border: `1px solid ${C.line}` }}>待接 API</span>
        </div>
      </div>

      {/* 评论预警: 最近 7 天差评集中 */}
      <div style={{ background: "#b8433a22", border: "1px solid #b8433a", borderRadius: 12, padding: "14px 16px", marginBottom: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
          <span style={{ fontSize: 14 }}>🔴</span>
          <span style={{ fontSize: 13, fontWeight: 700, color: "#b8433a" }}>评论预警 · 最近 7 天差评 ({RECENT_BAD.length} 条)</span>
          <span style={{ fontSize: 10, color: C.faint, marginLeft: "auto" }}>演示数据 · 待接亚马逊评论 API</span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 10 }}>
          {RECENT_BAD.map((r, i) => (
            <div key={i} style={{ background: C.panel, border: "1px solid #b8433a44", borderRadius: 10, padding: "12px 14px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
                <span style={{ fontSize: 11, color: "#ffffff", background: C.brand, borderRadius: 4, padding: "2px 6px", fontWeight: 700 }}>{r.brand}</span>
                <span style={{ fontSize: 11, fontFamily: "monospace", color: C.ink, fontWeight: 600 }}>{r.asin}</span>
                <span style={{ fontSize: 12, color: "#c25a52", letterSpacing: 1, marginLeft: "auto" }}>{"★".repeat(r.rating) + "☆".repeat(5 - r.rating)}</span>
              </div>
              <div style={{ fontSize: 12, fontWeight: 700, color: C.ink, marginBottom: 4 }}>{r.title}</div>
              <div style={{ fontSize: 11, color: C.sub, lineHeight: 1.5, marginBottom: 8 }}>{r.content}</div>
              <div style={{ display: "flex", gap: 4, marginBottom: 6 }}>
                {r.images > 0 && Array.from({ length: r.images }).map((_, j) => (
                  <div key={j} style={{ width: 28, height: 28, borderRadius: 4, background: C.bg, border: `1px solid ${C.line}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12 }}>🖼</div>
                ))}
                {r.video && <div style={{ width: 56, height: 28, borderRadius: 4, background: "#1f3a68", border: `1px solid ${C.line}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, color: "#fff" }}>▶ 视频</div>}
              </div>
              <div style={{ fontSize: 10, color: C.faint }}>{r.date} · {r.user}</div>
            </div>
          ))}
        </div>
      </div>

      {/* 品牌 chips */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        {["全部", ...Object.keys(brandCounts).sort()].map(b => (
          <div key={b} onClick={() => setBrandFilter(b)}
            style={{ padding: "6px 14px", borderRadius: 20, fontSize: 12, cursor: "pointer", background: brandFilter === b ? C.brand : C.panel, color: brandFilter === b ? "#ffffff" : C.ink, border: `1px solid ${brandFilter === b ? C.brand : C.line}`, fontWeight: 600 }}>
            {b} {b !== "全部" && <span style={{ opacity: .7 }}>{brandCounts[b]}</span>}
          </div>
        ))}
      </div>

      {/* 筛选行 */}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 14 }}>
        <input value={asinKw} onChange={e => setAsinKw(e.target.value)} placeholder="ASIN 搜索"
          style={{ padding: "6px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, width: 180 }} />
        <select value={starFilter} onChange={e => setStarFilter(e.target.value)}
          style={{ padding: "6px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12 }}>
          <option value="">全部星级</option>
          {[5, 4, 3, 2, 1].map(s => <option key={s} value={s}>{s} 星</option>)}
        </select>
        <span style={{ marginLeft: "auto", fontSize: 11, color: C.faint }}>{filtered.length} 个在售 ASIN</span>
      </div>

      {/* 主体: 左 ASIN 列表 + 右评论详情 */}
      <div style={{ display: "grid", gridTemplateColumns: "420px 1fr", gap: 14, alignItems: "start" }}>
        {/* 左: ASIN 列表 */}
        <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: "72vh", overflow: "auto", paddingRight: 4 }}>
          {filtered.length ? filtered.map(it => (
            <div key={it.asin} onClick={() => setSelAsin(it.asin)}
              style={{ background: selAsin === it.asin ? `${C.brand}18` : C.panel, border: `1px solid ${selAsin === it.asin ? C.brand : C.line}`, borderRadius: 10, padding: "12px 14px", cursor: "pointer" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 10, color: "#ffffff", background: C.brand, borderRadius: 4, padding: "2px 6px", fontWeight: 700 }}>{it.brand}</span>
                <span style={{ fontSize: 12, fontWeight: 700, color: C.ink, fontFamily: "monospace" }}>{it.asin}</span>
                <span style={{ fontSize: 11, color: C.sub, marginLeft: "auto" }}>{it.name}</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8 }}>
                <span style={{ fontSize: 13, color: "#b07414", letterSpacing: 1 }}>{stars(it.avgRating)}</span>
                <span style={{ fontSize: 11, color: C.ink, fontWeight: 600 }}>{it.avgRating.toFixed(1)}</span>
                <span style={{ fontSize: 11, color: C.faint, marginLeft: "auto" }}>{it.reviewCount} 条评论</span>
              </div>
            </div>
          )) : (
            <div style={{ padding: 30, textAlign: "center", color: C.faint, fontSize: 12, border: `1px dashed ${C.line}`, borderRadius: 8 }}>没有匹配的在售 ASIN</div>
          )}
        </div>

        {/* 右: 评论详情 */}
        {sel && (
          <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: "18px 20px" }}>
            {/* 概览 */}
            <div style={{ display: "flex", alignItems: "center", gap: 16, paddingBottom: 14, borderBottom: `1px solid ${C.line}` }}>
              <div style={{ textAlign: "center", minWidth: 70 }}>
                <div style={{ fontSize: 34, fontWeight: 800, color: C.ink }}>{sel.avgRating.toFixed(1)}</div>
                <div style={{ fontSize: 12, color: "#b07414", letterSpacing: 1 }}>{stars(sel.avgRating)}</div>
                <div style={{ fontSize: 10, color: C.faint, marginTop: 2 }}>{sel.reviewCount} 条</div>
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: C.ink, fontFamily: "monospace" }}>{sel.asin}</div>
                <div style={{ fontSize: 12, color: C.sub, marginTop: 2 }}>{sel.brand} · {sel.name}</div>
                {/* 星级分布 */}
                <div style={{ display: "flex", flexDirection: "column", gap: 3, marginTop: 10 }}>
                  {[5, 4, 3, 2, 1].map(s => {
                    const pct = s === 5 ? 70 : s === 4 ? 18 : s === 3 ? 7 : s === 2 ? 3 : 2;
                    return (
                      <div key={s} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 10, color: C.sub }}>
                        <span style={{ width: 20 }}>{s}★</span>
                        <div style={{ flex: 1, height: 6, background: C.bg, borderRadius: 3, overflow: "hidden" }}>
                          <div style={{ width: pct + "%", height: "100%", background: "#b07414" }} />
                        </div>
                        <span style={{ width: 30, textAlign: "right", color: C.faint }}>{Math.round(sel.reviewCount * pct / 100)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
              <span style={{ fontSize: 10, color: C.faint, alignSelf: "flex-start" }}>演示数据 · 待接 API</span>
            </div>

            {/* 评论列表 */}
            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 14, maxHeight: "52vh", overflow: "auto" }}>
              {sel.comments.map((c, i) => (
                <div key={i} style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 10, padding: "12px 14px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                    <span style={{ width: 24, height: 24, borderRadius: 12, background: C.brand, color: "#ffffff", fontSize: 11, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>
                      {c.user[0]}
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 600, color: C.ink }}>{c.user}</span>
                    <span style={{ fontSize: 11, color: "#b07414" }}>{stars(c.rating)}</span>
                    <span style={{ fontSize: 10, color: C.faint, marginLeft: "auto" }}>{c.date}</span>
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: C.ink, marginBottom: 4 }}>{c.title}</div>
                  <div style={{ fontSize: 12, color: C.sub, lineHeight: 1.6 }}>{c.content}</div>
                  <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                    {c.images > 0 && Array.from({ length: c.images }).map((_, j) => (
                      <div key={j} style={{ width: 48, height: 48, borderRadius: 6, background: C.panel2, border: `1px solid ${C.line}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16 }}>🖼</div>
                    ))}
                    {c.video && (
                      <div style={{ width: 84, height: 48, borderRadius: 6, background: "#1f3a68", border: `1px solid ${C.line}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, color: "#fff" }}>▶ 视频</div>
                    )}
                  </div>
                </div>
              ))}
              {!sel.comments.length && (
                <div style={{ padding: 24, textAlign: "center", color: C.faint, fontSize: 12 }}>暂无评论</div>
              )}
            </div>

            {/* AI 分析占位 */}
            <div style={{ marginTop: 14, background: `${C.brand}0d`, border: `1px dashed ${C.brand}`, borderRadius: 10, padding: "12px 14px", fontSize: 12, color: C.sub }}>
              🤖 <b style={{ color: C.ink }}>AI 评论分析</b> · 待接入 — 未来自动总结: 好评点 / 差评原因 / 改进建议 / 竞品对比
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------- 海外仓售后库存 (可录入台账) ----------------
// Tab: KK 2026-09-21 新增; 三区块版面: KK 2026-09-23 定, 顺序固定
// 2026-10-14 KK 定: 开放编辑权 = 陈雪梅(cd_supplier) + admin(KK) + fr(龙泺伊); 其余角色只读
// 2026-10-14 KK 给字段, 并明确 **三个区块用同一套要素**:
//   日期 / 移除订单编号 / 产品名称 / ASIN / 移除数量 / 已收到数量 / 发货追踪编码
//   (ASIN 一列为 KK 2026-10-14 17:2x 追加, 位置在「产品名称」之后, 三区块同样)
// 表: after_stock (sql/create_after_stock.sql), 三区块共用一张表, 用 kind 区分
// 每个区块自带列定义 (cols), cols=null 表示字段未定 → 用 AS_FALLBACK_COLS
const AS_FALLBACK_COLS = [
  { k: "rec_date", l: "日期", w: 150, t: "date" },
  { k: "store",    l: "店铺", w: 120, t: "sel" },
  { k: "sku",      l: "SKU",  w: 150 },
  { k: "product",  l: "品名", w: "minmax(180px,1fr)" },
  { k: "qty",      l: "数量", w: 100, t: "num" },
  { k: "note",     l: "备注", w: "minmax(160px,1fr)" },
];
// 三区块共用同一套列 (KK 2026-10-14 16:52 定)
const AS_MAIN_COLS = [
  { k: "rec_date",        l: "日期",         w: 150, t: "date" },
  { k: "remove_order_no", l: "移除订单编号", w: 190 },
  { k: "product",         l: "产品名称",     w: "minmax(200px,1fr)" },
  { k: "asin",            l: "ASIN",         w: 130 },
  { k: "remove_qty",      l: "移除数量",     w: 110, t: "num" },
  { k: "received_qty",    l: "已收到数量",   w: 120, t: "num" },
  { k: "tracking_no",     l: "发货追踪编码", w: 180 },
];
const AS_BLOCKS = [
  { key: "amz_return",  label: "亚马逊退回海外仓记录", cols: AS_MAIN_COLS },
  { key: "wh_receipt",  label: "海外仓签收记录", cols: AS_MAIN_COLS },
  { key: "wh_saleable", label: "筛选可售库存，不可售丢弃库存记录", cols: AS_MAIN_COLS },
];
// kind 别名表 —— 2026-10-15 修: 库里曾有 114 行 kind='removal' (外部导入写成),
// 三个区块都认不出来 → 顶部显示「共 114 条」但区块里一条都不显示。
// 这里把历史/外部写法统一归到对应区块, 页面照常显示, 保存时自动改写成标准 kind。
const AS_KIND_TO_BLOCK = {
  amz_return: "amz_return", removal: "amz_return", amz_removal: "amz_return", return: "amz_return", returns: "amz_return",
  wh_receipt: "wh_receipt", receipt: "wh_receipt", wh_sign: "wh_receipt", sign: "wh_receipt",
  wh_saleable: "wh_saleable", saleable: "wh_saleable", unsaleable: "wh_saleable", disposal: "wh_saleable", discard: "wh_saleable",
};
// 表里所有可选列 (顺序固定, 供 payload 拼装); AS_NUM_KEYS = 需要转数字的列
const AS_KEYS = ["rec_date", "remove_order_no", "product", "asin", "remove_qty", "received_qty", "tracking_no", "store", "sku", "qty", "note"];
const AS_NUM_KEYS = ["remove_qty", "received_qty", "qty"];
// 库里另有 saleable_qty / unsaleable_qty / disposal 三列 (2026-10-14 曾为区块③拟), 现不用, 留作备用
const asColsOf = (kind) => ((AS_BLOCKS.find(b => b.key === kind) || {}).cols) || AS_FALLBACK_COLS;
const asGridOf = (cols) => ["56px", ...cols.map(c => (typeof c.w === "number" ? `${c.w}px` : c.w)), "70px"].join(" ");
const asMinW = (cols) => 56 + 70 + cols.reduce((s, c) => s + (typeof c.w === "number" ? c.w : 200), 0);

function AfterStock() {
  const cur = new Date();
  const today = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}-${String(cur.getDate()).padStart(2, "0")}`;
  const [list, setList] = useState([]);
  const [dirty, setDirty] = useState({});
  const [removed, setRemoved] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState("");
  const [role, setRole] = useState(null);
  const [roleReady, setRoleReady] = useState(false);
  const [pwdOpen, setPwdOpen] = useState(false);
  const [pwd, setPwd] = useState("");
  const [pwdErr, setPwdErr] = useState("");
  const [saving, setSaving] = useState(false);
  // 顶部平台下拉 (KK 2026-12-11 加): 与库存统计/发货记录同一口径, 先选平台再选店铺
  const [platF, setPlatF] = useState("amazon");
  const [storeF, setStoreF] = useState("");   // 顶部店铺下拉: "" = 全部店铺
  const PWD = "852963";

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data && data.user) setRole(getUserRole(data.user.email || ""));
    }).catch(() => {}).finally(() => setRoleReady(true));
  }, []);
  // 写权限白名单 (⚠️ 必须写在 role 的 useState 之后, 否则 TDZ 报错 → 整页白屏)
  const canEdit = ["admin", "fr", "cd_supplier"].includes(role || "");
  // 店铺候选随平台变：亚马逊 6 家 / Cdiscount「梦想」/ ManoMano「飞鸟」— 与订单记录同一口径
  const STORES = (PLAT_ACCOUNTS[platF] || OPS_FIXED_STORES).slice();

  const load = () => {
    supabase.from("after_stock").select("*")
      .order("rec_date", { ascending: false }).order("id", { ascending: false }).limit(3000)
      .then(({ data, error }) => {
        if (error) { setErr(error.message); setList([]); }
        else {
          setErr("");
          setList((data || []).map(r => {
            const blk = AS_KIND_TO_BLOCK[r.kind] || (r.kind || "amz_return");
            const o = { key: `id:${r.id}`, id: r.id, kind: blk, blk, platform: r.platform || "amazon" };
            for (const k of AS_KEYS) {
              const v = r[k];
              o[k] = (v === null || v === undefined) ? "" : (AS_NUM_KEYS.includes(k) ? Number(v) : v);
            }
            return o;
          }));
        }
        setLoaded(true);
      });
  };
  useEffect(() => {
    if (!roleReady) return;
    setDirty({}); setRemoved([]); setList([]); setLoaded(false); load();
  }, [roleReady]);

  const setField = (key, field, v) => {
    setList(p => p.map(r => (r.key === key ? { ...r, [field]: v } : r)));
    setDirty(p => ({ ...p, [key]: true }));
  };
  const addRow = (kind) => {
    const key = `new:${Date.now()}`;
    const o = { key, id: null, kind, blk: kind };
    for (const k of AS_KEYS) o[k] = "";
    o.platform = platF;                       // 新行归属当前所选平台
    o.rec_date = today;                       // 新增行默认填今天, 其余留空
    o.store = storeF || "";                   // 顶部选了具体店铺 → 新行自动归属该店铺
    setList(p => [...p, o]);
    setDirty(p => ({ ...p, [key]: true }));
  };
  const delRow = (r) => {
    if (r.id) setRemoved(p => [...p, r.id]);
    setList(p => p.filter(x => x.key !== r.key));
    setDirty(p => { const n = { ...p }; delete n[r.key]; return n; });
  };

  const dirtyRows = list.filter(r => dirty[r.key]);
  const pendingUpd = dirtyRows.filter(r => r.id);
  const pendingNew = dirtyRows.filter(r => !r.id && AS_KEYS.some(k => k !== "rec_date" && String(r[k] ?? "").trim() !== ""));
  const pendingCount = pendingUpd.length + pendingNew.length + removed.length;
  // 平台口径: 老行没有 platform 时按亚马逊算 (2026-12-11 之前库里 204 行全是亚马逊退回)
  const platOf = (r) => r.platform || "amazon";
  const platRows = list.filter(r => platOf(r) === platF);
  // 库里存在但 kind 不在三个区块内的行 (历史/外部导入造成) → 单独提示, 避免「显示总数却看不到」
  const orphanRows = platRows.filter(r => !AS_BLOCKS.some(b => b.key === r.blk));

  const payloadOf = (r) => {
    const o = { kind: r.kind, platform: platOf(r) };
    for (const k of AS_KEYS) {
      const raw = r[k];
      o[k] = AS_NUM_KEYS.includes(k)
        ? (String(raw ?? "").trim() === "" ? null : Number(raw))
        : (String(raw ?? "").trim() || null);
    }
    return o;
  };

  const submitAll = () => {
    const all = [...pendingUpd, ...pendingNew];
    const badDate = all.find(r => String(r.rec_date ?? "").trim() === "");
    const badNum = all.find(r => AS_NUM_KEYS.some(k => String(r[k] ?? "").trim() !== "" && isNaN(Number(r[k]))));
    if (badDate) { alert("有行的「日期」为空, 请补全"); return; }
    if (badNum) { alert("数量列必须是数字"); return; }
    setPwdOpen(true);
  };
  const discardAll = () => { setDirty({}); setRemoved([]); setPwdOpen(false); setPwd(""); setPwdErr(""); load(); };
  const confirmSubmit = async () => {
    if (pwd !== PWD) { setPwdErr("密码不正确"); return; }
    setSaving(true);
    let errMsg = "";
    if (removed.length) {
      const { error } = await supabase.from("after_stock").delete().in("id", removed);
      if (error) errMsg = error.message;
    }
    if (!errMsg) for (const r of pendingUpd) {
      const { error } = await supabase.from("after_stock").update(payloadOf(r)).eq("id", r.id);
      if (error) { errMsg = error.message; break; }
    }
    if (!errMsg) for (const r of pendingNew) {
      const { error } = await supabase.from("after_stock").insert(payloadOf(r));
      if (error) { errMsg = error.message; break; }
    }
    setSaving(false); setPwdOpen(false); setPwd(""); setPwdErr("");
    if (errMsg) { alert("保存失败(请先在 Supabase 跑 sql/create_after_stock.sql): " + errMsg); return; }
    setDirty({}); setRemoved([]);
    load();
  };

  const th = { padding: "10px 12px", fontSize: 12, color: "#fff", fontWeight: 600, borderRight: "1px solid #2a4a78" };
  const cellInput = { width: "100%", padding: "6px 8px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, outline: "none", colorScheme: "dark" };
  const cellText = { padding: "10px 12px", fontSize: 12, color: C.ink, borderRight: `1px solid ${C.line}`, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
  const colHead = (t, extra) => <div style={{ ...th, ...extra }}>{t}</div>;
  const cellBox = { padding: "4px 8px", borderRight: `1px solid ${C.line}` };
  // 按列类型出输入控件 (date=日期 / sel=店铺下拉 / num=数字 / 其他=文本)
  const inputFor = (c, r) => {
    if (c.t === "date") return <input type="date" value={r[c.k]} onChange={e => setField(r.key, c.k, e.target.value)} style={cellInput} />;
    if (c.t === "sel") {
      // c.opts 有值时用自定义选项 (如「处理方式」); 否则用店铺列表
      const opts = (c.opts && c.opts.length) ? c.opts : STORES;
      return (
        <select value={r[c.k]} onChange={e => setField(r.key, c.k, e.target.value)} style={cellInput}>
          <option value="">—</option>
          {opts.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      );
    }
    if (c.t === "num") return <input value={r[c.k]} onChange={e => setField(r.key, c.k, e.target.value)} onFocus={e => e.target.select()}
      placeholder="0" inputMode="decimal" style={{ ...cellInput, textAlign: "right", fontWeight: 600 }} />;
    return <input value={r[c.k]} onChange={e => setField(r.key, c.k, e.target.value)} placeholder={c.l} title={r[c.k]} style={cellInput} />;
  };
  // 只读展示
  const shown = (c, r) => {
    const v = r[c.k];
    if (String(v ?? "").trim() === "") return "—";
    return c.t === "num" ? Number(v) : v;
  };
  const sumOf = (rows, k) => rows.reduce((s, r) => s + Number(r[k] || 0), 0);
  // 提交确认框里的「该行内容」摘要
  const summaryOf = (r) => asColsOf(r.kind).filter(c => c.k !== "rec_date")
    .map(c => `${c.l} ${String(r[c.k] ?? "").trim() === "" ? "—" : r[c.k]}`).join(" · ");

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14, flexWrap: "wrap" }}>
        <div style={{ fontSize: 14, fontWeight: 700 }}>海外仓售后库存</div>
        {/* 平台 → 店铺 两级筛选 (KK 2026-12-11 加): 先选平台, 店铺候选跟着变 */}
        <select value={platF} onChange={e => { setPlatF(e.target.value); setStoreF(""); }} title="按平台筛选"
          style={{ padding: "6px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, outline: "none", minWidth: 110, colorScheme: "dark", cursor: "pointer" }}>
          {PLATFORMS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
        <select value={storeF} onChange={e => setStoreF(e.target.value)} title="按店铺筛选"
          style={{ padding: "6px 10px", background: C.bg, border: `1px solid ${storeF ? C.brand : C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, outline: "none", minWidth: 130, colorScheme: "dark", cursor: "pointer" }}>
          <option value="">全部店铺</option>
          {STORES.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        {(storeF || platF !== "amazon") && <button onClick={() => { setStoreF(""); setPlatF("amazon"); }}
          style={{ padding: "5px 10px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 6, fontSize: 11, cursor: "pointer" }}>清除筛选</button>}
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span style={{ fontSize: 11, color: C.faint }}>
            共 {platRows.length} 条 · 三区块显示 {platRows.length - orphanRows.length} 条{storeF ? ` · 当前店铺 ${platRows.filter(r => r.store === storeF).length} 条` : ""}
          </span>
          {canEdit && pendingCount > 0 && (
            <button onClick={submitAll}
              style={{ padding: "6px 14px", background: C.brand, color: "#fff", border: "none", borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
              确认提交（{pendingCount} 项待入库）
            </button>
          )}
          {canEdit
            ? <span style={{ fontSize: 11, color: C.faint }}>当前角色：{getRoleLabel(role) || role} · 可录入（改动先标橙，确认提交后输密码入库）</span>
            : <span style={{ fontSize: 11, color: "#b07414" }}>只读模式 —— 当前账号「{getRoleLabel(role) || "未知角色"}」无录入权，所以要联系 KK 开权限</span>}
        </div>
      </div>

      {orphanRows.length > 0 && (
        <div style={{ background: "#b0741422", border: "1px solid #b07414", borderRadius: 8, padding: "10px 14px", marginBottom: 10, fontSize: 12, color: "#b07414" }}>
          ⚠ 库里有 <b>{orphanRows.length}</b> 条的 kind 不属于三个区块（{Array.from(new Set(orphanRows.map(r => r.kind))).join("、")}）→ 已按别名归入区块①显示；
          如仍看不到，请联系 KK 用 SQL 统一 kind。
        </div>
      )}

      {err && (
        <div style={{ background: "#b8433a22", border: "1px solid #b8433a", borderRadius: 8, padding: "10px 14px", marginBottom: 10, fontSize: 12, color: "#b8433a" }}>
          读取失败(请先在 Supabase 跑 sql/create_after_stock.sql, 含末尾新增列的 ALTER): {err}
        </div>
      )}

      {(!loaded || !roleReady) && <div style={{ padding: 30, textAlign: "center", color: C.faint }}>加载中…</div>}

      {loaded && roleReady && AS_BLOCKS.map(b => {
        const cols = b.cols || AS_FALLBACK_COLS;
        const rows = platRows.filter(r => r.blk === b.key && (!storeF || r.store === storeF));
        const grid = asGridOf(cols);
        return (
          <div key={b.key} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, marginBottom: 16, overflow: "hidden" }}>
            <div style={{ padding: "11px 14px", background: "#1f3a68", color: "#fff", fontSize: 12, fontWeight: 600, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              {/* 区块①的标题跟着平台走：切到 CD/Mano 时不该再写「亚马逊」 */}
              <span>{b.key === "amz_return" ? `${PLATFORM_LABEL[platF] || ""}退回海外仓记录` : b.label}</span>
              {!b.cols && <span style={{ fontSize: 10, color: "#c8d6ea", fontWeight: 500, border: "1px solid #4a6a9a", borderRadius: 4, padding: "1px 6px" }}>列待定</span>}
              <span style={{ marginLeft: "auto", fontSize: 11, color: "#c8d6ea", fontWeight: 500 }}>{rows.length} 条</span>
              {canEdit && (
                <button onClick={() => addRow(b.key)}
                  style={{ padding: "4px 12px", background: C.brand, color: "#fff", border: "none", borderRadius: 6, fontSize: 11, fontWeight: 600, cursor: "pointer" }}>
                  + 新增一行
                </button>
              )}
            </div>

            <div style={{ overflowX: "auto" }}>
              <div style={{ minWidth: asMinW(cols) }}>
                <div style={{ display: "grid", gridTemplateColumns: grid, background: "#1f3a68" }}>
                  {colHead("#", { textAlign: "center" })}
                  {cols.map(c => colHead(c.l, c.t === "num" ? { textAlign: "right" } : null))}
                  {colHead("操作", { borderRight: "none", textAlign: "center" })}
                </div>

                {rows.map((r, i) => {
                  const pend = !!dirty[r.key];
                  const bgc = pend ? "#b0741420" : (i % 2 ? C.bg : "transparent");
                  return (
                    <div key={r.key} style={{ display: "grid", gridTemplateColumns: grid, borderTop: `1px solid ${C.line}`, background: bgc }}>
                      <div style={{ padding: "10px 8px", fontSize: 11, color: C.faint, textAlign: "center", borderRight: `1px solid ${C.line}` }}>{i + 1}</div>
                      {canEdit ? (
                        <>
                          {cols.map(c => <div key={c.k} style={cellBox}>{inputFor(c, r)}</div>)}
                          <div style={{ padding: "4px 8px", display: "flex", alignItems: "center", justifyContent: "center" }}>
                            <button onClick={() => delRow(r)} title="删除此行 (提交后生效)"
                              style={{ padding: "4px 10px", background: "transparent", color: "#b8433a", border: "1px solid #b8433a", borderRadius: 6, fontSize: 11, cursor: "pointer" }}>删除</button>
                          </div>
                        </>
                      ) : (
                        <>
                          {cols.map(c => (
                            <div key={c.k}
                              style={{ ...cellText, ...(c.t === "num" ? { textAlign: "right", fontWeight: 600, color: String(r[c.k] ?? "").trim() === "" ? C.faint : C.ink } : {}) }}
                              title={String(shown(c, r))}>{shown(c, r)}</div>
                          ))}
                          <div style={{ padding: "10px 8px", fontSize: 11, color: C.faint, textAlign: "center" }}>—</div>
                        </>
                      )}
                    </div>
                  );
                })}

                {rows.length === 0 && (
                  <div style={{ padding: "34px 20px", textAlign: "center", color: C.faint, fontSize: 13, borderTop: `1px solid ${C.line}` }}>
                    {storeF ? `「${storeF}」暂无记录` : `${PLATFORM_LABEL[platF] || ""}暂无记录`}{canEdit ? "，点右上「+ 新增一行」开始录入" : ""}
                  </div>
                )}

                {rows.length > 0 && (
                  <div style={{ display: "grid", gridTemplateColumns: grid, borderTop: `2px solid ${C.line}`, background: C.bg, fontSize: 12, fontWeight: 700 }}>
                    <div style={{ padding: "10px 8px" }} />
                    {cols.map((c, ci) => (
                      <div key={c.k} style={{ padding: "10px 12px", ...(c.t === "num" ? { textAlign: "right", color: C.brand } : {}) }}>
                        {ci === 0 ? <span style={{ color: C.brand }}>合计 · {rows.length} 条</span>
                          : (c.t === "num" ? sumOf(rows, c.k) : "")}
                      </div>
                    ))}
                    <div style={{ padding: "10px 8px" }} />
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}

      {/* 待提交浮条: 改动只缓存在页面, 点确认提交才输密码一次性入库 */}
      {pendingCount > 0 && !pwdOpen && (
        <div style={{ position: "fixed", left: "50%", transform: "translateX(-50%)", bottom: 26, zIndex: 110, background: C.panel, border: "1px solid #b07414", boxShadow: "0 10px 30px rgba(0,0,0,.28)", borderRadius: 10, padding: "10px 16px", display: "flex", alignItems: "center", gap: 14 }}>
          <span style={{ fontSize: 12, color: C.ink }}>
            本次已改 <b style={{ color: C.brand, fontSize: 14 }}>{pendingCount}</b> 项 · 尚未入库, 点右侧确认提交(需密码)
          </span>
          <button onClick={discardAll} style={{ padding: "6px 12px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 6, fontSize: 12, cursor: "pointer" }}>撤销全部</button>
          <button onClick={submitAll} style={{ padding: "6px 16px", background: C.brand, color: "#fff", border: "none", borderRadius: 6, fontSize: 12, cursor: "pointer", fontWeight: 600 }}>确认提交</button>
        </div>
      )}

      {/* 提交确认框: 列出全部改动 + 输密码 852963 */}
      {pwdOpen && (
        <div onClick={() => { setPwdOpen(false); setPwd(""); setPwdErr(""); }} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 120 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 22, width: 640, maxHeight: "80vh", overflow: "auto" }}>
            <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>确认提交 {pendingCount} 项改动</div>
            <div style={{ fontSize: 11, color: C.faint, marginBottom: 14 }}>核对无误后输入密码, 一次性写入数据库</div>
            <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, padding: "8px 12px", fontSize: 12, marginBottom: 14 }}>
              <div style={{ display: "flex", color: C.sub, fontSize: 11, paddingBottom: 6, borderBottom: `1px solid ${C.line}` }}>
                <span style={{ width: 52 }}>动作</span>
                <span style={{ width: 150 }}>区块</span>
                <span style={{ width: 92 }}>日期</span>
                <span style={{ flex: 1 }}>该行内容</span>
              </div>
              {removed.map(id => (
                <div key={`del-${id}`} style={{ display: "flex", padding: "5px 0", borderBottom: `1px solid ${C.line}`, color: "#b8433a" }}>
                  <span style={{ width: 52 }}>删除</span>
                  <span style={{ width: 150 }}>—</span>
                  <span style={{ width: 92 }}>—</span>
                  <span style={{ flex: 1 }}>已删除的一行 → 移除</span>
                </div>
              ))}
              {[...pendingUpd, ...pendingNew].map(r => (
                <div key={r.key} style={{ display: "flex", padding: "5px 0", borderBottom: `1px solid ${C.line}` }}>
                  <span style={{ width: 52, color: r.id ? C.sub : C.brand }}>{r.id ? "修改" : "新增"}</span>
                  <span style={{ width: 150, color: C.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{(AS_BLOCKS.find(x => x.key === r.blk) || {}).label || "—"}</span>
                  <span style={{ width: 92, color: C.ink }}>{r.rec_date || "—"}</span>
                  <span style={{ flex: 1, color: C.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={summaryOf(r)}>{summaryOf(r)}</span>
                </div>
              ))}
            </div>
            <div style={{ fontSize: 11, color: C.sub, marginBottom: 4 }}>确认密码</div>
            <input type="password" value={pwd} autoFocus
              onChange={e => { setPwd(e.target.value); setPwdErr(""); }}
              onKeyDown={e => { if (e.key === "Enter" && !saving) confirmSubmit(); if (e.key === "Escape") { setPwdOpen(false); setPwd(""); setPwdErr(""); } }}
              placeholder="输入密码"
              style={{ width: "100%", padding: "9px 12px", background: C.bg, border: `1px solid ${pwdErr ? "#b8433a" : C.line}`, borderRadius: 6, color: C.ink, fontSize: 14, marginBottom: 6 }} />
            {pwdErr && <div style={{ fontSize: 11, color: "#b8433a", marginBottom: 6 }}>{pwdErr}</div>}
            <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
              <button onClick={() => { setPwdOpen(false); setPwd(""); setPwdErr(""); }} style={{ flex: 1, padding: "9px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 13, cursor: "pointer" }}>返回继续改</button>
              <button onClick={confirmSubmit} disabled={saving} style={{ flex: 1, padding: "9px", background: C.brand, color: "#fff", border: "none", borderRadius: 8, fontSize: 13, cursor: saving ? "wait" : "pointer", fontWeight: 600, opacity: saving ? .7 : 1 }}>{saving ? "提交中…" : "确认提交"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------- 单品月度订单统计 (空骨架, 待 KK 填充) ----------------
function amazonOrderMath(rowRate) {
  const nullNum=v=>v==null||v==="";
  const isAmz = (r) => (r.platform || "amazon") === "amazon";
  // 亚马逊 FBA 赔偿（2026-12-15 接入）：按 (订单号, SKU) 匹配到的赔付净额 €（负数=冲回）；非亚马逊行恒为 0
  const REIMB_TYPE = { CustomerReturn: "客户退货赔付", Lost_Warehouse: "仓库丢失赔付", Damaged_Warehouse: "仓库损坏赔付", Reimbursement_Reversal: "赔付冲回", REVERSED: "已冲回" };
  const reimbOf = (r) => (isAmz(r) && r.reimb_amt !== null && r.reimb_amt !== undefined) ? Number(r.reimb_amt) : 0;
  const hasReimb = (r) => isAmz(r) && reimbOf(r) !== 0;
  // 每行汇率快照：库里有 fx_snapshot 用真值；否则按币种回退（GBP 绝不套 EUR 汇率）
  const amzRateOf = (r) => {
    const snap = Number(r.fx_snapshot || 0);
    if (snap > 0) return snap;
    if (String(r.region || "").toUpperCase() === "GB") return AMZ_GBP_CNY;
    return rowRate(r) || AMZ_EUR_CNY;
  };
  // VAT：平台已代扣且与反算差 ≤0.02 取实际代扣值；否则按站点税率反算；无售价留空
  const amzVatOf = (r) => {
    const ttc = Number(r.revenue_ttc || 0);
    if (!(ttc > 0)) return null;
    const reg = String(r.region || "").toUpperCase();
    const rate = r.store === "飞鸟" ? AMZ_FEINIAO_VAT : (AMZ_VAT[reg] || AMZ_VAT_DEFAULT);
    const back = Number((ttc / (1 + rate) * rate).toFixed(2));
    const actual = nullNum(r.vat_amount) ? null : Number(r.vat_amount);
    return (actual !== null && Math.abs(actual - back) <= 0.02) ? actual : back;
  };
  // 数字服务费：优先用库里真值 digital_fee（API ItemFee.DigitalServicesFee）；无真值时法国按 3%×佣金估算
  // 截图示例 −0.15 对佣金 4.35 ≈ 3.4%，用佣金做基数比「佣金+处理费」更接近；真值回写后自动覆盖
  const amzDigitalFeeOf = (r) => {
    if (!nullNum(r.digital_fee)) return Number(r.digital_fee);
    if (String(r.region || "").toUpperCase() !== "FR") return null;
    if (nullNum(r.commission_amt)) return null;
    return Number((Number(r.commission_amt) * AMZ_DIGITAL_FEE_RATE).toFixed(2));
  };
  // FBA 配送费：后台「亚马逊物流基础服务费」= API ItemFee.FBAPerUnitFulfillmentFee，库里存 service_fee
  // 取不到留空（不填 0），数据回写后自动显示真值
  const amzFbaFeeOf = (r) => nullNum(r.service_fee) ? null : Number(r.service_fee);
  // 订单级附加项：API 有真值、库里待回写。统一按【正值大小】约定（API 里是负数），取不到留空。
  // 挖自 Finances API 近3个月(3007单)，全部可挂 AmazonOrderId —— KK 2026-12-11 确认。
  const amzPosOf = (v) => nullNum(v) ? null : Math.abs(Number(v));
  const amzShippingFeeOf   = (r) => amzPosOf(r.shipping_fee);          // 运费收入 ItemCharge.ShippingCharge
  const amzShippingTaxOf   = (r) => amzPosOf(r.shipping_tax);          // 运费税 ItemCharge.ShippingTax
  const amzPromoOf         = (r) => amzPosOf(r.promo_amt);             // 促销券 Promotion
  const amzShipCbOf        = (r) => amzPosOf(r.shipping_chargeback);   // 运费返点 ItemFee.ShippingChargeback
  const amzRefundCommOf    = (r) => amzPosOf(r.refund_commission);     // 退款手续费 RefundCommission
  const amzCommRefundOf    = (r) => amzPosOf(r.commission_refund);     // 佣金退回(退款事件 Commission)
  const amzDigiRefundOf    = (r) => amzPosOf(r.digital_fee_refund);    // 数字服务费退回(退款事件 DigitalServicesFee)
  // 到手（欧元）= 含税售价 + 运费 + 运费税 − 商城预扣VAT − 佣金 − FBA配送费 − 数字服务费
  //              − 促销券 − 运费返点 − 退款手续费 + 佣金退回 + 数字服务费退回
  // 与亚马逊后台「交易详情」扣款链一致（KK 2026-12-11 确认）。销售佣金折扣/环保金无此项不计。
  // 必备三项(售价/VAT/佣金)齐才算；附加项取不到按 0（视为暂无此项），回写后本行自动精确。
  const amzNetEurOf = (r) => {
    const ttc = nullNum(r.revenue_ttc) ? null : Number(r.revenue_ttc);
    const comm = nullNum(r.commission_amt) ? null : Number(r.commission_amt);
    if (ttc === null || comm === null) return null;
    // 预扣VAT：API 回写的 vat_withheld 是真值（后台「商城预扣税」）→ 优先；
    // 未回写的行回退到 amzVatOf（反算/商品税）。两者差 ≤0.02 时一致。(KK 2026-12-11)
    const vatWh = nullNum(r.vat_withheld) ? null : Math.abs(Number(r.vat_withheld));
    const vat = vatWh !== null ? vatWh : amzVatOf(r);
    if (vat === null) return null;
    const z = (v) => v === null ? 0 : v;
    const fba = amzFbaFeeOf(r);
    const digi = amzDigitalFeeOf(r);
    return Number((
      ttc
      + z(amzShippingFeeOf(r)) + z(amzShippingTaxOf(r))
      - Math.abs(vat) - Math.abs(comm)
      - z(fba === null ? null : Math.abs(fba))
      - z(digi === null ? null : Math.abs(digi))
      - z(amzPromoOf(r)) - z(amzShipCbOf(r)) - z(amzRefundCommOf(r))
      + z(amzCommRefundOf(r)) + z(amzDigiRefundOf(r))
    ).toFixed(2));
  };
  // 到手¥ = 到手(€) × 汇率快照（不是含税售价 × 7.2）；到手为空则留空
  const amzConvOf = (r) => {
    const net = amzNetEurOf(r);
    return net === null ? null : Number((net * amzRateOf(r)).toFixed(2));
  };
  // 毛利¥ = (到手€ − 退款€) × 汇率 − 到仓价¥（单件到仓 × 数量）
  // 到手改用 amzNetEurOf（后台扣款链算出），不再依赖库里全空的 net_revenue 字段 ——
  //   这样即使「交易一览」未回写，只要售价/VAT/佣金在库（当前都有），毛利就能算出来。
  // 退款是欧元（交易一览），乘汇率变人民币；landed_cost 库里已是【人民币单件到仓】，不再乘汇率。
  // 到手或到仓为空 → 整行为空（不填 0）；退款无记录视为 0（无退款≠取不到）
  // 退款件的货值承担（KK 2026-12-11）：
  //   可售   → 货退回可再卖，货值冲回 → 只按「未退的件数」算成本
  //   不可售 → 全损，整单成本照扣（卖出没退的 + 退回来废掉的）
  //   待核   → 保守先按整单成本扣，运营核完自动改
  // 仅明确可售且无未退回标记的件数冲回成本。
  const amzCostQtyOf = r => Number(r.qty??1)-refundInfo(r).restored;
  const amzGpOf = (r) => {
    // KK 2026-12-15：FBA 配送费还没出（service_fee 为空）→ 毛利/毛利率先空着，不统计。
    // 缺 FBA 费按 0 算会把毛利虚高，等 SP-API 财务事件回写后自动恢复真值；
    // 「到手」列仍按原扣款链显示（只空毛利/毛利率两列）。
    if (amzFbaFeeOf(r) === null) return null;
    const net = amzNetEurOf(r);
    if (net === null || nullNum(r.landed_cost)) return null;
    if(refundInfo(r).refunded && nullNum(r.refund_amt)) return null;
    const refund = Math.abs(Number(r.refund_amt||0));
    const rate = amzRateOf(r);
    // 亚马逊 FBA 赔偿（如客户退货赔付）计入该行毛利，冲减退款损失（KK 2026-12-15）
    return Number(((net - refund) * rate
      + reimbOf(r) * rate
      - Number(r.landed_cost) * amzCostQtyOf(r)).toFixed(2));
  };
  // 毛利率分母固定「含税售价 × 汇率快照」，不跟到手¥走
  const amzGmOf = (r) => {
    if(refundInfo(r).partial)return null;
    const g = amzGpOf(r);
    const base = Number(r.revenue_ttc || 0) * amzRateOf(r);
    return (g === null || !(base > 0)) ? null : g / base;
  };
  return { isAmz, REIMB_TYPE, reimbOf, hasReimb, amzRateOf, amzVatOf, amzDigitalFeeOf, amzFbaFeeOf, amzPosOf, amzShippingFeeOf, amzShippingTaxOf, amzPromoOf, amzShipCbOf, amzRefundCommOf, amzCommRefundOf, amzDigiRefundOf, amzNetEurOf, amzConvOf, amzCostQtyOf, amzGpOf, amzGmOf };
}

function OrderSummary() {
  // 三个筛选框 + 日期周期 — KK 2026-11-26
  const [plat, setPlat] = useState("");
  const [account, setAccount] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [ads,setAds] = useState({items:[],latest:{}});
  const [rows, setRows] = useState([]);
  const [cnMap, setCnMap] = useState({});
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState("");
  const [sortKey, setSortKey] = useState("sales");   // 排序栏：默认按销售量 — KK 2026-12-16
  const [sortAsc, setSortAsc] = useState(false);     // 默认降序
  useEffect(() => {
    let alive = true;
    // 分页拉全量（KK 2026-12-15）：原来 select().limit(5000) 单次请求，
    // 但 PostgREST 单次硬上限 1000 → 4729 行只回来 1000 行，账面销量/营业额被截掉 3/4
    const fetchAll = async (table, cols) => {
      const PAGE = 1000, all = [];
      for (let off = 0; ; off += PAGE) {
        const { data, error } = await supabase.from(table).select(cols)
          .order("id", { ascending: true }).range(off, off + PAGE - 1);
        if (error) throw error;
        const part = data || [];
        all.push(...part);
        if (part.length < PAGE) break;
      }
      return all;
    };
    async function readPages(table,columns,sort) {
      const all=[];
      for(let i=0;;i+=1000){
        let q=supabase.from(table).select(columns);
        for(const key of sort) q=q.order(key);
        const {data}=await q.range(i,i+999).throwOnError();
        all.push(...data);
        if(data.length<1000) return all;
      }
    }
    (async () => {
      const [orRows, ivRows, fxRows, live, history, keys, weekly, checks] = await Promise.all([
        fetchAll("order_records", "order_date,order_no,store,platform,plat_sku,sku,product,qty,refund,refund_amt,refund_date,revenue_ttc,converted,net_revenue,gross_profit,pnl_exclude,revenue_ht,commission_amt,promo_amt,eco_tax,landed_cost,refund_shipped,refund_saleable,refund_reason,ext_ref,region,fx_snapshot,vat_amount,vat_withheld,digital_fee,service_fee,shipping_fee,shipping_tax,shipping_chargeback,refund_commission,commission_refund,digital_fee_refund,refund_qty,reimb_amt"),
        fetchAll("inventory", "sku,product_name,platform,fbc_fee_std,asin,store"),
        supabase.from("fx_rates").select("month,rate").throwOnError(),
        readPages("item_profit_ads", "*", ["pid","period"]),
        readPages("item_profit_history", "*", ["store","asin","week_start"]),
        fetchAll("product_keys","platform,sku,asin"),
        fetchAll("ad_weekly_history","platform,report_type,report_day,campaign,period_start,period_end,currency,spend"),
        readPages("item_order_coverage","platform,store,business_day",["platform","store","business_day"]).catch(()=>null),
      ]);
      const rates = new Map((fxRows.data || []).map(r=>[String(r.month).slice(0,7), Number(r.rate)]));
      const fees = estimateOrders(orRows,priceMap(ivRows));
      const rowRate=r=>rates.get(String(r.order_date).slice(0,7))||7.2;
      const {amzGpOf,amzRateOf,amzVatOf,isAmz}=amazonOrderMath(rowRate);
      for (const r of orRows) {
        r.rate=isAmz(r)?amzRateOf(r):r.platform==="cdiscount"&&+r.net_revenue>0&&+r.converted>0?+r.converted/+r.net_revenue:rowRate(r);
        if(isAmz(r)) {
          r.gross_profit=amzGpOf(r);
          r.estimated=!(+r.fx_snapshot>0)||r.vat_amount==null||+r.vat_amount!==amzVatOf(r)||
            (r.region==='FR'&&r.digital_fee==null)||(refundInfo(r).refunded&&r.refund_saleable==null);
        } else if(refundInfo(r).partial) { r.gross_profit=null; continue; }
        if(r.platform==="manomano") r.gross_profit=orderProfit(r,rowRate(r),fees.get(r)||0);
      }
      if (!alive) return;
      const ads=prepareAds({live,history,keys,weekly},orRows,rates,AMZ_GBP_CNY);
      ads.verified=verifiedDays(checks||[]);
      ads.checksFailed=!checks;
      ads.lookup=productIndex(orRows,ivRows,keys,history,ads.items);
      setAds(ads);
      const m = {};
      ivRows.forEach(r => { if (r.sku && r.product_name) m[r.sku] = r.product_name; });
      setCnMap(m); setRows(orRows); setLoaded(true);
    })().catch(e=>{if(alive)setErr(e.message||String(e))});
    return () => { alive = false; };
  }, []);

  const [query,setQuery]=useState("");
  const accounts=plat?PLAT_ACCOUNTS[plat]||[]:[...new Set(Object.values(PLAT_ACCOUNTS).flat())];
  const isRef = r => refundInfo(r).refunded;
  const period = fromDate || toDate ? `${fromDate || "不限"} ~ ${toDate || "不限"}` : "全部日期";
  const scope = `${PLATFORM_LABEL[plat] || "全部平台"} / ${account || "全部账号"} / ${period}`;

  // 按平台 / 账号 / 日期周期过滤；老数据无 platform 视为亚马逊
  // 直发单（Seller 模式）SKU 与真实商品不符，已整体剔出核算 — KK 2026-12-07
  const view = rows.filter(r => {
    if (r.pnl_exclude) return false;
    // FBA 移除/移仓单（S01-/S02-/S03- 等非数字订单号）不是真实出售，与订单明细页一致剔出 — KK 2026-12-15
    if ((r.platform || "amazon") === "amazon" && r.order_no && !/^\d/.test(String(r.order_no))) return false;
    if (plat && (r.platform || "amazon") !== plat) return false;
    if (account && (r.store || "") !== account) return false;
    const day = String(r.order_date || "").slice(0, 10);
    if (fromDate && day < fromDate) return false;
    if (toDate && day > toDate) return false;
    return true;
  });
  const bySku=summarize(view,ads,plat,account,fromDate,toDate,cnMap);
  const net = displayProfit;

  const retRate = (returns, sales) => (returns + sales) > 0 ? returns / (returns + sales) : null;
  // 排序栏（KK 2026-12-16）：按所选列的数值排序，比例列用计算值；null 恒沉底
  const sortVal = (x) => {
    switch (sortKey) {
      case "name": return x.name;
      case "sales": return x.sales;
      case "returns": return x.returns;
      case "retRate": return retRate(x.returns, x.sales);
      case "revenue": return x.revenue;
      case "gp": return x.gp;
      case "gm": return grossRate(x);
      case "ad": return x.ad;
      case "net": return net(x);
      case "npm": return displayRate(x);
      default: return x.sales;
    }
  };
  const list = Object.values(bySku).filter(x=>matchesProduct(x,query,ads.lookup)).sort((a, b) => {
    const va = sortVal(a), vb = sortVal(b);
    if (va === null || va === undefined) return 1;
    if (vb === null || vb === undefined) return -1;
    let d = 0;
    if (typeof va === "string" || typeof vb === "string") d = String(va).localeCompare(String(vb));
    else d = va - vb;
    if (d === 0) d = b.sales - a.sales || b.revenue - a.revenue; // 同值回落到销量/营业额
    return sortAsc ? d : -d;
  });
  const total = list.reduce((t, x) => ({ sales: t.sales + x.sales, returns: t.returns + x.returns,
    revenue: t.revenue + x.revenue, gp: t.gp + x.gp, ad: t.ad + x.ad }), { sales: 0, returns: 0, revenue: 0, gp: 0, ad: 0 });
  total.pending=list.reduce((n,x)=>n+x.pending,0);
  total.zeroVerified=list.length>0&&list.every(x=>x.zeroVerified);
  total.settled=list.reduce((n,x)=>n+x.settled,0);
  total.rateProfit=list.reduce((n,x)=>n+x.rateProfit,0);
  total.excluded=list.reduce((n,x)=>n+x.excluded,0);
  total.noAdRecord=list.length>0&&list.every(x=>x.noAdRecord);
  total.base=list.reduce((n,x)=>n+x.base,0);
  const unlinked=list.filter(x=>x.noStore).reduce((n,x)=>n+x.ad,0);
  total.noStore=unlinked>0;
  total.days={size:list.some(x=>x.days.size)};
  const incomplete=list.filter(x=>x.missing).length;
  const mixed=list.filter(x=>x.mixed).reduce((n,x)=>n+x.ad,0);
  // 跨月退款提示 (KK 2026-12-11 定「保持追溯」口径)：
  // 退款信息回写原订单行，order_date 不动 → 退货数与退款损失都算在订单发生月，
  // 退款月不再重复计一笔。跨月的部分要让看表的人知道「这个月的数会被下个月改写」。
  const mon = (v) => String(v || "").slice(0, 7);
  const visible=new Set(list.map(x=>x.key));
  const xRef = view.filter(r => visible.has([r.platform||"amazon",r.store,r.plat_sku||r.sku||"(无SKU)"].join("|")) && isRef(r) && mon(r.refund_date) && mon(r.order_date) && mon(r.refund_date) !== mon(r.order_date));
  const xRefByPair = {};
  xRef.forEach(r => {
    const k = `${mon(r.order_date)} → ${mon(r.refund_date)}`;
    const o = xRefByPair[k] || (xRefByPair[k] = { n: 0, amt: 0 });
    o.n++; o.amt += Number(r.refund_amt || 0);
  });
  const xRefTip = Object.keys(xRefByPair).sort().map(k =>
    `${k}  ${xRefByPair[k].n} 单 €${xRefByPair[k].amt.toFixed(2)}`).join("\n");
  const yuan = (v) => v==null?"—":(v < 0 ? "-¥" : "¥") + Math.abs(v).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pct = (v) => v === null ? "—" : (v * 100).toFixed(2) + "%";

  const [info,setInfo]=useState(false);
  const reset=()=>{setQuery("");setPlat("");setAccount("");setFromDate("");setToDate("");setSortKey("sales");setSortAsc(false)};
  const columns=[["name","商品 / SKU"],["sales","销量"],["returns","退款件数"],["retRate","退款率"],["revenue","已知营业额"],["gp","毛利"],["gm","毛利率"],["ad","广告费"],["net","广告后利润"],["npm","广告后利润率"]];
  const profitText=x=>net(x)==null?"待核":x.noAdRecord?grossText(x):(x.estimated?"暂估 ":"实算 ")+yuan(net(x));
  const grossText=x=>x.zeroVerified?yuan(0):!x.settled?"待核":(x.pending?"小计 ":x.grossEstimated?"暂估 ":"")+yuan(x.gp);
  total.missing=incomplete>0||list.some(x=>net(x)==null);
  total.review=list.some(x=>x.review);
  total.unknownQty=list.some(x=>x.unknownQty);
  total.grossEstimated=list.some(x=>x.grossEstimated);
  total.estimated=list.some(x=>x.estimated||x.noAdRecord);
  total.missing ||= !total.noAdRecord && total.review;
  total.note="毛利率按可核算的已结算订单加权计算";
  const summary=total;
  const kpis=[
    ["已知营业额",yuan(total.revenue),total.unknownQty?"退款件数待核":total.sales+" 件销量 · "+total.returns+" 件退款"],
    ["产品毛利",grossText(total),"毛利率 "+pct(grossRate(total)),total.gp],
    ["广告费",total.days.size?yuan(total.ad):total.noAdRecord?"无记录":"—",mixed?"含混投 "+yuan(mixed):total.noAdRecord?"未匹配广告，按毛利展示":"按报表覆盖日期计算"],
    ["广告后利润",profitText(summary),total.noAdRecord?"本期无广告记录，按毛利展示":unlinked?"有店铺缺订单数据":"已结算毛利减广告费",net(total)],
    ["广告后利润率",pct(displayRate(total)),"按已结算营业额计算",net(total)]
  ];
  return <div className="adx itemSummary">
    <style>{ADX_CSS}</style>
    <style>{`
      .itemSummary .tools input[type=search]{flex:1 1 280px}
      .itemSummary .totals{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(205px,100%),1fr));gap:12px;margin-bottom:14px}
      .itemSummary .tile strong{display:block;overflow-wrap:anywhere}
      .itemSummary :is(td,th):not(:first-child){text-align:right}
      .itemSummary :is(td,th):first-child{width:21%;min-width:210px;max-width:350px;white-space:normal;overflow-wrap:anywhere}
      .itemSummary .scroll th button{border:0;background:transparent;color:white;font:inherit;padding:0;min-height:24px}
      .itemSummary .scroll th button:hover{text-decoration:underline}
      .itemSummary tbody tr:hover td{background:#edf9f7}
      .itemSummary .sum td{background:#e9f3fa;font-weight:700}
      .itemSummary .loss{color:#b52f24}
      .itemSummary .status{color:#94520c;background:#fff5e4;border-radius:7px;padding:9px 12px;margin-bottom:12px}
    `}</style>
    <section>
      <div className="bar">
        <select className="plat" aria-label="平台" value={plat} onChange={e=>{setPlat(e.target.value);setAccount("")}}>
          <option value="">全部平台</option>{PLATFORMS.map(p=><option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
        <h1>单品利润统计</h1><div className="push"/>
        {Object.entries(ads.latest).filter(([p])=>!plat||p===plat).map(([p,d])=><span className={"tag"+(toDate>d?" warm":"")} key={p}>{PLATFORM_LABEL[p]||p} 广告至 {d}</span>)}
        <button aria-expanded={info} onClick={()=>setInfo(!info)}>{info?"收起说明":"核算说明"}</button>
      </div>
      <div className="tools">
        <select aria-label="店铺" value={account} onChange={e=>setAccount(e.target.value)}>
          <option value="">全部店铺</option>{accounts.map(a=><option key={a}>{a}</option>)}
        </select>
        <input type="search" aria-label="搜索商品" value={query} onChange={e=>setQuery(e.target.value)} placeholder="搜索商品名、型号、SKU 或 ASIN"/>
        <span>下单日期</span>
        <input type="date" aria-label="起始日期" value={fromDate} max={toDate||undefined} onChange={e=>setFromDate(e.target.value)}/>至
        <input type="date" aria-label="截止日期" value={toDate} min={fromDate||undefined} onChange={e=>setToDate(e.target.value)}/>
        <button onClick={reset}>重置</button>
      </div>
      {info&&<div className="tools">本期无匹配广告记录时，广告后利润及利润率沿用毛利和毛利率。未匹配不代表已核实零花费。毛利率按可核算订单的毛利合计除以对应营业额，未结算或金额无法拆分的行不参与。按下单日统计，退款追溯原单，可售退回按订单页计算。退款件数与实物回仓分开，部分退款缺含税拆分时不计入已知营业额及毛利率。核对期内无订单且广告完整可归属时，广告后利润为负广告费，利润率不计算。广告优先日报，周报按覆盖天数暂估。英镑暂按 ¥{AMZ_GBP_CNY} 折算。毛利只含已结算订单，利润率以已结算营业额为分母。混投费用单列，已匹配广告但覆盖不全时广告后利润待核。点击表头可排序。</div>}
    </section>
    {err?<section className="loss">数据读取失败　{err}</section>:!loaded?<section>正在读取订单和广告…</section>:<>
      <div className="totals">{kpis.map(([label,value,hint,n])=><div className="tile" key={label}><div className="label"><i className="dot"/>{label}</div><strong className={n<0?"loss":""}>{value}</strong><small>{hint}</small></div>)}</div>
      <section>
        {ads.checksFailed&&<div className="status">暂时无法核对订单完整性，零销量广告利润待核。</div>}
        {(incomplete>0||total.excluded>0||total.pending>0||unlinked>0||ads.limited&&plat!=="amazon"&&plat!=="manomano"||Object.entries(ads.latest).some(([p,d])=>(!plat||plat===p)&&toDate>d))&&
        <div className="status">{[
          ...Object.entries(ads.latest).filter(([p,d])=>(!plat||plat===p)&&toDate>d).map(([p,d])=>(PLATFORM_LABEL[p]||p)+" 广告未覆盖至所选截止日"),
          incomplete>0&&incomplete+" 项订单或广告覆盖待核",total.pending>0&&total.pending+" 行订单待结算",total.excluded>0&&total.excluded+" 行退款或售价待核，未计入毛利率",
          unlinked>0&&yuan(unlinked)+" 广告缺店铺订单数据，暂不显示合计利润",
          ads.limited&&(!plat||plat==="cdiscount")&&"CD 未读取到历史活动明细"
        ].filter(Boolean).join("　·　")}　* 利润仅供参考</div>}
        <div className="bar" style={{marginBottom:12}}><h2>商品明细</h2><span className="tag">{list.length} 项</span>
          {xRef.length>0&&<span title={xRefTip}>跨月退款 {xRef.length} 行，已追溯</span>}
          <span className="push">{scope}　·　人民币</span>
          <select aria-label="排序字段" value={sortKey} onChange={e=>setSortKey(e.target.value)}>{columns.map(([k,l])=><option key={k} value={k}>{l}</option>)}</select>
          <button onClick={()=>setSortAsc(!sortAsc)}>{sortAsc?"↑ 升序":"↓ 降序"}</button>
        </div>
        {!list.length?<div style={{textAlign:"center",padding:32}}>没有匹配的商品　<button onClick={reset}>清除筛选</button></div>:
        <div className="scroll"><table><thead><tr>{columns.map(([k,l])=><th key={k} aria-sort={sortKey===k?(sortAsc?"ascending":"descending"):"none"}><button onClick={()=>{setSortKey(k);setSortAsc(k===sortKey?!sortAsc:k==="name")}}>{l}{sortKey===k?(sortAsc?" ↑":" ↓"):""}</button></th>)}</tr></thead>
        <tbody>{[summary,...list].map(x=><tr key={x.key||"sum"} className={x===summary?"sum":""}>
          <td title={x.note}>{x===summary?"筛选合计":<><b style={{color:"#00796e"}}>{x.name}</b><small>{x.sku} · {x.store}{x.zeroVerified?" · 零销量已核":""}{x.noStore?" · 缺订单源":x.mixed?" · 混投":""}{x.pending?" · 待结算":""}</small></>}</td>
          <td>{x.unknownQty?"待核":x.sales}</td><td>{x.unknownQty?"待核":x.returns}</td><td>{x.unknownQty?"—":pct(retRate(x.returns,x.sales))}</td><td>{yuan(x.revenue)}</td>
          <td className={x.gp<0?"loss":""}>{grossText(x)}</td><td title={"计入毛利率的毛利 "+yuan(x.rateProfit)+" / 营业额 "+yuan(x.base)+"，排除 "+(x.pending+x.excluded)+" 行"} className={grossRate(x)<0?"loss":""}>{pct(grossRate(x))}</td>
          <td title={x.note}>{x.days.size?yuan(x.ad):x.noAdRecord?"无记录":"—"}</td><td className={net(x)<0?"loss":""}><b>{profitText(x)}</b></td>
          <td className={displayRate(x)<0?"loss":""}>{pct(displayRate(x))}</td>
        </tr>)}</tbody></table></div>}
      </section>
    </>}
  </div>;

}

// ---------------- 订单记录 (按 KK 2026-09-17 Excel「订单统计」表头) ----------------
// 列: 序号 / 日期 / 订单号 / 地区 / 名字 / 产品 / sku / 到仓价 / 售价 / 到手营业额 / 折合 / 毛利润 / 毛利率 / 邮件 / 索评 / 退款
// 数据源: 表 order_records (Excel 导入: node scripts/import-orders.mjs <文件>)
function OrderRecords() {
  const [rows, setRows] = useState([]);
  const [err, setErr] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [fPlat, setFPlat] = useState("");      // 平台筛选: "" = 全部
  const [fStore, setFStore] = useState("");    // 店铺筛选: "" = 全部店铺
  const [fMonth, setFMonth] = useState("");    // 月份筛选: "" = 全部月份 (KK 2026-11-25: 全量订单跨两年, 要能按周期看)
  const [fFrom, setFFrom] = useState("");      // 起始日期 YYYY-MM-DD — KK 2026-11-25 加时间筛选框
  const [fTo, setFTo] = useState("");          // 截止日期
  // 退款可售核实：给运营开的人工调整权限 (KK 2026-11-25)
  const [ocRole, setOcRole] = useState(null);
  const [showRefAudit, setShowRefAudit] = useState(false);
  const [refDraft, setRefDraft] = useState({});   // {rowId: true(可售)/false(不可售)}
  // 退款核实默认只看待核实：已核过的不占屏，运营点开就是待办清单 (KK 2026-11-26)
  const [refOnlyPend, setRefOnlyPend] = useState(true);
  const [refSaving, setRefSaving] = useState(false);
  // 退款类三项（退款手续费 / 佣金退回 / 数服费退回）平时几乎全是 0.00，
  // 常驻占三列会把表撑宽、把「是否可售」挤到最右边 → 默认收起，上方小三角点开才展开 (KK 2026-12-11)
  const [showRefFee, setShowRefFee] = useState(false);
  // 中间这一整段财务明细（VAT / 去税收入 / 运费 / 运费税 / 佣金 / FBA配送费 / 数字服务费 / 促销券 / 运费返点）
  // 看总数时并不需要逐列，默认收起成一组，上方三角点开 — KK 2026-12-11
  const [showFeeDetail, setShowFeeDetail] = useState(false);
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data && data.user) setOcRole(getUserRole(data.user.email || ""));
    });
  }, []);
  // 可改退款是否可售的：管理员 + 成都·推广(诗琪) — KK 2026-11-25 定（运营侧判断货能不能再卖）
  const canAuditRefund = ocRole === "admin" || ocRole === "cd_promotion";
  // 分页拉全量（KK 2026-12-11）：原来 limit(3000) 把 4183 单截掉最早的 1183 单，
  // 页面最早只到 10-01（筛选店铺后更像停在 11-23），9 月的单根本不显示。
  // PostgREST 单次硬上限 1000 → 每页 1000 循环 offset 累加，直到取完，9 月起全部可见。
  const loadRows = async () => {
    const PAGE = 1000, all = [];
    for (let off = 0; ; off += PAGE) {
      const { data, error } = await supabase.from("order_records").select("*")
        .order("order_date", { ascending: false }).range(off, off + PAGE - 1);
      if (error) { setErr(error.message); setRows([]); setLoaded(true); return; }
      const part = data || [];
      all.push(...part);
      if (part.length < PAGE) break;   // 最后一页，取完了
    }
    setRows(all); setErr(""); setLoaded(true);
  };
  useEffect(() => { loadRows(); }, []);
  // CD 产品中文名映射：平台SKU → 我们自己的中文命名（主数据存在 inventory.product_name，库存页维护）
  // 订单只负责显示中文名，平台SKU / 内部编码都不显示 — KK 2026-11-26
  // 汇率按月各自记录在 fx_rates → 退款核实必须用订单所属月份的汇率，不能写死 —
  // KK 2026-11-30：1-6 月改 7.7、7 月起 7.2，写死会把上半年退款损失算回 7.2
  const [fxMap, setFxMap] = useState({});
  useEffect(() => {
    supabase.from("fx_rates").select("month,rate").limit(200)
      .then(({ data }) => {
        const m = {};
        (data || []).forEach(r => { const k = String(r.month || "").slice(0, 7); if (k) m[k] = Number(r.rate) || 0; });
        setFxMap(m);
      });
  }, []);
  const [cnMap, setCnMap] = useState({});
  useEffect(() => {
    supabase.from("inventory").select("sku,product_name").eq("platform", "cdiscount").limit(5000)
      .then(({ data }) => {
        const m = {};
        (data || []).forEach(r => { if (r.product_name) m[r.sku] = r.product_name; });
        setCnMap(m);
      });
  }, []);
  // 平台 → 该平台下的店铺 (KK 2026-11-25: 三个平台, 店铺名按系统现有口径生成)
  // ManoMano 只有一个店, 店名就叫「飞鸟」(与亚马逊那家飞鸟同名, 分平台各算各的) — KK 2026-12-11 定
  const PLAT_STORES = PLAT_ACCOUNTS;   // 全局唯一口径 — KK 2026-11-26
  // KK 2026-11-25: 必须先选平台才出店铺, 不再混成一个总表
  const storeOpts = PLAT_STORES[fPlat] || [];
  // 同名店铺跨平台时 → 下拉里带平台名区分, 值仍是店铺名
  const storeLabel = (s) => {
    const dup = Object.entries(PLAT_STORES).some(([k, arr]) => k !== fPlat && arr.includes(s));
    return dup ? `${s}（${PLATFORM_LABEL[fPlat] || fPlat}）` : s;
  };
  const view = rows.filter(r => {
    if (r.pnl_exclude) return false;               // 直发单已剔出核算 — KK 2026-12-07
    const p = r.platform || "amazon";              // 老数据没有 platform, 一律视为亚马逊
    if (fPlat && p !== fPlat) return false;
    // FBA 移除/移仓单（S01-/S02-/S03- 等非数字订单号）不是真实出售，一律不显示 (KK 2026-12-11)
    if (p === "amazon" && r.order_no && !/^\d/.test(String(r.order_no))) return false;
    if (fStore && (r.store || "") !== fStore) return false;
    const day = String(r.order_date || "").slice(0, 10);   // YYYY-MM-DD
    if (fMonth && day.slice(0, 7) !== fMonth) return false;
    if (fFrom && day < fFrom) return false;
    if (fTo && day > fTo) return false;
    return true;
  });
  // 可选月份（新的在前）；一个订单可能多行，订单数按 order_no 去重
  const monthOpts = Array.from(new Set(rows.map(r => String(r.order_date || "").slice(0, 7)).filter(Boolean))).sort().reverse();
  const nOrders = new Set(view.map(r => r.order_no || r.ext_ref)).size;
  const nSkus = new Set(view.map(r => r.plat_sku || r.sku).filter(Boolean)).size;
  const [manoRates,setManoRates] = useState(null);
  useEffect(()=>{
    let active=true;
    supabase.from("inventory").select("sku,platform,fbc_fee_std").eq("platform","manomano")
      .order("id").then(({data,error})=>{
        if (!active) return;
        if(error) setErr("Mano 配送标准读取失败，暂用默认估价：" + error.message);
        else setManoRates(priceMap(data || []));
      });
    return ()=>{active=false};
  },[]);
  const estimates = useMemo(()=>estimateOrders(rows,manoRates ?? new Map()),[rows,manoRates]);
  const delivery = r => estimates.get(r) || 0;
  const isMano = (r) => (r.platform || "") === "manomano";
  const nullNum = (v) => v === null || v === undefined || v === "";
  const rowRate = (r) => fxMap[String(r.order_date || "").slice(0, 7)] || 7.2;
  const netEurOf = r => isMano(r) ? Number((beforeDelivery(r)-delivery(r)).toFixed(2)) : Number(r.net_revenue || 0);
  const convOf = (r) => isMano(r)
    ? Number((netEurOf(r) * rowRate(r)).toFixed(2))
    : Number(r.converted || 0);
  // 毛利 = 到手¥ − 到仓价¥ × 数量
  //   Mano 一律现场按扣费链重算，不读库里的 gross_profit —— 库里历史行可能还是
  //   「佣金 15%、没扣券/环保金」时代的旧值，读了会把早就该改的数再显示一遍 (KK 2026-12-11)
  const gpOf = (r) => {
    if (isAmz(r)) return amzGpOf(r);   // 亚马逊走新口径，取不到留空
    if (refundInfo(r).partial) return null;
    if (isMano(r)) return orderProfit(r,rowRate(r),delivery(r));
    if (!nullNum(r.gross_profit)) return Number(r.gross_profit);
    return null;
  };
  // 毛利率唯一口径：【含税】分母 = 客户实付 revenue_ttc（税局按交易额计税，含税才对得上账单）
  // 汇率用【该行自己的实际折算率】converted/net_revenue，不用 fx_rates 表 ——
  //   因为 fx_rates 后来补录过（1-6月改 7.7），但订单当年是按 7.2 折算的，
  //   两边不一致会让「毛利按7.2、营业额按7.7」，毛利率被凭空压低 6.5% — KK 2026-12-07
  // 全站所有页面/行/合计都必须调这一个函数，不再读写库里的 gross_margin 字段
  const gmOf = (r) => {
    if (isAmz(r)) return amzGmOf(r);
    const g = gpOf(r);
    const net = Number(r.net_revenue || 0), conv = Number(r.converted || 0);
    const rate = (net > 0 && conv > 0) ? conv / net : rowRate(r);
    const base = Number(r.revenue_ttc || 0) * rate;
    return (g === null || !(base > 0)) ? null : g / base;
  };
  // ===== 亚马逊新口径（订单记录改造说明 2026-12-11 KK 定）=====
  // 只作用于 platform=amazon；老数据无 platform 字段也视为亚马逊，与上方 view 过滤一致。
  // CD / Mano 继续走原 gpOf/gmOf，口径不动。
  const { isAmz, REIMB_TYPE, reimbOf, hasReimb, amzRateOf, amzVatOf, amzDigitalFeeOf, amzFbaFeeOf, amzPosOf, amzShippingFeeOf, amzShippingTaxOf, amzPromoOf, amzShipCbOf, amzRefundCommOf, amzCommRefundOf, amzDigiRefundOf, amzNetEurOf, amzConvOf, amzCostQtyOf, amzGpOf, amzGmOf } = amazonOrderMath(rowRate);
  // 列宽总预算约 1420px — 财务口径的合计值最长 11 个字符(¥134,454.79)，按合计值定宽才不会挤成一团
  // 文字型三列（订单号/产品/sku）用 minmax + fr，宽屏自动吃掉余量，窄屏也不会撑破
  // 退款类三项：平时几乎全是 0.00 / —，单独成组默认收起，展开时接在「是否可售」之后
  // 原来它们挤在佣金那一片中间，把「是否可售」顶到最右边，翻表要一路拖 (KK 2026-12-11)
  const OC_REF_FEE = [
    { k: "refund_commission", l: "退款手续费", w: 72, t: "eur", tip: "退款时扣的佣金手续费 — 取 RefundCommission；未回写前显示 —" },
    { k: "commission_refund", l: "佣金退回", w: 66, t: "eur", tip: "退款时退还的佣金 — 取退款事件 Commission；未回写前显示 —" },
    { k: "digital_fee_refund", l: "数服费退回", w: 72, t: "eur", tip: "退款时退还的数字服务费 — 取退款事件 DigitalServicesFee；未回写前显示 —" },
    // FBA 赔偿（物流赔付）放退款类费用组最后一项 — KK 2026-12-15
    { k: "reimb_amt", l: "FBA赔偿", w: 78, t: "eur", tip: "亚马逊 FBA 物流赔付：客户退货赔付 / 仓库丢失 / 仓库损坏，已扣冲回 — 来自 FBA 赔偿报告，按订单号+SKU 匹配到订单；按行汇率冲减退款损失并计入毛利" },
  ];
  // 财务明细整组（VAT → 运费返点）：看着像一条账单链，逐列摆出来太占宽，
  // 收成一组默认隐藏，点顶部三角展开 — KK 2026-12-11
  // 平台扣费链按平台各自的账期规则摆：左→右就是「客户付了多少 → 平台扣了哪些 → 最后到手」
  const pendingFreight = manoRates ? [...new Set(view
    .filter(r => estimates.has(r) && !manoRates.has(manoSku(r)))
    .map(r => manoSku(r) || r.order_no || "SKU 缺失"))] : [];
  const isManoView = view.some(r => (r.platform || "amazon") === "manomano");
  const OC_FEE_DETAIL = [
    { k: "vat_amount", l: "VAT", w: 72, t: "eur", tip: "售价里含的 VAT — 亚马逊按站点税率拆出；ManoMano 法国 20%" },
    { k: "revenue_ht", l: "去税收入", w: 78, t: "eur", tip: "去税收入 = 含税售价 ÷ (1+VAT率)，即客户付的钱里属于你的净销售额（券还没扣）" },
    // 运费收入项：客户支付的运费+运费税（API ItemCharge.ShippingCharge/ShippingTax / Mano products[].shipping_price）
    ...(view.some(isAmz) ? [{ k: "shipping_fee", l: "运费", w: 60, t: "eur", tip: "客户支付运费 — 取 ItemCharge.ShippingCharge；未回写前显示 —" }] : []),
    ...(isManoView ? [{ k: "shipping_fee", l: "买家运费", w: 80, t: "eur", tip: "客户支付运费 — Mano API products[].sum_shipping_price，通常包邮为 0" }] : []),
    // Mano 的卖家券：API seller_discount(含税)，先冲减成交额、再作为佣金计费基数的扣减项
    ...(isManoView ? [{ k: "promo_amt", l: "卖家券", w: 66, t: "eur", tip: "卖家自己出的券 — Mano API seller_discount ÷ 1.2（不含税）；先冲减成交额，佣金按券后金额计" }] : []),
    ...(view.some(isAmz) ? [{ k: "shipping_tax", l: "运费税", w: 62, t: "eur", tip: "运费对应税费 — 取 ItemCharge.ShippingTax；未回写前显示 —" }] : []),
    // 佣金 / FBA配送费 / 数字服务费：亚马逊后台「交易详情」的平台扣费 (KK 2026-12-11)
    // FBA配送费=后台「亚马逊物流基础服务费」(API ItemFee.FBAPerUnitFulfillmentFee)，仅亚马逊显示
    { k: "commission_amt", l: "佣金", w: 72, t: "eur", tip: "ManoMano = 计佣基数(去税收入 − 卖家券)×20%，与后台台账逐单核对一致；CD 取接口真值；亚马逊=商品价格的销售佣金" },
    // 环保金(生态贡献金)：ManoMano 后台台账 ECO_CONTRIBUTION €0.53/件；CD = 账单「生产者延伸费」(D3E / Eco Emballage)
    //   KK 2026-12-12：CD 这行要有 —— 12-11 做 Mano 折叠栏时按「亚马逊库里全空」一刀切关掉，CD 被连坐，补回
    ...(isManoView || view.some(r => (r.platform || "amazon") === "cdiscount")
      ? [{ k: "eco_tax", l: "环保金", w: 60, t: "eur", tip: isManoView
          ? "生态贡献金 — ManoMano 台账 ECO_CONTRIBUTION_VAT_EXCL；API 不返回，按品类定额 €0.53/件"
          : "环保金/生产者延伸费 — CD 账单 Facture service (D3E / Eco Emballage)，按单归集；库里 42 单有值" }]
      : []),
    ...(view.some(isAmz) ? [{ k: "service_fee", l: "FBA配送费", w: 76, t: "eur", tip: "后台「亚马逊物流基础服务费」— 取 ItemFee.FBAPerUnitFulfillmentFee 真值；未回写前显示 —" }] : []),
    ...(view.some(isAmz) ? [{ k: "digital_fee", l: "数字服务费", w: 72, t: "eur", tip: "法国 3%×佣金；取到 ItemFee.DigitalServicesFee 真值后自动覆盖" }] : []),
    // 订单级附加扣款/冲回项：均可挂 AmazonOrderId，API 有真值、库里待回写 (KK 2026-12-11)
    ...(view.some(isAmz) ? [{ k: "promo_amt", l: "促销券", w: 66, t: "eur", tip: "促销/券抵扣 — 取 Promotion.PromotionAmount；未回写前显示 —" }] : []),
    ...(view.some(isAmz) ? [{ k: "shipping_chargeback", l: "运费返点", w: 66, t: "eur", tip: "运费返点 — 取 ItemFee.ShippingChargeback；未回写前显示 —" }] : []),
  ];
  // CD 订单表：财务列全部平铺（不进折叠组），顺序按 KK 2026-12-12 定稿
  // 数量 → 总价 → VAT → 环保金 → 处理费 → 取值栏 → 佣金 → FBC配送费 → 到手价 → 到手¥ → 到仓价¥ → 毛利¥ → 毛利率
  const OC_CD = [
    { k: "idx", l: "序号", w: 38 },
    { k: "order_date", l: "日期", w: 76 },
    { k: "order_no", l: "订单号", w: "minmax(110px, .8fr)" },
    { k: "region", l: "地区", w: 42 },
    { k: "product", l: "产品", w: "minmax(114px, 1.4fr)" },
    { k: "qty", l: "数量", w: 46 },
    { k: "revenue_ttc", l: "总价", w: 84, t: "eur", tip: "客户实付总价（含税）= 商品 + 买家运费 + 处理费" },
    { k: "vat_amount", l: "VAT", w: 76, t: "eur", tip: "按接口给的税率严格算：商品×r₀/(100+r₀) + 运费×r₁/(100+r₁)。平台代缴，不进我们账" },
    { k: "eco_tax", l: "环保金", w: 76, t: "eur", tip: "Eco-participation（订单接口 EcoTax 真值）。只有部分品类有；与账单「生产者延伸费」是两笔不同费用" },
    { k: "service_fee", l: "处理费", w: 76, t: "eur", tip: "Frais de traitement，买家在成交价之外另付。平台又以 interetBca 等额扣回，净额 0 —— 只在「取值栏」里剥掉这一次" },
    { k: "value_bucket", l: "取值栏", w: 88, t: "eur", hl: true, tip: "总价 − VAT − 环保金 − 处理费。店铺层只拿这一栏去减运维费用；佣金与 FBC 不在这里扣（账单里已扣，再扣就重复）" },
    { k: "commission_amt", l: "佣金", w: 76, t: "eur", tip: "平台行级佣金真值（纯商品佣金，不含 interetBca 处理费）" },
    { k: "fbc_fee", l: "FBC配送费", w: 82, t: "eur", tip: "平台 FBC 出库配送费（成本，按库存标准费预估）。不是买家付的运费——买家运费已含在「总价」里，是我们的收入" },
    { k: "net_revenue", l: "到手价", w: 80, t: "eur", tip: "取值栏 − 佣金 − FBC配送费，与平台账务流水实际打款逐单对齐" },
    { k: "converted", l: "到手¥", w: 84, t: "money", tip: "到手价 × 该行汇率快照" },
    { k: "landed_cost", l: "到仓价¥", w: 84, t: "money", tip: "法国仓到仓价（第二段：货款+国内运费+税费+头程+关税+保险）" },
    { k: "gross_profit", l: "毛利¥", w: 84, t: "money", hl: true },
    { k: "gross_margin", l: "毛利率", w: 58, t: "pct", tip: "毛利¥ ÷ 总价¥" },
    { k: "refund", l: "退货", w: 60, tip: "该单是否退货/退款：云端每日读平台订单状态自动标记" },
    { k: "refund_saleable", l: "是否可售", w: 76, tip: "退回的货能不能再卖：可售=货值冲回，不可售=全损，待核实=运营还没标" },
    { k: "commission_return", l: "佣金返还", w: 76, t: "eur", tip: "退款时平台退还的佣金（账务流水 creditOnCommission 真值）。未结算显示「待定」，不估算" },
    { k: "commission_lost", l: "未退佣金", w: 76, t: "eur", tip: "佣金 − 返还 = 退货真正的佣金损失" },
  ];
  const isCdView = view.some(r => (r.platform || "amazon") === "cdiscount");
  const OC = isCdView ? OC_CD : [
    // 列宽按「统计行合计值」定：合计最大 ¥134,454.79 / €31,974.62，窄了就会数字互相压到一起 (KK 2026-11-26)
    { k: "idx", l: "序号", w: 38 },
    { k: "order_date", l: "日期", w: 76 },
    { k: "order_no", l: "订单号", w: "minmax(110px, .8fr)" },
    { k: "region", l: "地区", w: 42 },
    { k: "product", l: "产品", w: "minmax(114px, 1.4fr)" },
    // CD 订单只显示中文产品名，不显示 SKU（平台SKU 与内部编码都不露出）— KK 2026-11-26
    ...(view.some(r => (r.platform || "amazon") !== "cdiscount")
      ? [{ k: "sku", l: "sku", w: "minmax(82px, .9fr)" }]
      : []),
    // 宽度按「统计行最坏值」定死，不是按单笔值 —— 单笔只有 €12.34，合计是 €31974.62 (KK 2026-11-26)
    // 预留到 6 位数（€999999.99 / ¥999999.99）都不截断，写死避免每次都靠肉眼发现
    { k: "qty", l: "数量", w: 46 },
    { k: "revenue_ttc", l: "售价", w: 78, t: "eur", tip: "售价(含税) — 客户实际支付含 VAT" },
    // VAT → 运费返点 这一整段财务明细收成一组，默认隐藏，展开后接在「售价」之后 (KK 2026-12-11)
    ...(isManoView ? [{k:"mano_est",l:"预估配送费",w:96,t:"eur",tip:"库存SKU标准€/单，同单取最高档按数量分摊。未填时暂估€4.50。月度只扣实付。"}] : []),
    ...(showFeeDetail ? OC_FEE_DETAIL : []),
    // FBC 配送费仅 Cdiscount 有：平台替我们发货收的出库配送费，与买家运费是两回事 — KK 2026-12-12 改名
    ...(view.some(r => (r.platform || "amazon") === "cdiscount")
      ? [{ k: "fbc_fee", l: "FBC配送费", w: 78, t: "eur", tip: "平台 FBC 出库配送费（成本）。不是买家付的运费——买家运费在「售价」里，是我们收到的收入" }]
      : []),
    // 环保金列已在上方「费用明细」折叠组 (OC_FEE_DETAIL) 里按平台显示 — KK 2026-12-12 补回 CD
    // 退款成本构成（CD）：佣金返还 / 未退佣金。退货处理费走店铺运维费用，不再进订单层 — KK 2026-12-12
    ...(view.some(r => (r.platform || "amazon") === "cdiscount")
      ? [{ k: "commission_return", l: "佣金返还", w: 76, t: "eur", tip: "退款时平台退还的佣金（账务流水 creditOnCommission 真值）。未结算的退款单显示「待定」，不估算" },
         { k: "commission_lost", l: "未退佣金", w: 76, t: "eur", tip: "未退佣金 = 佣金 − 返还，这是退货真正的损失项之一" }]
      : []),
    { k: "net_revenue", l: "到手", w: 78, t: "eur", tip: "ManoMano = 去税收入 − 卖家券 − 佣金 − 环保金 − 预估配送费；亚马逊=售价−VAT−佣金−处理费−数字服务费；CD = 去税收入 − 佣金 − 环保金 − FBC配送费（与平台实际打款逐单对齐，处理费净额为 0 不参与）" },
    { k: "converted", l: "到手¥", w: 84, t: "money", tip: "到手 × 该行汇率快照（不是含税售价 × 7.2）" },
    ...(view.some(isAmz) ? [{ k: "fx_snapshot", l: "汇率", w: 54, t: "num", tip: "本行汇率快照 — GBP 站走 GBP→CNY，不套欧元汇率；汇率变动不重算历史行" }] : []),
    { k: "landed_cost", l: "到仓价¥", w: 80, t: "money" },
    { k: "gross_profit", l: "毛利¥", w: 80, t: "money", hl: true },
    { k: "gross_margin", l: "毛利率", w: 58, t: "pct" },
    // 是否退款 → 统一叫「退货」；是否可售所有平台都显示（Mano 后续有退货也要能标）— KK 2026-12-03
    { k: "refund", l: "退货", w: 60, tip: "该单是否退货/退款：云端每日读平台订单状态自动标记；退款金额与净损失见悬停" },
    { k: "refund_saleable", l: "是否可售", w: 76, tip: "退回的货能不能再卖：可售=货值冲回，不可售=全损。亚马逊由退货报告 detailed-disposition 自动判定，不再人工核实" },
    // 退款三项费用挪到「是否可售」之后，且默认收起 — KK 2026-12-11
    ...(view.some(isAmz) && showRefFee ? OC_REF_FEE : []),
  ];
  const OC_W = OC.reduce((a, c) => a + (typeof c.w === "number" ? c.w : 0), 0);
  const OC_GRID = OC.map(c => (typeof c.w === "number" ? `${c.w}px` : c.w)).join(" ");
  // 合计行要参与求和的列（单价 price 是单价，不求和）
  const OC_SUM = ["mano_est", "qty", "revenue_ttc", "vat_amount", "revenue_ht", "value_bucket", "shipping_fee", "shipping_tax", "commission_amt", "service_fee", "digital_fee", "promo_amt", "eco_tax", "shipping_chargeback", "refund_commission", "commission_refund", "digital_fee_refund", "fbc_fee", "return_fee", "net_revenue", "converted", "landed_cost", "gross_profit"];
  const money = (v) => {
    if (v === null || v === undefined || v === "") return "—";
    const n = Number(v);
    return n < 0 ? "-¥" + Math.abs(n).toFixed(2) : "¥" + n.toFixed(2);
  };
  const eur = (v) => (v === null || v === undefined || v === "") ? "—" : "€" + Number(v).toFixed(2);
  // 客户姓名：优先收货人姓名，回退平台客户编号
  const custName = (r) => {
    const nm = [r.cust_last, r.cust_first].filter(Boolean).join(" ");
    return nm || r.customer || "—";
  };
  // 导出当前筛选下的客户明细（姓名/地址/联系方式），供营销或快递对单
  const exportCust = () => {
    const H = ["日期", "订单号", "客户", "公司", "地址1", "地址2", "地址3", "邮编", "城市", "国家", "电话", "邮箱", "自提点", "SKU", "数量"];
    const q = (v) => {
      const s = (v === null || v === undefined) ? "" : String(v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const body = view.map(r => [
      r.order_date, r.order_no, custName(r), r.cust_company,
      r.ship_addr1, r.ship_addr2, r.ship_addr3, r.ship_postal, r.ship_city, r.ship_country,
      r.ship_phone, r.ship_email, r.pickup_name, r.sku, r.qty,
    ].map(q).join(","));
    const csv = "\ufeff" + [H.join(","), ...body].join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `客户明细_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  // 有退款的行：整行红底 + 左侧红条凸显（KK 2026-11-25）
  const isRefund = r => refundInfo(r).refunded;
  // CD 行判定（订单表里按行区分平台，取 value_bucket 归零只对 CD 生效）— KK 2026-12-12
  const isCdRow = (r) => (r.platform || "amazon") === "cdiscount";
  // 拒收单独细分出来（KK 2026-11-26）：拒收 = 只损运费，用琥珀色与「卖家退款全损」的红区分
  const isRefused = (r) => isRefund(r) && r.refund_reason === "shipping-refused";
  const refTone = (r) => isRefused(r)
    ? { bg: "rgba(217,164,65,0.10)", bar: C.watch, line: "rgba(217,164,65,0.35)" }
    : { bg: C.refBg, bar: C.ref, line: "rgba(226,86,76,0.35)" };
  // 未出仓的退款：货还在仓，压根不存在「是否可售」要核实 → 按默认口径(只计费用)，不进待核队列 (KK 2026-11-26)
  const refShipped = (r) => r.refund_shipped === true;
  const refPending = (r) => isRefund(r) && refShipped(r) && !hasReimb(r) && (r.refund_saleable === null || r.refund_saleable === undefined);
  // 退款原因（CD 取 cancellationDetails.reason；亚马逊取 FBA 退货报告的 reason 码）
  const REFUND_REASON = {
    "refund-from-seller": "卖家主动退款",
    "customer-cancellation": "客户取消",
    "payment-failed": "支付失败",
    "shipping-refused": "客户拒收",
    // 亚马逊 FBA 客户退货报告 reason 码（KK 2026-12-11）
    "amz-refund": "亚马逊退款",
    "amz-return": "亚马逊退货",
    DEFECTIVE: "商品瑕疵",
    ORDERED_WRONG_ITEM: "买错型号",
    UNWANTED_ITEM: "客户不需要了",
    QUALITY_UNACCEPTABLE: "质量不满意",
    NO_REASON_GIVEN: "未填原因",
    NOT_AS_DESCRIBED: "与描述不符",
    NOT_COMPATIBLE: "不兼容",
    UNDELIVERABLE_UNKNOWN: "无法投递",
    UNDELIVERABLE_REFUSED: "拒收未送达",
    MISSED_ESTIMATED_DELIVERY: "超时未送达",
    FOUND_BETTER_PRICE: "找到更低价",
    PART_NOT_COMPATIBLE: "配件不兼容",
    DAMAGED_BY_CARRIER: "承运商损坏",
    MISSING_PARTS: "缺件",
    SWITCHEROO: "换货",
  };
  const refundTitle = (r) => {
    if (!isRefund(r)) return "";
    const rs = REFUND_REASON[r.refund_reason] || r.refund_reason || "退款";
    const head = [rs];
    if (!nullNum(r.refund_amt)) head.push("退款 " + eur(r.refund_amt));
    if (!nullNum(r.refund_qty)) head.push("退 " + r.refund_qty + " 件");
    if (r.refund_date) head.push("入账 " + r.refund_date);
    // 亚马逊：钱走财务退款事件、可售性走 FBA 退货报告的 detailed-disposition（自动初判，可人工改）
    if (isAmz(r)) {
      const rq = refundInfo(r).units??"待核";
      const rule0 = r.refund_shipped===false
        ? `只退款未退货：货没退回，按 ${rq} 件全损计（退款 + 到仓价）`
        : r.refund_saleable === true
          ? `可售：货退回可再售，只损退款差额，货值冲回（${rq} 件不计成本）`
          : r.refund_saleable === false
            ? `不可售：按 ${rq} 件计货值损失（到仓价×${rq}）+ 未退的 FBA配送费`
            : `待核实：货已出仓、可售性未定，暂按 ${rq} 件计损`;
      const rule = hasReimb(r)
        ? `已赔付 ${eur(reimbOf(r))}（${REIMB_TYPE[r.reimb_type] || r.reimb_type || "亚马逊赔偿"}${r.reimb_date ? " · " + r.reimb_date : ""}）：赔付净额已计入毛利一次`
        : rule0;
      return `${head.join(" · ")} · ${rule}`;
    }
    const lostEur = (r.commission_lost === null || r.commission_lost === undefined) ? null : Number(r.commission_lost);
    const rule = (isRefused(r) || !refShipped(r)) ? (isRefused(r) ? "拒收口径：只损未退佣金 + FBC配送费，货值不计损" : "未出仓口径：只损费用，货值不计损")
      : (r.refund_saleable === true ? "已核实可售：货值损失已冲回，只损未退佣金 + FBC配送费"
        : `卖家退款口径：暂计全损（到仓价×件数 + 未退佣金${lostEur === null ? "（待定，按佣金全额）" : " " + eur(lostEur)} + FBC配送费）`);
    const loss = Number(r.refund_loss || 0) !== 0 ? "｜净损失 " + money(Math.abs(Number(r.refund_loss))) : "";
    return `${rs} · ${rule}${loss}`;
  };
  const cellOf = (c, r, i) => {
    if (c.k === "idx") return i + 1;
    // 产品列：CD 用平台SKU 回查 inventory.product_name（我们的中文命名）；查不到才回落前台标题
    if (c.k === "product" && (r.platform || "amazon") === "cdiscount") {
      return cnMap[r.plat_sku] || r.product || "—";
    }
    // 是否退款：云端每日读订单状态自动标记（是/否），退款金额放 tooltip
    if (c.k === "refund") return isRefund(r) ? "是" : "否";
    // FBA 赔偿（亚马逊物流赔付净额 €）：正数赔付，负数冲回；无赔偿显示 —
    if (c.k === "reimb_amt") {
      if (!isAmz(r) || !hasReimb(r)) return "—";
      const v = reimbOf(r);
      return (v > 0 ? "+" : "-") + "€" + Math.abs(v).toFixed(2);
    }
    // 是否可售：运营在「退款核实」人工标记；未退款不显示
    if (c.k === "refund_saleable") {
      if (!isRefund(r)) return "—";
      // 亚马逊已赔付（FBA 赔偿匹配到订单）：损失已冲减，无需再判可售 (KK 2026-12-15)
      if (hasReimb(r)) return "已赔付";
      // 只退款、货没退回（FBA 退货报告里没有这条）→ 不存在可售问题，按全损计 (KK 2026-12-11)
      if (isAmz(r) && !refShipped(r)) return "未退货";
      if (r.refund_saleable === true) return "可售";
      if (r.refund_saleable === false) return "不可售";
      return "待核实";
    }
    // FBC 运费：按库存标准费预估（fbc_src=std），运营回传实际扣款后为实值 — KK 2026-12-02 去掉「≈」
    if (c.k === "fbc_fee") {
      if (r.fbc_fee === null || r.fbc_fee === undefined || r.fbc_fee === "") return "—";
      return eur(r.fbc_fee);
    }
    // ManoMano：佣金/到手/毛利优先用库里的账单真值，缺真值才按 20% 兜底 — KK 2026-12-11
    if (c.k === "mano_est") return isMano(r) ? eur(delivery(r)) : "—";
    if (isMano(r) && c.k === "commission_amt") return eur(manoComm(r));
    if (isMano(r) && c.k === "net_revenue") return eur(netEurOf(r));
    if (isMano(r) && c.k === "converted") return money(convOf(r));
    if (isMano(r) && c.k === "gross_profit") { const g = gpOf(r); return g === null ? "—" : money(g); }
    // 取值栏（只 CD）：退款单收入已全额冲销 → 一律显示 0，原值只留在 tooltip / 数据层
    // 目的：让「取值栏 = 这单实际能落店铺的收入」这一语义唯一，汇总时即使忘排除退款行也不会凭空多算收入 (KK 2026-12-12)
    if (c.k === "value_bucket" && isCdRow(r) && isRefund(r)) return "0";
    // 退款成本构成（CD）：佣金返还 / 未退佣金 — KK 2026-12-12
    if (c.k === "commission_return") {
      if (!isRefund(r)) return "—";
      return (r.commission_return === null || r.commission_return === undefined) ? "待定" : eur(r.commission_return);
    }
    if (c.k === "commission_lost") {
      if (!isRefund(r)) return "—";
      return (r.commission_lost === null || r.commission_lost === undefined) ? "待定" : eur(r.commission_lost);
    }
    // 毛利率：CD / Mano 走 gmOf（含税分母）；亚马逊走 amzGmOf（分母固定售价×汇率快照）
    if (c.k === "gross_margin") {
      const m = gmOf(r);
      return m === null ? "—" : (m * 100).toFixed(2) + "%";
    }
    // ===== 亚马逊新口径单元格（其余平台不受影响）=====
    if (isAmz(r)) {
      if (c.k === "gross_profit") { const g = amzGpOf(r); return g === null ? "—" : money(g); }
      if (c.k === "net_revenue")  { const v = amzNetEurOf(r); return v === null ? "—" : eur(v); }
      if (c.k === "converted")    { const v = amzConvOf(r); return v === null ? "—" : money(v); }
      if (c.k === "vat_amount")   { const v = amzVatOf(r); return v === null ? "—" : eur(v); }
      if (c.k === "service_fee")  { const v = amzFbaFeeOf(r); return v === null ? "—" : eur(v); }
      if (c.k === "digital_fee")  { const v = amzDigitalFeeOf(r); return v === null ? "—" : eur(v); }
      // 订单级附加项：库里无真值 → 显示 —，回写后自动显示金额
      const amzExtra = {
        shipping_fee: amzShippingFeeOf, shipping_tax: amzShippingTaxOf,
        promo_amt: amzPromoOf, shipping_chargeback: amzShipCbOf,
        refund_commission: amzRefundCommOf, commission_refund: amzCommRefundOf,
        digital_fee_refund: amzDigiRefundOf,
      }[c.k];
      if (amzExtra) { const v = amzExtra(r); return v === null ? "—" : eur(v); }
      // 汇率快照取不到留空 — 数据补齐后自动显示
      if (c.k === "fx_snapshot")     return Number(r.fx_snapshot || 0) > 0 ? Number(r.fx_snapshot).toFixed(4) : "—";
    }
    const v = r[c.k];
    if (c.t === "money") return money(v);
    if (c.t === "eur") return eur(v);
    if (c.t === "pct") return (v === null || v === undefined || v === "") ? "—" : (Number(v) * 100).toFixed(2) + "%";
    return (v === null || v === undefined || v === "") ? "—" : v;
  };
  const sum = (k) => view.reduce((s, r) => s + Number(r[k] || 0), 0);
  // 正常销售口径：退款单的售价/各项费用已在下单时结算又被冲回，混进合计会让「售价−费用=到手」对不上 (KK 2026-11-26)
  const sumOK = (k) => view.reduce((s, r) => (isRefund(r) ? s : s + Number(r[k] || 0)), 0);
  // 毛利率 = 毛利总额 ÷ 营业额总额，一次相除。不做逐行平均、不做分层加权（KK 2026-11-26 定）
  // Mano 行走 gpOf/convOf（佣金预估），CD 行走库值，两者在这里合流 — KK 2026-12-03
  const gpSum = view.reduce((s, r) => s + Number(gpOf(r) || 0), 0);
  // 参与毛利统计的行数（FBA 费没出的亚马逊行已被 amzGpOf 置空）— 全空时汇总显示「—」而不是 ¥0.00
  const gpRowCnt = view.filter(r => gpOf(r) !== null).length;
  const convSum = view.reduce((s, r) => (isRefund(r) ? s : s + (isAmz(r) ? Number(amzConvOf(r) || 0) : convOf(r))), 0);
  // 到手合计：亚马逊走扣款链 amzNetEurOf（库 net_revenue 空），CD/Mano 走 netEurOf
  const netEurSum = view.reduce((s, r) => isRefund(r) ? s
    : s + (isAmz(r) ? Number(amzNetEurOf(r) || 0) : netEurOf(r)), 0);
  const rowFx = r => isAmz(r)?amzRateOf(r):isCdRow(r)&&+r.net_revenue>0&&+r.converted>0?+r.converted/+r.net_revenue:rowRate(r);
  const ttcCny = view.reduce((s, r) => isRefund(r) ? s : s + Number(r.revenue_ttc || 0) * rowFx(r), 0);
  // 毛利率分母 KK 2026-12-15：FBA 费没出的亚马逊行毛利不统计，其营业额也要从分母剔除，
  // 否则分子少、分母多 → 毛利率被摊薄；顶部「营业额」仍按全量显示，只有毛利率用这个同口径分母。
  const gmCny = view.reduce((s, r) => (isRefund(r) || gpOf(r) === null)
    ? s : s + Number(r.revenue_ttc || 0) * rowFx(r), 0);
  const gmPct = view.some(r=>refundInfo(r).partial)?null:(gpRowCnt > 0 && gmCny > 0) ? gpSum / gmCny : null;
  // 到仓价合计 = 单价 × 数量，只算没退款的行（退款行的货值已体现在退款损失里，重复加会虚增成本）
  const costSum = view.reduce((s, r) => (isRefund(r) ? s : s + Number(r.landed_cost || 0) * Number(r.qty || 1)), 0);
  // 退款费用条只有亚马逊视图才有
  const showRefFeeBar = loaded && view.length > 0 && view.some(isAmz);
  // 财务明细条所有平台都有（VAT / 去税收入 / 佣金 CD、Mano 也有）—— 有条子就从表格限高里扣高度
  // CD 的财务列已全部平铺（不进折叠组），所以这组折叠开关对 CD 隐藏 — KK 2026-12-12
  const showToggleBar = loaded && view.length > 0 && !isCdView;
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>订单记录</div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10 }}>
          {/* 平台 / 店铺 筛选 — KK 2026-11-25 */}
          <span style={{ fontSize: 12, color: C.sub }}>平台:</span>
          <select value={fPlat} onChange={e => { setFPlat(e.target.value); setFStore(""); }}
            style={{ padding: "5px 10px", background: C.bg, border: `1px solid ${fPlat ? C.brand : C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, fontWeight: fPlat ? 700 : 400 }}>
            <option value="">全部平台</option>
            {PLATFORMS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
          <span style={{ fontSize: 12, color: C.sub }}>店铺:</span>
          <select value={fStore} onChange={e => setFStore(e.target.value)} disabled={!fPlat}
            title={fPlat ? "" : "请先选择平台"}
            style={{ padding: "5px 10px", background: C.bg, border: `1px solid ${fStore ? C.brand : C.line}`, borderRadius: 6, color: fPlat ? C.ink : C.faint, fontSize: 12, fontWeight: fStore ? 700 : 400, opacity: fPlat ? 1 : .55, cursor: fPlat ? "pointer" : "not-allowed" }}>
            <option value="">{fPlat ? "全部店铺" : "先选平台"}</option>
            {storeOpts.map(s => <option key={s} value={s}>{storeLabel(s)}</option>)}
          </select>
          <span style={{ fontSize: 12, color: C.sub }}>月份:</span>
          <select value={fMonth} onChange={e => setFMonth(e.target.value)}
            style={{ padding: "5px 10px", background: C.bg, border: `1px solid ${fMonth ? C.brand : C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, fontWeight: fMonth ? 700 : 400 }}>
            <option value="">全部月份</option>
            {monthOpts.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
          {/* 时间筛选框（起止日期）— KK 2026-11-25：要能选任意区间，不只按月 */}
          <span style={{ fontSize: 12, color: C.sub }}>日期:</span>
          {(() => {
            const on = fFrom || fTo;
            const ds = { padding: "4px 7px", background: C.bg, border: `1px solid ${on ? C.brand : C.line}`, borderRadius: 6, color: C.ink, fontSize: 11, fontWeight: on ? 700 : 400, colorScheme: "dark", fontFamily: "inherit" };
            return (
              <>
                <input type="date" value={fFrom} max={fTo || undefined} onChange={e => setFFrom(e.target.value)} title="起始日期" style={ds} />
                <span style={{ fontSize: 11, color: C.faint }}>~</span>
                <input type="date" value={fTo} min={fFrom || undefined} onChange={e => setFTo(e.target.value)} title="截止日期" style={ds} />
                {on && <button onClick={() => { setFFrom(""); setFTo(""); }} title="清除日期区间"
                  style={{ padding: "4px 9px", background: C.panel2, border: `1px solid ${C.line}`, borderRadius: 6, color: C.sub, fontSize: 11, cursor: "pointer", fontFamily: "inherit" }}>清除</button>}
              </>
            );
          })()}
          <span style={{ fontSize: 11, color: C.faint, marginLeft: 6 }}>共 {nOrders} 单</span>
          <button onClick={exportCust} disabled={!view.length}
            title="导出当前筛选下的客户姓名/地址/电话/邮箱"
            style={{ padding: "5px 11px", background: C.panel2, border: `1px solid ${C.line}`, borderRadius: 6, color: view.length ? C.ink : C.faint, fontSize: 12, cursor: view.length ? "pointer" : "not-allowed", fontFamily: "inherit" }}>
            导出客户
          </button>
          {canAuditRefund && (() => {
            const rf = view.filter(isRefund);
            const pend = rf.filter(refPending).length;
            return (
              <button onClick={() => {
                const d = {};
                rf.forEach(r => { d[r.id] = r.refund_saleable === true ? true : (r.refund_saleable === false ? false : null); });
                setRefDraft(d); setShowRefAudit(true);
              }} disabled={!rf.length}
                title={`${rf.length} 笔退款，其中 ${pend} 笔待核实。只核已出仓的退款：可售 → 货值冲回；不可售 → 全额计损。未出仓的按默认口径自动算，不用核`}
                style={{ padding: "5px 11px", background: pend ? "rgba(226,86,76,.16)" : C.panel2, border: `1px solid ${pend ? C.ref : C.line}`, borderRadius: 6, color: rf.length ? (pend ? C.ref : C.ink) : C.faint, fontSize: 12, cursor: rf.length ? "pointer" : "not-allowed", fontFamily: "inherit" }}>
                {/* 已核过的不再显示 —— 只报待核数；全核完就光一个按钮名 (KK 2026-11-26) */}
                退款核实{pend ? ` (${pend} 待核)` : ""}
              </button>
            );
          })()}
          <span title="客户实付含税售价 × 各行汇率快照之和；亚马逊分母固定为售价口径" style={{ fontSize: 12, color: C.ink, fontWeight: 700, padding: "3px 12px", borderRadius: 6, background: C.panel2, border: `1px solid ${C.line}` }}>
            已知营业额 {money(ttcCny)}{view.some(r=>refundInfo(r).partial)?" · 部分退款金额待核":""}
          </span>
          <span title="亚马逊：FBA 配送费未回写的行毛利留空、不统计；已齐的按 (到手−退款)×汇率 − 到仓价×数量×汇率；CD/Mano：沿用原口径" style={{ fontSize: 12, color: gpSum < 0 ? C.ref : C.brand, fontWeight: 700, padding: "3px 12px", borderRadius: 6, background: C.panel2, border: `1px solid ${gpSum < 0 ? C.ref : C.line}` }}>
            毛利 {gpRowCnt > 0 ? money(gpSum) : "—"}
          </span>
          <span title="毛利率 = 毛利总额 ÷ 营业额总额（一次相除，不逐行平均）" style={{ fontSize: 12, color: (gmPct !== null && gmPct < 0) ? C.ref : C.ink, fontWeight: 700, padding: "3px 12px", borderRadius: 6, background: C.panel2, border: `1px solid ${C.line}` }}>
            毛利率 {gmPct === null ? "—" : (gmPct * 100).toFixed(2) + "%"}
          </span>
          {rows.some(r => r.pnl_exclude) && (
            <span title="Cdiscount 直发（Seller）订单的 SKU 与真实商品不符，已整体剔出核算 — KK 2026-12-07"
              style={{ fontSize: 11, color: C.faint }}>
              已剔除直发 {rows.filter(r => r.pnl_exclude).length} 行
            </span>
          )}
        </div>
      </div>

      {err && (
        <div style={{ background: "#b8433a22", border: "1px solid #b8433a", borderRadius: 8, padding: "10px 14px", marginBottom: 10, fontSize: 12, color: "#b8433a" }}>
          读取失败(请先建表 order_records): {err}
        </div>
      )}

      {!loaded && <div style={{ padding: 30, textAlign: "center", color: C.faint }}>加载中…</div>}

      {pendingFreight.length > 0 && (
        <div role="status" style={{background:"#ffb02020",border:"1px solid #d99520",borderRadius:8,padding:"10px 14px",marginBottom:10,fontSize:13,overflowWrap:"anywhere"}}>
          <strong>Mano 配送费待确认 · {pendingFreight.join("、")}</strong>
          <div>以上 SKU 暂按 €4.50/单估算。请运营核对 Mano 后台，在库存页补填「预估配送€/单」后重新打开订单页。</div>
        </div>
      )}

      {/* 两个折叠开关并排：① 财务明细整组（VAT→运费返点）② 退款类费用三项。
          平时都收着，表就只剩 售价/到手/毛利 这条主线；要逐项核账时点三角展开 (KK 2026-12-11) */}
      {showToggleBar && (() => {
        const feeRows = view.filter(r => Number(r.refund_commission || 0) !== 0 || Number(r.commission_refund || 0) !== 0 || Number(r.digital_fee_refund || 0) !== 0 || hasReimb(r));
        const feeSum = feeRows.reduce((a, r) => a + Number(r.commission_refund || 0) + Number(r.digital_fee_refund || 0) - Math.abs(Number(r.refund_commission || 0)) + reimbOf(r), 0);
        const reimbSum = view.reduce((a, r) => a + reimbOf(r), 0);
        const refFeeNames = OC_REF_FEE.map(c => c.l).join(" / ");
        const s = (k) => view.reduce((a, r) => a + Number(r[k] || 0), 0);
        const commSum = s("commission_amt");
        const fbaSum = s("service_fee");
        const detailTip = OC_FEE_DETAIL.map(c => c.l).join(" / ");
        const bt = (on) => ({ display: "flex", alignItems: "center", gap: 7, padding: "4px 10px", background: on ? C.panel2 : "transparent", border: `1px solid ${on ? C.brand : C.line}`, borderRadius: 6, color: on ? C.ink : C.sub, fontSize: 11, fontWeight: on ? 600 : 400, cursor: "pointer", fontFamily: "inherit" });
        const arrow = (on) => ({ display: "inline-block", fontSize: 9, lineHeight: 1, color: on ? C.brand : C.faint, transform: on ? "rotate(90deg)" : "none", transition: "transform .15s" });
        return (
          <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8, marginBottom: 6 }}>
            <button onClick={() => setShowFeeDetail(v => !v)}
              title={showFeeDetail
                ? `收起${detailTip}（${OC_FEE_DETAIL.length} 项）`
                : `展开 ${detailTip} 共 ${OC_FEE_DETAIL.length} 列（当前筛选：佣金 ${eur(commSum)}${fbaSum ? ` · FBA配送费 ${eur(fbaSum)}` : ""}）`}
              style={bt(showFeeDetail)}>
              <span style={arrow(showFeeDetail)}>▶</span>
              费用明细 {OC_FEE_DETAIL.length} 项{!showFeeDetail && commSum ? ` · 佣金 ${eur(commSum)}` : ""}
            </button>
            {showRefFeeBar && (
              <button onClick={() => setShowRefFee(v => !v)}
                title={showRefFee
                  ? `收起${refFeeNames}`
                  : `展开${refFeeNames}共 ${OC_REF_FEE.length} 列${feeRows.length ? `（当前筛选下 ${feeRows.length} 单有数，净额 ${eur(feeSum)}${reimbSum ? `，其中 FBA赔偿 ${reimbSum > 0 ? "+" : "-"}€${Math.abs(reimbSum).toFixed(2)}` : ""}）` : ""}`}
                style={bt(showRefFee)}>
                <span style={arrow(showRefFee)}>▶</span>
                退款类费用 {OC_REF_FEE.length} 项{feeRows.length ? ` · ${feeRows.length} 单` : ""}
              </button>
            )}
          </div>
        );
      })()}

      {/* 表格自己滚动（限高），表头才能真正粘住 —— 原来只 overflow:auto 不限高，
          实际滚动的是整个页面，sticky 表头形同虚设 (KK 2026-12-11 反馈看不见列名) */}
      {loaded && view.length > 0 && (
        <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, overflow: "auto", maxHeight: showToggleBar ? "calc(100vh - 200px)" : "calc(100vh - 170px)", overscrollBehavior: "contain" }}>
          <div style={{ minWidth: OC_W + 306 }}>
            <div style={{ position: "sticky", top: 0, zIndex: 3, boxShadow: "0 6px 12px -8px rgba(0,0,0,.75)" }}>
            <div style={{ display: "grid", gridTemplateColumns: OC_GRID, background: "#1f3a68", fontSize: 10, color: "#fff", fontWeight: 600, letterSpacing: 0.2 }}>
              {OC.map(c => <div key={c.k} title={c.tip || c.l} style={{ padding: "9px 6px", lineHeight: 1.45, borderRight: `1px solid #2a4a78`, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.l}</div>)}
            </div>
            {/* 统计行 —— 贴在表头下方，跟随平台/店铺筛选实时汇总 (KK 2026-11-25) */}
            <div style={{ display: "grid", gridTemplateColumns: OC_GRID, background: C.panel2, fontSize: 11, fontWeight: 700, lineHeight: 1.6, fontVariantNumeric: "tabular-nums", borderBottom: `2px solid ${C.line}` }}>
              {OC.map(c => {
                const bd = { borderRight: `1px solid ${C.line}`, padding: "10px 6px", lineHeight: 1.6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
                if (c.k === "idx") return <div key={c.k} style={{ color: C.faint, ...bd }} />;
                if (c.k === "order_date") return <div key={c.k} style={{ color: C.brand, ...bd }}>统计</div>;
                if (c.k === "order_no") return <div key={c.k} style={{ color: C.sub, ...bd }}>{nOrders} 单</div>;
                if (c.k === "product") return <div key={c.k} style={{ color: C.faint, fontWeight: 500, ...bd }}>{nSkus} 个 SKU</div>;
                // 数量是件数，不是钱 —— 走 OC_SUM 会被 money() 包成 ¥656.00 撑爆列宽 (KK 2026-11-26 修)
                if (c.k === "qty") {
                  const qs = view.some(r=>refundInfo(r).units==null)?"待核":view.reduce((n,r)=>n+Number(r.qty??1)-refundInfo(r).units,0);
                  return <div key={c.k} title={`已售 ${qs} 件（不含退款/取消的件数）`} style={{ textAlign: "right", color: C.ink, ...bd }}>{qs}</div>;
                }
                if (c.k === "gross_margin") return <div key={c.k} title="毛利率 = 毛利总额 ÷ 营业额总额" style={{ textAlign: "right", color: (gmPct !== null && gmPct < 0) ? C.ref : C.ink, ...bd }}>{gmPct === null ? "—" : (gmPct * 100).toFixed(2) + "%"}</div>;
                if (c.k === "refund") {
                  const refRows = view.filter(isRefund);
                  const refAmt = refRows.reduce((a, r) => a + Math.abs(Number(r.refund_amt || 0)), 0);
                  // 格子只显示退款单数，金额/净损失放 tooltip — KK 2026-12-02
                  return <div key={c.k} title={`退款记录 ${refRows.length} 行 · 退款金额 ${eur(refAmt)} · 退款及赔付已在订单毛利中核算`}
                    style={{ textAlign: "right", color: refRows.length ? C.ref : C.faint, ...bd }}>{refRows.length ? refRows.length + " 单" : "—"}</div>;
                }
                if (c.k === "refund_saleable") {
                  const refRows = view.filter(isRefund);
                  const nYes = refRows.filter(r => r.refund_saleable === true).length;
                  const nNo = refRows.filter(r => r.refund_saleable === false).length;
                  // 只数「已出仓且未定可售性」的真待核；未退货 / 拒收 / 未出仓 / 已赔付不走可售核实 (KK 2026-12-15)
                  const nPend = refRows.filter(refPending).length;
                  const nReimb = refRows.filter(hasReimb).length;
                  const nSkip = refRows.length - nYes - nNo - nPend - nReimb;
                  return <div key={c.k} title={`可售 ${nYes} · 不可售 ${nNo} · 待核实 ${nPend}${nReimb ? ` · 已赔付 ${nReimb}` : ""}${nSkip ? ` · 无需核（未退货/拒收/未出仓）${nSkip}` : ""}`}
                    style={{ textAlign: "right", color: nPend ? C.watch : C.faint, ...bd }}>{refRows.length ? (nPend ? "待核 " + nPend : "已核完") : "—"}</div>;
                }
                // 到仓价列存的是单价，合计必须 × 数量，且不含退款行（退款货值走退款损失）
                if (c.k === "landed_cost") return <div key={c.k} title="已售商品成本 = 到仓价单价 × 数量（不含退款行，退款货值另计）" style={{ textAlign: "right", color: C.ink, ...bd }}>{money(costSum)}</div>;
                // FBA 赔偿合计：只统计匹配到该行的赔付净额（含被冲回的负数）
                if (c.k === "reimb_amt") {
                  const rowsR = view.filter(hasReimb);
                  const amt = rowsR.reduce((a, r) => a + reimbOf(r), 0);
                  return <div key={c.k} title={rowsR.length ? `${rowsR.length} 单匹配到亚马逊 FBA 赔偿，净额 ${amt > 0 ? "+" : amt < 0 ? "-" : ""}€${Math.abs(amt).toFixed(2)}（已按行汇率冲减损失、计入毛利）` : "当前筛选下没有匹配到 FBA 赔偿的订单"}
                    style={{ textAlign: "right", color: amt > 0 ? C.brand : amt < 0 ? C.ref : C.faint, ...bd }}>{rowsR.length ? `${amt > 0 ? "+" : amt < 0 ? "-" : ""}€${Math.abs(amt).toFixed(2)}` : "—"}</div>;
                }
                if (OC_SUM.includes(c.k)) {
                  // 毛利要含退款损失（退款行的 gross_profit 就是净损失）；其余列都是正常销售口径
                  // Mano 行的到手与毛利可能来自前端估算 → 统一用汇总函数，不从字段直读 — KK 2026-12-03
                  const v = c.k === "gross_profit" ? gpSum
                    : c.k === "converted" ? convSum
                    : c.k === "net_revenue" ? netEurSum
                    : c.k === "mano_est" ? view.reduce((sum,r)=>sum+delivery(r),0)
                    : sumOK(c.k);
                  // 合计毛利为负同样标红 —— 但合计是「总体」不是单个产品，不加淡红底，只换字色
                  const negSumGp = c.k === "gross_profit" && Number(v) < 0;
                  const noGp = c.k === "gross_profit" && gpRowCnt === 0;
                  return <div key={c.k} style={{ textAlign: "right", color: negSumGp ? C.ref : (c.hl ? C.brand : C.ink), ...bd }}>{noGp ? "—" : (c.t === "eur" ? eur(v) : money(v))}</div>;
                }
                return <div key={c.k} style={bd} />;
              })}
            </div>
            </div>
            {view.map((r, i) => {
              const rRef = isRefund(r);
              const tone = rRef ? refTone(r) : null;
              // 负利润标红：毛利为负就是亏钱，毛利¥ / 毛利率两列一起红 + 加粗，
              // 毛利格子再垫一层淡红底，扫表时一眼能跳出来（KK 2026-12-11）
              const gpV = gpOf(r);
              const gmV = gmOf(r);
              const negGp = gpV !== null && gpV !== undefined && Number(gpV) < 0;
              const negGm = gmV !== null && gmV !== undefined && Number(gmV) < 0;
              const isGpCol = c => c.k === "gross_profit" || c.k === "gross_margin";
              return (
              <div key={r.id} style={{
                display: "grid", gridTemplateColumns: OC_GRID,
                borderTop: `1px solid ${rRef ? tone.line : C.line}`,
                fontSize: 11,
                lineHeight: 1.6,
                fontVariantNumeric: "tabular-nums",
                background: rRef ? tone.bg : (i % 2 ? C.bg : "transparent"),
                boxShadow: rRef ? `inset 3px 0 0 ${tone.bar}` : "none",
                color: C.ink,
              }}>
                {OC.map(c => (
                  <div key={c.k} title={c.k === "refund" ? refundTitle(r)
                    : c.k === "reimb_amt" ? (hasReimb(r)
                      ? `亚马逊 FBA 赔偿 · ${REIMB_TYPE[r.reimb_type] || r.reimb_type || "亚马逊赔偿"}${r.reimb_date ? " · " + r.reimb_date : ""} · ${reimbOf(r) > 0 ? "赔付" : "冲回"} €${Math.abs(reimbOf(r)).toFixed(2)}（折合 ${money(reimbOf(r) * amzRateOf(r))}，已冲减损失并计入毛利）`
                      : "")
                    : (c.k === "value_bucket" && isCdRow(r) && rRef)
                      ? `已全额退款冲销，本栏不计收入（显示 0）｜原取值 ${eur(r.value_bucket)}，原始金额见「总价」列`
                      : (cellOf(c, r, i) === "—" ? "" : String(cellOf(c, r, i)))}
                    style={{
                      padding: "8px 6px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                      borderRight: `1px solid ${C.line}`,
                      // 退款列已是金额(€)，右对齐才和统计行一致 —— 原来左对齐会与合计行错位 (KK 2026-11-26)
                      textAlign: ["idx", "order_date", "order_no", "region", "product", "sku"].includes(c.k) ? "left" : "right",
                      // 负利润压过一切配色：亏钱的单必须是红的（退款行本来就是红，不冲突）
                      fontWeight: (negGp && isGpCol(c)) ? 700 : (c.k === "reimb_amt" && hasReimb(r)) ? 700 : (rRef && (c.k === "refund" || c.k === "refund_saleable" || c.hl) ? 700 : (c.hl ? 600 : 400)),
                      background: (c.k === "gross_profit" && negGp) ? C.refBg : undefined,
                      color: (negGp && c.k === "gross_profit") || (negGm && c.k === "gross_margin") ? C.ref
                        : (c.k === "value_bucket" && isCdRow(r) && rRef) ? C.faint
                        : c.hl ? (rRef ? C.ref : C.brand)
                        : c.k === "reimb_amt" ? (hasReimb(r) ? (reimbOf(r) > 0 ? C.brand : C.ref) : C.faint)
                        : c.k === "idx" ? C.faint
                        : c.k === "refund" ? (rRef ? C.ref : C.faint)
                        : c.k === "refund_saleable" ? (!rRef ? C.faint : hasReimb(r) ? C.brand : r.refund_saleable === true ? C.brand : r.refund_saleable === false ? C.ref : C.watch)
                        // 退款行整体灰化：这单已作废，别让人把它当有效收入读 (KK 2026-12-12)
                        : rRef ? C.sub : C.ink,
                    }}>
                    {cellOf(c, r, i)}
                  </div>
                ))}
              </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 退款可售核实浮层 (KK 2026-11-25)：可售 → 货值损失冲回；不可售 → 全额计损 */}
      {showRefAudit && (() => {
        // 亚马逊「只退款未退货」的行不存在可售性问题（货压根没回来），不进这张表，
        // 否则误标「可售」会凭空把货值冲回去 (KK 2026-12-11)
        // 例外：已匹配到 FBA 赔偿（已赔付）的行要进来展示赔付与冲减 (KK 2026-12-15)
        const list = view.filter(r => isRefund(r) && (!isAmz(r) || refShipped(r) || hasReimb(r)));
        // 汇率取订单所属月份的 fx_rates，取不到才退回 7.2（KK 2026-11-30）
        const rateOf = (r) => fxMap[String(r.order_date || "").slice(0, 7)] || 7.2;
        const calcLoss = (r, saleable) => {
          // 未退佣金优先用平台账务真值（commission_lost）；未结算的按佣金全额保守计 — KK 2026-12-12
          const lost = (r.commission_lost === null || r.commission_lost === undefined)
            ? Number(r.commission_amt || 0) : Number(r.commission_lost);
          const fee = (lost + Number(r.fbc_fee || 0)) * rateOf(r);
          // 拒收 / 未出仓且无赔偿：只损运费类，货值不计损（KK 2026-11-26）
          if (r.refund_reason === "shipping-refused") return -Number(fee.toFixed(2));
          if (!refShipped(r) && !hasReimb(r)) return -Number(fee.toFixed(2));
          const reimb = reimbOf(r) * rateOf(r);   // 亚马逊 FBA 赔付（€→¥）冲减损失 (KK 2026-12-15)
          // 卖家退款 / 已赔付：默认全损 = 到仓价 × 件数 + 未退佣金 + FBC配送费；标了「可售」才把货值冲回
          const cost = saleable ? 0 : Number(r.landed_cost || 0) * Number(r.qty || 1);
          return -Number((cost + fee - reimb).toFixed(2));
        };
        const stateOf = (r) => (refDraft[r.id] === true ? true : (refDraft[r.id] === false ? false : null));
        const pend = list.filter(r => refPending(r) && stateOf(r) === null).length;
        const total = list.reduce((a, r) => a + calcLoss(r, stateOf(r) === true), 0);
        // 只显示「库里还没核」的行；点选可售/不可售后行不会立刻跳走，保存后才消失，避免误以为没点上
        const shownList = refOnlyPend ? list.filter(r => refPending(r)) : list;
        const Btn = ({ on, children, onClick }) => (
          <button onClick={onClick} style={{
            padding: "3px 9px", fontSize: 11, borderRadius: 5, cursor: "pointer", fontFamily: "inherit",
            background: on ? "rgba(226,86,76,.20)" : C.panel2,
            border: `1px solid ${on ? C.ref : C.line}`,
            color: on ? C.ref : C.sub, fontWeight: on ? 700 : 400,
          }}>{children}</button>
        );
        return (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.62)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 120 }}>
            <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, width: "min(1160px,96vw)", maxHeight: "88vh", display: "flex", flexDirection: "column", boxShadow: "0 18px 60px rgba(0,0,0,.6)" }}>
              <div style={{ padding: "15px 18px", borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ fontSize: 14, fontWeight: 700 }}>退款核实</div>
                <span style={{ fontSize: 11, color: C.faint, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                  title="卖家退款默认全损（到仓价×件数 + 未退佣金 + FBC配送费），标「可售」才冲回货值；拒收与未出仓只损费用类，与可售无关；亚马逊 FBA 已赔付的按赔付金额冲减损失">
                  卖家退款默认<b style={{ color: C.ref }}>全损</b>（到仓价×件数＋未退佣金＋FBC配送费），标「可售」才冲回货值；<b style={{ color: C.watch }}>拒收只损费用类</b>，与可售无关；亚马逊<b style={{ color: C.brand }}>已赔付</b>按赔付额冲减；亚马逊可售性由<b style={{ color: C.brand }}>退货报告自动判定</b>，无需人工核
                </span>
                <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
                  <div style={{ display: "flex", gap: 4 }}>
                    <button onClick={() => setRefOnlyPend(true)} style={{
                      padding: "3px 10px", fontSize: 11, borderRadius: 5, cursor: "pointer", fontFamily: "inherit",
                      background: refOnlyPend ? "rgba(226,86,76,.18)" : C.panel2,
                      border: `1px solid ${refOnlyPend ? C.ref : C.line}`,
                      color: refOnlyPend ? C.ref : C.sub, fontWeight: refOnlyPend ? 700 : 400 }}>
                      待核实 {pend}
                    </button>
                    <button onClick={() => setRefOnlyPend(false)} style={{
                      padding: "3px 10px", fontSize: 11, borderRadius: 5, cursor: "pointer", fontFamily: "inherit",
                      background: !refOnlyPend ? C.panel2 : "transparent",
                      border: `1px solid ${!refOnlyPend ? C.brand : C.line}`,
                      color: !refOnlyPend ? C.ink : C.sub, fontWeight: !refOnlyPend ? 700 : 400 }}>
                      全部 {list.length}
                    </button>
                  </div>
                  <span style={{ fontSize: 12, color: pend ? C.ref : C.brand, fontWeight: 700 }}>
                    净损失合计 {money(total)}
                  </span>
                </div>
              </div>
              <div style={{ overflow: "auto", flex: 1 }}>
                <div style={{ display: "grid", gridTemplateColumns: "78px 142px 96px 70px 104px 52px 82px 84px 78px 152px 90px", background: "#1f3a68", color: "#fff", fontSize: 11, fontWeight: 600, position: "sticky", top: 0, zIndex: 1 }}>
                  {["日期", "订单号", "产品", "退款€", "退款原因", "已出库", "到仓价¥", "费用¥", "赔付", "货是否可售", "净损失¥"].map(h => (
                    <div key={h} style={{ padding: "8px 8px", borderRight: "1px solid rgba(255,255,255,.12)" }}>{h}</div>
                  ))}
                </div>
                {shownList.length === 0 && (
                  <div style={{ padding: "40px 20px", textAlign: "center", fontSize: 12, color: C.faint, lineHeight: 1.9 }}>
                    <div style={{ fontSize: 13, color: C.brand, fontWeight: 700, marginBottom: 6 }}>没有待核实的退款</div>
                    {list.length} 笔退款全部核完（拒收与未出仓按固定口径自动计算，不占待核）。
                    <br />切到「全部 {list.length}」可以回看或修改历史核实结果。
                  </div>
                )}
                {shownList.map((r, i) => {
                  const st = stateOf(r);
                  const fee = (Number(r.service_fee || 0) + Number(r.fbc_fee || 0)) * rateOf(r);
                  const loss = calcLoss(r, st === true);
                  return (
                    <div key={r.id} style={{ display: "grid", gridTemplateColumns: "78px 142px 96px 70px 104px 52px 82px 84px 78px 152px 90px", fontSize: 11, borderBottom: `1px solid ${C.line}`, background: (refPending(r) && st === null) ? "rgba(226,86,76,.07)" : (i % 2 ? C.bg : "transparent") }}>
                      <div style={{ padding: "7px 8px", borderRight: `1px solid ${C.line}`, color: C.sub }}>{(r.order_date || "").slice(5)}</div>
                      <div style={{ padding: "7px 8px", borderRight: `1px solid ${C.line}`, overflow: "hidden", textOverflow: "ellipsis" }} title={r.order_no}>{r.order_no}</div>
                      <div style={{ padding: "7px 8px", borderRight: `1px solid ${C.line}`, color: C.sub, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={r.product || ""}>{cnMap[r.plat_sku] || r.product || "—"}</div>
                      <div style={{ padding: "7px 8px", borderRight: `1px solid ${C.line}`, textAlign: "right" }}>{r.refund_amt ? eur(r.refund_amt) : "—"}</div>
                      <div style={{ padding: "7px 8px", borderRight: `1px solid ${C.line}`, color: C.sub }}>{REFUND_REASON[r.refund_reason] || r.refund_reason || "—"}</div>
                      <div style={{ padding: "7px 8px", borderRight: `1px solid ${C.line}`, color: r.refund_shipped ? C.ref : C.faint }}>{r.refund_shipped ? "是" : "否"}</div>
                      <div style={{ padding: "7px 8px", borderRight: `1px solid ${C.line}`, textAlign: "right", color: C.sub }}>{r.landed_cost ? money(r.landed_cost) : "—"}</div>
                      <div style={{ padding: "7px 8px", borderRight: `1px solid ${C.line}`, textAlign: "right", color: C.sub }}>{fee ? money(fee) : "—"}</div>
                      <div style={{ padding: "7px 8px", borderRight: `1px solid ${C.line}`, textAlign: "right", fontWeight: hasReimb(r) ? 700 : 400, color: hasReimb(r) ? (reimbOf(r) > 0 ? C.brand : C.ref) : C.faint }}
                        title={hasReimb(r) ? `${REIMB_TYPE[r.reimb_type] || r.reimb_type || "亚马逊赔偿"}${r.reimb_date ? " · " + r.reimb_date : ""}` : ""}>
                        {hasReimb(r) ? `${reimbOf(r) > 0 ? "+" : ""}${eur(reimbOf(r))}` : "—"}
                      </div>
                      <div style={{ padding: "6px 8px", borderRight: `1px solid ${C.line}`, display: "flex", gap: 4, alignItems: "center" }}>
                        {hasReimb(r)
                          ? <span style={{ fontSize: 11, color: C.brand, fontWeight: 700 }} title={`${REIMB_TYPE[r.reimb_type] || r.reimb_type || "亚马逊赔偿"}，已冲减损失`}>已赔付</span>
                          : r.refund_reason === "shipping-refused"
                          ? <span style={{ fontSize: 11, color: C.watch }}>拒收 · 只损运费</span>
                          : !refShipped(r)
                          ? <span style={{ fontSize: 11, color: C.faint }} title="货没出仓，货值不计损，按默认口径">未出仓 · 默认</span>
                          // 亚马逊：可售性由退货报告 detailed-disposition 自动判定，不再人工点选 (KK 2026-12-15)
                          : isAmz(r)
                          ? <span style={{ fontSize: 11, fontWeight: 700, color: r.refund_saleable === true ? C.brand : C.ref }}
                              title="自动判定：亚马逊客户退货报告 detailed-disposition — SELLABLE=可售，其余=不可售；不再人工核实">自动 · {r.refund_saleable === true ? "可售" : "不可售"}</span>
                          : <>
                              <Btn on={st === true} onClick={() => setRefDraft(d => ({ ...d, [r.id]: true }))}>可售</Btn>
                              <Btn on={st === false} onClick={() => setRefDraft(d => ({ ...d, [r.id]: false }))}>不可售</Btn>
                              <Btn on={st === null} onClick={() => setRefDraft(d => { const x = { ...d }; delete x[r.id]; return x; })}>待核</Btn>
                            </>}
                      </div>
                      <div style={{ padding: "7px 8px", textAlign: "right", fontWeight: 700, color: loss > 0 ? C.brand : C.ref }} title={loss > 0 ? "赔付金额超过损失，净额为正（收回）" : ""}>{money(loss)}</div>
                    </div>
                  );
                })}
              </div>
              <div style={{ padding: "12px 18px", borderTop: `1px solid ${C.line}`, display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ fontSize: 11, color: C.faint }}>
                  只核已出仓的退款（可售/不可售）；亚马逊由退货报告自动判定、无需人工核；拒收与未出仓按固定口径自动算，不占待核。改动直接写库并重算净损失与毛利
                </span>
                <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
                  <button onClick={() => setShowRefAudit(false)} style={{ padding: "6px 14px", background: C.panel2, border: `1px solid ${C.line}`, borderRadius: 6, color: C.sub, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>取消</button>
                  <button disabled={refSaving} onClick={async () => {
                    setRefSaving(true);
                    const todo = list.filter(r => (stateOf(r) ?? null) !== (r.refund_saleable ?? null));
                    let ok = 0, fail = 0;
                    for (const r of todo) {
                      const v = stateOf(r);
                      const { error } = await supabase.from("order_records")
                        .update({ refund_saleable: v, refund_loss: calcLoss(r, v === true) }).eq("id", r.id);
                      if (error) { fail++; continue; }
                      ok++;
                      // 库存联动（KK 2026-12-12）：标「可售」→ 货回仓可再卖，库存加回件数；
                      //   改回不可售/待定 → 撤回。qty_return_restock 是「已核实可售、平台还没转可用」的件数，
                      //   每日库存同步按 available + restock 计算，不会被平台值覆盖掉 — KK 2026-12-12
                      if ((r.platform || "") === "cdiscount" && r.plat_sku) {
                        const q = Number(r.qty || 1);
                        const delta = ((v === true ? 1 : 0) - (r.refund_saleable === true ? 1 : 0)) * q;
                        if (delta !== 0) {
                          const { data: inv } = await supabase.from("inventory")
                            .select("id,stock_qty,listed_qty,qty_return_restock")
                            .eq("platform", "cdiscount").eq("sku", r.plat_sku).limit(1);
                          if (inv && inv.length) {
                            const row = inv[0];
                            await supabase.from("inventory").update({
                              qty_return_restock: Math.max(Number(row.qty_return_restock || 0) + delta, 0),
                              stock_qty: Math.max(Number(row.stock_qty || 0) + delta, 0),
                              stock_updated_at: new Date().toISOString(),
                            }).eq("id", row.id);
                          }
                        }
                      }
                    }
                    setRefSaving(false); setShowRefAudit(false); loadRows();
                    if (fail) alert(`已保存 ${ok} 条，失败 ${fail} 条` + (ok === 0 ? "\n\n保存失败通常是账号无此权限，请联系 KK 确认账号角色。" : ""));
                  }} style={{ padding: "6px 16px", background: refSaving ? C.panel2 : C.brand, border: `1px solid ${refSaving ? C.line : C.brand}`, borderRadius: 6, color: refSaving ? C.faint : "#fff", fontSize: 12, fontWeight: 700, cursor: refSaving ? "wait" : "pointer", fontFamily: "inherit" }}>
                    {refSaving ? "保存中…" : "确认提交"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {loaded && view.length === 0 && !err && (
        <div style={{ background: C.panel, border: `1px dashed ${C.line}`, borderRadius: 12, padding: 50, textAlign: "center", color: C.faint, fontSize: 13, lineHeight: 1.9 }}>
          {rows.length === 0 ? <>
            暂无订单记录<br />
            <span style={{ fontSize: 12 }}>Excel 导入: node scripts/import-orders.mjs {"<文件>"}（表头按 Excel：日期/订单号/地区/名字/产品/sku/到仓价/售价/到手营业额/折合/毛利润/毛利率/邮件/索评/退款）</span>
          </> : <>
            当前筛选下没有订单<br />
            <span style={{ fontSize: 12 }}>库里共 {rows.length} 单，换一个平台或店铺再看</span>
          </>}
        </div>
      )}

    </div>
  );
}

// ---------------- ASIN 生命周期 ----------------
// KK 2026-09-18 定: 选一个 ASIN → 下面四个板块
//   ① 上架日期 · 当下排名   ② 关键词排名   ③ 广告数据   ④ 盈利情况
// 数据来源待接 SP-API, 当前只落结构 (表头 + 空态), 不做录入/不建表
function AsinLifecycle() {
  const [asin, setAsin] = useState("");
  const [store, setStore] = useState("");
  const [site, setSite] = useState("");
  const SITES = ["FR", "DE", "UK", "IT", "ES", "BE", "NL", "SE"];
  const inputStyle = { fontSize: 12, color: C.ink, background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, padding: "6px 10px", outline: "none" };

  // 空板块骨架: 标题 + 字段表头 + 空态
  const Block = ({ idx, title, sub, cols, note, wide }) => (
    <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px", borderBottom: `1px solid ${C.line}` }}>
        <span style={{ fontSize: 11, color: C.brand, border: `1px solid ${C.brand}`, borderRadius: 4, padding: "1px 6px", fontWeight: 600 }}>{idx}</span>
        <span style={{ fontSize: 13, fontWeight: 700 }}>{title}</span>
        <span style={{ fontSize: 11, color: C.sub }}>{sub}</span>
        <span style={{ marginLeft: "auto", fontSize: 11, color: C.sub, border: `1px solid ${C.line}`, borderRadius: 4, padding: "1px 6px" }}>尚未接入</span>
      </div>
      <div style={{ overflowX: "auto" }}>
        <div style={{ display: "grid", gridTemplateColumns: cols.map(w => w.w).join(" "), background: "#1f3a68", minWidth: wide ? 1080 : 720 }}>
          {cols.map((c, i) => (
            <div key={i} style={{ padding: "8px 10px", fontSize: 11, color: "#fff", fontWeight: 600, whiteSpace: "nowrap" }}>{c.l}</div>
          ))}
        </div>
        <div style={{ padding: "30px 10px", textAlign: "center", color: C.faint, fontSize: 12, lineHeight: 1.9 }}>
          {note}<br />
          <span style={{ fontSize: 11 }}>字段结构已就绪 · 等 SP-API 凭证接入后自动取数</span>
        </div>
      </div>
    </div>
  );

  const BLOCKS = [
    {
      idx: "①", title: "上架日期 · 当下排名", sub: "每个 ASIN 一行", wide: true,
      cols: [
        { l: "ASIN", w: "150px" }, { l: "SKU", w: "120px" }, { l: "产品名 / 款式", w: "170px" },
        { l: "店铺", w: "80px" }, { l: "站点", w: "70px" }, { l: "上架日期", w: "100px" },
        { l: "在售天数", w: "85px" }, { l: "当前 BSR", w: "90px" }, { l: "上期 BSR", w: "90px" },
        { l: "排名变化", w: "85px" }, { l: "更新日期", w: "100px" },
      ],
      note: "在售天数 / 排名变化 由系统自动计算",
    },
    {
      idx: "②", title: "关键词排名", sub: "一个 ASIN 可有多行关键词", wide: true,
      cols: [
        { l: "关键词", w: "220px" }, { l: "自然排名", w: "90px" }, { l: "广告排名", w: "90px" },
        { l: "上期排名", w: "90px" }, { l: "变化", w: "80px" }, { l: "月搜索量", w: "100px" },
        { l: "统计日期", w: "100px" },
      ],
      note: "变化 = 上期排名 − 本期排名 (正数=上升)",
    },
    {
      idx: "③", title: "广告数据", sub: "按周 / 按月汇总", wide: true,
      cols: [
        { l: "统计周期", w: "110px" }, { l: "曝光量", w: "90px" }, { l: "点击量", w: "85px" },
        { l: "点击率", w: "80px" }, { l: "广告花费", w: "100px" }, { l: "广告订单量", w: "95px" },
        { l: "广告销售额", w: "105px" }, { l: "ACOS", w: "80px" }, { l: "CPC", w: "80px" },
      ],
      note: "点击率 / ACOS / CPC 由系统自动计算 (花费与销售额按站点币种)",
    },
    {
      idx: "④", title: "盈利情况", sub: "按站点币种", wide: true,
      cols: [
        { l: "售价", w: "90px" }, { l: "到仓成本", w: "95px" }, { l: "头程分摊", w: "95px" },
        { l: "亚马逊佣金", w: "105px" }, { l: "FBA 配送费", w: "105px" }, { l: "广告花费分摊", w: "105px" },
        { l: "毛利", w: "95px" }, { l: "毛利率", w: "85px" }, { l: "累计销量", w: "90px" },
        { l: "累计利润", w: "100px" },
      ],
      note: "毛利 = 售价 − 到仓成本 − 头程分摊 − 佣金 − FBA − 广告分摊; 累计利润 = 毛利 × 累计销量",
    },
  ];

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>ASIN 生命周期</div>
          <div style={{ fontSize: 12, color: C.sub, marginTop: 3 }}>
            选一个 ASIN 看全周期: 上架与排名 · 关键词排名 · 广告数据 · 盈利情况
          </div>
        </div>
        <div style={{ marginLeft: "auto" }}>
          <span style={{ fontSize: 12, color: C.ink, fontWeight: 600, padding: "3px 10px", borderRadius: 6, background: C.panel, border: `1px solid ${C.line}` }}>结构就绪 · 待接 SP-API</span>
        </div>
      </div>

      {/* 顶部筛选: 选 ASIN / 店铺 / 站点 */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: "12px 14px", marginBottom: 14 }}>
        <span style={{ fontSize: 12, color: C.sub }}>ASIN</span>
        <input value={asin} onChange={e => setAsin(e.target.value.toUpperCase())} placeholder="例: B0FNWSZZH7"
          style={{ ...inputStyle, width: 190, fontFamily: "monospace", letterSpacing: ".03em" }} />
        <span style={{ fontSize: 12, color: C.sub, marginLeft: 4 }}>店铺</span>
        <select value={store} onChange={e => setStore(e.target.value)} style={{ ...inputStyle, width: 120 }}>
          <option value="">全部店铺</option>
          {OPS_FIXED_STORES.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <span style={{ fontSize: 12, color: C.sub, marginLeft: 4 }}>站点</span>
        <select value={site} onChange={e => setSite(e.target.value)} style={{ ...inputStyle, width: 110 }}>
          <option value="">全部站点</option>
          {SITES.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <span style={{ marginLeft: "auto", fontSize: 11, color: C.faint }}>
          查询功能待数据接入后启用
        </span>
      </div>

      <div style={{ display: "grid", gap: 12 }}>
        {BLOCKS.map(b => <Block key={b.idx} {...b} />)}
      </div>
    </div>
  );
}

// ---------------- 推广四页 · 诗琪可自助「设计整页」的区块编辑器 ----------------
// 表 promo_page_data (sql/create_promo_page_data.sql): 每页一行
//   title/subtitle = 页头; blocks = 有序区块 [table|note|kpi], 支持整行/半行排版
//   columns/rows = 第一个表格区块的兼容镜像; 老数据无 blocks 时自动生成一个表格区块
// 可写: admin + fr + cd_promotion(诗琪); 其余只读。改动先进待提交 → 确认提交(密码) → 入库
function PromoConfigTable({ page, storeScoped }) {
  const [role, setRole] = useState(null);
  const [plat, setPlat] = useState("amz");   // 平台维度: amz / cd / mano，各平台各一份页面配置
  // 店铺维度 (KK 2026-12-16)：仅 storeScoped 页（广告分析）启用，按「全部店铺 + 该平台店铺」两级切换
  //   "" = 全部店铺（原汇总配置），具体店名 = 该店单独一份配置；口径与库存统计/订单明细一致
  const [store, setStore] = useState("");
  const [cfg, setCfg] = useState(null);
  const [draft, setDraft] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [pwd, setPwd] = useState("");
  const [newCol, setNewCol] = useState({ label: "", type: "text", src: "", calc: "", w: 130 });
  const [openCols, setOpenCols] = useState({});
  // —— 从阿里云 API 导入 ——
  const [impOpen, setImpOpen] = useState(false);
  const [impTarget, setImpTarget] = useState("");
  const [impUrl, setImpUrl] = useState("/data/order_records?platform=eq.cdiscount&limit=100");
  const [impToken, setImpToken] = useState("");
  const [impRows, setImpRows] = useState(null);
  const [impFields, setImpFields] = useState([]);
  const [impMap, setImpMap] = useState({});
  const [impMode, setImpMode] = useState("append");
  const [impErr, setImpErr] = useState(null);
  const [impBusy, setImpBusy] = useState(false);

  const canEdit = ["admin", "fr", "cd_promotion"].includes(role);
  const API_BASE = "https://8.163.102.151.sslip.io:8443";
  const IMP_PRESETS = [
    { label: "CD 订单", path: "/data/order_records?platform=eq.cdiscount&limit=100" },
    { label: "CD 库存", path: "/data/inventory?platform=eq.cdiscount&limit=100" },
    { label: "MM 订单", path: "/data/mm_order?limit=100" },
    { label: "MM 库存快照", path: "/data/mm_stock_snapshot?limit=100" },
    { label: "AMZ 库存快照", path: "/data/fba_stock_daily?limit=100" },
    { label: "运维费用", path: "/data/opsfee_monthly?limit=100" },
    { label: "汇率", path: "/data/fx_rates?limit=100" },
  ];
  const uid = () => "b" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const normBlock = (b) => {
    const id = b.id || uid();
    if (b.type === "table") return { ...b, id, columns: b.columns || [], rows: b.rows || [] };
    if (b.type === "kpi") return { ...b, id, items: b.items || [] };
    return { ...b, id, text: b.text || "" };
  };
  const blocksOf = (c) => {
    const arr = Array.isArray(c.blocks) ? c.blocks : [];
    if (arr.length) return arr.map(normBlock);
    return [{ id: uid(), type: "table", title: "数据表", width: "full", columns: c.columns || [], rows: c.rows || [] }];
  };

  // —— 列设计 / 数据口径：安全公式求值（只认数字、{字段}、四则、括号与 round/abs/min/max；绝不 eval）——
  const numOf = (v) => {
    if (typeof v === "number") return v;
    const s = String(v ?? "").replace(/[,%\s]/g, "");
    if (!s) return 0;
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
  };
  const evalCalc = (expr, ctx) => {
    try {
      const s = String(expr || "").trim();
      if (!s) return { ok: false, v: "" };
      const toks = [];
      const re = /\s*(\d+(?:\.\d+)?|\{[\u4e00-\u9fa5A-Za-z_][\u4e00-\u9fa5A-Za-z0-9_.]*\}|[\u4e00-\u9fa5A-Za-z_][\u4e00-\u9fa5A-Za-z0-9_.]*|[()+\-*/,])\s*/y;
      let i = 0;
      while (i < s.length) {
        re.lastIndex = i;
        const m = re.exec(s);
        if (!m) throw new Error("公式含不支持字符：" + s.slice(i, i + 8));
        toks.push(m[1]); i = re.lastIndex;
      }
      let p = 0;
      const peek = () => toks[p];
      const eat = (t) => { if (toks[p] === t) { p++; return true; } return false; };
      const ident = () => {
        const t = toks[p++];
        if (!t) throw new Error("公式不完整");
        if (t.startsWith("{") && t.endsWith("}")) return t.slice(1, -1);
        if (/^[\u4e00-\u9fa5A-Za-z_]/.test(t)) return t;
        throw new Error("期望字段：" + t);
      };
      const parseExpr = () => {
        let v = parseTerm();
        while (peek() === "+" || peek() === "-") {
          const op = toks[p++]; const r = parseTerm();
          v = op === "+" ? v + r : v - r;
        }
        return v;
      };
      const parseTerm = () => {
        let v = parseFactor();
        while (peek() === "*" || peek() === "/") {
          const op = toks[p++]; const r = parseFactor();
          if (op === "/" && r === 0) throw new Error("除数为 0");
          v = op === "*" ? v * r : v / r;
        }
        return v;
      };
      const parseFactor = () => {
        if (eat("-")) return -parseFactor();
        if (eat("(")) { const v = parseExpr(); if (!eat(")")) throw new Error("括号未闭合"); return v; }
        const t = peek();
        if (!t) throw new Error("公式不完整");
        if (/^\d/.test(t)) { p++; return Number(t); }
        const name = ident();
        if (eat("(")) {
          const args = [];
          if (!eat(")")) {
            do { args.push(parseExpr()); } while (eat(","));
            if (!eat(")")) throw new Error("函数括号未闭合");
          }
          const f = name.toLowerCase();
          const d = args[1] ?? 2;
          if (f === "round") return Math.round((args[0] || 0) * Math.pow(10, d)) / Math.pow(10, d);
          if (f === "abs") return Math.abs(args[0] || 0);
          if (f === "min") return Math.min(...args);
          if (f === "max") return Math.max(...args);
          throw new Error("未知函数：" + name);
        }
        return numOf(ctx && ctx[name]);
      };
      const v = parseExpr();
      if (p !== toks.length) throw new Error("公式尾部有多余内容");
      return { ok: true, v: Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : 0 };
    } catch (e) { return { ok: false, v: String(e.message || e) }; }
  };
  const cellVal = (row, c) => {
    const src = c.src || c.k;
    const raw = row && row._raw ? row._raw : (row || {});
    const base = raw[src] !== undefined ? raw[src] : ((row || {})[c.k] ?? "");
    if (!c.calc) return base;
    const r = evalCalc(c.calc, raw);
    return r.ok ? r.v : ("⚠" + r.v);
  };
  const visibleCols = (b) => (b.columns || []).filter(c => !c.hidden);

  useEffect(() => {
    let on = true;
    supabase.auth.getUser().then(({ data }) => { if (on) setRole(getUserRole(data?.user?.email || "")); });
    return () => { on = false; };
  }, []);

  const load = async () => {
    setBusy(true); setErr(null);
    let q = supabase.from("promo_page_data").select("*").eq("page", page).eq("platform", plat);
    if (storeScoped) q = q.eq("store", store);
    const { data, error } = await q.maybeSingle();
    if (error) { setErr(String(error.message || error)); setBusy(false); return; }
    const c = data || { page, platform: plat, store, title: storeScoped ? (store || "全部店铺") : page, subtitle: "", columns: [], rows: [], blocks: [] };
    const norm = { ...c, blocks: blocksOf(c) };
    setCfg(norm);
    setDraft({ title: norm.title || "", subtitle: norm.subtitle || "", blocks: norm.blocks });
    setImpRows(null); setImpTarget("");
    setBusy(false);
  };
  useEffect(() => { load(); }, [page, plat, store]);

  const dirty = useMemo(() => {
    if (!cfg || !draft) return false;
    return JSON.stringify([draft.title, draft.subtitle, draft.blocks]) !==
           JSON.stringify([cfg.title || "", cfg.subtitle || "", cfg.blocks || []]);
  }, [cfg, draft]);

  const put = (fn) => setDraft(d => { const n = JSON.parse(JSON.stringify(d)); fn(n); return n; });
  const setMeta = (k, v) => put(n => { n[k] = v; });
  const findB = (n, id) => n.blocks.find(b => b.id === id);
  const updateBlock = (id, patch) => put(n => { const b = findB(n, id); if (b) Object.assign(b, patch); });
  const delBlock = (id) => put(n => { n.blocks = n.blocks.filter(b => b.id !== id); });
  const moveBlock = (id, dir) => put(n => {
    const i = n.blocks.findIndex(b => b.id === id), j = i + dir;
    if (i >= 0 && j >= 0 && j < n.blocks.length) { const t = n.blocks[i]; n.blocks[i] = n.blocks[j]; n.blocks[j] = t; }
  });
  const addBlock = (type) => put(n => {
    const base = { id: uid(), type, width: "full" };
    if (type === "table") n.blocks.push({ ...base, title: "数据表", columns: [], rows: [] });
    else if (type === "kpi") n.blocks.push({ ...base, title: "指标卡", items: [{ label: "指标一", value: "0", note: "" }] });
    else n.blocks.push({ ...base, title: "文字说明", text: "" });
  });

  // —— 表格区块操作：列设计（显隐/顺序/列宽）与数据口径（来源字段/公式/新指标）都可改 ——
  const toggleCols = (bid) => setOpenCols(o => ({ ...o, [bid]: !o[bid] }));
  const setCell = (bid, ri, c, v) => put(n => {
    const b = findB(n, bid); if (!b) return;
    if (!b.rows[ri]) b.rows[ri] = {};
    const key = c.src || c.k;
    b.rows[ri][key] = v;
    if (key !== c.k) b.rows[ri][c.k] = v;
  });
  const setCol = (bid, ci, v) => put(n => { const b = findB(n, bid); if (b) b.columns[ci].label = v; });
  const setColProp = (bid, ci, prop, v) => put(n => { const b = findB(n, bid); if (b && b.columns[ci]) b.columns[ci][prop] = v; });
  const moveCol = (bid, ci, dir) => put(n => {
    const b = findB(n, bid); if (!b) return;
    const j = ci + dir; if (j < 0 || j >= b.columns.length) return;
    const t = b.columns[ci]; b.columns[ci] = b.columns[j]; b.columns[j] = t;
  });
  const toggleColHidden = (bid, ci) => put(n => {
    const b = findB(n, bid); if (!b || !b.columns[ci]) return;
    b.columns[ci].hidden = !b.columns[ci].hidden;
  });
  const delCol = (bid, ci) => put(n => {
    const b = findB(n, bid); if (!b) return;
    const col = b.columns[ci]; b.columns.splice(ci, 1); b.rows.forEach(r => delete r[col.k]);
  });
  const delRow = (bid, ri) => put(n => { const b = findB(n, bid); if (b) b.rows.splice(ri, 1); });
  const addRow = (bid) => put(n => { const b = findB(n, bid); if (b) b.rows.push({}); });
  const doAddCol = (bid) => {
    const label = newCol.label.trim();
    if (!label) return;
    const k = "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 4);
    put(n => {
      const b = findB(n, bid); if (!b) return;
      b.columns.push({ k, label, type: newCol.type, src: newCol.src.trim(), calc: newCol.calc.trim(), w: Number(newCol.w) || 130, hidden: false });
      b.rows.forEach(r => { r[k] = ""; });
    });
    setNewCol({ label: "", type: "text", src: "", calc: "", w: 130 });
  };
  // —— 指标卡操作 ——
  const setKpi = (bid, i, k, v) => put(n => { const b = findB(n, bid); if (b?.items[i]) b.items[i][k] = v; });
  const addKpi = (bid) => put(n => { const b = findB(n, bid); if (b) b.items.push({ label: "新指标", value: "0", note: "" }); });
  const delKpi = (bid, i) => put(n => { const b = findB(n, bid); if (b) b.items.splice(i, 1); });

  const tables = (draft?.blocks || []).filter(b => b.type === "table");
  const targetTable = tables.find(b => b.id === impTarget) || tables[0];

  // —— API 拉取 → 字段映射 → 导入指定表格区块 ——
  const doFetchApi = async () => {
    if (!impToken.trim()) { setImpErr("请填 API token（诗琪/雪梅各自的那把 key）"); return; }
    if (!targetTable) { setImpErr("本页还没有数据表格，请先加一个表格区块"); return; }
    setImpBusy(true); setImpErr(null); setImpRows(null);
    try {
      const url = API_BASE + impUrl + (impUrl.includes("?") ? "&" : "?") + "t=" + encodeURIComponent(impToken.trim());
      const r = await fetch(url);
      const d = await r.json();
      if (!d.ok) throw new Error(d.msg || ("HTTP " + r.status));
      const rows = d.data?.rows || [];
      if (!rows.length) throw new Error("这个查询没有返回数据行，换个条件试试");
      const fields = Object.keys(rows[0]);
      setImpFields(fields); setImpRows(rows);
      const guess = {};
      targetTable.columns.forEach(c => {
        const key = (c.k || "").toLowerCase(), label = (c.label || "").toLowerCase();
        const hit = fields.find(f => f.toLowerCase() === key || f.toLowerCase() === label)
                 || fields.find(f => f.toLowerCase().includes(key) || f.toLowerCase().includes(label));
        if (hit) guess[c.k] = hit;
      });
      setImpMap(guess);
    } catch (e) { setImpErr(String(e.message || e)); }
    setImpBusy(false);
  };
  const doImportApi = () => {
    if (!impRows?.length || !targetTable) return;
    const mapped = impRows.map(row => {
      const o = { _raw: row };
      targetTable.columns.forEach(c => {
        const f = impMap[c.k] || c.src;
        if (f) {
          o[f] = row[f] ?? "";
          if (f !== c.k) o[c.k] = row[f] ?? "";
        }
      });
      return o;
    });
    put(n => {
      const b = findB(n, targetTable.id); if (!b) return;
      b.rows = impMode === "replace" ? mapped : [...b.rows, ...mapped];
    });
    setImpOpen(false); setImpRows(null); setImpErr(null); setImpToken("");
  };

  const submit = async () => {
    if (pwd !== "852963") { setErr("密码不对"); return; }
    setBusy(true); setErr(null);
    const first = draft.blocks.find(b => b.type === "table") || { columns: [], rows: [] };
    const row = {
      page, platform: plat, title: draft.title, subtitle: draft.subtitle, blocks: draft.blocks,
      columns: first.columns || [], rows: first.rows || [],
      updated_at: new Date().toISOString(),
    };
    if (storeScoped) row.store = store;   // 按店铺分开存：store="" 存汇总，具体店名存各店
    const { error } = await supabase.from("promo_page_data").upsert(row,
      { onConflict: storeScoped ? "page,platform,store" : "page,platform" });
    setBusy(false);
    if (error) { setErr(String(error.message || error)); return; }
    setConfirm(false); setPwd(""); await load();
  };

  if (!draft) return <div style={{ fontSize: 13, color: C.sub }}>{busy ? "加载中…" : (err ? "加载失败：" + err : "无数据")}</div>;

  const inp = { fontSize: 12, color: C.ink, background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, padding: "6px 8px", outline: "none" };
  const tinyBtn = { ...inp, cursor: "pointer", padding: "4px 9px" };
  const TYPE_LABEL = { table: "数据表格", note: "文字方框", kpi: "指标卡" };
  const PLATS = [{ k: "amz", l: "amazon" }, { k: "cd", l: "cdiscount" }, { k: "mano", l: "manomano" }];
  // 店铺口径与库存统计/订单明细一致：PLAT_ACCOUNTS(amazon=OPS_FIXED_STORES, cdiscount=梦想, manomano=飞鸟)
  const STORE_BY_PLAT = {
    amz: ["", ...OPS_FIXED_STORES],
    cd: ["", ...PLAT_ACCOUNTS.cdiscount],
    mano: ["", ...PLAT_ACCOUNTS.manomano],
  };
  const curStores = STORE_BY_PLAT[plat] || [""];
  const switchPlat = (v) => {
    if (v === plat) return;
    if (dirty && !window.confirm("当前平台还有未提交的改动，切换平台会丢弃这些改动，继续？")) return;
    setPlat(v);
    if (storeScoped) setStore("");   // 切平台回到「全部店铺」，避免残留上一平台的店名
  };
  const switchStore = (v) => {
    if (v === store) return;
    if (dirty && !window.confirm("当前店铺还有未提交的改动，切换店铺会丢弃这些改动，继续？")) return;
    setStore(v);
  };

  const renderBlock = (b) => (
    <div key={b.id} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: "14px 16px", gridColumn: b.width === "half" ? "span 1" : "span 2", minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
        <span style={{ fontSize: 10, color: C.brand, background: C.panel2, padding: "2px 7px", borderRadius: 5 }}>{TYPE_LABEL[b.type] || b.type}</span>
        {canEdit ? (
          <input value={b.title || ""} onChange={e => updateBlock(b.id, { title: e.target.value })} style={{ ...inp, border: "none", background: "transparent", fontWeight: 700, padding: "2px 4px", width: 170 }} />
        ) : (
          <span style={{ fontSize: 13, fontWeight: 700 }}>{b.title}</span>
        )}
        {canEdit && (
          <span style={{ marginLeft: "auto", display: "flex", gap: 6, alignItems: "center" }}>
            <select value={b.width || "full"} onChange={e => updateBlock(b.id, { width: e.target.value })} style={{ ...tinyBtn }} title="区块占整行或半行">
              <option value="full">整行</option><option value="half">半行</option>
            </select>
            <button onClick={() => moveBlock(b.id, -1)} style={tinyBtn} title="上移">↑</button>
            <button onClick={() => moveBlock(b.id, 1)} style={tinyBtn} title="下移">↓</button>
            <button onClick={() => delBlock(b.id)} style={{ ...tinyBtn, color: C.rec }}>删除区块</button>
          </span>
        )}
      </div>

      {b.type === "note" && (
        canEdit
          ? <textarea value={b.text || ""} onChange={e => updateBlock(b.id, { text: e.target.value })} rows={4} placeholder="在这里写说明文字…" style={{ ...inp, width: "100%", resize: "vertical", lineHeight: 1.6 }} />
          : <div style={{ whiteSpace: "pre-wrap", fontSize: 12, color: C.sub, lineHeight: 1.7 }}>{b.text}</div>
      )}

      {b.type === "kpi" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(140px,1fr))", gap: 8 }}>
          {(b.items || []).map((it, i) => (
            <div key={i} style={{ position: "relative", background: C.panel2, border: `1px solid ${C.line}`, borderRadius: 8, padding: "10px 12px" }}>
              {canEdit && <span onClick={() => delKpi(b.id, i)} title="删除指标" style={{ position: "absolute", right: 8, top: 4, cursor: "pointer", color: C.rec, fontWeight: 700 }}>×</span>}
              {canEdit ? (
                <>
                  <input value={it.label ?? ""} onChange={e => setKpi(b.id, i, "label", e.target.value)} style={{ ...inp, width: "100%", border: "none", background: "transparent", padding: 0, color: C.sub }} placeholder="指标名" />
                  <input value={it.value ?? ""} onChange={e => setKpi(b.id, i, "value", e.target.value)} style={{ ...inp, width: "100%", border: "none", background: "transparent", padding: "4px 0", fontSize: 21, fontWeight: 700, color: C.brand }} placeholder="数值" />
                  <input value={it.note ?? ""} onChange={e => setKpi(b.id, i, "note", e.target.value)} style={{ ...inp, width: "100%", border: "none", background: "transparent", padding: 0, color: C.faint }} placeholder="备注（可选）" />
                </>
              ) : (
                <>
                  <div style={{ fontSize: 11, color: C.sub }}>{it.label}</div>
                  <div style={{ fontSize: 21, fontWeight: 700, color: C.brand, margin: "4px 0" }}>{it.value}</div>
                  {it.note && <div style={{ fontSize: 10, color: C.faint }}>{it.note}</div>}
                </>
              )}
            </div>
          ))}
          {canEdit && <button onClick={() => addKpi(b.id)} style={{ ...tinyBtn, minHeight: 70, color: C.brand }}>＋ 加指标</button>}
        </div>
      )}

      {b.type === "table" && (
        <>
          {canEdit && (
            <div style={{ marginBottom: 10, border: `1px solid ${C.line}`, borderRadius: 8, background: C.bg }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 10px", cursor: "pointer" }} onClick={() => toggleCols(b.id)}>
                <span style={{ fontSize: 12, fontWeight: 600, color: C.ink }}>列设置 / 数据口径（{visibleCols(b).length}/{b.columns?.length || 0} 列显示）</span>
                <span style={{ fontSize: 11, color: C.faint }}>{openCols[b.id] ? "收起 ▲" : "展开 ▼"}</span>
              </div>
              {openCols[b.id] && (
                <div style={{ padding: "0 10px 10px", display: "grid", gap: 6 }}>
                  {(b.columns || []).map((c, ci) => {
                    const pv = cellVal((b.rows || [])[0] || {}, c);
                    return (
                      <div key={c.k} style={{ display: "grid", gridTemplateColumns: "120px 120px minmax(190px,1fr) 66px 42px 28px 28px 42px", gap: 6, alignItems: "center" }}>
                        <input value={c.label ?? ""} onChange={e => setCol(b.id, ci, e.target.value)} placeholder="列名" style={inp} />
                        <input value={c.src ?? ""} onChange={e => setColProp(b.id, ci, "src", e.target.value)} placeholder={`字段(默认 ${c.k})`} style={inp} />
                        <input value={c.calc ?? ""} onChange={e => setColProp(b.id, ci, "calc", e.target.value)} placeholder="公式：round({售价}*{数量},2)" style={inp} />
                        <input type="number" value={c.w ?? 130} onChange={e => setColProp(b.id, ci, "w", Number(e.target.value) || 130)} title="列宽 px" style={inp} />
                        <button onClick={() => toggleColHidden(b.id, ci)} style={{ ...tinyBtn, color: c.hidden ? C.faint : C.brand }} title="显示/隐藏">{c.hidden ? "隐" : "显"}</button>
                        <button onClick={() => moveCol(b.id, ci, -1)} disabled={ci === 0} style={tinyBtn} title="左移">←</button>
                        <button onClick={() => moveCol(b.id, ci, 1)} disabled={ci === (b.columns?.length || 0) - 1} style={tinyBtn} title="右移">→</button>
                        <button onClick={() => delCol(b.id, ci)} style={{ ...tinyBtn, color: C.rec }} title="删除列">删</button>
                        {!!c.calc && <div style={{ gridColumn: "1 / -1", fontSize: 11, color: String(pv).startsWith("⚠") ? C.rec : C.faint }}>
                          口径预览（第 1 行）：{String(pv ?? "").slice(0, 140)}
                        </div>}
                      </div>
                    );
                  })}
                  <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                    <input value={newCol.label} onChange={e => setNewCol(o => ({ ...o, label: e.target.value }))} placeholder="新指标列名" style={inp} />
                    <input value={newCol.src} onChange={e => setNewCol(o => ({ ...o, src: e.target.value }))} placeholder="来源字段" style={inp} />
                    <input value={newCol.calc} onChange={e => setNewCol(o => ({ ...o, calc: e.target.value }))} placeholder="公式（可空）" style={{ ...inp, width: 220 }} />
                    <button onClick={() => doAddCol(b.id)} style={{ ...tinyBtn, color: C.brand }}>＋ 加指标列</button>
                  </div>
                </div>
              )}
            </div>
          )}
          <div style={{ overflow: "auto", border: `1px solid ${C.line}`, borderRadius: 8 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, minWidth: Math.max(560, visibleCols(b).reduce((s, c) => s + (Number(c.w) || 130), 0) + 60) }}>
              <thead>
                <tr style={{ background: "#1f3a68", color: "#fff" }}>
                  <th style={{ padding: "9px 8px", textAlign: "left", width: 42, borderRight: "1px solid #ffffff22" }}>#</th>
                  {visibleCols(b).map((c) => (
                    <th key={c.k} style={{ padding: "9px 8px", textAlign: "left", width: Number(c.w) || 130, minWidth: Number(c.w) || 130 }}>
                      {canEdit ? (
                        <input value={c.label} onChange={e => setCol(b.id, b.columns.findIndex(x => x.k === c.k), e.target.value)} style={{ ...inp, width: "100%", background: "transparent", color: "#fff", border: "1px solid #ffffff44" }} />
                      ) : c.label}
                    </th>
                  ))}
                  {canEdit && <th style={{ padding: "9px 8px", width: 52 }}>操作</th>}
                </tr>
              </thead>
              <tbody>
                {(b.rows || []).map((r, ri) => (
                  <tr key={ri} style={{ background: ri % 2 ? C.panel2 : C.panel, borderTop: `1px solid ${C.line}` }}>
                    <td style={{ padding: 8, color: C.faint }}>{ri + 1}</td>
                    {visibleCols(b).map((c) => {
                      const v = cellVal(r, c);
                      const isFormula = !!c.calc;
                      return (
                        <td key={c.k} style={{ padding: "5px 6px", width: Number(c.w) || 130 }}>
                          {canEdit && !isFormula
                            ? <input value={r[c.src || c.k] ?? ""} onChange={e => setCell(b.id, ri, c, e.target.value)} style={{ ...inp, width: "100%" }} />
                            : <span style={{ color: String(v).startsWith("⚠") ? C.rec : C.ink }} title={isFormula ? `口径：${c.calc}` : undefined}>{String(v ?? "")}</span>}
                        </td>
                      );
                    })}
                    {canEdit && <td style={{ padding: "5px 6px" }}><span onClick={() => delRow(b.id, ri)} style={{ cursor: "pointer", color: C.rec, fontSize: 12 }}>删除</span></td>}
                  </tr>
                ))}
                {!b.rows?.length && (
                  <tr><td colSpan={visibleCols(b).length + (canEdit ? 2 : 1)} style={{ padding: 26, textAlign: "center", color: C.faint }}>
                    {canEdit ? "还没有数据行，点下方「加一行」或「从 API 导入」" : "暂无数据"}
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {canEdit && b.type === "table" && (
        <div style={{ display: "flex", gap: 8, paddingTop: 10, flexWrap: "wrap", alignItems: "center" }}>
          <button onClick={() => addRow(b.id)} style={tinyBtn}>＋ 加一行</button>
          <button onClick={() => { setImpTarget(b.id); setImpRows(null); setImpErr(null); setImpOpen(true); }} style={{ ...tinyBtn, color: C.brand }}>↧ 从 API 导入</button>
          <span style={{ fontSize: 11, color: C.faint }}>列的新增 / 显隐 / 顺序 / 列宽 / 口径公式：点上方「列设置 / 数据口径」</span>
        </div>
      )}
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: "16px 18px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <select value={plat} onChange={e => switchPlat(e.target.value)} title="选择平台：每个平台一份独立的页面配置与数据"
            style={{ fontSize: 12, fontWeight: 700, color: "#fff", background: C.brand, border: "none", borderRadius: 7, padding: "5px 10px", cursor: "pointer", outline: "none" }}>
            {PLATS.map(p => <option key={p.k} value={p.k} style={{ color: "#1b1b1b", background: "#fff" }}>{p.l}</option>)}
          </select>
          {/* 店铺维度 (KK 2026-12-16)：广告分析页去掉固定标题，改为店铺下拉；其余页保留标题 */}
          {storeScoped ? (
            <select value={store} onChange={e => switchStore(e.target.value)} title="选择店铺：每个店铺一份独立的页面配置"
              style={{ ...inp, fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
              {curStores.map(s => <option key={s} value={s}>{s === "" ? "全部店铺" : s}</option>)}
            </select>
          ) : canEdit ? (
            <input value={draft.title} onChange={e => setMeta("title", e.target.value)} style={{ ...inp, fontSize: 15, fontWeight: 700, border: "none", background: "transparent", padding: 0, width: 220 }} />
          ) : (
            <span style={{ fontSize: 15, fontWeight: 700 }}>{draft.title}</span>
          )}
          <span style={{ fontSize: 11, color: C.faint }}>
            {canEdit ? (storeScoped ? "各店铺独立配置 · 区块可增删上下移、整行/半行 · 改完底部提交" : "标题/说明可直接改 · 区块可增删上下移、整行/半行 · 改完底部提交") : "只读"}
          </span>
          <span style={{ marginLeft: "auto", fontSize: 11, color: C.faint }}>
            {draft.blocks.length} 个区块 · {canEdit ? "可设计" : "只读"}
          </span>
        </div>
        {canEdit ? (
          <input value={draft.subtitle} onChange={e => setMeta("subtitle", e.target.value)} placeholder="添加页面说明…" style={{ ...inp, width: "100%", marginTop: 8, border: "none", background: "transparent", padding: "2px 0", color: C.sub }} />
        ) : (
          <div style={{ fontSize: 12, color: C.sub, marginTop: 5 }}>{draft.subtitle}</div>
        )}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 12, alignItems: "start" }}>
        {draft.blocks.length ? draft.blocks.map(renderBlock) : (
          <div style={{ gridColumn: "span 2", background: C.panel, border: `1px dashed ${C.line}`, borderRadius: 12, padding: 40, textAlign: "center", color: C.faint, fontSize: 13 }}>
            还没有区块，点下方「＋ 添加区块」开始设计页面（当前平台：{(PLATS.find(p => p.k === plat) || {}).l}）
          </div>
        )}
      </div>

      {canEdit && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: "12px 14px" }}>
          <span style={{ fontSize: 12, color: C.sub, fontWeight: 600 }}>＋ 添加区块</span>
          <button onClick={() => addBlock("note")} style={tinyBtn}>文字方框</button>
          <button onClick={() => addBlock("table")} style={tinyBtn}>数据表格</button>
          <button onClick={() => addBlock("kpi")} style={tinyBtn}>指标卡</button>
          <span style={{ fontSize: 11, color: C.faint, marginLeft: 6 }}>每个区块可选整行/半行，箭头调整上下顺序</span>
        </div>
      )}

      {canEdit && dirty && (
        <div style={{ position: "sticky", bottom: 0, zIndex: 20, display: "flex", alignItems: "center", gap: 12, background: "#fff8e8", border: "1px solid #e0a83a", borderRadius: 12, padding: "12px 16px", boxShadow: "0 -4px 18px #0001" }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: "#8a5d08" }}>● 有未提交的改动</span>
          <span style={{ fontSize: 11, color: "#8a5d08" }}>改动只在本页暂存，确认提交后才写入数据库</span>
          <button onClick={() => { setConfirm(true); setPwd(""); setErr(null); }} disabled={busy} style={{ marginLeft: "auto", padding: "8px 18px", background: C.brand, color: "#fff", border: "none", borderRadius: 7, cursor: "pointer", fontWeight: 700, fontSize: 12, opacity: busy ? .6 : 1 }}>确认提交</button>
          <button onClick={load} style={{ padding: "8px 14px", background: C.panel, color: C.sub, border: `1px solid ${C.line}`, borderRadius: 7, cursor: "pointer", fontSize: 12 }}>撤销全部</button>
        </div>
      )}

      {confirm && (
        <div style={{ position: "fixed", inset: 0, background: "#0008", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 999 }}>
          <div style={{ background: C.panel, borderRadius: 12, padding: 24, width: 380, border: `1px solid ${C.line}` }}>
            <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 8 }}>确认提交改动</div>
            <div style={{ fontSize: 12, color: C.sub, marginBottom: 14 }}>将覆盖本页的标题、说明与全部区块（含表格数据），请输入确认密码。</div>
            <input type="password" value={pwd} onChange={e => setPwd(e.target.value)} placeholder="密码" style={{ ...inp, width: "100%" }} />
            {err && <div style={{ fontSize: 12, color: C.rec, marginTop: 8 }}>{err}</div>}
            <div style={{ display: "flex", gap: 8, marginTop: 16, justifyContent: "flex-end" }}>
              <button onClick={() => { setConfirm(false); setPwd(""); setErr(null); }} style={{ padding: "7px 14px", background: C.panel, border: `1px solid ${C.line}`, borderRadius: 7, cursor: "pointer", color: C.sub }}>取消</button>
              <button onClick={submit} disabled={busy} style={{ padding: "7px 16px", background: C.brand, color: "#fff", border: "none", borderRadius: 7, cursor: "pointer" }}>确定</button>
            </div>
          </div>
        </div>
      )}
      {confirm === false && err && <div style={{ fontSize: 12, color: C.rec }}>{err}</div>}

      {impOpen && (
        <div style={{ position: "fixed", inset: 0, background: "#0008", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 999 }}>
          <div style={{ background: C.panel, borderRadius: 12, padding: 22, width: 640, maxHeight: "88vh", overflow: "auto", border: `1px solid ${C.line}` }}>
            <div style={{ display: "flex", alignItems: "center", marginBottom: 14 }}>
              <span style={{ fontSize: 15, fontWeight: 700 }}>从阿里云 API 导入数据</span>
              <span onClick={() => setImpOpen(false)} style={{ marginLeft: "auto", cursor: "pointer", color: C.sub, fontSize: 20, lineHeight: 1 }}>×</span>
            </div>
            <div style={{ fontSize: 12, color: C.sub, marginBottom: 14 }}>
              选目标表格 → 数据源 → 填你自己的 token → 拉取 → 对照字段 → 导入。导入后进「待提交」，仍需底部确认提交入库。
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10 }}>
              <span style={{ fontSize: 12, width: 66, color: C.sub }}>导入到</span>
              <select value={targetTable?.id || ""} onChange={e => { setImpTarget(e.target.value); setImpRows(null); }} style={{ ...inp, flex: 1 }}>
                {tables.map((t, i) => <option key={t.id} value={t.id}>{t.title || ("表格 " + (i + 1))}</option>)}
              </select>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10 }}>
              <span style={{ fontSize: 12, width: 66, color: C.sub }}>数据源</span>
              <select value={IMP_PRESETS.some(p => p.path === impUrl) ? impUrl : ""}
                onChange={e => e.target.value && setImpUrl(e.target.value)} style={{ ...inp, flex: 1 }}>
                <option value="">自定义（下方直接改）</option>
                {IMP_PRESETS.map(p => <option key={p.label} value={p.path}>{p.label}</option>)}
              </select>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "flex-start", marginBottom: 10 }}>
              <span style={{ fontSize: 12, width: 66, color: C.sub, paddingTop: 6 }}>接口路径</span>
              <input value={impUrl} onChange={e => setImpUrl(e.target.value)} style={{ ...inp, flex: 1 }}
                placeholder="/data/order_records?platform=eq.cdiscount&limit=100" />
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10 }}>
              <span style={{ fontSize: 12, width: 66, color: C.sub }}>API token</span>
              <input type="password" value={impToken} onChange={e => setImpToken(e.target.value)}
                placeholder="你的运营 key" style={{ ...inp, flex: 1 }} />
              <button onClick={doFetchApi} disabled={impBusy} style={{ padding: "7px 16px", background: C.brand, color: "#fff", border: "none", borderRadius: 7, cursor: "pointer", fontSize: 12, fontWeight: 700, opacity: impBusy ? .6 : 1 }}>
                {impBusy ? "拉取中…" : "拉取"}
              </button>
            </div>
            {impErr && <div style={{ fontSize: 12, color: C.rec, margin: "6px 0 10px 74px" }}>{impErr}</div>}

            {impRows && targetTable && (
              <>
                <div style={{ fontSize: 12, color: C.brand, margin: "12px 0 8px", fontWeight: 600 }}>
                  拉到 {impRows.length} 行 · {impFields.length} 个字段 — 对照下面的列，选每列取哪个字段（已自动猜好）
                </div>
                <div style={{ border: `1px solid ${C.line}`, borderRadius: 8, overflow: "hidden" }}>
                  {targetTable.columns.map(c => (
                    <div key={c.k} style={{ display: "flex", gap: 8, alignItems: "center", padding: "6px 10px", borderBottom: `1px solid ${C.line}` }}>
                      <span style={{ fontSize: 12, width: 110, color: C.ink }}>{c.label}</span>
                      <span style={{ fontSize: 11, color: C.faint }}>←</span>
                      <select value={impMap[c.k] || ""} onChange={e => setImpMap(m => ({ ...m, [c.k]: e.target.value }))} style={{ ...inp, flex: 1 }}>
                        <option value="">（不导入）</option>
                        {impFields.map(f => <option key={f} value={f}>{f}</option>)}
                      </select>
                      <span style={{ fontSize: 11, color: C.faint, width: 120, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {impMap[c.k] ? String(impRows[0][impMap[c.k]] ?? "").slice(0, 18) : ""}
                      </span>
                    </div>
                  ))}
                </div>
                <div style={{ display: "flex", gap: 14, alignItems: "center", margin: "14px 0", fontSize: 12 }}>
                  <label style={{ cursor: "pointer", color: impMode === "append" ? C.brand : C.sub }}>
                    <input type="radio" checked={impMode === "append"} onChange={() => setImpMode("append")} /> 追加到该表现有 {targetTable.rows?.length || 0} 行后面
                  </label>
                  <label style={{ cursor: "pointer", color: impMode === "replace" ? C.brand : C.sub }}>
                    <input type="radio" checked={impMode === "replace"} onChange={() => setImpMode("replace")} /> 替换该表现有全部行
                  </label>
                </div>
                <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                  <button onClick={() => setImpOpen(false)} style={{ padding: "8px 16px", background: C.panel, border: `1px solid ${C.line}`, borderRadius: 7, cursor: "pointer", color: C.sub, fontSize: 12 }}>取消</button>
                  <button onClick={doImportApi} style={{ padding: "8px 18px", background: C.brand, color: "#fff", border: "none", borderRadius: 7, cursor: "pointer", fontSize: 12, fontWeight: 700 }}>导入 {impRows.length} 行</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------- 广告分析 (空骨架, 待 KK 提供内容) ----------------
function AdAnalysis() {
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>广告分析</div>
          <div style={{ fontSize: 12, color: C.sub, marginTop: 3 }}>
            广告花费 / 投产比 / 关键词表现分析 · 待 KK 确认口径与数据源
          </div>
        </div>
        <div style={{ marginLeft: "auto" }}>
          <span style={{ fontSize: 12, color: C.ink, fontWeight: 600, padding: "3px 10px", borderRadius: 6, background: C.panel, border: `1px solid ${C.line}` }}>尚未接入</span>
        </div>
      </div>
      <div style={{ background: C.panel, border: `1px dashed ${C.line}`, borderRadius: 12, padding: 60, textAlign: "center", color: C.faint, fontSize: 13 }}>
        广告分析 · 待 KK 提供内容 (字段 / 口径 / 数据源)
      </div>
    </div>
  );
}

// ---------------- 办公室费用明细 (KK 2026-09-17 格式: 日期 / 项目明细 / 费用) ----------------
// 表 office_expense (sql/create_office_expense.sql); 每月一张明细表(顶部选月份)
// 录入规则与运维费用/月度核算一致: 改动只进待提交队列 → 底部「确认提交」→ 输密码 → 一次性入库
// 权限 (KK 2026-09-18 定): 可见 = admin(你) + fr(泺伊) + cd_procurement(黄丹); 登记/编辑 = 只有黄丹(+admin兜底)
// RLS 同步: sql/office_expense_access.sql
// ==================== 现金账 (仅 kinzon.eu@gmail.com 可见 — KK 2026-11-22 定) ====================
const CASH_OWNER_EMAIL = "kinzon.eu@gmail.com";

// 真实现金流出科目
const CASH_OUT_CATS = ["采购货款", "国内运费", "采购税费", "头程运费", "目的国杂费", "关税", "保险费", "人工工资", "场地租金", "办公室费用", "店铺其他费用", "VAT 实缴", "平台服务费", "其他支出"];
// 真实现金流入科目
const CASH_IN_CATS = ["资本金", "平台回款", "其他流入"];

// 支付关卡: KK 2026-11-22 定 — 只有采购 / 物流 / 办公室 / 店铺费用 是真金白银
const CASH_GATES = [
  { cat: "采购", tbl: "purchase_payments", src: "采购管理 · 付款流水", note: "货款 + 国内运费 + 税费，按付款日归月" },
  { cat: "物流", tbl: "shipments(批次去重)", src: "发货记录 · 批次费用", note: "头程 + 杂费 + 关税 + 保险，按发货日归月" },
  { cat: "办公室费用", tbl: "office_expense", src: "办公室费用", note: "会计 / 招待 / 差旅 / 设备租赁" },
  { cat: "店铺其他费用", tbl: "store_other_expense", src: "其他费用", note: "美工 / 说明书 / 包装法 / 税务" },
];
// 固定支出: 金额刚性、可预测，默认不计入，可一键开关
const CASH_FIXED = [
  { cat: "人工工资", tbl: "store_monthly_costs(人工)", note: "含社保公积金公司承担部分" },
  { cat: "场地租金", tbl: "store_monthly_costs(场地)", note: "各店仓库 / 办公室租金" },
];
// 缺口: 真实现金支出但目前没有台账
const CASH_GAP = [
  { cat: "VAT 实缴", note: "按季申报实缴，暂无台账 — 需补" },
  { cat: "平台服务费", note: "年费 / 保证金 / 汇损手续费 — 需补" },
];
// 这些不是现金流出: 亚马逊从卖家账户余额里直接扣, 不掏现金 — 不进现金账
const CASH_EXCLUDED = ["平台佣金", "FBA 配送费", "订单 VAT", "仓储费", "广告费", "弃置费", "长期仓储", "店铺月租", "EPR 生产者延伸费", "服务订阅", "入库费", "优惠券", "退货费"];

function CashBook() {
  const cur = new Date();
  const today = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}-${String(cur.getDate()).padStart(2, "0")}`;
  const [flows, setFlows] = useState([]);      // v_cashflow_monthly 月度现金流
  const [entries, setEntries] = useState([]);  // cash_entries 手动补录
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [inclFixed, setInclFixed] = useState(false); // 是否把人工/场地计入流出
  const [form, setForm] = useState(null);
  const [pwdOpen, setPwdOpen] = useState(false);
  const [pwd, setPwd] = useState("");
  const [pwdErr, setPwdErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [openGates, setOpenGates] = useState(false);
  const PWD = "852963";

  const load = () => {
    setLoading(true);
    Promise.all([
      supabase.from("v_cashflow_monthly").select("*").order("period", { ascending: false }).limit(36),
      supabase.from("cash_entries").select("*").order("entry_date", { ascending: false }).limit(200),
    ]).then(([f, e]) => {
      const bad = [f, e].find(x => x.error);
      if (bad) setErr(bad.error.message); else setErr("");
      setFlows(f.data || []);
      setEntries(e.data || []);
      setLoading(false);
    }).catch(ex => { setErr(String(ex)); setLoading(false); });
  };
  useEffect(() => { load(); }, []);

  // ---- 月度现金流计算 ----
  const ym = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}`;
  const num = (v) => Number(v || 0);
  const thisMonth = flows.find(f => f.period === ym) || {};
  const yearFlows = flows.filter(f => String(f.period || "").startsWith(String(cur.getFullYear())));
  const sumYear = (k) => yearFlows.reduce((a, f) => a + num(f[k]), 0);
  // 当月口径: core_out 已含手动补录; 全流出再加人工+场地
  const mCoreOut = num(thisMonth.core_out);
  const mFixed = num(thisMonth.labor) + num(thisMonth.site);
  const mOut = mCoreOut + (inclFixed ? mFixed : 0);
  const mIn = num(thisMonth.total_in);
  const mNet = mIn - mOut;

  // 支付关卡已录金额(仅手动补录部分, 自动汇总的不重复显示)
  const byCat = {};
  entries.forEach(r => { if (r.direction === "out") byCat[r.category] = (byCat[r.category] || 0) + num(r.amount_cny); });

  const blank = () => ({ id: null, entry_date: today, direction: "out", category: CASH_OUT_CATS[0], amount_cny: "", ref_no: "", ref_note: "" });
  const setF = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const save = () => {
    const f = form;
    if (!f.entry_date) return alert("请填日期");
    if (!f.amount_cny || Number(f.amount_cny) <= 0) return alert("金额必须大于 0");
    setPwd(""); setPwdErr(""); setPwdOpen(true);
  };
  const doSave = async () => {
    if (pwd !== PWD) { setPwdErr("密码不正确"); return; }
    setSaving(true);
    const f = form;
    const payload = {
      entry_date: f.entry_date,
      direction: f.direction,
      category: f.category,
      amount_cny: Number(f.amount_cny),
      ref_no: f.ref_no || null,
      ref_note: f.ref_note || null,
      source_table: "manual",
      auto: false,
      created_by: CASH_OWNER_EMAIL,
    };
    const { error } = f.id
      ? await supabase.from("cash_entries").update(payload).eq("id", f.id)
      : await supabase.from("cash_entries").insert(payload);
    setSaving(false);
    if (error) { setPwdErr(error.message); return; }
    setPwdOpen(false); setPwd(""); setForm(null); load();
  };
  const del = async (r) => {
    if (r.auto) return alert("这条是系统自动生成的，不能在这里删");
    if (!confirm(`删除这条记录？\n${r.entry_date} ${r.category} ¥${Number(r.amount_cny).toLocaleString()}`)) return;
    const { error } = await supabase.from("cash_entries").delete().eq("id", r.id);
    if (error) return alert(error.message);
    load();
  };

  const inp = { width: "100%", boxSizing: "border-box", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, padding: "7px 9px", fontSize: 12.5, outline: "none" };
  const lb = { display: "block", fontSize: 10.5, color: C.sub, marginBottom: 4 };
  const money = (n) => `¥${Number(n || 0).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const card = (label, value, color, sub) => (
    <div style={{ flex: 1, minWidth: 150, background: C.panel, border: `1px solid ${C.line}`, borderRadius: 10, padding: "13px 15px" }}>
      <div style={{ fontSize: 10.5, color: C.sub, marginBottom: 6 }}>{label}</div>
      <div style={{ fontSize: 19, fontWeight: 700, color: color || C.ink, letterSpacing: "-0.02em" }}>{value}</div>
      {sub && <div style={{ fontSize: 10, color: C.faint, marginTop: 4 }}>{sub}</div>}
    </div>
  );

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4, flexWrap: "wrap" }}>
        <div style={{ fontSize: 17, fontWeight: 700 }}>现金账</div>
        <span style={{ fontSize: 10.5, color: "#b07414", border: "1px solid #e8d5a8", background: "#fdf7ea", borderRadius: 4, padding: "1px 6px" }}>仅你可见</span>
        <span style={{ fontSize: 11, color: C.faint }}>只算真金白银付出去的，不算平台余额扣减</span>
        <label style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 6, fontSize: 11.5, color: C.sub, cursor: "pointer", userSelect: "none" }}>
          <input type="checkbox" checked={inclFixed} onChange={e => setInclFixed(e.target.checked)} style={{ cursor: "pointer" }} />
          计入人工 / 场地
          <span style={{ fontSize: 10, color: C.faint }}>（固定支出，默认不含）</span>
        </label>
      </div>
      {err && <div style={{ margin: "10px 0", padding: "9px 12px", background: "#fdecea", border: "1px solid #efc4bf", borderRadius: 8, color: "#b8433a", fontSize: 12 }}>{err}</div>}

      {/* 本月概览 */}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", margin: "16px 0 14px" }}>
        {card("本月流出", money(mOut), "#b8433a", inclFixed ? "含人工 / 场地" : "仅采购·物流·办公室·店铺")}
        {card("本月流入", money(mIn), "#0f8b7e", "平台回款 + 手动")}
        {card("本月净额", money(mNet), mNet >= 0 ? "#0f8b7e" : "#b8433a", ym)}
        {card("年度累计流出", money(sumYear(inclFixed ? "total_out" : "core_out")), C.ink, `${yearFlows.length} 个月有记录`)}
      </div>

      {/* 月度现金流 */}
      <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 10, overflow: "hidden", marginBottom: 16 }}>
        <div style={{ padding: "11px 15px", display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 12.5, fontWeight: 700 }}>月度现金流</span>
          <span style={{ fontSize: 10.5, color: C.faint }}>自动取自业务表 · 物流按批次去重</span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "74px repeat(6, 1fr) 1fr 1fr", background: "#1f3a68", fontSize: 10.5, color: "#fff", fontWeight: 600 }}>
          {["月份", "采购", "物流", "办公室", "店铺其他", "人工", "场地", "合计流出", "净额"].map((h, i) => (
            <div key={h} style={{ padding: "8px", textAlign: i === 0 ? "left" : "right" }}>{h}</div>
          ))}
        </div>
        {loading ? (
          <div style={{ padding: 26, textAlign: "center", color: C.faint, fontSize: 12 }}>加载中…</div>
        ) : flows.length === 0 ? (
          <div style={{ padding: 30, textAlign: "center", color: C.faint, fontSize: 12 }}>还没有任何月度数据</div>
        ) : flows.map((f, i) => {
          const out = inclFixed ? num(f.total_out) : num(f.core_out);
          const net = num(f.total_in) - out;
          const isCur = f.period === ym;
          const fmt = (v) => num(v) ? num(v).toLocaleString("zh-CN", { maximumFractionDigits: 0 }) : "—";
          return (
            <div key={f.period} style={{ display: "grid", gridTemplateColumns: "74px repeat(6, 1fr) 1fr 1fr", fontSize: 11.5, background: isCur ? "#e3f4f0" : (i % 2 ? "#f7fafd" : "transparent"), borderTop: `1px solid ${C.line}`, alignItems: "center" }}>
              <div style={{ padding: "7px 8px", color: isCur ? "#0f8b7e" : C.sub, fontWeight: isCur ? 700 : 400 }}>{f.period}</div>
              {[f.purchase, f.logistics, f.office, f.store_other, f.labor, f.site].map((v, j) => (
                <div key={j} style={{ padding: "7px 8px", textAlign: "right", color: (j >= 4 && !inclFixed) ? C.faint : C.ink }}>{fmt(v)}</div>
              ))}
              <div style={{ padding: "7px 8px", textAlign: "right", fontWeight: 600, color: "#b8433a" }}>{fmt(out)}</div>
              <div style={{ padding: "7px 8px", textAlign: "right", fontWeight: 600, color: net >= 0 ? "#0f8b7e" : "#b8433a" }}>{fmt(net)}</div>
            </div>
          );
        })}
      </div>

      {/* 支付关卡 */}
      <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 10, marginBottom: 16 }}>
        <div onClick={() => setOpenGates(v => !v)} style={{ display: "flex", alignItems: "center", gap: 10, padding: "11px 15px", cursor: "pointer" }}>
          <span style={{ fontSize: 12.5, fontWeight: 700 }}>支付关卡</span>
          <span style={{ fontSize: 10.5, color: C.faint }}>共 {CASH_GATES.length} 条现金流出路径 · 自动取自业务表，无需手工录</span>
          <span style={{ marginLeft: "auto", fontSize: 11, color: C.sub }}>{openGates ? "收起 ▲" : "展开 ▼"}</span>
        </div>
        {openGates && (
          <div style={{ borderTop: `1px solid ${C.line}`, padding: "10px 15px 14px" }}>
            <div style={{ fontSize: 10.5, color: "#0f8b7e", fontWeight: 700, marginBottom: 7 }}>核心现金流出（你定的 4 类）</div>
            <div style={{ display: "grid", gridTemplateColumns: "96px 150px 1fr", gap: "6px 10px", fontSize: 11 }}>
              <div style={{ color: C.faint, fontWeight: 700 }}>科目</div>
              <div style={{ color: C.faint, fontWeight: 700 }}>数据来源表</div>
              <div style={{ color: C.faint, fontWeight: 700 }}>口径说明</div>
              {CASH_GATES.map(g => (
                <React.Fragment key={g.cat}>
                  <div style={{ color: C.ink, fontWeight: 600 }}>{g.cat}</div>
                  <div style={{ color: C.sub, fontFamily: "ui-monospace,monospace", fontSize: 10.5 }}>{g.tbl}</div>
                  <div style={{ color: C.faint }}>{g.note}</div>
                </React.Fragment>
              ))}
            </div>
            <div style={{ marginTop: 13 }}>
              <div style={{ fontSize: 10.5, color: C.sub, fontWeight: 700, marginBottom: 7 }}>固定支出（默认不计入，上方开关可打开）</div>
              <div style={{ display: "grid", gridTemplateColumns: "96px 150px 1fr", gap: "6px 10px", fontSize: 11 }}>
                {CASH_FIXED.map(g => (
                  <React.Fragment key={g.cat}>
                    <div style={{ color: C.ink, fontWeight: 600 }}>{g.cat}</div>
                    <div style={{ color: C.sub, fontFamily: "ui-monospace,monospace", fontSize: 10.5 }}>{g.tbl}</div>
                    <div style={{ color: C.faint }}>{g.note}</div>
                  </React.Fragment>
                ))}
              </div>
            </div>
            <div style={{ marginTop: 13 }}>
              <div style={{ fontSize: 10.5, color: "#b07414", fontWeight: 700, marginBottom: 7 }}>缺口（真实现金支出，但系统里还没有台账）</div>
              <div style={{ display: "grid", gridTemplateColumns: "96px 1fr", gap: "5px 10px", fontSize: 11 }}>
                {CASH_GAP.map(g => (
                  <React.Fragment key={g.cat}>
                    <div style={{ color: "#b07414", fontWeight: 600 }}>{g.cat}</div>
                    <div style={{ color: C.faint }}>{g.note}</div>
                  </React.Fragment>
                ))}
              </div>
            </div>
            <div style={{ marginTop: 14, paddingTop: 12, borderTop: `1px solid ${C.line}` }}>
              <div style={{ fontSize: 11, color: C.faint, fontWeight: 700, marginBottom: 6 }}>不进现金账（亚马逊从卖家余额直接扣，不掏现金）</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {CASH_EXCLUDED.map(x => (
                  <span key={x} style={{ fontSize: 10.5, color: C.faint, background: C.panel2, border: `1px solid ${C.line}`, borderRadius: 4, padding: "2px 7px" }}>{x}</span>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 流水 - 仅补录视图未覆盖的项 */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
        <span style={{ fontSize: 12.5, fontWeight: 700 }}>手动补录</span>
        <span style={{ fontSize: 10.5, color: C.faint }}>只补上面 4 类没覆盖的（如 VAT 实缴、平台年费），日常不需要在这里录</span>
        <button onClick={() => setForm(blank())} style={{ marginLeft: "auto", background: "#0f8b7e", color: "#fff", border: "none", borderRadius: 7, padding: "7px 14px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>+ 记一笔</button>
      </div>

      <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 10, overflow: "hidden" }}>
        <div style={{ display: "grid", gridTemplateColumns: "92px 54px 1fr 130px 130px 1fr 54px", background: "#1f3a68", fontSize: 11, color: "#fff", fontWeight: 600 }}>
          {["日期", "方向", "科目", "金额", "单号", "备注 / 来源", ""].map((h, i) => (
            <div key={i} style={{ padding: "9px 10px", textAlign: [3].includes(i) ? "right" : "left" }}>{h}</div>
          ))}
        </div>
        {loading ? (
          <div style={{ padding: 26, textAlign: "center", color: C.faint, fontSize: 12 }}>加载中…</div>
        ) : entries.length === 0 ? (
          <div style={{ padding: 30, textAlign: "center", color: C.faint, fontSize: 12 }}>
            还没有现金流水 · 点右上「+ 记一笔」录第一条，或等系统从各业务表自动回填
          </div>
        ) : entries.map((r, i) => (
          <div key={r.id} style={{ display: "grid", gridTemplateColumns: "92px 54px 1fr 130px 130px 1fr 54px", fontSize: 12, background: i % 2 ? "#f7fafd" : "transparent", borderTop: `1px solid ${C.line}`, alignItems: "center" }}>
            <div style={{ padding: "8px 10px", color: C.sub }}>{r.entry_date}</div>
            <div style={{ padding: "8px 10px" }}>
              <span style={{ fontSize: 10.5, fontWeight: 700, color: r.direction === "in" ? "#0f8b7e" : "#b8433a" }}>{r.direction === "in" ? "流入" : "流出"}</span>
            </div>
            <div style={{ padding: "8px 10px", color: C.ink }}>{r.category}</div>
            <div style={{ padding: "8px 10px", textAlign: "right", fontWeight: 600, color: r.direction === "in" ? "#0f8b7e" : "#b8433a" }}>
              {r.direction === "in" ? "+" : "−"}{Number(r.amount_cny || 0).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div style={{ padding: "8px 10px", color: C.sub, fontFamily: "ui-monospace,monospace", fontSize: 10.5 }}>{r.ref_no || "—"}</div>
            <div style={{ padding: "8px 10px", color: C.faint, fontSize: 11 }}>
              {r.ref_note || "—"}
              {r.auto && <span style={{ marginLeft: 6, fontSize: 9.5, color: "#0f8b7e", border: "1px solid #b9dcd6", borderRadius: 3, padding: "0 4px" }}>自动</span>}
              {r.source_table && r.source_table !== "manual" && <span style={{ marginLeft: 6, fontSize: 9.5, color: C.faint }}>{r.source_table}</span>}
            </div>
            <div style={{ padding: "8px 10px", textAlign: "right" }}>
              {!r.auto && <span onClick={() => del(r)} style={{ cursor: "pointer", color: C.faint, fontSize: 11 }} title="删除">✕</span>}
            </div>
          </div>
        ))}
      </div>

      {/* 录入弹窗 */}
      {form && (
        <div onClick={() => setForm(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 300, padding: 20 }}>
          <div onClick={e => e.stopPropagation()} style={{ width: "100%", maxWidth: 520, background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 20 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 14 }}>记一笔现金</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div><label style={lb}>日期 *</label><input type="date" value={form.entry_date} onChange={e => setF("entry_date", e.target.value)} style={inp} /></div>
              <div><label style={lb}>方向 *</label>
                <select value={form.direction} onChange={e => { const d = e.target.value; setForm(f => ({ ...f, direction: d, category: d === "in" ? CASH_IN_CATS[0] : CASH_OUT_CATS[0] })); }} style={inp}>
                  <option value="out">流出（花钱）</option>
                  <option value="in">流入（进钱）</option>
                </select>
              </div>
              <div><label style={lb}>科目 *</label>
                <select value={form.category} onChange={e => setF("category", e.target.value)} style={inp}>
                  {(form.direction === "in" ? CASH_IN_CATS : CASH_OUT_CATS).map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div><label style={lb}>金额（元）*</label><input type="number" step="0.01" value={form.amount_cny} onChange={e => setF("amount_cny", e.target.value)} placeholder="0.00" style={inp} /></div>
              <div><label style={lb}>单号 / 凭证</label><input value={form.ref_no} onChange={e => setF("ref_no", e.target.value)} placeholder="转账流水号、发票号" style={inp} /></div>
              <div><label style={lb}>备注</label><input value={form.ref_note} onChange={e => setF("ref_note", e.target.value)} placeholder="给谁、为什么" style={inp} /></div>
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
              <button onClick={() => setForm(null)} style={{ flex: 1, background: "transparent", border: `1px solid ${C.line}`, color: C.sub, borderRadius: 7, padding: "9px", fontSize: 12.5, cursor: "pointer" }}>取消</button>
              <button onClick={save} style={{ flex: 2, background: "#0f8b7e", border: "none", color: "#fff", borderRadius: 7, padding: "9px", fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}>保存</button>
            </div>
          </div>
        </div>
      )}

      {/* 密码确认 */}
      {pwdOpen && (
        <div onClick={() => setPwdOpen(false)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.65)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 310 }}>
          <div onClick={e => e.stopPropagation()} style={{ width: 320, background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 22 }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>确认写入现金账</div>
            <div style={{ fontSize: 11, color: C.faint, marginBottom: 14 }}>
              {form?.entry_date} · {form?.category} · ¥{form?.amount_cny}
            </div>
            <input type="password" value={pwd} onChange={e => { setPwd(e.target.value); setPwdErr(""); }} placeholder="输入密码" autoFocus
              onKeyDown={e => { if (e.key === "Enter") doSave(); }}
              style={{ ...inp, marginBottom: 8 }} />
            {pwdErr && <div style={{ fontSize: 11, color: "#b8433a", marginBottom: 8 }}>{pwdErr}</div>}
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <button onClick={() => setPwdOpen(false)} style={{ flex: 1, background: "transparent", border: `1px solid ${C.line}`, color: C.sub, borderRadius: 7, padding: "8px", fontSize: 12, cursor: "pointer" }}>取消</button>
              <button onClick={doSave} disabled={saving} style={{ flex: 1, background: "#0f8b7e", border: "none", color: "#fff", borderRadius: 7, padding: "8px", fontSize: 12, fontWeight: 600, cursor: "pointer", opacity: saving ? 0.6 : 1 }}>{saving ? "写入中…" : "确认"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function OfficeExpense() {
  const cur = new Date();
  const YEARS = Array.from({ length: 6 }, (_, i) => cur.getFullYear() - 3 + i);
  const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"));
  const [ym, setYm] = useState(`${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}`);
  const [list, setList] = useState([]);        // 当月明细 { key, id, date, item, amount }
  const [dirty, setDirty] = useState({});      // key -> true (有改动未提交)
  const [removed, setRemoved] = useState([]);  // 待删除的已有行 id
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState("");
  const [role, setRole] = useState(null);
  const [roleReady, setRoleReady] = useState(false);
  const [pwdOpen, setPwdOpen] = useState(false);
  const [pwd, setPwd] = useState("");
  const [pwdErr, setPwdErr] = useState("");
  const [saving, setSaving] = useState(false);
  const PWD = "852963";

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data && data.user) setRole(getUserRole(data.user.email || ""));
    }).catch(() => {}).finally(() => setRoleReady(true));
  }, []);
  const canEdit = role === "admin" || role === "cd_procurement";   // 登记只有黄丹(+admin兜底) — KK 2026-09-18 定

  const load = () => {
    const start = `${ym}-01`;
    const [yy, mm] = ym.split("-").map(Number);
    const end = `${mm === 12 ? yy + 1 : yy}-${String(mm === 12 ? 1 : mm + 1).padStart(2, "0")}-01`;
    supabase.from("office_expense").select("*").gte("exp_date", start).lt("exp_date", end).order("exp_date")
      .then(({ data, error }) => {
        if (error) { setErr(error.message); setList([]); }
        else {
          setErr("");
          setList((data || []).map(r => ({
            key: `id:${r.id}`, id: r.id, date: r.exp_date || "",
            region: r.region || "",
            item: r.item || "",
            amount: (r.amount === null || r.amount === undefined) ? "" : Number(r.amount),
          })));
        }
        setLoaded(true);
      });
  };
  useEffect(() => { setDirty({}); setRemoved([]); setList([]); setLoaded(false); load(); }, [ym]);

  const setField = (key, field, v) => {
    setList(p => p.map(r => (r.key === key ? { ...r, [field]: v } : r)));
    setDirty(p => ({ ...p, [key]: true }));
  };
  const addRow = () => {
    const today = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}-${String(cur.getDate()).padStart(2, "0")}`;
    const def = today.slice(0, 7) === ym ? today : `${ym}-01`;
    const key = `new:${Date.now()}`;
    setList(p => [...p, { key, id: null, date: def, region: "", item: "", amount: "" }]);
    setDirty(p => ({ ...p, [key]: true }));
  };
  const delRow = (r) => {
    if (r.id) setRemoved(p => [...p, r.id]);
    setList(p => p.filter(x => x.key !== r.key));
    setDirty(p => { const n = { ...p }; delete n[r.key]; return n; });
  };

  // 按「区域」归集: 中国块 → 法国块 → 未设置块 (KK 2026-09-19)
  const regionOf = (r) => (r.region === "中国" || r.region === "法国") ? r.region : "";
  const regionSum = (k) => list.filter(r => regionOf(r) === k).reduce((a, r) => a + Number(r.amount || 0), 0);
  const viewRows = (() => {
    const g = { "中国": [], "法国": [], "": [] };
    list.forEach(r => g[regionOf(r)].push(r));
    const out = [];
    let idx = 0;
    ["中国", "法国", ""].forEach(k => {
      const arr = g[k];
      if (!arr.length) return;
      out.push({ head: true, key: "head:" + k, label: k === "" ? "未设置区域" : k + "公司", count: arr.length, sum: arr.reduce((a, r) => a + Number(r.amount || 0), 0) });
      arr.forEach(r => out.push({ head: false, key: r.key, row: r, idx: ++idx }));
    });
    return out;
  })();

  const dirtyRows = list.filter(r => dirty[r.key]);
  const pendingUpd = dirtyRows.filter(r => r.id);
  const pendingNew = dirtyRows.filter(r => !r.id && (String(r.item).trim() !== "" || String(r.amount).trim() !== ""));
  const pendingCount = pendingUpd.length + pendingNew.length + removed.length;
  const totalSum = list.reduce((s, r) => s + Number(r.amount || 0), 0);

  const submitAll = () => {
    const all = [...pendingUpd, ...pendingNew];
    const bad = all.find(r => !r.date) || all.find(r => String(r.item).trim() === "") || all.find(r => String(r.amount).trim() !== "" && isNaN(Number(r.amount)));
    if (bad) {
      alert(!bad.date ? "有行的日期为空, 请补全" : String(bad.item).trim() === "" ? "有行的「项目明细」为空, 请补全" : "「费用」必须是数字");
      return;
    }
    setPwdOpen(true);
  };
  const discardAll = () => { setDirty({}); setRemoved([]); setPwdOpen(false); setPwd(""); setPwdErr(""); load(); };
  const confirmSubmit = async () => {
    if (pwd !== PWD) { setPwdErr("密码不正确"); return; }
    setSaving(true);
    let errMsg = "";
    if (removed.length) {
      const { error } = await supabase.from("office_expense").delete().in("id", removed);
      if (error) errMsg = error.message;
    }
    if (!errMsg) for (const r of pendingUpd) {
      const { error } = await saveRow({ exp_date: r.date, region: String(r.region || "").trim() || null, item: String(r.item).trim(), amount: Number(r.amount || 0) }, r.id);
      if (error) { errMsg = error.message; break; }
    }
    if (!errMsg) for (const r of pendingNew) {
      const { error } = await saveRow({ exp_date: r.date, region: String(r.region || "").trim() || null, item: String(r.item).trim(), amount: Number(r.amount || 0) }, null);
      if (error) { errMsg = error.message; break; }
    }
    setSaving(false); setPwdOpen(false); setPwd(""); setPwdErr("");
    if (errMsg) { alert("保存失败(请先在 Supabase 跑 sql/create_office_expense.sql): " + errMsg); return; }
    setDirty({}); setRemoved([]);
    load();
  };

  // 写单行: 若 region 列不存在(还没跑 sql/office_expense_region.sql), 自动剥掉 region 重试一次
  const saveRow = async (payload, id) => {
    let res = id ? await supabase.from("office_expense").update(payload).eq("id", id)
                 : await supabase.from("office_expense").insert(payload);
    if (res.error && /column|schema cache|does not exist/i.test(res.error.message || "")) {
      const rest = { ...payload }; delete rest.region;
      res = id ? await supabase.from("office_expense").update(rest).eq("id", id)
               : await supabase.from("office_expense").insert(rest);
      if (!res.error) console.warn("office_expense 缺 region 列, 本次跳过区域。请跑 sql/office_expense_region.sql");
    }
    return res;
  };

  const OEC_GRID = "56px 150px 92px minmax(300px, 1fr) 150px 70px";   // 区域列 KK 2026-09-19
  const th = { padding: "10px 12px", fontSize: 12, color: "#fff", fontWeight: 600, borderRight: "1px solid #2a4a78" };
  const cellInput = { width: "100%", padding: "6px 8px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, outline: "none", colorScheme: "dark" };
  const cellText = { padding: "10px 12px", fontSize: 12, color: C.ink, borderRight: `1px solid ${C.line}`, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>办公室费用明细</div>
          <div style={{ fontSize: 12, color: C.sub, marginTop: 3 }}>
            逐条明细 · 日期 / 区域(中国·法国) / 项目明细 / 费用(¥) · 每月独立 · {!canEdit ? "只读" : "改动改完点底部「确认提交」输密码入库"}
          </div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10 }}>
          {canEdit && (
            <button onClick={addRow} style={{ padding: "6px 14px", background: C.brand, color: "#fff", border: "none", borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: "pointer" }}>+ 新增一行</button>
          )}
          <span style={{ fontSize: 11, color: C.faint }}>共 {list.length} 条</span>
          <span style={{ fontSize: 12, color: C.brand, fontWeight: 700, padding: "4px 12px", borderRadius: 6, background: C.panel2, border: `1px solid ${C.line}` }}>
            本月合计 ¥{totalSum.toFixed(2)}
          </span>
          <span style={{ fontSize: 11, color: C.sub, padding: "3px 10px", borderRadius: 6, background: C.panel, border: `1px solid ${C.line}` }} title="按「区域」列归集">
            中国公司 ¥{regionSum("中国").toFixed(2)} · 法国公司 ¥{regionSum("法国").toFixed(2)}
            {regionSum("") > 0 ? ` · 未设置 ¥${regionSum("").toFixed(2)}` : ""}
          </span>
          <span style={{ fontSize: 12, color: C.sub }}>月份:</span>
          <select value={ym.slice(0, 4)} onChange={e => { setYm(`${e.target.value}-${ym.slice(5, 7)}`); }}
            style={{ padding: "6px 12px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, color: C.ink, fontSize: 12 }}>
            {YEARS.map(y => <option key={y} value={String(y)}>{y}年</option>)}
          </select>
          <select value={ym.slice(5, 7)} onChange={e => { setYm(`${ym.slice(0, 4)}-${e.target.value}`); }}
            style={{ padding: "6px 12px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, color: C.ink, fontSize: 12 }}>
            {MONTHS.map(m => <option key={m} value={m}>{Number(m)}月</option>)}
          </select>
        </div>
      </div>

      {err && (
        <div style={{ background: "#b8433a22", border: "1px solid #b8433a", borderRadius: 8, padding: "10px 14px", marginBottom: 10, fontSize: 12, color: "#b8433a" }}>
          读取失败(请先在 Supabase 跑 sql/create_office_expense.sql): {err}
        </div>
      )}

      {(!loaded || !roleReady) && <div style={{ padding: 30, textAlign: "center", color: C.faint }}>加载中…</div>}

      {loaded && roleReady && (
        <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, overflow: "auto" }}>
          <div style={{ minWidth: 900 }}>
            <div style={{ display: "grid", gridTemplateColumns: OEC_GRID, background: "#1f3a68" }}>
              <div style={{ ...th, textAlign: "center" }}>#</div>
              <div style={th}>日期</div>
              <div style={th}>区域</div>
              <div style={th}>项目明细</div>
              <div style={{ ...th, textAlign: "right" }}>{ym} · 费用 ¥</div>
              <div style={{ ...th, borderRight: "none", textAlign: "center" }}>操作</div>
            </div>

            {viewRows.map((item) => {
              if (item.head) {
                return (
                  <div key={item.key} style={{ display: "grid", gridTemplateColumns: OEC_GRID, background: C.panel2, borderTop: `1px solid ${C.line}` }}>
                    <div style={{ gridColumn: "1 / -1", padding: "6px 12px", fontSize: 11, display: "flex", alignItems: "center", gap: 10, color: item.label === "未设置区域" ? C.faint : C.ink }}>
                      <b>{item.label}</b>
                      <span style={{ color: C.sub }}>{item.count} 条</span>
                      <span style={{ marginLeft: "auto", color: C.brand, fontWeight: 700 }}>小计 ¥{item.sum.toFixed(2)}</span>
                    </div>
                  </div>
                );
              }
              const r = item.row, i = item.idx - 1;
              const pend = !!dirty[r.key];
              const bgc = pend ? "#b0741420" : (i % 2 ? C.bg : "transparent");
              return (
                <div key={r.key} style={{ display: "grid", gridTemplateColumns: OEC_GRID, borderTop: `1px solid ${C.line}`, background: bgc }}>
                  <div style={{ padding: "10px 8px", fontSize: 11, color: C.faint, textAlign: "center", borderRight: `1px solid ${C.line}` }}>{i + 1}</div>
                  {canEdit ? (
                    <>
                      <div style={{ padding: "4px 8px", borderRight: `1px solid ${C.line}` }}>
                        <input type="date" value={r.date} onChange={e => setField(r.key, "date", e.target.value)} style={cellInput} />
                      </div>
                        <div style={{ padding: "4px 8px", borderRight: `1px solid ${C.line}` }}>
                          <select value={r.region || ""} onChange={e => setField(r.key, "region", e.target.value)}
                            title="区域: 中国 / 法国" style={cellInput}>
                            <option value="">—</option>
                            <option value="中国">中国</option>
                            <option value="法国">法国</option>
                          </select>
                        </div>
                      <div style={{ padding: "4px 8px", borderRight: `1px solid ${C.line}` }}>
                        <input value={r.item} onChange={e => setField(r.key, "item", e.target.value)} placeholder="费用项目 / 明细说明"
                          title={r.item} style={cellInput} />
                      </div>
                      <div style={{ padding: "4px 8px", borderRight: `1px solid ${C.line}` }}>
                        <input value={r.amount} onChange={e => setField(r.key, "amount", e.target.value)} onFocus={e => e.target.select()}
                          placeholder="0.00" inputMode="decimal" title="人民币金额 (¥)"
                          style={{ ...cellInput, textAlign: "right", fontWeight: 600 }} />
                      </div>
                      <div style={{ padding: "4px 8px", display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <button onClick={() => delRow(r)} title="删除此行 (提交后生效)"
                          style={{ padding: "4px 10px", background: "transparent", color: "#b8433a", border: "1px solid #b8433a", borderRadius: 6, fontSize: 11, cursor: "pointer" }}>删除</button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div style={cellText}>{r.date || "—"}</div>
                      <div style={{ ...cellText, color: r.region ? C.ink : C.faint }}>{r.region || "—"}</div>
                      <div style={{ ...cellText, color: r.item ? C.ink : C.faint }} title={r.item}>{r.item || "—"}</div>
                      <div style={{ ...cellText, textAlign: "right", fontWeight: 600, color: r.amount === "" ? C.faint : C.ink }}>{r.amount === "" ? "—" : Number(r.amount).toFixed(2)}</div>
                      <div style={{ padding: "10px 8px", fontSize: 11, color: C.faint, textAlign: "center" }}>—</div>
                    </>
                  )}
                </div>
              );
            })}

            {list.length === 0 && (
              <div style={{ padding: "40px 20px", textAlign: "center", color: C.faint, fontSize: 13, borderTop: `1px solid ${C.line}` }}>
                {ym} 暂无办公室费用明细{canEdit ? "，点右上「+ 新增一行」开始录入" : ""}
              </div>
            )}

            {list.length > 0 && (
              <div style={{ display: "grid", gridTemplateColumns: OEC_GRID, borderTop: `2px solid ${C.line}`, background: C.bg, fontSize: 12, fontWeight: 700 }}>
                <div style={{ padding: "10px 8px" }} />
                <div style={{ padding: "10px 12px", color: C.brand }}>合计</div>
                <div style={{ padding: "10px 12px" }} />
                <div style={{ padding: "10px 12px", color: C.faint, fontWeight: 500 }}>{ym} 共 {list.length} 条明细</div>
                <div style={{ padding: "10px 12px", textAlign: "right", color: C.brand }}>¥{totalSum.toFixed(2)}</div>
                <div style={{ padding: "10px 8px" }} />
              </div>
            )}
          </div>
        </div>
      )}

      {/* 待提交浮条: 改动只缓存在页面, 点确认提交才输密码一次性入库 */}
      {pendingCount > 0 && !pwdOpen && (
        <div style={{ position: "fixed", left: "50%", transform: "translateX(-50%)", bottom: 26, zIndex: 110, background: C.panel, border: "1px solid #b07414", boxShadow: "0 10px 30px rgba(0,0,0,.28)", borderRadius: 10, padding: "10px 16px", display: "flex", alignItems: "center", gap: 14 }}>
          <span style={{ fontSize: 12, color: C.ink }}>
            本次已改 <b style={{ color: C.brand, fontSize: 14 }}>{pendingCount}</b> 项 · 尚未入库, 点右侧确认提交(需密码)
          </span>
          <button onClick={discardAll} style={{ padding: "6px 12px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 6, fontSize: 12, cursor: "pointer" }}>撤销全部</button>
          <button onClick={submitAll} style={{ padding: "6px 16px", background: C.brand, color: "#fff", border: "none", borderRadius: 6, fontSize: 12, cursor: "pointer", fontWeight: 600 }}>确认提交</button>
        </div>
      )}

      {/* 提交确认框: 列出全部改动 + 输密码 852963 */}
      {pwdOpen && (
        <div onClick={() => { setPwdOpen(false); setPwd(""); setPwdErr(""); }} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 120 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 22, width: 520, maxHeight: "80vh", overflow: "auto" }}>
            <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>确认提交 {pendingCount} 项改动</div>
            <div style={{ fontSize: 11, color: C.faint, marginBottom: 14 }}>核对无误后输入密码, 一次性写入数据库</div>
            <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, padding: "8px 12px", fontSize: 12, marginBottom: 14 }}>
              <div style={{ display: "flex", color: C.sub, fontSize: 11, paddingBottom: 6, borderBottom: `1px solid ${C.line}` }}>
                <span style={{ width: 52 }}>动作</span>
                <span style={{ width: 92 }}>日期</span>
                <span style={{ flex: 1 }}>项目明细</span>
                <span style={{ width: 110, textAlign: "right" }}>费用</span>
              </div>
              {removed.map(id => (
                <div key={`del-${id}`} style={{ display: "flex", padding: "5px 0", borderBottom: `1px solid ${C.line}`, color: "#b8433a" }}>
                  <span style={{ width: 52 }}>删除</span>
                  <span style={{ width: 92 }}>—</span>
                  <span style={{ flex: 1 }}>已删除的一行</span>
                  <span style={{ width: 110, textAlign: "right" }}>→ 移除</span>
                </div>
              ))}
              {[...pendingUpd, ...pendingNew].map(r => (
                <div key={r.key} style={{ display: "flex", padding: "5px 0", borderBottom: `1px solid ${C.line}` }}>
                  <span style={{ width: 52, color: r.id ? C.sub : C.brand }}>{r.id ? "修改" : "新增"}</span>
                  <span style={{ width: 92, color: C.ink }}>{r.date || "—"}</span>
                  <span style={{ flex: 1, color: C.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={r.item}>{r.item}</span>
                  <span style={{ width: 110, textAlign: "right", color: C.brand, fontWeight: 700 }}>¥{Number(r.amount || 0).toFixed(2)}</span>
                </div>
              ))}
            </div>
            <div style={{ fontSize: 11, color: C.sub, marginBottom: 4 }}>确认密码</div>
            <input type="password" value={pwd} autoFocus
              onChange={e => { setPwd(e.target.value); setPwdErr(""); }}
              onKeyDown={e => { if (e.key === "Enter" && !saving) confirmSubmit(); if (e.key === "Escape") { setPwdOpen(false); setPwd(""); setPwdErr(""); } }}
              placeholder="输入密码"
              style={{ width: "100%", padding: "9px 12px", background: C.bg, border: `1px solid ${pwdErr ? "#b8433a" : C.line}`, borderRadius: 6, color: C.ink, fontSize: 14, marginBottom: 6 }} />
            {pwdErr && <div style={{ fontSize: 11, color: "#b8433a", marginBottom: 6 }}>{pwdErr}</div>}
            <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
              <button onClick={() => { setPwdOpen(false); setPwd(""); setPwdErr(""); }} style={{ flex: 1, padding: "9px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 13, cursor: "pointer" }}>返回继续改</button>
              <button onClick={confirmSubmit} disabled={saving} style={{ flex: 1, padding: "9px", background: C.brand, color: "#fff", border: "none", borderRadius: 8, fontSize: 13, cursor: saving ? "wait" : "pointer", fontWeight: 600, opacity: saving ? .7 : 1 }}>{saving ? "提交中…" : "确认提交"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------- 店铺其他费用 (KK 2026-09-17: 参照办公室费用明细格式 + 头部 6 店筛选栏) ----------------
// 表 store_other_expense (sql/create_store_other_expense.sql)
// 列: 日期 / 店铺 / 项目明细 / 费用(¥) · 每月一张明细表(顶部选月份) · 头部「分店」栏按 6 家店筛选分类
// 录入规则与办公室费用一致: 改动只进待提交队列 → 底部「确认提交」→ 输密码 → 一次性入库
// 权限: 可见 + 可写 = admin + 法国成员(fr) + 成都采购(黄丹, cd_procurement)
// ---------------- 采购管理 (purchase_*) — 2026-11-19 ----------------
// 链路: 供应商台账 → 采购单 → 付款流水 → 发货批次(货件号与 shipments 对齐)
// 付款状态用视图 pay_status_calc (由付款流水实时汇总); 收货状态是生成列, 不可手填
// 权限与 RLS 对齐: 采购单 admin/fr/黄丹/雪梅 · 付款 admin/fr/黄丹/夏蕾 · 批次 +诗琪 · 供应商 admin/fr/黄丹
const PUR_PAY_LABEL = { unpaid: "未付", partial: "部分付", paid: "已付清" };
const PUR_PAY_TONE = { unpaid: C.drop, partial: C.watch, paid: C.brand };
// 采购申请人（KK 2027-01-01）：思琪 / 雪梅均可发起采购，弹窗记录具体申请人
const PUR_APPLICANTS = ["思琪", "雪梅", "KK"];
const PUR_APPLICANT_BY_EMAIL = {
  "503279601@qq.com": "思琪",
  "2990206556@qq.com": "雪梅",
  "kinzon.eu@gmail.com": "KK",
};
const PUR_RECV_LABEL = { pending: "未到货", partial: "部分到", received: "已收齐", diff: "有差异" };
const PUR_RECV_TONE = { pending: C.faint, partial: C.watch, received: C.brand, diff: C.drop };
const PUR_SUP_LABEL = { pending: "待审核", active: "合作中", disabled: "停用" };
const PUR_SUP_TONE = { pending: C.watch, active: C.brand, disabled: C.faint };
const PUR_CURRENCIES = ["CNY", "EUR", "USD", "PLN"];
const purNum = (v) => (v === "" || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v));
const purMoney = (v) => (v === null || v === undefined || v === "" ? "—" : Number(v).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

// 采购单展开行内联编辑（KK 2026-12-04）：
// 价格 / 日期 / 备注三块从弹窗搬到这里，改完点「保存」直接写这张单，不用再开弹窗。
// 口径：货款 = 采购单价 × 数量 → 总额 = 货款 + 运费 + 税费 → 折合单价 = 总额 ÷ 数量。
// 采购商品选择（KK 2027-01-01 建，18:40 改双向）：
// 产品名称 / 库存 SKU 两个都能直接输入，任意填一个即精确匹配档案并自动带出另一个；
// 也可模糊搜索下拉点选；不再单独显示「平台映射」列
const PO_SKU_FIELDS = ["product_name", "warehouse_sku", "amazon_asin", "cd_id", "mano_ean", "barcode"];
const poSkuOf = (o) => o.warehouse_sku || o.cd_id || o.mano_ean || "";
const poArchMatch = (opts, val) => {
  const v = String(val || "").trim().toLowerCase();
  if (!v) return null;
  return opts.find(o => String(o.product_name || "").trim().toLowerCase() === v)
    || opts.find(o => String(o.warehouse_sku || "").trim().toLowerCase() === v)
    || opts.find(o => PO_SKU_FIELDS.some(f => String(o[f] || "").trim().toLowerCase() === v)) || null;
};
function POProductPick({ item, opts, onChange, canRemove, onRemove }) {
  const [active, setActive] = useState("");   // "name" | "sku" | ""
  const box = useRef(null);
  useEffect(() => {
    const h = (e) => { if (box.current && !box.current.contains(e.target)) setActive(""); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  const kw = String(active === "sku" ? (item.sku || "") : (item.product_name || "")).trim().toLowerCase();
  const list = (kw
    ? opts.filter(o => PO_SKU_FIELDS.some(f => String(o[f] || "").toLowerCase().includes(kw)))
    : opts).slice(0, 40);
  const pick = (o) => {
    onChange({ product_name: o.product_name || "", sku: poSkuOf(o), asin: o.amazon_asin || "", map_id: o.id });
    setActive("");
  };
  const edit = (field, v) => {
    const hit = poArchMatch(opts, v);
    const next = field === "name"
      ? { product_name: v, sku: hit ? poSkuOf(hit) : "", asin: hit ? (hit.amazon_asin || "") : "", map_id: hit ? hit.id : null }
      : { sku: v, product_name: hit ? (hit.product_name || "") : "", asin: hit ? (hit.amazon_asin || "") : "", map_id: hit ? hit.id : null };
    onChange(next);
    setActive(field);
  };
  const mi = (on) => ({ width: "100%", boxSizing: "border-box", padding: "7px 9px", background: C.bg,
    border: `1px solid ${on ? C.brand : C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, outline: "none" });
  const drop = (left) => active && (
    <div style={{ position: "absolute", top: "100%", left, width: 380, maxHeight: 280, overflowY: "auto",
      zIndex: 200, marginTop: 4, background: C.panel2, border: `1px solid ${C.brand}77`, borderRadius: 8,
      boxShadow: "0 8px 26px #0009" }}>
      <div style={{ padding: "6px 10px", fontSize: 10.5, color: C.faint, borderBottom: `1px solid ${C.line}` }}>
        商品档案 · {list.length} 条可选（点一条自动补齐产品名与库存 SKU）
      </div>
      {list.map(o => (
        <div key={o.id} onMouseDown={e => e.preventDefault()} onClick={() => pick(o)}
          style={{ padding: "7px 10px", cursor: "pointer", borderBottom: `1px solid ${C.line}66`,
            background: o.id === item.map_id ? C.brand + "1a" : "transparent" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: C.ink }}>{o.product_name || "未命名"}</span>
            <span style={{ marginLeft: "auto", fontSize: 10.5, color: C.brand, fontFamily: "ui-monospace,Consolas,monospace" }}>
              {poSkuOf(o) || "—"}
            </span>
          </div>
          <div style={{ fontSize: 10, color: C.faint, marginTop: 2 }}>
            {[o.amazon_asin ? "AMZ " + o.amazon_asin : "", o.cd_id ? "CD " + o.cd_id : "", o.mano_ean ? "MM " + o.mano_ean : ""]
              .filter(Boolean).join(" · ") || "无平台映射"}
          </div>
        </div>
      ))}
      {!list.length && <div style={{ padding: "18px 10px", textAlign: "center", color: C.faint, fontSize: 11.5 }}>没有匹配的商品，请先去「商品信息以及平台 SKU 映射」建档</div>}
    </div>
  );
  return (
    <>
      <div style={{ position: "relative" }}>
        <input value={item.product_name || ""} placeholder="填产品名搜索 / 自动带出 SKU"
          onFocus={() => setActive("name")}
          onChange={e => edit("name", e.target.value)}
          style={mi(active === "name")} />
        {active === "name" && drop(0)}
      </div>
      <div ref={box} style={{ position: "relative", display: "flex", gap: 4, alignItems: "center" }}>
        <input value={item.sku || ""} placeholder="填库存 SKU / 自动带出产品名"
          onFocus={() => setActive("sku")}
          onChange={e => edit("sku", e.target.value)}
          style={{ ...mi(active === "sku"), fontFamily: "ui-monospace,Consolas,monospace" }} />
        {active === "sku" && drop(0)}
        {canRemove && <button type="button" onClick={onRemove} title="删除这一行"
          style={{ padding: "0 7px", borderRadius: 6, border: `1px solid ${C.line}`, background: "transparent",
            color: C.drop, cursor: "pointer", fontSize: 13, flexShrink: 0 }}>✕</button>}
      </div>
    </>
  );
}

// 收货单元格（KK 2026-12-04 建，2027-01-01 扩成三项质检拆分）：
// 行内 4 个输入 = 入库日期 + 良品（没问题）+ 数量差异 + 质检问题；
// 改完点走（同一格里跳另一输入不算离开）→ 弹密码 → 一次写入。
// 口径：实收 received_qty = 良品 good_qty + 质检问题 damaged_qty；差异 diff_qty = 与采购数差额（少件/多发/错发）
function POReceiptCell({ r, canEdit, onSubmit }) {
  const q = Number(r.qty || 0);
  const snap = () => ({
    date: r.warehouse_in_date ? String(r.warehouse_in_date).slice(0, 10) : "",
    good: r.good_qty === null || r.good_qty === undefined ? "" : String(r.good_qty),
    diff: r.diff_qty === null || r.diff_qty === undefined ? "" : String(r.diff_qty),
    qc: r.damaged_qty === null || r.damaged_qty === undefined ? "" : String(r.damaged_qty),
  });
  const [d, setD] = useState(snap);
  const [busy, setBusy] = useState(false);
  const box = useRef(null);
  const key = `${r.id}|${r.warehouse_in_date || ""}|${r.good_qty ?? ""}|${r.diff_qty ?? ""}|${r.damaged_qty ?? ""}`;
  useEffect(() => { setD(snap()); }, [key]);   // eslint-disable-line
  const base = snap();
  const dirty = base.date !== d.date || base.good !== d.good || base.diff !== d.diff || base.qc !== d.qc;
  const num = s => (s === "" ? 0 : Math.max(0, Math.floor(Number(s) || 0)));
  const goodN = num(d.good), diffN = num(d.diff), qcN = num(d.qc);
  const recvN = goodN + qcN;
  const delta = q - recvN;   // >0 少件，<0 多发
  const tone = recvN <= 0 ? C.faint : diffN > 0 || qcN > 0 || delta !== 0 ? C.drop : recvN === q ? C.brand : C.watch;

  const commit = async () => {
    if (!dirty || busy) return;
    setBusy(true);
    try {
      const ok = await onSubmit(r, { date: d.date, good: d.good, diff: d.diff, qc: d.qc });
      if (!ok) setD(snap());   // 密码取消 / 写库失败 → 回滚成库里的值
    } finally { setBusy(false); }
  };

  const entered = !!(d.date || d.good !== "" || d.diff !== "" || d.qc !== "");
  const statusTone = !entered ? C.faint : qcN > 0 || diffN > 0 ? C.drop : (delta === 0 && recvN === q) ? C.brand : C.watch;
  const statusTxt = !entered ? `应到 ${q} 件`
    : busy ? "保存中…"
    : qcN > 0 ? `实收 ${recvN}/${q} · 质检${qcN}`
    : delta !== 0 ? `实收 ${recvN}/${q} · ${delta > 0 ? "少" + delta : "多" + (-delta)}`
    : `实收 ${recvN}/${q} · 已齐`;
  const cardStyle = {
    background: C.panel, border: `1px solid ${dirty ? C.watch : C.line}`, borderRadius: 8,
    padding: "6px 7px", boxShadow: dirty ? `0 0 0 2px ${C.watch}22` : "0 1px 2px rgba(24,34,46,.04)",
  };
  const dot = (color) => <span style={{ width: 5, height: 5, borderRadius: "50%", background: color, flexShrink: 0 }} />;
  const calIcon = (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke={C.sub} strokeWidth="1.5" style={{ flexShrink: 0 }}>
      <rect x="2" y="3.5" width="12" height="10.5" rx="2" /><path d="M5 2v3M11 2v3M2 7h12" />
    </svg>
  );
  const qcRow = (k, label, color, tip) => (
    <div style={{ display: "flex", alignItems: "center", gap: 5, marginTop: 4 }}>
      {dot(color)}
      <span style={{ fontSize: 10, color: C.sub, fontWeight: 600, width: 24, flexShrink: 0 }} title={tip}>{label}</span>
      <input type="number" min="0" step="1" placeholder="0" value={d[k]} title={tip}
        onChange={e => setD(x => ({ ...x, [k]: e.target.value }))}
        onKeyDown={e => { if (e.key === "Enter") commit(); }}
        style={{ width: 48, flexShrink: 0, padding: "2px 5px", boxSizing: "border-box", textAlign: "right",
          fontSize: 11, fontWeight: 700, color, background: color + "0d", border: `1px solid ${color}38`,
          borderRadius: 5, outline: "none" }} />
      <span style={{ fontSize: 9, color: C.faint }}>件</span>
    </div>
  );

  if (!canEdit) {
    const rst = r.receive_status || "pending";
    const rv = r.received_qty ?? 0;
    return (
      <div style={{ padding: "5px 6px", borderRight: `1px solid ${C.line}` }}>
        <div style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
            <span style={{ fontSize: 10.5, fontWeight: 700, color: PUR_RECV_TONE[rst] || C.sub }}>{PUR_RECV_LABEL[rst] || rst}</span>
            <span style={{ fontSize: 9.5, color: C.faint }}>{r.warehouse_in_date ? String(r.warehouse_in_date).slice(5) : "未入库"}</span>
          </div>
          <div style={{ height: 1, background: C.line, margin: "5px 0" }} />
          {[["良品", r.good_qty ?? 0, C.brand], ["差异", r.diff_qty ?? 0, C.watch], ["质检", r.damaged_qty ?? 0, C.drop]]
            .map(([l, v, col]) => (
              <div key={l} style={{ display: "flex", alignItems: "center", gap: 5, marginTop: 4 }}>
                {dot(col)}
                <span style={{ fontSize: 10, color: C.sub, fontWeight: 600, width: 24 }}>{l}</span>
                <span style={{ fontSize: 11, fontWeight: 700, color: v > 0 ? col : C.faint }}>{v} <span style={{ fontSize: 9, fontWeight: 400 }}>件</span></span>
              </div>
            ))}
          <div style={{ marginTop: 6, padding: "2px 6px", borderRadius: 5, background: C.bg, color: C.faint,
            fontSize: 9.5, fontWeight: 600, textAlign: "center" }}>实收 {rv}/{q}</div>
        </div>
      </div>
    );
  }

  return (
    <div ref={box} onClick={e => e.stopPropagation()}
      onBlur={e => {
        const next = e.relatedTarget;
        if (next && box.current && box.current.contains(next)) return;   // 还在这一格里，不算离开
        commit();
      }}
      style={{ padding: "5px 6px", borderRight: `1px solid ${C.line}` }}>
      <div style={cardStyle}>
        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
          {calIcon}
          <input type="date" value={d.date} title="入库日期（留空 = 还没入库）"
            onChange={e => setD(x => ({ ...x, date: e.target.value }))}
            onKeyDown={e => { if (e.key === "Enter") commit(); }}
            style={{ flex: 1, minWidth: 0, padding: "2px 4px", boxSizing: "border-box", fontSize: 10.5,
              color: C.ink, background: C.panel2, border: `1px solid ${C.line}`, borderRadius: 5, outline: "none", colorScheme: "light" }} />
        </div>
        <div style={{ height: 1, background: C.line, margin: "5px 0" }} />
        {qcRow("good", "良品", C.brand, "没问题、可直接入库")}
        {qcRow("diff", "差异", C.watch, "数量不符：少件 / 多发 / 错发")}
        {qcRow("qc", "质检", C.drop, "破损 / 不良等质检问题")}
        <div title="实收 = 良品 + 质检问题；差异为与采购数的差额"
          style={{ marginTop: 6, padding: "2px 6px", borderRadius: 5, background: statusTone + "12",
            color: statusTone, fontSize: 9.5, fontWeight: 700, textAlign: "center", whiteSpace: "nowrap" }}>
          {statusTxt}
        </div>
      </div>
    </div>
  );
}

function POInlineEditor({ r, onSubmit, payOpts }) {
  const qty = Number(r.qty) || 0;
  const storeList = (payOpts && payOpts.length ? payOpts : PUR_PAY_ENTITIES);
  const snap = () => ({
    store: r.store || "", order_date: r.order_date ? String(r.order_date).slice(0, 10) : "",
    unit_price: r.unit_price ?? "", freight: r.freight ?? "", tax_amount: r.tax_amount ?? "",
    currency: r.currency || "CNY", pay_date: r.pay_date || "",
    pay_terms: r.pay_terms || "", tracking_no: r.tracking_no || "", note: r.note || "",
    buy_type: r.buy_type || "线上", ali_order_no: r.ali_order_no || "",
  });
  const [base, setBase] = useState(snap);
  const [d, setD] = useState(snap);
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setD(x => ({ ...x, [k]: v }));
  const n = (v) => (v === "" || v === null || v === undefined ? 0 : Number(v) || 0);
  const goods = +(qty * n(d.unit_price)).toFixed(2);
  const total = +(goods + n(d.freight) + n(d.tax_amount)).toFixed(2);
  const fold = qty > 0 && total > 0 ? +(total / qty).toFixed(2) : null;
  const dirty = Object.keys(base).some(k => String(base[k] ?? "") !== String(d[k] ?? ""));

  const ip = { width: "100%", boxSizing: "border-box", padding: "5px 7px", fontSize: 12, color: "#1f2937", background: "#fff", border: "1px solid #ccd6e0", borderRadius: 6, outline: "none" };
  const ro = { ...ip, background: "#eef3f8", color: "#41546a", cursor: "default" };
  const lbl = { display: "block", fontSize: 10.5, color: "#5b6b7c", marginBottom: 3, whiteSpace: "nowrap" };
  // 付款体系并进来当第一格（KK 2026-12-04）：原来是弹窗里的字段，现在展开行直接改
  const g7 = { display: "grid", gridTemplateColumns: "104px repeat(6, minmax(0, 1fr))", gap: 8, marginBottom: 8 };
  const g5 = { display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 8, marginBottom: 8 };  const g3 = { display: "grid", gridTemplateColumns: "110px minmax(0, 1fr) minmax(0, 1fr)", gap: 8 };

  const save = async () => {
    setBusy(true);
    try { const ok = await onSubmit(d); if (ok) setBase(d); } finally { setBusy(false); }
  };

  return (
    <div style={{ background: "#fff", border: "1px solid #d7e0ea", borderRadius: 10, padding: "10px 12px 10px", marginBottom: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 9 }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: "#17436e" }}>价格 · 日期 · 备注</span>
        {r.is_draft && (
          <span style={{ fontSize: 10.5, fontWeight: 700, color: "#b45309", background: "#fef3c7", border: "1px solid #fcd34d", borderRadius: 5, padding: "1px 6px" }}
            title="草稿：不进待采购/待付款统计、不占正式单号；补齐采购日期 / 产品名 / 数量后，点「改」→「保存并转正」">
            草稿 · 必填未齐时不占号
          </span>
        )}
        <span style={{ fontSize: 10.5, color: "#7a8a9a" }}>改完点右侧「保存」直接写进这张采购单</span>
        <span style={{ marginLeft: "auto", fontSize: 11, fontWeight: 600, color: dirty ? "#c2410c" : "#9aa8b6" }}>
          {dirty ? "有未保存改动" : "无改动"}
        </span>
        <button onClick={save} disabled={busy || !dirty}
          style={{ padding: "5px 16px", background: dirty && !busy ? "#2f8f7f" : "#c3d0dc", color: "#fff", border: "none", borderRadius: 6, fontSize: 12, fontWeight: 700, cursor: dirty && !busy ? "pointer" : "default" }}>
          {busy ? "保存中…" : "保存"}
        </button>
        {dirty && !busy && (
          <button onClick={() => setD(base)}
            style={{ padding: "5px 10px", background: "transparent", color: "#5b6b7c", border: "1px solid #ccd6e0", borderRadius: 6, fontSize: 11.5, cursor: "pointer" }}>
            撤销
          </button>
        )}
      </div>

      <div style={g7}>
        <div><label style={lbl} title="这张采购单由哪个主体付款（与货发哪个平台店无关）">付款体系</label>
          <select value={d.store} onChange={e => set("store", e.target.value)} style={ip}>
            <option value="">未指定</option>
            {storeList.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div><label style={lbl}>采购单价</label><input type="number" step="0.01" value={d.unit_price} onChange={e => set("unit_price", e.target.value)} style={ip} /></div>
        <div><label style={lbl}>运费</label><input type="number" step="0.01" value={d.freight} onChange={e => set("freight", e.target.value)} style={ip} /></div>
        <div><label style={lbl}>税费</label><input type="number" step="0.01" value={d.tax_amount} onChange={e => set("tax_amount", e.target.value)} style={ip} /></div>
        <div><label style={lbl} title="= 货款 + 运费 + 税费">总额（自动）</label><input readOnly value={total || ""} style={ro} /></div>
        <div><label style={lbl} title="= 总额 ÷ 数量，运费税费已平摊到每件">折合单价</label>
          <input readOnly value={fold == null ? "" : fold} style={{ ...ro, color: "#17436e", fontWeight: 700 }} />
        </div>
        <div><label style={lbl}>币种</label>
          <select value={d.currency} onChange={e => set("currency", e.target.value)} style={ip}>
            {PUR_CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
      </div>

      <div style={g5}>
        <div><label style={lbl} title="表格「链路日期」第一行（采）就是这个">采购日期</label><input type="date" value={d.order_date} onChange={e => set("order_date", e.target.value)} style={ip} /></div>
        <div><label style={lbl}>付款日期</label><input type="date" value={d.pay_date} onChange={e => set("pay_date", e.target.value)} style={ip} /></div>
        <div><label style={lbl}>付款条件</label><input value={d.pay_terms} onChange={e => set("pay_terms", e.target.value)} placeholder="全款 / 30% 定金" style={ip} /></div>
        <div><label style={lbl}>备注</label><input value={d.note} onChange={e => set("note", e.target.value)} style={ip} /></div>
        <div><label style={lbl}>入库</label>
          <div style={{ ...ro, fontSize: 11, display: "flex", alignItems: "center" }}
            title="入库日期与收到数量已挪到表格「收货」那一格，直接在那里填">
            {r.warehouse_in_date ? String(r.warehouse_in_date).slice(0, 10) : "未入库"} · {r.received_qty ?? 0} 件
          </div>
        </div>
      </div>

      {/* 线上线下 / 1688单号 / 物流单号（KK 2026-12-04）：选「线下」时 1688 单号自动置灰不可填 */}
      <div style={g3}>
        <div><label style={lbl}>线上线下</label>
          <select value={d.buy_type} onChange={e => setD(x => ({ ...x, buy_type: e.target.value, ali_order_no: e.target.value === "线下" ? "" : x.ali_order_no }))} style={ip}>
            <option value="线上">线上</option>
            <option value="线下">线下</option>
          </select>
        </div>
        <div><label style={lbl}>1688 单号{d.buy_type === "线下" ? "（线下不填）" : ""}</label>
          <input value={d.buy_type === "线下" ? "" : d.ali_order_no}
            disabled={d.buy_type === "线下"}
            onChange={e => set("ali_order_no", e.target.value)}
            placeholder={d.buy_type === "线下" ? "线下采购无需 1688 单号" : "1688 订单号"}
            style={d.buy_type === "线下" ? { ...ip, background: "#eef0f3", color: "#9aa8b6", borderColor: "#dde3ea", cursor: "not-allowed" } : ip} />
        </div>
        <div><label style={lbl}>物流单号</label>
          <input value={d.tracking_no} onChange={e => set("tracking_no", e.target.value)} placeholder="快递 / 物流单号" style={ip} />
        </div>
      </div>
    </div>
  );
}

function Purchase() {
  const d0 = new Date();
  const TODAY = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, "0")}-${String(d0.getDate()).padStart(2, "0")}`;
  const PWD = "852963";

  // ---- 角色 ----
  const [role, setRole] = useState(null);
  const [meEmail, setMeEmail] = useState("");
  const [roleReady, setRoleReady] = useState(false);
  useEffect(() => {
    supabase.auth.getUser()
      .then(({ data }) => {
        if (data && data.user) {
          setRole(getUserRole(data.user.email || ""));
          setMeEmail(data.user.email || "");
        }
      })
      .catch(() => {})
      .finally(() => setRoleReady(true));
  }, []);
  // 采购三段式分工（2026-11-19 KK 定）：
  //   ① 程诗琪 cd_promotion  提采购需求（不填价）
  //   ② 陈雪梅 cd_supplier   下单（选供应商/定价/出单号/发货批次）
  //   ③ 夏蕾   finance       付款登记
  //   黄丹 cd_procurement 不进采购业务流程，只读
  const canPO = ["admin", "fr", "cd_promotion", "cd_supplier"].includes(role);
  const canPay = ["admin", "fr", "finance"].includes(role);
  const canBat = ["admin", "fr", "cd_supplier", "warehouse"].includes(role);  // 仓储可录入库批次
  // 收货录入：仓储实际点货，供应链与管理员兜底（KK 2026-12-04）
  const canRecv = ["admin", "fr", "cd_supplier", "warehouse"].includes(role);
  const canSup = ["admin", "fr", "cd_supplier"].includes(role);
  const canDel = role === "admin" || role === "fr";
  const isRequester = role === "cd_promotion";   // 只提需求，价格/供应商一律不碰

  // ---- 数据 ----
  const [sub, setSub] = useState("po");          // po | supplier | price
  const [rows, setRows] = useState([]);          // v_purchase_overview
  const [supList, setSupList] = useState([]);    // purchase_suppliers
  const [skuOpts, setSkuOpts] = useState([]);    // sku_mapping（商品信息以及平台 SKU 映射）
  const [priceList, setPriceList] = useState([]);// v_price_stats
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  const [storeF, setStoreF] = useState("");
  const [payF, setPayF] = useState("");
  const [recvF, setRecvF] = useState("");
  const [kw, setKw] = useState("");
  // 统计栏三个分类卡片的快速筛选：order=待采购 / pay=待付款 / recv=待入库
  const [quick, setQuick] = useState("");

  const [openId, setOpenId] = useState(null);
  const [pays, setPays] = useState({});
  const [bats, setBats] = useState({});

  const [form, setForm] = useState(null);        // 采购单弹窗
  const [supForm, setSupForm] = useState(null);  // 供应商弹窗
  const [payDraft, setPayDraft] = useState(null);
  const [batDraft, setBatDraft] = useState(null);

  const [pwdOpen, setPwdOpen] = useState(false);
  const [pwd, setPwd] = useState("");
  const [pwdErr, setPwdErr] = useState("");
  const [pwdTip, setPwdTip] = useState("");
  const [pending, setPending] = useState(null);
  const [saving, setSaving] = useState(false);

  // askPwd 返回 Promise<boolean>（KK 2026-12-04）：行内编辑要等写库结果才能解锁保存按钮；
  // 已有的调用点不 await，返回值被忽略，行为不变。
  const askPwd = (fn, tip) => new Promise((resolve) => {
    setPending({ fn, resolve });
    setPwdTip(tip || "确认写入采购数据"); setPwd(""); setPwdErr(""); setPwdOpen(true);
  });
  const runPending = async () => {
    if (pwd !== PWD) { setPwdErr("密码不正确"); return; }
    const fn = pending && pending.fn;
    const done = pending && pending.resolve;
    setSaving(true);
    try {
      if (fn) await fn();
      setPwdOpen(false); setPwd(""); setPwdErr(""); setPending(null);
      if (done) done(true);
    } catch (e) {
      setPwdErr("保存失败: " + String(e && e.message ? e.message : e));
      if (done) done(false);
    } finally { setSaving(false); }
  };

  const load = async () => {
    setLoading(true); setErr("");
    // v_purchase_overview 建视图时定死了列，加不了「入库日期」；
    // 单独查 purchase_records 再按 id 合并，避免为了一列重建视图 — KK 2026-11-28
    const [poR, supR, skuR, dtR, batR] = await Promise.all([
      supabase.from("v_purchase_overview").select("*").order("order_date", { ascending: false, nullsFirst: false }).limit(1000),
      supabase.from("purchase_suppliers").select("*").order("name"),
      // 商品档案（KK 2027-01-01）：采购商品只能从这张表选择
      supabase.from("sku_mapping").select("id,product_name,warehouse_sku,amazon_asin,cd_id,mano_ean,barcode").order("product_name").limit(1000),
      // v_purchase_overview 是定死的列，入库日期/草稿/质检拆分单独取再合并
      supabase.from("purchase_records").select("id,warehouse_in_date,is_draft,good_qty,diff_qty,damaged_qty").limit(2000),
      // 发货分配一次性取全量（KK 2026-11-28）：行上就要看到「哪个平台发多少」，不能展开才拉
      supabase.from("purchase_batches").select("*").order("ship_date").limit(3000),
    ]);
    const dmap = {};
    (dtR.data || []).forEach(x => { dmap[x.id] = x; });
    const bmap = {};
    (batR.data || []).forEach(b => { (bmap[b.purchase_id] = bmap[b.purchase_id] || []).push(b); });
    setBats(bmap);
    if (poR.error) setErr(poR.error.message);
    else setRows((poR.data || []).map(r => ({
      ...r,
      warehouse_in_date: (dmap[r.id] || {}).warehouse_in_date || null,
      is_draft: !!(dmap[r.id] || {}).is_draft,
      good_qty: (dmap[r.id] || {}).good_qty ?? null,
      diff_qty: (dmap[r.id] || {}).diff_qty ?? null,
      damaged_qty: (dmap[r.id] || {}).damaged_qty ?? null,
    })));
    if (!supR.error) setSupList(supR.data || []);
    else if (!poR.error) setErr(supR.error.message);
    if (!skuR.error) setSkuOpts(skuR.data || []);
    setLoading(false);
  };
  useEffect(() => { if (roleReady) load(); }, [roleReady]);

  useEffect(() => {
    if (sub !== "price" || priceList.length) return;
    supabase.from("v_price_stats").select("*").order("times", { ascending: false }).limit(500)
      .then(({ data, error }) => { if (error) setErr(error.message); else setPriceList(data || []); });
  }, [sub]);

  const toggle = async (id) => {
    if (openId === id) { setOpenId(null); return; }
    setOpenId(id);
    if (!pays[id]) {
      const { data } = await supabase.from("purchase_payments").select("*").eq("purchase_id", id).order("pay_date");
      setPays(p => ({ ...p, [id]: data || [] }));
    }
  };
  // 行上直接开录入（KK 2026-11-28）：不用先展开再找「+ 录入批次」
  const openBat = async (r, firstRow) => {
    if (openId !== r.id) await toggle(r.id);   // 已经展开就别再 toggle（会把它收起来）
    setBatDraft({
      purchase_id: r.id, poQty: Number(r.qty || 0), usedQty: Number(r.ship_qty || 0),
      rows: firstRow ? [firstRow] : [blankBatRow(r.store)],
    });
  };

  // ---- 采购单表单 ----
  // 注意（KK 2026-11-28）：建单时不要求写发货分配 —— 有的货采购回来就放在家里/仓里，
  // 未发货那部分天然就是「在库」，等真要发货时在列表里点「+ 分配发货」再填。
  // 采购单号自动生成（KK 2026-11-28）：建单当天 YYMMDD + 3 位当日流水 → 261128001 / 261128002
  const genPoNo = () => {
    const d = new Date();
    const pre = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
    const used = new Set((rows || []).map(r => String(r.po_no || "").trim()).filter(s => s.startsWith(pre)));
    let n = 1;
    while (used.has(pre + String(n).padStart(3, "0"))) n++;
    return pre + String(n).padStart(3, "0");
  };
  const blankPOItem = () => ({ product_name: "", sku: "", asin: "", qty: "", map_id: null });
  const blankPO = () => ({
    id: null, po_no: genPoNo(), order_date: TODAY, store: "", supplier: "", supplier_id: "",
    requested_by: PUR_APPLICANT_BY_EMAIL[meEmail] || "",
    product_name: "", sku: "", asin: "", qty: "", items: [blankPOItem()],
    unit_price: "", goods_amount: "",
    freight: "", tax_amount: "", total_amount: "", currency: "CNY",
    pay_terms: "", pay_date: "", arrive_date: "", warehouse_in_date: "", tracking_no: "", note: "",
  });
  const editPO = (r) => setForm({
    // 采购日期不再在弹窗显示 → 编辑时原样带回，空就是空，绝不能兜底成今天（会篡改历史日期）
    id: r.id, po_no: r.po_no || "", order_date: r.order_date ? String(r.order_date).slice(0, 10) : "", store: r.store || "",
    supplier: r.supplier || "", supplier_id: r.supplier_id || "",
    requested_by: PUR_APPLICANT_BY_EMAIL[r.requested_by] || r.requested_by || "",
    product_name: r.product_name || "", sku: r.sku || "", asin: r.asin || "",
    items: [{ product_name: r.product_name || "", sku: r.sku || "", asin: r.asin || "", qty: r.qty ?? "",
      map_id: (skuOpts.find(x => x.product_name === r.product_name || (r.sku && x.warehouse_sku === r.sku)) || {}).id || null }],
    qty: r.qty ?? "", unit_price: r.unit_price ?? "", goods_amount: r.goods_amount ?? "",
    freight: r.freight ?? "", tax_amount: r.tax_amount ?? "", total_amount: r.total_amount ?? "",
    currency: r.currency || "CNY", pay_terms: r.pay_terms || "",
    pay_date: r.pay_date || "", arrive_date: r.arrive_date || "",
    warehouse_in_date: r.warehouse_in_date || "", tracking_no: r.tracking_no || "", note: r.note || "",
    created_at: r.created_at || null,
  });
  const setF = (k, v) => setForm(f => {
    const n = { ...f, [k]: v };
    if (["qty", "unit_price", "freight", "tax_amount"].includes(k)) {
      const q = Number(n.qty) || 0, u = Number(n.unit_price) || 0;
      const goods = q > 0 && u >= 0 && String(n.qty) !== "" && String(n.unit_price) !== "" ? +(q * u).toFixed(2) : n.goods_amount;
      n.goods_amount = goods;
      n.total_amount = goods === "" || goods === null ? n.total_amount
        : +(Number(goods) + Number(n.freight || 0) + Number(n.tax_amount || 0)).toFixed(2);
    }
    return n;
  });

  // 单号以「库里当日实际已用号」为准取下一个空闲号（KK 2026-11-30）
  // 之前是拿页面已加载的 rows 算，页面数据滞后 / 批量写入后会漏号或撞号，
  // 导致库中出现 po_no 为空的单。这里改成提交前直接问数据库。
  const nextPoNo = async () => {
    const d = new Date();
    const pre = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
    const { data } = await supabase.from("purchase_records").select("po_no").like("po_no", `${pre}%`).limit(3000);
    const used = new Set((data || []).map(r => String(r.po_no || "").trim()).filter(Boolean));
    let n = 1;
    while (used.has(pre + String(n).padStart(3, "0"))) n++;
    return pre + String(n).padStart(3, "0");
  };
  const submitPO = (asDraft) => {
    const f = form;
    const draft = !!asDraft;
    // 一单多 SKU（KK 2027-01-01）：同一个 po_no 下写多行 purchase_records，
    // 每行共享付款体系/供应商/采购日期，各自独立维护商品、数量、价格、收货与发货分配
    const allItems = (f.items && f.items.length ? f.items : [{ product_name: f.product_name, sku: f.sku, asin: f.asin, qty: f.qty }]);
    const items = draft ? allItems.filter(it => String(it.product_name || "").trim() || String(it.sku || "").trim() || Number(it.qty) > 0) : allItems;
    // 草稿（KK 2026-12-04）：必填可以空着先存，方便诗琪/雪梅分几次填；正式保存才校验
    // 产品名称 / 库存 SKU 任填一个即可（KK 2027-01-01 双向互带）
    if (!draft) {
      if (!items.length) return alert("请至少选一行商品");
      for (let i = 0; i < items.length; i++) {
        if (!String(items[i].product_name || "").trim() && !String(items[i].sku || "").trim())
          return alert(`第 ${i + 1} 行：请填产品名称或库存 SKU`);
        if (!(Number(items[i].qty) > 0)) return alert(`第 ${i + 1} 行：数量必须大于 0`);
      }
    } else if (!items.length) {
      return alert("草稿至少填个产品名称、库存 SKU 或数量，空白的没东西可存");
    }
    // 已生效的单被「存为草稿」等于收回流程，必须问一声
    if (draft && f.id && !f.is_draft &&
      !confirm("把这单存成草稿？\n它会从「待采购 / 待付款 / 待入库」统计里移出、列表里灰显；\n补全后点「保存修改」即恢复正式单。")) return;
    // 草稿不取正式单号（正式保存时才在写库前补一个当天空闲号）
    const autoNo = draft ? (String(f.po_no || "").trim() || null)
      : (f.id ? (String(f.po_no || "").trim() || null) : null);
    // 需求方（cd_promotion）只写「要什么 / 要多少 / 哪个店」，价格类字段一律不进 payload
    const it0 = items[0] || {};
    const qn = Number(it0.qty) || 0;
    const upNow = (f.unit_price === "" || f.unit_price === null || f.unit_price === undefined) ? null : Number(f.unit_price);
    const qtyPatch = (!isRequester && f.id && upNow !== null && qn > 0)
      ? (() => {
          const g = +(qn * upNow).toFixed(2);
          return { unit_price: upNow, goods_amount: g, total_amount: +(g + Number(f.freight || 0) + Number(f.tax_amount || 0)).toFixed(2) };
        })()
      : null;
    const od = f.order_date || null;
    const applicant = String(f.requested_by || "").trim() || PUR_APPLICANT_BY_EMAIL[meEmail] || meEmail || null;
    const base = isRequester ? {
      order_date: od,
      store: f.store || null,
      arrive_date: f.arrive_date || null,
      note: f.note || null,
      is_draft: draft,
      requested_by: applicant,
    } : {
      order_date: od,
      store: f.store || null,
      supplier: f.supplier || null,
      supplier_id: f.supplier_id || null,
      currency: f.currency || "CNY",
      is_draft: draft,
      requested_by: applicant,
    };
    const makeRow = (it) => ({
      ...base,
      product_name: String(it.product_name || "").trim() || null,
      sku: it.sku || null,
      asin: it.asin || null,
      qty: Number(it.qty) > 0 ? Number(it.qty) : null,
    });
    askPwd(async () => {
      if (f.id) {
        // 编辑只改这一行（历史单/同号多行不影响其他行）
        const { error } = await supabase.from("purchase_records")
          .update({ ...makeRow(it0), ...(qtyPatch || {}) }).eq("id", f.id);
        if (error) throw error;
      } else {
        // 新建多行共用同一个采购单号；号为空就在写库前补一个当天空闲号（草稿不取号）
        let po = autoNo;
        if (!po && !draft) po = await nextPoNo();
        const payloads = items.map(it => ({ ...makeRow(it), po_no: po }));
        const { error } = await supabase.from("purchase_records").insert(payloads);
        if (error) throw error;
      }
      setForm(null); await load();
    }, draft ? "存为草稿" : (f.id ? "修改采购单" : (isRequester ? "提交采购需求" : "新增采购单")));
  };

  const deletePO = (r) => {
    if (!confirm(`删除采购单「${r.po_no || r.product_name}」？\n有付款流水或发货批次的单会被数据库拦住。`)) return;
    askPwd(async () => {
      const { error } = await supabase.from("purchase_records").delete().eq("id", r.id);
      if (error) throw new Error(error.message + "（请先删除该单的付款流水与发货批次）");
      await load();
    }, "删除采购单");
  };

  // 展开行内联保存（KK 2026-12-04）：价格 / 日期 / 备注从弹窗搬到行内后，走同一个密码闸门
  const saveInline = (r, f) => {
    const qty = Number(r.qty) || 0;
    const n = (v) => (v === "" || v === null || v === undefined ? 0 : Number(v) || 0);
    const goods = +(qty * n(f.unit_price)).toFixed(2);
    const total = +(goods + n(f.freight) + n(f.tax_amount)).toFixed(2);
    const base = {
      store: f.store || null,
      order_date: f.order_date || null,
      unit_price: f.unit_price === "" ? null : n(f.unit_price),
      goods_amount: goods, freight: n(f.freight), tax_amount: n(f.tax_amount), total_amount: total,
      currency: f.currency || "CNY",
      pay_date: f.pay_date || null,
      // 入库日期/数量已改在表格「收货」格录入（saveRecv），这里不再写，避免相互覆盖
      pay_terms: f.pay_terms || null, tracking_no: f.tracking_no || null, note: f.note || null,
    };
    // 线上线下 / 1688单号 是后加字段：库还没 ALTER 时不连累整单保存
    const extra = { buy_type: f.buy_type || null, ali_order_no: f.ali_order_no || null };
    return askPwd(async () => {
      let { error } = await supabase.from("purchase_records").update({ ...base, ...extra }).eq("id", r.id);
      if (error && /buy_type|ali_order_no|schema cache|column/i.test(error.message || "")) {
        const r2 = await supabase.from("purchase_records").update(base).eq("id", r.id);
        if (r2.error) throw r2.error;
        alert("「线上线下 / 1688单号」字段还没建，这次只存了价格日期。\n请在 Supabase SQL Editor 跑一次 sql/purchase_records_buy_channel.sql，跑完再刷新页面。");
      } else if (error) throw error;
      await load();
    }, "修改采购单 · 价格 / 日期 / 备注");
  };

  // 收货录入（KK 2026-12-04 建，2027-01-01 三项拆分）：行上直接填「入库日期 + 良品 + 差异 + 质检问题」。
  // 实收 received_qty = 良品 good_qty + 质检问题 damaged_qty；receive_status 是数据库生成列，不可手填
  const saveRecv = (r, v) => {
    const n = s => Math.max(0, Math.floor(Number(s) || 0));
    const good = n(v.good), diff = n(v.diff), qc = n(v.qc);
    return askPwd(async () => {
      const { error } = await supabase.from("purchase_records").update({
        warehouse_in_date: v.date || null,
        good_qty: good,
        diff_qty: diff,
        damaged_qty: qc,
        received_qty: good + qc,
      }).eq("id", r.id);
      if (error) throw error;
      await load();
    }, "录入收货 · 入库日期 / 良品 / 差异 / 质检问题");
  };

  // ---- 付款 / 批次 ----
  const submitPay = () => {
    const d = payDraft;
    if (!d.pay_date) return alert("请填付款日期");
    if (!d.amount || Number(d.amount) <= 0) return alert("付款金额必须大于 0");
    askPwd(async () => {
      const { error } = await supabase.from("purchase_payments").insert({
        purchase_id: d.purchase_id, pay_date: d.pay_date, amount: Number(d.amount),
        channel: d.channel || null, payee: d.payee || null, note: d.note || null,
        operator: meEmail || null,
      });
      if (error) throw error;
      setPayDraft(null);
      // 付款日期自动回写到采购单（取最晚一笔），省得手工再填一次 — KK 2026-11-28
      const { data: all } = await supabase.from("purchase_payments")
        .select("pay_date").eq("purchase_id", d.purchase_id).order("pay_date", { ascending: false }).limit(1);
      const lastPay = all && all[0] ? all[0].pay_date : d.pay_date;
      await supabase.from("purchase_records").update({ pay_date: lastPay }).eq("id", d.purchase_id);
      const { data } = await supabase.from("purchase_payments").select("*").eq("purchase_id", d.purchase_id).order("pay_date");
      setPays(p => ({ ...p, [d.purchase_id]: data || [] }));
      await load();
    }, "登记付款");
  };
  // 一批货可以拆给多个平台（KK 2026-11-28）：一次可录多行，每行带自己的平台/店铺/数量，
  // 采购数量 − 已分配批次合计 = 在库（还没分出去的货）。
  const blankBatRow = (store) => ({ platform: "amazon", store: store || "", ship_batch: "", qty: "", ship_date: "", tracking_no: "" });
  const submitBats = () => {
    const d = batDraft;
    if (!d) return;
    const use = (d.rows || []).map(x => ({ ...x, qty: Number(x.qty || 0) })).filter(x => x.qty > 0);
    if (!use.length) return alert("请至少填一行数量大于 0 的批次");
    const total = use.reduce((a, x) => a + x.qty, 0);
    const left = Number(d.poQty || 0) - Number(d.usedQty || 0);
    if (total > left) {
      return alert(`这次要分出去 ${total} 件，但只剩 ${left} 件未分配`
        + `（采购 ${d.poQty || 0} 件，已分配 ${d.usedQty || 0} 件）。`);
    }
    const po = (rows || []).find(r => r.id === d.purchase_id) || {};
    askPwd(async () => {
      const { error } = await supabase.from("purchase_batches").insert(use.map(x => ({
        purchase_id: d.purchase_id,
        platform: x.platform || "amazon",
        store: x.store || null,
        ship_batch: String(x.ship_batch || "").trim() || null,
        qty: x.qty,
        ship_date: x.ship_date || null,
        tracking_no: x.tracking_no || null,
      })));
      if (error) throw error;
      // 同步生成发货记录 (KK 2026-12-12)：同一批次号被多张采购单填到 → 发货记录页按 ship_batch
      // 自动合并成「一张发货单」(批次头共用发货日/仓库/物流，下面挂各 SKU 明细行)，不用再手工录一遍。
      // 去重: 同一采购单 + 同一批次号已存在于 shipments 的跳过，避免重复提交写两行。
      // 采购价带「折合单价」= 采购总额 ÷ 采购数量（货款 + 国内运费 + 税费平摊），即「第一段到仓价」
      //   KK 2026-12-12：发货记录里的采购价必须是采购的到仓价，不是裸货款单价；
      //   到目标国的头程/关税/保险在后面「发货记录」页录，第二段成本在此基础上叠加。
      const withBatch = use.filter(x => String(x.ship_batch || "").trim());
      const poUnitCost = po.unit_cost != null && po.unit_cost !== ""
        ? Number(po.unit_cost)
        : (po.unit_price != null ? Number(po.unit_price) : null);
      let made = 0;
      if (withBatch.length) {
        const { data: old } = await supabase.from("shipments").select("ship_batch").eq("purchase_id", d.purchase_id);
        const have = new Set((old || []).map(x => String(x.ship_batch || "")));
        const pay = withBatch.filter(x => !have.has(String(x.ship_batch).trim())).map(x => ({
          store: x.store || null, platform: x.platform || "amazon",
          ship_date: x.ship_date || null, ship_batch: String(x.ship_batch).trim(),
          product_name: po.product_name || null, asin: po.asin || null,
          qty: x.qty,
          purchase_price: poUnitCost,
          goods_value: poUnitCost != null ? Number((x.qty * poUnitCost).toFixed(2)) : null,
          last_mile_no: x.tracking_no || null,
          purchase_id: d.purchase_id,
        }));
        if (pay.length) {
          const sr = await supabase.from("shipments").insert(pay);
          if (sr.error) alert("批次已保存，但发货记录没生成: " + sr.error.message + "\n请到「发货记录」页手工补录。");
          else made = pay.length;
        }
      }
      setBatDraft(null);
      const { data } = await supabase.from("purchase_batches").select("*").eq("purchase_id", d.purchase_id).order("ship_date");
      setBats(p => ({ ...p, [d.purchase_id]: data || [] }));
      await load();
      if (made) setTimeout(() => alert(`已同步生成 ${made} 行发货记录。\n同一批次号的多个 SKU，会在「发货记录」里自动并成一张发货单。`), 100);
    }, `录入 ${use.length} 条发货批次`);
  };
  const delPay = (pid, id) => {
    if (!confirm("删除这笔付款记录？")) return;
    askPwd(async () => {
      const { error } = await supabase.from("purchase_payments").delete().eq("id", id);
      if (error) throw error;
      const { data } = await supabase.from("purchase_payments").select("*").eq("purchase_id", pid).order("pay_date");
      setPays(p => ({ ...p, [pid]: data || [] }));
      await load();
    }, "删除付款记录");
  };
  const delBat = (pid, id) => {
    if (!confirm("删除这个发货批次关联？")) return;
    askPwd(async () => {
      const { data: bRow } = await supabase.from("purchase_batches").select("*").eq("id", id).limit(1);
      const b = bRow && bRow[0] ? bRow[0] : null;
      const { error } = await supabase.from("purchase_batches").delete().eq("id", id);
      if (error) throw error;
      const { data } = await supabase.from("purchase_batches").select("*").eq("purchase_id", pid).order("ship_date");
      setBats(p => ({ ...p, [pid]: data || [] }));
      await load();
      // 发货记录里同批次的行不自动删（可能已复核、已进财务口径）—— 只提示，避免误删
      if (b && b.ship_batch) {
        const { data: sh } = await supabase.from("shipments")
          .select("id,review_status,reviewed_by").eq("purchase_id", pid).eq("ship_batch", b.ship_batch);
        const n = (sh || []).length;
        if (n) {
          const locked = (sh || []).filter(x => x.review_status || x.reviewed_by).length;
          setTimeout(() => alert(`已删除分配记录。\n\n但「发货记录」里还有 ${n} 行同批次（${b.ship_batch}）${locked ? `，其中 ${locked} 行已复核` : ""}。\n如需一起删掉，请到「发货记录」页处理。`), 100);
        }
      }
    }, "删除批次关联");
  };

  // ---- 供应商 ----
  // 供应商录入即生效 (KK 2026-11-20 定): 不再需要 admin 审核, 新建默认「合作中」
  const blankSup = () => ({ id: null, name: "", contact: "", phone: "", category: "", status: "active", pay_channel: "", account_name: "", account_no: "", bank: "", source: "", note: "" });
  const submitSup = () => {
    const f = supForm;
    if (!String(f.name || "").trim()) return alert("请填供应商名称");
    askPwd(async () => {
      if (f.id) {
        const { error } = await supabase.from("purchase_suppliers").update({
          name: String(f.name).trim(), contact: f.contact || null, phone: f.phone || null,
          category: f.category || null, status: f.status, pay_channel: f.pay_channel || null,
          account_name: f.account_name || null, account_no: f.account_no || null,
          bank: f.bank || null, source: f.source || null, note: f.note || null, updated_at: new Date().toISOString(),
        }).eq("id", f.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("purchase_suppliers").insert({
          name: String(f.name).trim(), contact: f.contact || null, phone: f.phone || null,
          category: f.category || null, status: f.status, pay_channel: f.pay_channel || null,
          account_name: f.account_name || null, account_no: f.account_no || null,
          bank: f.bank || null, source: f.source || null, note: f.note || null,
        });
        if (error) throw error;
      }
      setSupForm(null); await load();
    }, f.id ? "修改供应商" : "新增供应商");
  };

  // ---- 筛选与统计 ----
  // 采购链路三态（KK 2026-11-28）：待采购 → 待付款 → 待入库
  // 草稿（KK 2026-12-04）：不取正式单号、不进三态统计，列表里灰显，补全后点「保存」转正
  const isDraft = (r) => !!r.is_draft;
  const isOrdered = (r) => !!(r.supplier_id || r.supplier || r.po_no || Number(r.unit_price || 0) > 0);
  const needOrder = (r) => !isDraft(r) && !isOrdered(r);
  const needPay = (r) => !isDraft(r) && isOrdered(r) && (r.pay_status_calc || "unpaid") !== "paid";
  const needRecv = (r) => !isDraft(r) && (r.receive_status || "pending") !== "received";

  // 采购数量 − 已分配批次合计 = 在库（还没分给平台/店铺的货）— KK 2026-11-28
  // 剩余库存（KK 2027-01-01 定版）：必须入库之后才能待分配
  // = min(已收数量, 采购数量) − 已分配；没入库（received_qty 空/0）就是 0，防止未入库先分配
  const inStockOf = (r) => Math.max(0, Math.min(Number(r.qty || 0), Number(r.received_qty || 0)) - Number(r.ship_qty || 0));

  // base = 只受「店铺 + 关键词」影响，统计栏数字跟着店铺走，但不被三态筛选带跑
  const base = rows.filter(r => {
    if (storeF && r.store !== storeF) return false;
    if (kw) {
      const s = `${r.po_no || ""} ${r.product_name || ""} ${r.sku || ""} ${r.asin || ""} ${r.supplier || ""}`.toLowerCase();
      if (!s.includes(kw.toLowerCase())) return false;
    }
    return true;
  });
  const view = base.filter(r => {
    if (quick === "draft" && !isDraft(r)) return false;
    if (quick === "order" && !needOrder(r)) return false;
    if (quick === "pay" && !needPay(r)) return false;
    if (quick === "recv" && !needRecv(r)) return false;
    if (quick === "part" && !(!isDraft(r) && Number(r.received_qty || 0) > 0 && Number(r.received_qty || 0) < Number(r.qty || 0))) return false;
    if (quick === "left" && !(!isDraft(r) && inStockOf(r) > 0)) return false;
    if (payF && (r.pay_status_calc || "unpaid") !== payF) return false;
    if (recvF && (r.receive_status || "pending") !== recvF) return false;
    return true;
  });
  // 合计条不含草稿（草稿是半成品，金额/件数计进去会失真）
  const sumRows = view.filter(r => !isDraft(r));
  const sumTotal = sumRows.reduce((a, r) => a + Number(r.total_amount || 0), 0);
  const sumPaid = sumRows.reduce((a, r) => a + Number(r.pay_sum || 0), 0);
  const sumQty = sumRows.reduce((a, r) => a + Number(r.qty || 0), 0);
  const sumRecv = sumRows.reduce((a, r) => a + Number(r.received_qty || 0), 0);
  // 统计栏：待采购 / 待付款 / 待入库（基于 base，不受三态筛选自身影响）
  const realBase = base.filter(r => !isDraft(r));
  const nOrder = realBase.filter(needOrder).length;
  const nPay = realBase.filter(needPay).length;
  const nRecv = realBase.filter(needRecv).length;
  const nDraft = base.filter(isDraft).length;
  const sumUnpaid = realBase.reduce((a, r) => a + Math.max(0, Number(r.total_amount || 0) - Number(r.pay_sum || 0)), 0);
  const qtyNotIn = realBase.reduce((a, r) => a + Math.max(0, Number(r.qty || 0) - Number(r.received_qty || 0)), 0);
  // 需求方在「雪梅下单前」看不到任何金额，下单后才开放成本（KK 定的后段可见）
  const hideCost = (r) => isRequester && !isOrdered(r);

  // ---- 样式 ----
  // 付款渠道固定四种（KK 2026-12-04 定）；「对公」并入「银行转账」
  const PAY_CHANNELS = ["支付宝", "微信", "1688", "银行转账"];
  // 2026-12-04 15:55 三次修正：实测发现截断的根因是「某些列窄于内容 + ellipsis」。
  // 现在：短字段按实测宽度给足（单号 96 / 总额 86 / 已付 76 / 操作 84 …）；
  // 长度不可控的（供应商、产品名、SKU、1688 单号、物流单号）一律改成**自动折行**，多长都完整显示，绝不出现省略号。
  // 收货列加宽到 176（2027-01-01）：行内 4 个输入（入库日期 + 良品 / 差异 / 质检问题）
  const GRID = "14px 96px 62px 62px 72px 106px 42px 78px 86px 88px 64px 84px 84px 176px 86px 66px 84px minmax(0, 1fr)";
  const wrapTd = { whiteSpace: "normal", wordBreak: "break-word", lineHeight: 1.25 };
  const th = { padding: "8px 7px", fontSize: 11.5, color: "#fff", fontWeight: 600, borderRight: "1px solid #2a4a78", whiteSpace: "nowrap" };
  const td = { padding: "5px 7px", fontSize: 12, color: C.ink, borderRight: `1px solid ${C.line}`, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
  // 表格里的日期只显示 MM-DD，完整日期放 title（2026 年数据，年份不重复占位）
  const dshort = (v) => { const s = String(v || ""); return s.length >= 10 ? s.slice(5, 10) : s; };
  const inp = { width: "100%", padding: "6px 8px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, outline: "none", colorScheme: "dark" };
  const lb = { fontSize: 11, color: C.sub, marginBottom: 4, display: "block" };
  const btn = (bg, fg) => ({ padding: "6px 14px", background: bg, color: fg, border: "none", borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: "pointer" });
  const btnO = { padding: "5px 12px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 6, fontSize: 11.5, cursor: "pointer" };
  const card = { background: C.panel, border: `1px solid ${C.line}`, borderRadius: 8, padding: "12px 14px" };
  const tag = (c) => ({ fontSize: 11, fontWeight: 700, color: c, background: c + "1f", border: `1px solid ${c}55`, borderRadius: 5, padding: "1px 7px", whiteSpace: "nowrap" });
  const modalBg = { position: "fixed", inset: 0, background: "#000a", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "40px 20px", zIndex: 90, overflow: "auto" };
  const modal = { background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, width: 860, maxWidth: "100%" };
  // 采购单的店铺 = 付款体系（乾霖 / 野趣）；黄丹只看到自己范围内的那一个
  const storeOpts = role && ROLE_STORES[role]
    ? PUR_PAY_ENTITIES.filter(s => ROLE_STORES[role].includes(s))
    : PUR_PAY_ENTITIES;

  const subBtn = (k, l) => (
    <div onClick={() => setSub(k)} className="tab"
      style={{ background: sub === k ? C.panel2 : "transparent", border: `1px solid ${sub === k ? C.line : "transparent"}`, color: sub === k ? C.ink : C.sub, fontSize: 12, padding: "5px 12px" }}>
      {l}
    </div>
  );

  return (
    <div>
      {/* 头部 */}
      <div style={{ display: "flex", alignItems: "flex-end", gap: 14, marginBottom: 14, flexWrap: "wrap" }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>采购管理</div>
          <div style={{ fontSize: 12, color: C.sub, marginTop: 3 }}>
            供应商台账 → 采购单 → 付款流水 → 发货批次 · 付款状态按流水实时汇总 · 收货状态由数量自动判定
          </div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
          {subBtn("po", "采购单")}
          {/* 仓储管理只看入库, 隐藏供应商台账与价格基线 — 2026-11-23 */}
          {role !== "warehouse" && subBtn("supplier", "供应商台账")}
          {role !== "warehouse" && subBtn("price", "价格基线")}
          <span style={{ fontSize: 11, color: C.faint, marginLeft: 6 }}>
            {roleReady ? (sub === "po" ? (canPO ? (isRequester ? "可提需求" : "可录入") : canBat ? "可录入库批次" : "只读") : sub === "supplier" ? (canSup ? "可维护" : "只读") : "只读") : "…"}
          </span>
        </div>
      </div>

      {err && (
        <div style={{ background: "#b8433a22", border: "1px solid #b8433a", borderRadius: 8, padding: "10px 14px", marginBottom: 10, fontSize: 12, color: "#b8433a" }}>
          读取失败: {err}
        </div>
      )}

      {/* ============ 采购单 ============ */}
      {sub === "po" && (
        <>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
            {canPO && <button onClick={() => setForm(blankPO())} style={btn(C.brand, "#fff")}>+ {isRequester ? "提采购需求" : "新建采购单"}</button>}
            <input value={kw} onChange={e => setKw(e.target.value)} placeholder="搜单号 / 产品 / SKU / ASIN / 供应商"
              style={{ ...inp, width: 260 }} />
            <select value={storeF} onChange={e => setStoreF(e.target.value)} style={{ ...inp, width: 110 }}>
              <option value="">全部付款体系</option>
              {storeOpts.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
            <select value={payF} onChange={e => setPayF(e.target.value)} style={{ ...inp, width: 110 }}>
              <option value="">全部付款</option>
              {Object.entries(PUR_PAY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select value={recvF} onChange={e => setRecvF(e.target.value)} style={{ ...inp, width: 110 }}>
              <option value="">全部收货</option>
              {Object.entries(PUR_RECV_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <button onClick={() => { setKw(""); setStoreF(""); setPayF(""); setRecvF(""); }} style={btnO}>清空筛选</button>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
            {[
              ["采购单", `${view.length} 单`, C.ink, "", `${sumQty} 件`],
              ["草稿", `${nDraft} 单`, nDraft ? C.watch : C.faint, "draft", nDraft ? "必填未齐 · 未取号" : "没有草稿"],
              ["待采购", `${nOrder} 单`, nOrder ? C.watch : C.brand, "order", "需求已提·未下单"],
              ["待付款", `${nPay} 单`, nPay ? C.drop : C.brand, "pay", `未付 ¥${purMoney(sumUnpaid)}`],
              ["待入库", `${nRecv} 单`, nRecv ? C.watch : C.brand, "recv", `未到 ${qtyNotIn} 件`],
              ["已收", `${realBase.reduce((a, r) => a + Number(r.received_qty || 0), 0)} / ${realBase.reduce((a, r) => a + Number(r.qty || 0), 0)} 件`, realBase.reduce((a, r) => a + Number(r.received_qty || 0), 0) < realBase.reduce((a, r) => a + Number(r.qty || 0), 0) ? C.watch : C.brand, "part", "已收到 / 采购数"],
              ["剩余库存", `${realBase.reduce((a, r) => a + inStockOf(r), 0)} 件`, C.de, "left", "已入库未分配"],
            ].map(([l, v, c, q, sub]) => {
              const on = q && quick === q;
              return (
                <div key={l}
                  onClick={() => q && setQuick(on ? "" : q)}
                  title={q ? (on ? "再点一次取消筛选" : "点一下只看这类") : ""}
                  style={{ ...card, padding: "7px 14px", minWidth: 108, cursor: q ? "pointer" : "default",
                    border: `1px solid ${on ? c : C.line}`, background: on ? c + "14" : C.panel }}>
                  <div style={{ fontSize: 10.5, color: on ? c : C.faint, fontWeight: on ? 700 : 400 }}>
                    {l}{on ? " · 筛选中" : ""}
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: c, marginTop: 2 }}>{v}</div>
                  <div style={{ fontSize: 10, color: C.faint, marginTop: 1 }}>{sub}</div>
                </div>
              );
            })}
          </div>

          {quick && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10, fontSize: 11.5, color: C.sub }}>
              <span>
                当前只看「{quick === "order" ? "待采购" : quick === "pay" ? "待付款" : quick === "recv" ? "待入库" : quick === "draft" ? "草稿" : quick === "part" ? "已收（已收未齐）" : "有剩余库存（已入库未分配）"}」
                · {view.length} 单
              </span>
              <span onClick={() => setQuick("")} style={{ cursor: "pointer", color: C.brand, fontWeight: 600 }}>取消</span>
            </div>
          )}

          {(loading || !roleReady) && <div style={{ padding: 30, textAlign: "center", color: C.faint }}>加载中…</div>}

          {!loading && roleReady && (
            <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, overflow: "auto", maxWidth: "100%" }}>
              <div style={{ minWidth: 1348 }}>
                <div style={{ display: "grid", gridTemplateColumns: GRID, background: "#1f3a68" }}>
                  <div style={{ ...th, textAlign: "center" }} />
                  <div style={th}>采购单号</div>
                  <div style={th} title="第1行 采购时间（录入的采购日期）· 第2行 付款时间（入库日见「收货」列悬停）">链路日期</div>
                  <div style={th}>付款体系</div>
                  <div style={th}>供应商</div>
                  <div style={th}>产品 / SKU</div>
                  <div style={{ ...th, textAlign: "right" }}>数量</div>
                  <div style={{ ...th, textAlign: "right" }}>单价</div>
                  <div style={{ ...th, textAlign: "right" }}>总额 ¥</div>
                  <div style={{ ...th, textAlign: "right" }}>已付 / 状态</div>
                  <div style={{ ...th, textAlign: "center" }} title="线上采购（1688/淘宝）或线下采购（直接找厂家）；选线下时 1688 单号自动变灰">线上线下</div>
                  <div style={{ ...th, textAlign: "center" }}>1688单号</div>
                  <div style={{ ...th, textAlign: "center" }}>物流单号</div>
                  <div style={{ ...th, textAlign: "center" }} title="入库日期 + 良品 / 差异 / 质检问题三项，直接填；离开这一格即弹密码入库。实收 = 良品 + 质检问题">收货 · 质检</div>
                  <div style={{ ...th, textAlign: "center" }} title="按平台·店铺分配的发货数量，一批一行">分配</div>
                  <div style={{ ...th, textAlign: "center", color: "#cfe0f7" }}>剩余库存</div>
                  <div style={{ ...th, textAlign: "center", borderRight: "none" }}>操作</div>
                  <div style={{ ...th, borderRight: "none" }} />
                </div>

                {view.length === 0 && (
                  <div style={{ padding: "34px 20px", textAlign: "center", color: C.faint, fontSize: 12 }}>
                    还没有采购单{canPO ? ` · 点左上「+ ${isRequester ? "提采购需求" : "新建采购单"}」录入第一单` : ""}
                  </div>
                )}

                {view.map((r, i) => {
                  const pst = r.pay_status_calc || "unpaid";
                  const rst = r.receive_status || "pending";
                  const open = openId === r.id;
                  const bs = bats[r.id] || [];
                  return (
                    <React.Fragment key={r.id}>
                      <div onClick={() => toggle(r.id)} className="prow"
                        style={{ display: "grid", gridTemplateColumns: GRID, borderTop: `1px solid ${C.line}`,
                          background: open ? C.panel2 : (i % 2 ? C.bg : "transparent"),
                          opacity: isDraft(r) && !open ? 0.62 : 1,
                          borderLeft: isDraft(r) ? `2px solid ${C.watch}` : "2px solid transparent" }}>
                        <div style={{ ...td, textAlign: "center", color: C.faint, fontSize: 10 }}>{open ? "▾" : "▸"}</div>
                        <div style={{ ...td, color: isDraft(r) ? C.watch : r.po_no ? C.brand : C.faint, fontWeight: 600 }}
                          title={isDraft(r) ? `草稿${r.po_no ? " · 原单号 " + r.po_no : ""}（补全后点弹窗里的保存即转正）` : (r.po_no || "")}>
                          {isDraft(r) ? "草稿" : (r.po_no || "未生成")}
                        </div>
                        {/* 链路日期：第1行采购时间(order_date) / 第2行付款时间(pay_date) —— KK 2026-12-04 */}
                        <div style={{ ...td, fontSize: 10.5, lineHeight: 1.35, padding: "5px 6px" }}
                          title={`采购 ${r.order_date || (String(r.created_at || "").slice(0, 10) || "—")} · 录入 ${String(r.created_at || "").slice(0, 10) || "—"} · 付款 ${r.pay_date || "未付"}`}>
                          <div style={{ color: C.sub }}>采 {dshort(r.order_date) || dshort(r.created_at) || "—"}</div>
                          <div style={{ color: r.pay_date ? C.sub : C.faint }}>付 {dshort(r.pay_date) || "—"}</div>
                        </div>
                        <div style={{ ...td, color: C.sub }}>{r.store || "—"}</div>
                        <div style={{ ...td, ...wrapTd, color: C.sub }} title={r.supplier || ""}>
                          {isOrdered(r) ? (r.supplier || "—")
                            : <span style={{ color: C.watch, fontSize: 11, fontWeight: 600 }}>待下单</span>}
                        </div>
                        <div style={{ ...td, ...wrapTd }} title={`${r.product_name || ""}${r.sku ? " · " + r.sku : ""}`}>
                          <div>{r.product_name || "—"}</div>
                          {r.sku ? <div style={{ color: C.faint, fontSize: 9.5, wordBreak: "break-all" }}>{r.sku}</div> : null}
                        </div>
                        <div style={{ ...td, textAlign: "right" }}>{r.qty ?? "—"}</div>
                        <div style={{ ...td, textAlign: "right", color: C.sub }}
                          title={hideCost(r) ? "" : `采购单价 ${purMoney(r.unit_price)}${r.unit_cost != null ? ` · 折合单价（含运费税费平摊）${purMoney(r.unit_cost)}` : ""}`}>
                          {hideCost(r) ? <span style={{ color: C.faint }}>—</span> : (<>
                            {purMoney(r.unit_price)}
                            {r.unit_cost != null && (
                              <div style={{ fontSize: 9.5, color: C.brand, marginTop: 1 }}>到仓 {purMoney(r.unit_cost)}</div>
                            )}
                          </>)}
                        </div>
                        <div style={{ ...td, textAlign: "right", fontWeight: 600 }}>
                          {hideCost(r) ? <span style={{ color: C.faint }}>—</span> : purMoney(r.total_amount)}
                        </div>
                        <div style={{ ...td, textAlign: "right" }}>
                          <div style={{ fontSize: 11.5 }}>{purMoney(r.pay_sum)}</div>
                          <div style={{ marginTop: 2 }}>
                            {isDraft(r)
                              ? <span style={tag(C.watch)}>草稿</span>
                              : <span style={tag(PUR_PAY_TONE[pst])}>{PUR_PAY_LABEL[pst] || pst}</span>}
                          </div>
                        </div>
                        {/* 线上线下 / 1688单号 / 物流单号（KK 2026-12-04 15:40） */}
                        <div style={{ ...td, textAlign: "center" }}>
                          {r.buy_type
                            ? <span style={tag(r.buy_type === "线下" ? C.de : C.brand)}>{r.buy_type}</span>
                            : <span style={{ fontSize: 11, color: C.faint }}>—</span>}
                        </div>
                        <div style={{ ...td, ...wrapTd, fontSize: 10, textAlign: "center", wordBreak: "break-all", color: r.buy_type === "线下" ? C.faint : C.sub }}
                          title={r.ali_order_no || ""}>
                          {r.ali_order_no || <span style={{ color: C.faint }}>—</span>}
                        </div>
                        <div style={{ ...td, ...wrapTd, fontSize: 10, textAlign: "center", wordBreak: "break-all", color: C.sub }} title={r.tracking_no || ""}>
                          {r.tracking_no || <span style={{ color: C.faint }}>—</span>}
                        </div>
                        <POReceiptCell r={r} canEdit={canRecv && !isDraft(r)} onSubmit={saveRecv} />
                        <div style={{ ...td, padding: "5px 6px", whiteSpace: "normal" }} onClick={e => e.stopPropagation()}>
                          {/* 分配标签统一一列向下排（KK 2026-12-04）：多批时不再左右并排，行宽可控 */}
                          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2 }}>
                            {bs.map(b => (
                              <span key={b.id} title={`${PLATFORM_LABEL[b.platform || "amazon"] || "亚马逊"} · ${b.store || "未指定店铺"} · ${b.ship_batch || "未填货件号"} · 发货 ${b.ship_date || "—"}`}
                                style={{ fontSize: 9.5, fontWeight: 700, padding: "0 4px", borderRadius: 4, whiteSpace: "nowrap", lineHeight: "15px",
                                  color: b.platform === "cdiscount" ? C.watch : b.platform === "manomano" ? C.brand : C.sub,
                                  background: (b.platform === "cdiscount" ? C.watch : b.platform === "manomano" ? C.brand : C.sub) + "1f",
                                  border: `1px solid ${(b.platform === "cdiscount" ? C.watch : b.platform === "manomano" ? C.brand : C.sub)}55` }}>
                                {PLAT_SHORT[b.platform || "amazon"] || "amz"}·{b.store || "—"} {b.qty}
                              </span>
                            ))}
                            {!bs.length && <span style={{ fontSize: 11, color: C.faint }}>—</span>}
                          </div>
                          {canBat && inStockOf(r) > 0 ? (
                            <button onClick={() => openBat(r)}
                              title="就在这一行把「平台 / 店铺 / 批次号 / 数量 / 发货日」填进去"
                              style={{ marginTop: 3, padding: "2px 8px", background: "transparent", border: `1px dashed ${C.brand}88`, borderRadius: 5, color: C.brand, fontSize: 10.5, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }}>
                              {bs.length ? "+ 再发一批" : "+ 分配发货"}
                            </button>
                          ) : canBat && bs.length > 0 ? (
                            <div style={{ fontSize: 10, color: C.faint, marginTop: 3, whiteSpace: "nowrap" }}>已全部分配</div>
                          ) : null}
                        </div>
                        {/* 剩余库存 = min(已收数量, 采购数量) − 已分配（KK 2027-01-01：入库后才能待分配）：
                            为 0 就不给「再发一批」，防超发、防未入库先分配 */}
                        <div style={{ ...td, textAlign: "center" }}>
                          <span style={{ fontSize: 13, fontWeight: 700, color: inStockOf(r) > 0 ? C.de : C.faint }}>
                            {inStockOf(r)}
                          </span>
                          <span style={{ fontSize: 10, color: C.faint, marginLeft: 1 }}>件</span>
                          {inStockOf(r) === 0 && (
                            <div style={{ fontSize: 9.5, color: C.faint, marginTop: -1 }}>
                              {Number(r.received_qty || 0) <= 0 ? "未入库" : "已发完"}
                            </div>
                          )}
                        </div>
                        <div style={{ ...td, textAlign: "center", borderRight: "none" }} onClick={e => e.stopPropagation()}>
                          {canPO && <button onClick={() => editPO(r)} style={{ ...btnO, padding: "3px 8px" }}>改</button>}
                          {canDel && <button onClick={() => deletePO(r)} style={{ ...btnO, padding: "3px 8px", marginLeft: 4, color: C.drop, borderColor: C.drop + "66" }}>删</button>}
                          {!canPO && !canDel && <span style={{ fontSize: 11, color: C.faint }}>—</span>}
                        </div>
                        <div />
                      </div>

                      {open && (
                        <div style={{ borderTop: `1px solid ${C.line}`, background: "#f4f7fb", padding: "12px 16px 16px" }}>
                          {/* 价格 / 日期 / 备注：直接在行内改（原来在「修改采购单」弹窗里，KK 2026-12-04 搬过来）
                              有定价权的人看到可编辑表单；只读角色看到拆解条 */}
                          {canPO && !isRequester ? (
                            <POInlineEditor key={r.id} r={r} payOpts={storeOpts} onSubmit={f => saveInline(r, f)} />
                          ) : (
                            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 12, padding: "8px 12px", background: "#fff", border: "1px solid #d7e0ea", borderRadius: 8 }}>
                              <span style={{ fontSize: 11.5, fontWeight: 700, color: "#17436e" }}>到深圳仓成本</span>
                              {hideCost(r) ? (
                                <span style={{ fontSize: 11.5, color: "#7a8a9a" }}>雪梅下单定价后，这里会显示 货款 + 运费 + 税费 的拆解和单件成本</span>
                              ) : (<>
                                <span style={{ fontSize: 11.5, color: "#5b6b7c" }}>货款 <b style={{ color: "#1f2937" }}>¥{purMoney(r.goods_amount)}</b></span>
                                <span style={{ color: "#9aa8b6" }}>+</span>
                                <span style={{ fontSize: 11.5, color: "#5b6b7c" }}>运费 <b style={{ color: "#1f2937" }}>¥{purMoney(r.freight)}</b></span>
                                <span style={{ color: "#9aa8b6" }}>+</span>
                                <span style={{ fontSize: 11.5, color: "#5b6b7c" }}>税费 <b style={{ color: "#1f2937" }}>¥{purMoney(r.tax_amount)}</b></span>
                                <span style={{ color: "#9aa8b6" }}>=</span>
                                <span style={{ fontSize: 11.5, color: "#5b6b7c" }}>总成本 <b style={{ color: "#1f2937" }}>¥{purMoney(r.total_amount)}</b></span>
                                <span style={{ color: "#9aa8b6" }}>÷</span>
                                <span style={{ fontSize: 11.5, color: "#5b6b7c" }}><b style={{ color: "#1f2937" }}>{r.qty ?? 0}</b> 件</span>
                                <span style={{ color: "#9aa8b6" }}>=</span>
                                <span style={{ fontSize: 13, fontWeight: 700, color: "#0f8b7e" }}>折合单价 ¥{purMoney(r.unit_cost)}</span>
                                <span style={{ fontSize: 10.5, color: "#9aa8b6", marginLeft: 2 }}>（不含头程 / 佣金 / 包材）</span>
                              </>)}
                            </div>
                          )}
                          <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
                            {/* 付款流水 */}
                            <div style={{ flex: "1 1 420px", minWidth: 360 }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                                <span style={{ fontSize: 12, fontWeight: 700, color: C.ink }}>付款流水</span>
                                <span style={{ fontSize: 11, color: C.faint }}>
                                  已付 ¥{purMoney(r.pay_sum)} / 应付 ¥{purMoney(r.total_amount)}
                                </span>
                                {canPay && !payDraft && (
                                  <button onClick={() => setPayDraft({ purchase_id: r.id, pay_date: TODAY, amount: "", channel: "", payee: r.supplier || "", note: "" })}
                                    style={{ ...btnO, marginLeft: "auto", color: C.brand, borderColor: C.brand + "66" }}>+ 记一笔</button>
                                )}
                              </div>
                              <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 8, overflow: "hidden" }}>
                                <div style={{ display: "grid", gridTemplateColumns: "92px 1fr 92px 90px 26px", background: C.panel2, borderBottom: `1px solid ${C.line}` }}>
                                  {["日期", "渠道 / 收款方", "金额", "备注", ""].map((h, ii) => (
                                    <div key={ii} style={{ padding: "6px 9px", fontSize: 11, color: C.sub }}>{h}</div>
                                  ))}
                                </div>
                                {(pays[r.id] || []).length === 0 && (
                                  <div style={{ padding: "12px 10px", fontSize: 11.5, color: C.faint }}>暂无付款记录</div>
                                )}
                                {(pays[r.id] || []).map(p => (
                                  <div key={p.id} style={{ display: "grid", gridTemplateColumns: "92px 1fr 92px 90px 26px", borderTop: `1px solid ${C.line}`, alignItems: "center" }}>
                                    <div style={{ padding: "6px 9px", fontSize: 11.5, color: C.sub }}>{p.pay_date}</div>
                                    <div style={{ padding: "6px 9px", fontSize: 11.5 }}>
                                      {p.channel || "—"}{p.payee ? <span style={{ color: C.faint }}> · {p.payee}</span> : null}
                                    </div>
                                    <div style={{ padding: "6px 9px", fontSize: 11.5, textAlign: "right", color: C.brand }}>¥{purMoney(p.amount)}</div>
                                    <div style={{ padding: "6px 9px", fontSize: 11, color: C.faint, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.note || ""}</div>
                                    <div style={{ textAlign: "center" }}>
                                      {canPay && <span onClick={() => delPay(r.id, p.id)} title="删除"
                                        style={{ cursor: "pointer", color: C.faint, fontSize: 12 }}>×</span>}
                                    </div>
                                  </div>
                                ))}
                                {payDraft && payDraft.purchase_id === r.id && (
                                  <div style={{ borderTop: `1px solid ${C.line}`, padding: 9, display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1.4fr", gap: 6, background: C.panel2 }}>
                                    <input type="date" value={payDraft.pay_date} onChange={e => setPayDraft(d => ({ ...d, pay_date: e.target.value }))} style={inp} />
                                    <input type="number" step="0.01" placeholder="金额" value={payDraft.amount} onChange={e => setPayDraft(d => ({ ...d, amount: e.target.value }))} style={inp} />
                                    {/* 付款渠道固定 4 种（KK 2026-12-04）；库里若有历史杂值则临时补一项，避免显示空白 */}
                                    <select value={payDraft.channel} onChange={e => setPayDraft(d => ({ ...d, channel: e.target.value }))} style={inp}>
                                      <option value="">渠道</option>
                                      {PAY_CHANNELS.map(x => <option key={x} value={x}>{x}</option>)}
                                      {payDraft.channel && !PAY_CHANNELS.includes(payDraft.channel)
                                        && <option value={payDraft.channel}>{payDraft.channel}</option>}
                                    </select>
                                    <input placeholder="收款方" value={payDraft.payee} onChange={e => setPayDraft(d => ({ ...d, payee: e.target.value }))} style={inp} />
                                    <div style={{ gridColumn: "1 / -1", display: "flex", gap: 6, justifyContent: "flex-end" }}>
                                      <button onClick={() => setPayDraft(null)} style={btnO}>取消</button>
                                      <button onClick={submitPay} style={btn(C.brand, "#fff")}>保存付款</button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* 发货批次 —— 一批货可以拆给多个平台，一次可录多行
                                放在左边第一位（order:-1）：KK 要在采购单后面直接看到并能填 */}
                            <div style={{ flex: "1 1 560px", minWidth: 480, order: -1 }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
                                <span style={{ fontSize: 12, fontWeight: 700, color: C.ink }}>发货分配</span>
                                <span style={{ fontSize: 11, color: C.faint }}>
                                  平台 / 店铺 / 批次号 / 数量 / 发货日 · 一批货可拆给多个平台
                                </span>
                                <span style={{ fontSize: 11, color: inStockOf(r) > 0 ? C.de : C.faint, fontWeight: 600 }}>
                                  已分配 {Number(r.ship_qty || 0)} / 采购 {Number(r.qty || 0)} · 剩余库存 {inStockOf(r)}
                                </span>
                                {canBat && !batDraft && inStockOf(r) > 0 && (
                                  <button onClick={() => openBat(r)}
                                    style={{ ...btnO, marginLeft: "auto", color: C.brand, borderColor: C.brand + "66" }}>+ 录入分配</button>
                                )}
                              </div>
                              <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 8, overflow: "hidden" }}>
                                <div style={{ display: "grid", gridTemplateColumns: "88px 82px 1fr 52px 92px 22px", background: C.panel2, borderBottom: `1px solid ${C.line}` }}>
                                  {["平台", "店铺", "批次号 / 货件号", "数量", "发货日", ""].map((h, ii) => (
                                    <div key={ii} style={{ padding: "6px 8px", fontSize: 11, color: C.sub }}>{h}</div>
                                  ))}
                                </div>
                                {(bats[r.id] || []).length === 0 && !(batDraft && batDraft.purchase_id === r.id) && (
                                  canBat && inStockOf(r) > 0 ? (
                                    <div onClick={() => openBat(r)}
                                      style={{ padding: "10px 10px", fontSize: 11.5, color: C.brand, cursor: "pointer", display: "flex", alignItems: "center", gap: 8 }}>
                                      <span style={{ border: `1px dashed ${C.brand}88`, borderRadius: 5, padding: "3px 10px", fontWeight: 600 }}>+ 点这里填写发货分配</span>
                                      <span style={{ color: C.faint }}>已入库 {inStockOf(r)} 件可分配，没分出去之前不计入任何平台</span>
                                    </div>
                                  ) : (
                                    <div style={{ padding: "12px 10px", fontSize: 11.5, color: C.faint }}>
                                      {Number(r.received_qty || 0) <= 0
                                        ? "还没入库 —— 在「收货 · 质检」格录入收货后才能分配发货"
                                        : `暂未分配 · 已入库 ${inStockOf(r)} 件都是剩余库存`}
                                    </div>
                                  )
                                )}
                                {(bats[r.id] || []).map(b => (
                                  <div key={b.id} style={{ display: "grid", gridTemplateColumns: "88px 82px 1fr 52px 92px 22px", borderTop: `1px solid ${C.line}`, alignItems: "center" }}>
                                    <div style={{ padding: "6px 8px", fontSize: 11 }}>
                                      <span style={tag(b.platform === "cdiscount" ? C.watch : b.platform === "manomano" ? C.brand : C.sub)}>
                                        {PLATFORM_LABEL[b.platform || "amazon"] || "亚马逊"}
                                      </span>
                                    </div>
                                    <div style={{ padding: "6px 8px", fontSize: 11.5, color: C.sub }}>{b.store || "—"}</div>
                                    <div style={{ padding: "6px 8px", fontSize: 11.5, color: C.brand, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                      {b.ship_batch || <span style={{ color: C.faint }}>未填货件号</span>}
                                      {b.tracking_no ? <span style={{ color: C.faint }}> · {b.tracking_no}</span> : null}
                                    </div>
                                    <div style={{ padding: "6px 8px", fontSize: 11.5, fontWeight: 600 }}>{b.qty}</div>
                                    <div style={{ padding: "6px 8px", fontSize: 11, color: C.sub }}>{b.ship_date || "—"}</div>
                                    <div style={{ textAlign: "center" }}>
                                      {canBat && <span onClick={() => delBat(r.id, b.id)} style={{ cursor: "pointer", color: C.faint, fontSize: 12 }}>×</span>}
                                    </div>
                                  </div>
                                ))}

                                {batDraft && batDraft.purchase_id === r.id && (() => {
                                  const dsum = (batDraft.rows || []).reduce((a, x) => a + Number(x.qty || 0), 0);
                                  const over = dsum > (Number(batDraft.poQty || 0) - Number(batDraft.usedQty || 0));
                                  const setRow = (i, k, v) => setBatDraft(d => ({ ...d, rows: d.rows.map((x, j) => j === i ? { ...x, [k]: v } : x) }));
                                  return (
                                    <div style={{ borderTop: `1px solid ${C.line}`, background: C.panel2, padding: 8 }}>
                                      {(batDraft.rows || []).map((x, i) => (
                                        <div key={i} style={{ display: "grid", gridTemplateColumns: "88px 82px 1fr 52px 92px 22px", gap: 5, marginBottom: 5, alignItems: "center" }}>
                                          <select value={x.platform || "amazon"} onChange={e => {
                                            const p = e.target.value;
                                            setBatDraft(d => ({ ...d, rows: d.rows.map((y, j) => j === i
                                              ? { ...y, platform: p, store: (PLAT_ACCOUNTS[p] || []).includes(y.store) ? y.store : (PLAT_ACCOUNTS[p] || [])[0] || "" }
                                              : y) }));
                                          }} style={{ ...inp, padding: "4px 5px", fontSize: 11 }}>
                                            {PLATFORMS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
                                          </select>
                                          <select value={x.store || ""} onChange={e => setRow(i, "store", e.target.value)}
                                            style={{ ...inp, padding: "4px 5px", fontSize: 11 }}>
                                            <option value="">未指定</option>
                                            {(PLAT_ACCOUNTS[x.platform || "amazon"] || []).map(s => <option key={s} value={s}>{s}</option>)}
                                          </select>
                                          <input placeholder="批次号 / 货件号" value={x.ship_batch} onChange={e => setRow(i, "ship_batch", e.target.value)}
                                            style={{ ...inp, padding: "4px 6px", fontSize: 11 }} />
                                          <input type="number" min="0" placeholder="数量" value={x.qty} onChange={e => setRow(i, "qty", e.target.value)}
                                            style={{ ...inp, padding: "4px 6px", fontSize: 11, borderColor: over ? C.drop + "88" : C.line }} />
                                          <input type="date" value={x.ship_date || ""} onChange={e => setRow(i, "ship_date", e.target.value)}
                                            style={{ ...inp, padding: "4px 5px", fontSize: 11 }} />
                                          <div style={{ textAlign: "center" }}>
                                            {(batDraft.rows || []).length > 1 && (
                                              <span onClick={() => setBatDraft(d => ({ ...d, rows: d.rows.filter((_, j) => j !== i) }))}
                                                style={{ cursor: "pointer", color: C.faint, fontSize: 12 }}>×</span>
                                            )}
                                          </div>
                                        </div>
                                      ))}
                                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
                                        <button onClick={() => setBatDraft(d => ({ ...d, rows: [...d.rows, blankBatRow(r.store)] }))} style={btnO}>+ 再加一行</button>
                                        <span style={{ fontSize: 11, color: over ? C.drop : C.sub }}>
                                          本次合计 {dsum} 件 / 可分配 {Math.max(0, Number(batDraft.poQty || 0) - Number(batDraft.usedQty || 0))} 件
                                          {over ? " · 超出采购数量" : ""}
                                        </span>
                                        <div style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
                                          <button onClick={() => setBatDraft(null)} style={btnO}>取消</button>
                                          <button onClick={submitBats} disabled={over}
                                            style={{ ...btn(over ? C.faint : C.brand, "#fff"), opacity: over ? 0.6 : 1 }}>
                                            保存 {(() => { const n = (batDraft.rows || []).filter(x => Number(x.qty || 0) > 0).length; return n ? `${n} 条` : "批次"; })()}
                                          </button>
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })()}
                              </div>
                            </div>
                          </div>

                          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginTop: 10, fontSize: 11, color: C.faint }}>
                            <span style={{ color: r.po_no ? C.brand : C.watch, fontWeight: 700 }}>
                              单号 {r.po_no || "未生成"}
                            </span>
                            <span>币种 {r.currency || "CNY"}</span>
                            <span>货款 {purMoney(r.goods_amount)} · 运费 {purMoney(r.freight)} · 税费 {purMoney(r.tax_amount)}</span>
                            {r.pay_terms ? <span>付款条件 {r.pay_terms}</span> : null}
                            {r.arrive_date ? <span>预计到货 {r.arrive_date}</span> : null}
                            <span>入库 {r.warehouse_in_date || "未入库"}</span>
                            <span>创建 {String(r.created_at || "").slice(0, 10) || "—"}</span>
                            {r.note ? <span>备注 {r.note}</span> : null}
                          </div>
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}

      {/* ============ 供应商台账 ============ */}
      {sub === "supplier" && (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
            {canSup && <button onClick={() => setSupForm(blankSup())} style={btn(C.brand, "#fff")}>+ 新增供应商</button>}
            <span style={{ fontSize: 11.5, color: C.faint }}>
              共 {supList.length} 家 · 只有「合作中」的供应商允许下单 · 收款账号首次录入即锁定，变更会留痕
            </span>
          </div>
          <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, overflow: "auto" }}>
            <div style={{ minWidth: 1140 }}>
              <div style={{ display: "grid", gridTemplateColumns: "minmax(180px,1.2fr) 84px 130px minmax(110px,0.8fr) minmax(220px,1.5fr) minmax(120px,0.9fr) 84px", background: "#1f3a68" }}>
                {["供应商名称", "状态", "联系人 / 电话", "类别", "收款账号 / 开户行", "来源 / 备注", "操作"].map((h, ii, arr) => (
                  <div key={h} style={{ ...th, borderRight: ii === arr.length - 1 ? "none" : th.borderRight }}>{h}</div>
                ))}
              </div>
              {supList.length === 0 && <div style={{ padding: "30px 20px", textAlign: "center", color: C.faint, fontSize: 12 }}>还没有供应商{canSup ? " · 点左上「+ 新增供应商」" : ""}</div>}
              {supList.map((s, i) => (
                <div key={s.id} style={{ display: "grid", gridTemplateColumns: "minmax(180px,1.2fr) 84px 130px minmax(110px,0.8fr) minmax(220px,1.5fr) minmax(120px,0.9fr) 84px", borderTop: `1px solid ${C.line}`, background: i % 2 ? C.bg : "transparent" }}>
                  <div style={td}>{s.name}</div>
                  <div style={{ ...td, textAlign: "center" }}><span style={tag(PUR_SUP_TONE[s.status] || C.faint)}>{PUR_SUP_LABEL[s.status] || s.status}</span></div>
                  <div style={{ ...td, color: C.sub }}>{s.contact || "—"}{s.phone ? <div style={{ fontSize: 10.5, color: C.faint }}>{s.phone}</div> : null}</div>
                  <div style={{ ...td, color: C.sub }}>{s.category || "—"}</div>
                  <div style={{ ...td, color: C.sub }}>
                    {s.account_name || s.account_no ? `${s.account_name || ""} ${s.account_no || ""}`.trim() : "—"}
                    {s.bank ? <div style={{ fontSize: 10.5, color: C.faint }}>{s.bank}</div> : null}
                  </div>
                  <div style={{ ...td, color: C.faint, fontSize: 11 }}>{s.source || ""}{s.note ? <div>{s.note}</div> : null}{!s.source && !s.note ? "—" : null}</div>
                  <div style={{ ...td, textAlign: "center", borderRight: "none" }}>
                    {canSup ? <button onClick={() => setSupForm({ ...blankSup(), ...s })} style={{ ...btnO, padding: "3px 8px" }}>改</button>
                      : <span style={{ fontSize: 11, color: C.faint }}>—</span>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {/* ============ 价格基线 ============ */}
      {sub === "price" && (
        <>
          <div style={{ fontSize: 11.5, color: C.faint, marginBottom: 10 }}>
            按 SKU（无 SKU 时按产品名）汇总历史采购单价 · 偏差 = (最新价 − 均价) ÷ 均价 · |偏差| &gt; 10% 标色提示（只提示，不拦截）
          </div>
          <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, overflow: "auto" }}>
            <div style={{ minWidth: 980 }}>
              <div style={{ display: "grid", gridTemplateColumns: "minmax(200px,1.4fr) minmax(160px,1fr) 64px 100px 92px 92px 100px 96px 88px", background: "#1f3a68" }}>
                {["SKU / 产品", "产品名", "次数", "均价", "最低", "最高", "最新价", "最新日期", "偏差"].map((h, ii, arr) => (
                  <div key={h} style={{ ...th, textAlign: ii >= 2 ? "right" : "left", borderRight: ii === arr.length - 1 ? "none" : th.borderRight }}>{h}</div>
                ))}
              </div>
              {priceList.length === 0 && <div style={{ padding: "30px 20px", textAlign: "center", color: C.faint, fontSize: 12 }}>暂无采购价格数据（录入采购单后自动汇总）</div>}
              {priceList.map((p, i) => {
                const dev = p.dev_pct === null || p.dev_pct === undefined ? null : Number(p.dev_pct);
                const tone = dev === null ? C.sub : Math.abs(dev) > 10 ? (dev > 0 ? C.drop : C.watch) : C.ink;
                return (
                  <div key={p.pkey} style={{ display: "grid", gridTemplateColumns: "minmax(200px,1.4fr) minmax(160px,1fr) 64px 100px 92px 92px 100px 96px 88px", borderTop: `1px solid ${C.line}`, background: i % 2 ? C.bg : "transparent" }}>
                    <div style={{ ...td, color: C.brand }}>{p.sku || p.pkey}</div>
                    <div style={{ ...td, color: C.sub }}>{p.product_name || "—"}</div>
                    <div style={{ ...td, textAlign: "right", color: C.sub }}>{p.times}</div>
                    <div style={{ ...td, textAlign: "right" }}>{purMoney(p.avg_price)}</div>
                    <div style={{ ...td, textAlign: "right", color: C.faint }}>{purMoney(p.min_price)}</div>
                    <div style={{ ...td, textAlign: "right", color: C.faint }}>{purMoney(p.max_price)}</div>
                    <div style={{ ...td, textAlign: "right", fontWeight: 600 }}>{purMoney(p.last_price)}</div>
                    <div style={{ ...td, textAlign: "right", color: C.sub, fontSize: 11 }}>{p.last_date || "—"}</div>
                    <div style={{ ...td, textAlign: "right", color: tone, fontWeight: 700, borderRight: "none" }}>{dev === null ? "—" : `${dev > 0 ? "+" : ""}${dev.toFixed(2)}%`}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* ============ 采购单弹窗 ============ */}
      {form && (
        <div style={modalBg} onClick={() => setForm(null)}>
          <div style={modal} onClick={e => e.stopPropagation()}>
            <div style={{ padding: "14px 18px", borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "center" }}>
              <div style={{ fontSize: 13.5, fontWeight: 700 }}>
                {form.id ? (isRequester ? "修改采购需求" : "修改采购单") : (isRequester ? "提交采购需求" : "新建采购单")}
              </div>
              <div style={{ marginLeft: "auto", cursor: "pointer", color: C.faint }} onClick={() => setForm(null)}>✕</div>
            </div>
            <div style={{ padding: 18 }}>
              <div style={{ fontSize: 11, color: C.brand, fontWeight: 700, marginBottom: 8 }}>归谁 / 买什么</div>
              <div style={{ display: "grid", gridTemplateColumns: isRequester ? "minmax(0, 1fr)" : "repeat(2, 1fr)", gap: 10 }}>
                {!isRequester && (
                  <div>
                    <label style={lb}>采购单号 <span style={{ color: C.faint, fontSize: 10 }}>提交时自动生成</span></label>
                    <input value={form.po_no || (form.id ? "" : "提交后按库内顺序取号")} readOnly
                      title="系统按建单当天取库里下一个空闲流水：YYMMDD + 当日序号（如 261130001）"
                      style={{ ...inp, background: C.panel2, color: C.sub, cursor: "default", fontWeight: 600, letterSpacing: 0.5 }} />
                  </div>
                )}
                {/* 采购日期 / 付款体系 两格已去掉（KK 2026-12-04）：
                    采购日期默认建单当天、付款体系默认空，两者都在列表展开行里改，弹窗不再出现 */}
                {/* 供应商下拉已删（KK 2027-01-01）；改为「采购申请人」，思琪 / 雪梅均可发起 */}
                <div>
                  <label style={lb}>采购申请人</label>
                  <select value={form.requested_by || ""} onChange={e => setF("requested_by", e.target.value)} style={inp}>
                    <option value="">未指定</option>
                    {Array.from(new Set([...PUR_APPLICANTS, form.requested_by].filter(Boolean))).map(n => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div style={{ fontSize: 11, color: C.brand, fontWeight: 700, marginTop: 14, marginBottom: 8 }}>
                买什么 · 一单可下多个 SKU（产品名称 / 库存 SKU 任填一个即自动带出另一个，均来自商品档案）
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0,2.4fr) minmax(0,1.5fr) 96px", gap: 8,
                padding: "7px 8px", background: "#1f3a68", borderRadius: "6px 6px 0 0", fontSize: 11, color: "#fff", fontWeight: 600 }}>
                <div>产品名称</div>
                <div>库存 SKU</div>
                <div>数量 *</div>
              </div>
              <div style={{ border: `1px solid ${C.line}`, borderRadius: "0 0 6px 6px", padding: 8, display: "flex", flexDirection: "column", gap: 8 }}>
                {(form.items || []).map((it, idx) => (
                  <div key={idx} style={{ display: "grid", gridTemplateColumns: "minmax(0,2.4fr) minmax(0,1.5fr) 96px", gap: 8, alignItems: "center" }}>
                    <POProductPick item={it} opts={skuOpts}
                      onChange={patch => setForm(f => ({ ...f, items: f.items.map((x, j) => j === idx ? { ...x, ...patch } : x) }))}
                      canRemove={!form.id && (form.items || []).length > 1}
                      onRemove={() => setForm(f => ({ ...f, items: f.items.filter((_, j) => j !== idx) }))} />
                    <input type="number" min="1" value={it.qty} placeholder="数量"
                      onChange={e => setForm(f => ({ ...f, items: f.items.map((x, j) => j === idx ? { ...x, qty: e.target.value } : x) }))}
                      style={inp} />
                  </div>
                ))}
                {!form.id && (
                  <button type="button" onClick={() => setForm(f => ({ ...f, items: [...f.items, blankPOItem()] }))}
                    style={{ ...btnO, alignSelf: "flex-start", color: C.brand, borderColor: C.brand + "66", fontWeight: 600 }}>
                    ＋ 再加一个 SKU
                  </button>
                )}
              </div>

              {!isRequester && (
                <div style={{ marginTop: 14, padding: "9px 12px", background: C.panel2, border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 11.5, color: C.sub }}>
                  付款体系、采购日期、价格、备注都不在这里填 —— <b style={{ color: C.brand }}>展开这张单的行</b>，第一格就是付款体系，后面是日期和价格，改完点保存。
                </div>
              )}


              <div style={{ marginTop: 12, fontSize: 11, color: C.faint }}>
                {isRequester
                  ? "只填要什么、要多少、哪个店 —— 提交后由雪梅下单定价、夏蕾付款，价格不归你填。"
                  : "收货状态不用填：在表格「收货 · 质检」格填入库日期与良品 / 差异 / 质检问题三项，离开格子弹密码入库，状态由系统自动判定。"}
              </div>
            </div>
            <div style={{ padding: "12px 18px", borderTop: `1px solid ${C.line}`, display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center" }}>
              <span style={{ marginRight: "auto", fontSize: 10.5, color: C.faint }}>
                草稿 = 必填可以空着先存，不取正式单号、不进待采购/待付款统计；补全后点右边按钮即转正
              </span>
              <button onClick={() => setForm(null)} style={btnO}>取消</button>
              <button onClick={() => submitPO(true)}
                title="先存着，稍后补全。可以只填产品名或数量"
                style={{ ...btnO, color: C.watch, borderColor: C.watch + "77", fontWeight: 700 }}>
                存为草稿
              </button>
              <button onClick={() => submitPO(false)} style={btn(C.brand, "#fff")}>
                {form.id ? (form.is_draft ? "保存并转正" : "保存修改") : "保存采购单"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============ 供应商弹窗 ============ */}
      {supForm && (
        <div style={modalBg} onClick={() => setSupForm(null)}>
          <div style={{ ...modal, width: 720 }} onClick={e => e.stopPropagation()}>
            <div style={{ padding: "14px 18px", borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "center" }}>
              <div style={{ fontSize: 13.5, fontWeight: 700 }}>{supForm.id ? "修改供应商" : "新增供应商"}</div>
              <div style={{ marginLeft: "auto", cursor: "pointer", color: C.faint }} onClick={() => setSupForm(null)}>✕</div>
            </div>
            <div style={{ padding: 18, display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
              <div><label style={lb}>名称 *</label><input value={supForm.name} onChange={e => setSupForm(f => ({ ...f, name: e.target.value }))} style={inp} /></div>
              <div><label style={lb}>状态</label>
                <select value={supForm.status} onChange={e => setSupForm(f => ({ ...f, status: e.target.value }))} style={inp}>
                  {Object.entries(PUR_SUP_LABEL).filter(([k]) => k !== "pending" || supForm.status === "pending").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div><label style={lb}>类别</label><input value={supForm.category || ""} onChange={e => setSupForm(f => ({ ...f, category: e.target.value }))} placeholder="包材 / 五金 / 电子" style={inp} /></div>
              <div><label style={lb}>联系人</label><input value={supForm.contact || ""} onChange={e => setSupForm(f => ({ ...f, contact: e.target.value }))} style={inp} /></div>
              <div><label style={lb}>电话</label><input value={supForm.phone || ""} onChange={e => setSupForm(f => ({ ...f, phone: e.target.value }))} style={inp} /></div>
              <div><label style={lb}>来源</label><input value={supForm.source || ""} onChange={e => setSupForm(f => ({ ...f, source: e.target.value }))} placeholder="1688 / 展会 / 介绍" style={inp} /></div>
              <div><label style={lb}>收款户名</label><input value={supForm.account_name || ""} onChange={e => setSupForm(f => ({ ...f, account_name: e.target.value }))} style={inp} /></div>
              <div><label style={lb}>收款账号</label><input value={supForm.account_no || ""} onChange={e => setSupForm(f => ({ ...f, account_no: e.target.value }))} style={inp} /></div>
              <div><label style={lb}>开户行</label><input value={supForm.bank || ""} onChange={e => setSupForm(f => ({ ...f, bank: e.target.value }))} style={inp} /></div>
              <div style={{ gridColumn: "1 / -1" }}><label style={lb}>备注</label><input value={supForm.note || ""} onChange={e => setSupForm(f => ({ ...f, note: e.target.value }))} style={inp} /></div>
              <div style={{ gridColumn: "1 / -1", fontSize: 11, color: C.watch, background: C.watch + "14", border: `1px solid ${C.watch}44`, borderRadius: 6, padding: "8px 10px" }}>
                收款账号改动会被记录：先录对的，后续任何人改动都会追加到 account_changes 留痕。下单前请核对户名与账号一致。
              </div>
            </div>
            <div style={{ padding: "12px 18px", borderTop: `1px solid ${C.line}`, display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button onClick={() => setSupForm(null)} style={btnO}>取消</button>
              <button onClick={submitSup} style={btn(C.brand, "#fff")}>{supForm.id ? "保存修改" : "保存供应商"}</button>
            </div>
          </div>
        </div>
      )}

      {/* ============ 密码确认 ============ */}
      {pwdOpen && (
        <div style={modalBg} onClick={() => { const d0 = pending && pending.resolve; setPwdOpen(false); setPwdErr(""); setPending(null); if (d0) d0(false); }}>
          <div style={{ ...modal, width: 380 }} onClick={e => e.stopPropagation()}>
            <div style={{ padding: "14px 18px", borderBottom: `1px solid ${C.line}`, fontSize: 13.5, fontWeight: 700 }}>{pwdTip}</div>
            <div style={{ padding: 18 }}>
              <label style={lb}>请输入确认密码</label>
              <input type="password" value={pwd} autoFocus onChange={e => setPwd(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") runPending(); }}
                style={inp} placeholder="6 位密码" />
              {pwdErr && <div style={{ marginTop: 8, fontSize: 11.5, color: C.drop }}>{pwdErr}</div>}
            </div>
            <div style={{ padding: "12px 18px", borderTop: `1px solid ${C.line}`, display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button onClick={() => { const d0 = pending && pending.resolve; setPwdOpen(false); setPwd(""); setPwdErr(""); setPending(null); if (d0) d0(false); }} style={btnO}>取消</button>
              <button onClick={runPending} disabled={saving} style={{ ...btn(C.brand, "#fff"), opacity: saving ? .6 : 1 }}>{saving ? "保存中…" : "确认"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StoreOtherExpense() {
  const cur = new Date();
  const YEARS = Array.from({ length: 6 }, (_, i) => cur.getFullYear() - 3 + i);
  const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"));
  const [ym, setYm] = useState(`${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}`);
  const [platformFilter, setPlatformFilter] = useState("amazon");   // 平台细分 (KK 2026-12-02): 先选平台, 再选店铺
  const [storeFilter, setStoreFilter] = useState("");       // "" = 全部店铺（当前平台内）
  const [list, setList] = useState([]);                     // 当月明细 { key, id, date, store, item, amount }
  const [dirty, setDirty] = useState({});
  const [removed, setRemoved] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState("");
  const [role, setRole] = useState(null);
  const [roleReady, setRoleReady] = useState(false);
  const [pwdOpen, setPwdOpen] = useState(false);
  const [pwd, setPwd] = useState("");
  const [pwdErr, setPwdErr] = useState("");
  const [saving, setSaving] = useState(false);
  const PWD = "852963";

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data && data.user) setRole(getUserRole(data.user.email || ""));
    }).catch(() => {}).finally(() => setRoleReady(true));
  }, []);
  const canEdit = !!role;   // 全部成员可写 — KK 2026-09-17 定
  // ⚠️ 必须放在 role 的 useState 声明之后 (否则 TDZ: Cannot access 'role' before initialization → 整页白屏)
  const myStores = (role && ROLE_STORES[role]) || null;
  // 平台 → 店铺两级联动 (KK 2026-12-02): 先选平台, 店铺下拉只给该平台的账号; 黄丹(采购)在亚马逊内仍只三家
  const PLAT_STORES = PLAT_ACCOUNTS[platformFilter] || OPS_FIXED_STORES;
  const STORES = myStores ? PLAT_STORES.filter(s => myStores.includes(s)) : PLAT_STORES;

  const load = () => {
    const start = `${ym}-01`;
    const [yy, mm] = ym.split("-").map(Number);
    const end = `${mm === 12 ? yy + 1 : yy}-${String(mm === 12 ? 1 : mm + 1).padStart(2, "0")}-01`;
    let q = supabase.from("store_other_expense").select("*").gte("exp_date", start).lt("exp_date", end).eq("platform", platformFilter);
    if (myStores) q = q.in("store", myStores);
    q.order("exp_date")
      .then(({ data, error }) => {
        if (error) { setErr(error.message); setList([]); }
        else {
          setErr("");
          setList((data || []).map(r => ({
            key: `id:${r.id}`, id: r.id, date: r.exp_date || "", store: r.store || "", platform: r.platform || platformFilter,
            item: r.item || "",
            amount: (r.amount === null || r.amount === undefined) ? "" : Number(r.amount),
          })));
        }
        setLoaded(true);
      });
  };
  // 角色取回后才拉数 (黄丹只会拉到三家, 不闪现其他店) — KK 2026-09-18
  useEffect(() => {
    if (!roleReady) return;
    setDirty({}); setRemoved([]); setList([]); setLoaded(false);
    setStoreFilter("");   // 切平台/月份重置店铺筛选, 防止选中别的平台的店
    load();
  }, [ym, platformFilter, roleReady]);

  const setField = (key, field, v) => {
    setList(p => p.map(r => (r.key === key ? { ...r, [field]: v } : r)));
    setDirty(p => ({ ...p, [key]: true }));
  };
  const addRow = () => {
    const today = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}-${String(cur.getDate()).padStart(2, "0")}`;
    const def = today.slice(0, 7) === ym ? today : `${ym}-01`;
    const key = `new:${Date.now()}`;
    // 新增行默认带上当前平台和筛选的分店; 若为「全部店铺」则默认第一家
    setList(p => [...p, { key, id: null, date: def, store: storeFilter || STORES[0] || "", platform: platformFilter, item: "", amount: "" }]);
    setDirty(p => ({ ...p, [key]: true }));
  };
  const delRow = (r) => {
    if (r.id) setRemoved(p => [...p, r.id]);
    setList(p => p.filter(x => x.key !== r.key));
    setDirty(p => { const n = { ...p }; delete n[r.key]; return n; });
  };

  // 视图 (按分店筛选) · 待提交统计 (全局, 不受筛选影响)
  const view = storeFilter ? list.filter(r => r.store === storeFilter) : list;
  const viewSum = view.reduce((s, r) => s + Number(r.amount || 0), 0);
  const dirtyRows = list.filter(r => dirty[r.key]);
  const pendingUpd = dirtyRows.filter(r => r.id);
  const pendingNew = dirtyRows.filter(r => !r.id && (String(r.item).trim() !== "" || String(r.amount).trim() !== ""));
  const pendingCount = pendingUpd.length + pendingNew.length + removed.length;
  // 按店铺小计 (「全部店铺」时展示分类汇总)
  const byStore = STORES.map(s => ({ s, sum: list.filter(r => r.store === s).reduce((a, r) => a + Number(r.amount || 0), 0) }));

  const submitAll = () => {
    const all = [...pendingUpd, ...pendingNew];
    const bad = all.find(r => !r.date) || all.find(r => !String(r.store || "").trim()) || all.find(r => String(r.item).trim() === "") || all.find(r => String(r.amount).trim() !== "" && isNaN(Number(r.amount)));
    if (bad) {
      alert(!bad.date ? "有行的日期为空, 请补全"
        : !String(bad.store || "").trim() ? "有行的「店铺」为空, 请选择店铺"
          : String(bad.item).trim() === "" ? "有行的「项目明细」为空, 请补全"
            : "「费用」必须是数字");
      return;
    }
    setPwdOpen(true);
  };
  const discardAll = () => { setDirty({}); setRemoved([]); setPwdOpen(false); setPwd(""); setPwdErr(""); load(); };
  const confirmSubmit = async () => {
    if (pwd !== PWD) { setPwdErr("密码不正确"); return; }
    setSaving(true);
    let errMsg = "";
    if (removed.length) {
      const { error } = await supabase.from("store_other_expense").delete().in("id", removed);
      if (error) errMsg = error.message;
    }
    if (!errMsg) for (const r of pendingUpd) {
      const { error } = await supabase.from("store_other_expense")
        .update({ exp_date: r.date, store: String(r.store).trim(), platform: platformFilter, item: String(r.item).trim(), amount: Number(r.amount || 0) })
        .eq("id", r.id);
      if (error) { errMsg = error.message; break; }
    }
    if (!errMsg) for (const r of pendingNew) {
      const { error } = await supabase.from("store_other_expense")
        .insert({ exp_date: r.date, store: String(r.store).trim(), platform: platformFilter, item: String(r.item).trim(), amount: Number(r.amount || 0) });
      if (error) { errMsg = error.message; break; }
    }
    setSaving(false); setPwdOpen(false); setPwd(""); setPwdErr("");
    if (errMsg) { alert("保存失败(请先在 Supabase 跑 sql/create_store_other_expense.sql): " + errMsg); return; }
    setDirty({}); setRemoved([]);
    load();
  };

  const SOC_GRID = "56px 158px 126px minmax(260px, 1fr) 158px 70px";
  const th = { padding: "10px 12px", fontSize: 12, color: "#fff", fontWeight: 600, borderRight: "1px solid #2a4a78" };
  const cellInput = { width: "100%", padding: "6px 8px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, outline: "none", colorScheme: "dark" };
  const cellText = { padding: "10px 12px", fontSize: 12, color: C.ink, borderRight: `1px solid ${C.line}`, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
  const selStyle = { padding: "6px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, colorScheme: "dark" };

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14, flexWrap: "wrap" }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>店铺其他费用</div>
          <div style={{ fontSize: 12, color: C.sub, marginTop: 3 }}>
            先选平台再选店铺 · 日期 / 店铺 / 项目明细 / 费用(¥) · 每月独立 · {!canEdit ? "只读" : "改动改完点底部「确认提交」输密码入库"}
          </div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {canEdit && (
            <button onClick={addRow} style={{ padding: "6px 14px", background: C.brand, color: "#fff", border: "none", borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: "pointer" }}>+ 新增一行</button>
          )}
          <span style={{ fontSize: 11, color: C.faint }}>共 {view.length} 条</span>
          <span style={{ fontSize: 12, color: C.brand, fontWeight: 700, padding: "4px 12px", borderRadius: 6, background: C.panel2, border: `1px solid ${C.line}` }}>
            {PLATFORM_LABEL[platformFilter]} · {storeFilter || "全部店铺"} 合计 ¥{viewSum.toFixed(2)}
          </span>
          {/* 平台 → 店铺 两级筛选 (KK 2026-12-02) */}
          <span style={{ fontSize: 12, color: C.sub }}>平台:</span>
          <select value={platformFilter} onChange={e => setPlatformFilter(e.target.value)} style={selStyle}>
            {PLATFORMS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
          <span style={{ fontSize: 12, color: C.sub }}>店铺:</span>
          <select value={storeFilter} onChange={e => setStoreFilter(e.target.value)} style={selStyle}>
            <option value="">全部店铺</option>
            {STORES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <span style={{ fontSize: 12, color: C.sub }}>月份:</span>
          <select value={ym.slice(0, 4)} onChange={e => { setYm(`${e.target.value}-${ym.slice(5, 7)}`); }}
            style={{ padding: "6px 12px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, color: C.ink, fontSize: 12 }}>
            {YEARS.map(y => <option key={y} value={String(y)}>{y}年</option>)}
          </select>
          <select value={ym.slice(5, 7)} onChange={e => { setYm(`${ym.slice(0, 4)}-${e.target.value}`); }}
            style={{ padding: "6px 12px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, color: C.ink, fontSize: 12 }}>
            {MONTHS.map(m => <option key={m} value={m}>{Number(m)}月</option>)}
          </select>
        </div>
      </div>

      {err && (
        <div style={{ background: "#b8433a22", border: "1px solid #b8433a", borderRadius: 8, padding: "10px 14px", marginBottom: 10, fontSize: 12, color: "#b8433a" }}>
          读取失败(请先在 Supabase 跑 sql/create_store_other_expense.sql): {err}
        </div>
      )}

      {(!loaded || !roleReady) && <div style={{ padding: 30, textAlign: "center", color: C.faint }}>加载中…</div>}

      {/* 全部店铺视图: 当前平台各分店小计一览 */}
      {loaded && roleReady && !storeFilter && list.length > 0 && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
          {byStore.map(b => (
            <div key={b.s} style={{ fontSize: 11, color: C.sub, background: C.panel, border: `1px solid ${C.line}`, borderRadius: 8, padding: "6px 12px" }}>
              {b.s} <b style={{ color: b.sum ? C.brand : C.faint, marginLeft: 4 }}>¥{b.sum.toFixed(2)}</b>
            </div>
          ))}
        </div>
      )}

      {loaded && roleReady && (
        <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, overflow: "auto" }}>
          <div style={{ minWidth: 900 }}>
            <div style={{ display: "grid", gridTemplateColumns: SOC_GRID, background: "#1f3a68" }}>
              <div style={{ ...th, textAlign: "center" }}>#</div>
              <div style={th}>日期</div>
              <div style={th}>店铺</div>
              <div style={th}>项目明细</div>
              <div style={{ ...th, textAlign: "right" }}>{ym} · 费用 ¥</div>
              <div style={{ ...th, borderRight: "none", textAlign: "center" }}>操作</div>
            </div>

            {view.map((r, i) => {
              const pend = !!dirty[r.key];
              const bgc = pend ? "#b0741420" : (i % 2 ? C.bg : "transparent");
              return (
                <div key={r.key} style={{ display: "grid", gridTemplateColumns: SOC_GRID, borderTop: `1px solid ${C.line}`, background: bgc }}>
                  <div style={{ padding: "10px 8px", fontSize: 11, color: C.faint, textAlign: "center", borderRight: `1px solid ${C.line}` }}>{i + 1}</div>
                  {canEdit ? (
                    <>
                      <div style={{ padding: "4px 8px", borderRight: `1px solid ${C.line}` }}>
                        <input type="date" value={r.date} onChange={e => setField(r.key, "date", e.target.value)} style={cellInput} />
                      </div>
                      <div style={{ padding: "4px 8px", borderRight: `1px solid ${C.line}` }}>
                        <select value={r.store} onChange={e => setField(r.key, "store", e.target.value)} style={cellInput}>
                          {STORES.map(s => <option key={s} value={s}>{s}</option>)}
                        </select>
                      </div>
                      <div style={{ padding: "4px 8px", borderRight: `1px solid ${C.line}` }}>
                        <input value={r.item} onChange={e => setField(r.key, "item", e.target.value)} placeholder="费用项目 / 明细说明"
                          title={r.item} style={cellInput} />
                      </div>
                      <div style={{ padding: "4px 8px", borderRight: `1px solid ${C.line}` }}>
                        <input value={r.amount} onChange={e => setField(r.key, "amount", e.target.value)} onFocus={e => e.target.select()}
                          placeholder="0.00" inputMode="decimal" title="人民币金额 (¥)"
                          style={{ ...cellInput, textAlign: "right", fontWeight: 600 }} />
                      </div>
                      <div style={{ padding: "4px 8px", display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <button onClick={() => delRow(r)} title="删除此行 (提交后生效)"
                          style={{ padding: "4px 10px", background: "transparent", color: "#b8433a", border: "1px solid #b8433a", borderRadius: 6, fontSize: 11, cursor: "pointer" }}>删除</button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div style={cellText}>{r.date || "—"}</div>
                      <div style={{ ...cellText, fontWeight: 600 }}>{r.store || "—"}</div>
                      <div style={{ ...cellText, color: r.item ? C.ink : C.faint }} title={r.item}>{r.item || "—"}</div>
                      <div style={{ ...cellText, textAlign: "right", fontWeight: 600, color: r.amount === "" ? C.faint : C.ink }}>{r.amount === "" ? "—" : Number(r.amount).toFixed(2)}</div>
                      <div style={{ padding: "10px 8px", fontSize: 11, color: C.faint, textAlign: "center" }}>—</div>
                    </>
                  )}
                </div>
              );
            })}

            {view.length === 0 && (
              <div style={{ padding: "40px 20px", textAlign: "center", color: C.faint, fontSize: 13, borderTop: `1px solid ${C.line}` }}>
                {ym} {PLATFORM_LABEL[platformFilter]} {storeFilter ? `· ${storeFilter} ` : ""}暂无店铺其他费用{canEdit ? "，点右上「+ 新增一行」开始录入" : ""}
              </div>
            )}

            {view.length > 0 && (
              <div style={{ display: "grid", gridTemplateColumns: SOC_GRID, borderTop: `2px solid ${C.line}`, background: C.bg, fontSize: 12, fontWeight: 700 }}>
                <div style={{ padding: "10px 8px" }} />
                <div style={{ padding: "10px 12px", color: C.brand }}>合计</div>
                <div style={{ padding: "10px 12px", color: C.sub, fontWeight: 500 }}>{storeFilter || "全部店铺"}</div>
                <div style={{ padding: "10px 12px", color: C.faint, fontWeight: 500 }}>{ym} 共 {view.length} 条明细</div>
                <div style={{ padding: "10px 12px", textAlign: "right", color: C.brand }}>¥{viewSum.toFixed(2)}</div>
                <div style={{ padding: "10px 8px" }} />
              </div>
            )}
          </div>
        </div>
      )}

      {/* 待提交浮条: 改动只缓存在页面, 点确认提交才输密码一次性入库 */}
      {pendingCount > 0 && !pwdOpen && (
        <div style={{ position: "fixed", left: "50%", transform: "translateX(-50%)", bottom: 26, zIndex: 110, background: C.panel, border: "1px solid #b07414", boxShadow: "0 10px 30px rgba(0,0,0,.28)", borderRadius: 10, padding: "10px 16px", display: "flex", alignItems: "center", gap: 14 }}>
          <span style={{ fontSize: 12, color: C.ink }}>
            本次已改 <b style={{ color: C.brand, fontSize: 14 }}>{pendingCount}</b> 项 · 尚未入库, 点右侧确认提交(需密码)
          </span>
          <button onClick={discardAll} style={{ padding: "6px 12px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 6, fontSize: 12, cursor: "pointer" }}>撤销全部</button>
          <button onClick={submitAll} style={{ padding: "6px 16px", background: C.brand, color: "#fff", border: "none", borderRadius: 6, fontSize: 12, cursor: "pointer", fontWeight: 600 }}>确认提交</button>
        </div>
      )}

      {/* 提交确认框: 列出全部改动 + 输密码 852963 */}
      {pwdOpen && (
        <div onClick={() => { setPwdOpen(false); setPwd(""); setPwdErr(""); }} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 120 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 22, width: 560, maxHeight: "80vh", overflow: "auto" }}>
            <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>确认提交 {pendingCount} 项改动</div>
            <div style={{ fontSize: 11, color: C.faint, marginBottom: 14 }}>核对无误后输入密码, 一次性写入数据库</div>
            <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, padding: "8px 12px", fontSize: 12, marginBottom: 14 }}>
              <div style={{ display: "flex", color: C.sub, fontSize: 11, paddingBottom: 6, borderBottom: `1px solid ${C.line}` }}>
                <span style={{ width: 52 }}>动作</span>
                <span style={{ width: 92 }}>日期</span>
                <span style={{ width: 60 }}>店铺</span>
                <span style={{ flex: 1 }}>项目明细</span>
                <span style={{ width: 100, textAlign: "right" }}>费用</span>
              </div>
              {removed.map(id => (
                <div key={`del-${id}`} style={{ display: "flex", padding: "5px 0", borderBottom: `1px solid ${C.line}`, color: "#b8433a" }}>
                  <span style={{ width: 52 }}>删除</span>
                  <span style={{ width: 92 }}>—</span>
                  <span style={{ width: 60 }}>—</span>
                  <span style={{ flex: 1 }}>已删除的一行</span>
                  <span style={{ width: 100, textAlign: "right" }}>→ 移除</span>
                </div>
              ))}
              {[...pendingUpd, ...pendingNew].map(r => (
                <div key={r.key} style={{ display: "flex", padding: "5px 0", borderBottom: `1px solid ${C.line}` }}>
                  <span style={{ width: 52, color: r.id ? C.sub : C.brand }}>{r.id ? "修改" : "新增"}</span>
                  <span style={{ width: 92, color: C.ink }}>{r.date || "—"}</span>
                  <span style={{ width: 60, color: C.ink }}>{r.store || "—"}</span>
                  <span style={{ flex: 1, color: C.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={r.item}>{r.item}</span>
                  <span style={{ width: 100, textAlign: "right", color: C.brand, fontWeight: 700 }}>¥{Number(r.amount || 0).toFixed(2)}</span>
                </div>
              ))}
            </div>
            <div style={{ fontSize: 11, color: C.sub, marginBottom: 4 }}>确认密码</div>
            <input type="password" value={pwd} autoFocus
              onChange={e => { setPwd(e.target.value); setPwdErr(""); }}
              onKeyDown={e => { if (e.key === "Enter" && !saving) confirmSubmit(); if (e.key === "Escape") { setPwdOpen(false); setPwd(""); setPwdErr(""); } }}
              placeholder="输入密码"
              style={{ width: "100%", padding: "9px 12px", background: C.bg, border: `1px solid ${pwdErr ? "#b8433a" : C.line}`, borderRadius: 6, color: C.ink, fontSize: 14, marginBottom: 6 }} />
            {pwdErr && <div style={{ fontSize: 11, color: "#b8433a", marginBottom: 6 }}>{pwdErr}</div>}
            <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
              <button onClick={() => { setPwdOpen(false); setPwd(""); setPwdErr(""); }} style={{ flex: 1, padding: "9px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 13, cursor: "pointer" }}>返回继续改</button>
              <button onClick={confirmSubmit} disabled={saving} style={{ flex: 1, padding: "9px", background: C.brand, color: "#fff", border: "none", borderRadius: 8, fontSize: 13, cursor: saving ? "wait" : "pointer", fontWeight: 600, opacity: saving ? .7 : 1 }}>{saving ? "提交中…" : "确认提交"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------- 店铺运维费用 / 店铺月度核算 共用常量 ----------------
// 站点列 = 欧元(€); 「月固定」类别 = 人民币(¥), 不区分国家(站点)
const OPS_SITES = ["FR", "DE", "UK", "ES", "IT", "SE", "BE", "NL"];
const OPS_MONTHLY_SITE = "月固定";
const OPS_MONTHLY_CATS = { "网络IP费用": 88 };
const OPS_CATS = ["网络IP费用", "广告", "仓储", "长期仓储", "erp", "服务订阅", "优惠券", "弃置费用", "生产者延伸费", "店铺月租", "入库费用", "亚马逊物流客户退货费(非服装和非鞋类)"];
// Cdiscount 归集口径 —— 按 CD 账单归集表定稿的 8 个归集类别 (KK 2026-11-28)
// 原始账单科目(Facture / Avoir)按下面映射归并，一个类别 = 一组原始科目的净额
// 「订单级」三项(佣金/配送履约/生产者延伸)在 CD 账单里也是逐单扣款，归集表同样统计，
//   但系统里订单记录已按单记录：这里录入仅用于「与账单核对」，不要在毛利核算里重复叠加
const OPS_CATS_CD = [
  "平台月费/服务费",    // Abonnement（KK 2026-12-02 由「店铺月租」改名）
  "平台佣金",           // Commission produit − Avoir de commission
  "平台服务费",         // Facture service(无标签) + Frais de gestion + Facilités − Remboursement service
  "配送履约费",         // expédition + frais de port + prestation − 返还
  "仓储",               // Facture logistique stockage
  "广告",               // Facture service (Sponsored Products / Premium Ads)
  "生产者延伸费",       // Facture service (D3E / Eco Emballage)
  "其他平台费用(兜底)", // 以上归不进去的其他扣款
];
// 订单级类别: 订单记录里有逐单明细，运维费用录入仅作账单核对口径
const OPS_CD_ORDER_CATS = ["平台佣金", "配送履约费", "生产者延伸费"];
// 类目 → 原始账单科目组成（页面上做副标题，方便跟结算单逐行核对）
const OPS_CD_HINT = {
  "平台月费/服务费": "店铺订阅月租，按月固定扣",
  "平台佣金": "成交佣金 − 退款返还的佣金",
  "平台服务费": "账户管理费 + 便利服务费 − 返还",
  // FFM 账单只有「Expéditions et retours」一栏，发货出库与退货处理混计、平台不拆分 (KK 2026-12-12 定: 不拆)
  "配送履约费": "FBC 出库配送 + 退货处理（平台合并一栏，不拆分）",
  "仓储": "FBC 仓储保管费",
  "广告": "站内广告推广费",
  "生产者延伸费": "包装与电子废弃物环保费（D3E / Eco Emballage）",
  "其他平台费用(兜底)": "以上归不进去的零星扣款（如物流操作费）",
};
// 店铺口径常量 (OPS_FIXED_STORES / SHARE_GROUP / ALL_STORES / ROLE_STORES) 已提到文件顶部统一定义
const OPS_SITE_CATS = OPS_CATS.filter(c => OPS_MONTHLY_CATS[c] === undefined);
// 三家共享场地费的「默认值」= ¥3800/月。
// 2026-09-27 起场地放开手填: 没单独录过的月份按这个默认值计, 录了就以录的为准 (KK 定)
const SHARED_SITE_FEE = 3800;
// 批次配色 (发货记录 / 库存记录 共用): 每个批次一块底色, 循环取色
const BATCH_PALETTE = ["#0f8b7e", "#3f63c4", "#7c53c3", "#b07414", "#c25a52", "#7fb069", "#b57edc", "#5b9bd5"];

// 本月汇率输入 (店铺运维费用 / 店铺月度核算 共用)
// 规则: 汇率按月各自记录(表 fx_rates); 改动后失焦 → 弹框输密码 → 才写库
function RateField({ month, canEdit, pwd, onRate }) {
  const [rate, setRate] = useState(8.0);
  const [saved, setSaved] = useState(8.0);
  const [src, setSrc] = useState("default");     // own=本月已设 / inherit=沿用历史 / default=默认
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState("");
  const [err, setErr] = useState("");
  // 取本月汇率: 优先本月记录; 没有则取「不晚于本月的最近一条」(时间上最接近的历史汇率);
  // 再也没有就用默认 8.0。绝不使用全局缓存 —— 否则改一个月会串到所有月份 (KK 2026-09-16 踩坑)
  useEffect(() => {
    let on = true;
    (async () => {
      const { data: cur } = await supabase.from("fx_rates").select("rate").eq("month", month).maybeSingle();
      let v = null, s = "default";
      if (cur && cur.rate) { v = Number(cur.rate); s = "own"; }
      else {
        const { data: prev } = await supabase.from("fx_rates").select("rate")
          .lte("month", month).order("month", { ascending: false }).limit(1);
        if (prev && prev.length) { v = Number(prev[0].rate); s = "inherit"; } else { v = 8.0; s = "default"; }
      }
      if (!on) return;
      setRate(v); setSaved(v); setSrc(s); onRate(v);
    })();
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);
  const change = (v) => { setRate(v); onRate(Number(v) || 0); };
  const request = () => {
    if (!canEdit) return;
    const num = Number(rate);
    if (!num || num <= 0) { setRate(saved); onRate(saved); return; }
    if (num === saved) return;
    setPin(""); setErr(""); setOpen(true);
  };
  const confirm = async () => {
    if (pin.trim() !== pwd) { setErr("密码不正确, 请重新输入"); return; }
    const num = Number(rate);
    const { error } = await supabase.from("fx_rates").upsert({ month, rate: num }, { onConflict: "month" });
    if (error) { setErr("保存失败(请先在 Supabase 建表 fx_rates): " + error.message); return; }
    setSaved(num); setSrc("own"); setOpen(false); setPin(""); setErr("");
  };
  const cancel = () => { setRate(saved); onRate(saved); setOpen(false); setPin(""); setErr(""); };
  return (
    <>
      <span style={{ fontSize: 12, color: C.sub, marginLeft: 4 }} title={canEdit ? "本月汇率, 改完点空白处 → 输密码确认" : "汇率由管理层维护, 只读"}>本月汇率 €→¥:</span>
      <input type="number" step="0.01" min="0" value={rate} disabled={!canEdit}
        onChange={e => change(e.target.value)} onBlur={request}
        style={{ width: 64, padding: "5px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: canEdit ? C.ink : C.faint, fontSize: 12 }} />
      {src !== "own" && (
        <span title={src === "inherit" ? "本月还没单独设汇率, 暂时沿用之前月份的汇率; 改一次即可锁定本月" : "数据库里还没有汇率记录(请先跑 fx_rates 建表 SQL), 现用默认 8.0"}
          style={{ fontSize: 10, color: src === "inherit" ? C.watch : C.drop, border: `1px solid ${src === "inherit" ? C.watch : C.drop}`, borderRadius: 4, padding: "1px 5px" }}>
          {src === "inherit" ? "沿用历史·未锁定" : "未设·默认8.0"}
        </span>
      )}
      {open && (
        <div onClick={cancel} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 130 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 22, width: 380 }}>
            <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>确认修改本月汇率</div>
            <div style={{ fontSize: 11, color: C.faint, marginBottom: 14 }}>{month.slice(0, 7)} · 只影响本月, 历史月份的汇率不受影响</div>
            <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, padding: "10px 12px", fontSize: 12, marginBottom: 14, display: "flex", alignItems: "center" }}>
              <span style={{ color: C.sub, width: 72 }}>汇率 €→¥</span>
              <span style={{ color: C.faint }}>{saved}</span>
              <span style={{ margin: "0 8px", color: C.faint }}>→</span>
              <span style={{ color: C.brand, fontWeight: 700, fontSize: 14 }}>{Number(rate) || 0}</span>
            </div>
            <div style={{ fontSize: 11, color: C.sub, marginBottom: 4 }}>确认密码</div>
            <input type="password" value={pin} autoFocus
              onChange={e => { setPin(e.target.value); setErr(""); }}
              onKeyDown={e => { if (e.key === "Enter") confirm(); if (e.key === "Escape") cancel(); }}
              placeholder="输入密码"
              style={{ width: "100%", padding: "9px 12px", background: C.bg, border: `1px solid ${err ? "#b8433a" : C.line}`, borderRadius: 6, color: C.ink, fontSize: 14, marginBottom: 6 }} />
            {err && <div style={{ fontSize: 11, color: "#b8433a", marginBottom: 6 }}>{err}</div>}
            <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
              <button onClick={cancel} style={{ flex: 1, padding: "9px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 13, cursor: "pointer" }}>取消</button>
              <button onClick={confirm} style={{ flex: 1, padding: "9px", background: C.brand, color: "#fff", border: "none", borderRadius: 8, fontSize: 13, cursor: "pointer", fontWeight: 600 }}>确认修改</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ---------------- 店铺运维费用 ----------------
// 维度: 月份 × 店铺 × 站点 × 费用类别 → 金额
// 店铺筛选: 不选=全部店铺汇总(只读) / 选具体店铺=该店铺数据(可编辑)
// ─────────── 成本台账入口：CD 走账单映射表（2026-12-12），其余平台保留旧视图 ───────────
function CostBook() {
  const PLATS = [["cdiscount", "Cdiscount · 梦想"], ["amazon", "亚马逊六店"], ["manomano", "ManoMano · 飞鸟"]];
  const cur = new Date();
  const [plat, setPlat] = useState("cdiscount");
  const [month, setMonth] = useState(`${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}`);
  const isCD = plat === "cdiscount";
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14, flexWrap: "wrap" }}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>{isCD ? "账单科目映射表" : "成本台账"}</div>
        <span style={{ fontSize: 11, color: C.faint }}>
          {isCD ? "平台账单有什么流水就列哪一行｜归属类别 · 能否拆到订单 · 本期实扣（原「成本台账」）" : "每一项成本都有归属位置，缺失的显性标出"}
        </span>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
          <select value={plat} onChange={e => setPlat(e.target.value)}
            style={{ background: C.panel, color: C.ink, border: `1px solid ${C.line}`, borderRadius: 6, padding: "5px 8px", fontSize: 12 }}>
            {PLATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <input type="month" value={month} onChange={e => setMonth(e.target.value)}
            style={{ background: C.panel, color: C.ink, border: `1px solid ${C.line}`, borderRadius: 6, padding: "5px 8px", fontSize: 12 }} />
        </div>
      </div>
      {isCD ? <CdLedgerMap month={month} /> : <LegacyCostBook plat={plat} month={month} />}
    </div>
  );
}

// ═══════════ 账单科目映射表（CD）｜KK 2026-12-12 定，取代原「成本台账」 ═══════════
// 为什么换：旧版（2026-11-25）按「会计科目应该有哪些成本项」列了 20 项，9 项标「缺失」。
// 实测平台从未收取入库处理费 / 销毁费 / 长期仓储附加 / 撤仓运费 / 平台罚款，
// 不是我们漏记，是这项业务上不适用 —— 旧版等于天天报假警，看红条会误以为毛利算少了。
// 新版改为「账单驱动」：平台账单有什么流水，就列哪一行；标明归属类别、能否拆到订单、本期实扣多少。
// 没有的项就是没有，不再标红。
// 数据源：opsfee_monthly（当月 6 类归集，2026 起由账单流水全量重建）+ fx_rates（当月汇率）
const LEDGER_ROWS = [
  { g: "A · 收入侧 → 进订单层", ref: "Sale（成交流水）", cn: "订单成交", cat: "不进费用 → 订单明细「取值栏」", how: "逐单可拆", sep: "ok",
    note: "商品 + 买家运费 + 处理费；扣 VAT、环保金、处理费后进取值栏（佣金与 FBC 留到店铺层整块扣）" },
  { g: "B · 计入店铺运维费用", ref: "Subscription", cn: "订阅月租", cat: "平台月费/服务费", how: "拆（独立流水）", sep: "ok",
    note: "每月 1 笔固定扣：2025-03～2026-02 €39.99，2026-03 起 €89.99" },
  { ref: "Commission produit + Commission 4x", cn: "商品佣金 + 分期手续费", cat: "平台佣金", how: "拆（逐单可归）", sep: "ok",
    note: "4x 为分期付款手续费（2026 全年 €179.20）；interetBca 不在此列，见 C 组" },
  { ref: "FfmShippingCost + FfmOrdersReturns", cn: "出库配送 + 退货处理", cat: "配送履约费", how: "部分拆（两类可分开，均无订单号）", sep: "part",
    note: "平台出两张发票，出库与退货分得开，但都落不到具体订单" },
  { ref: "FfmStorage", cn: "FBC 仓储保管", cat: "仓储", how: "拆（独立流水）", sep: "ok",
    note: "月结保管费，无订单号" },
  { ref: "Facture service + Avoir service", cn: "服务费发票（大杂烩）", cat: "平台服务费", how: "不拆（发票级总额）", sep: "no",
    note: "内含账户管理费、便利服务费、广告投放、D3E 环保费；平台在 API 层只给总额，不给子项" },
  { ref: "LogisticFee", cn: "物流作业费", cat: "其他平台费用(兜底)", how: "拆（独立流水）", sep: "ok",
    note: "偶发，无订单号；2026 全年 6 笔，净额 €4.20" },
  { g: "C · 不进费用（对冲或非成本）", ref: "interetBca", cn: "处理费冲回", cat: "不进费用（净额 0）", how: "—", sep: "none",
    note: "与销售额内含的处理费等额对冲，计进佣金就重复扣一遍" },
  { ref: "SecurityDeposit", cn: "保证金（Dépôt de garantie）", cat: "不进费用（押金池）", how: "—", sep: "none",
    note: "2026 年 138 笔双向进出，净额 +€92.46；是资金占用，不是成本" },
  { ref: "Refund + CommissionRestitution", cn: "退款 + 佣金返还", cat: "不进费用（订单层冲销）", how: "逐单可归", sep: "none",
    note: "退款单在订单层作废、只按货损进店铺层；账单里再扣一遍就成了双扣" },
];

function CdLedgerMap({ month }) {
  const [storeCost, setStoreCost] = useState({});
  const [rate, setRate] = useState(7.2);
  const [rev, setRev] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    setLoaded(false);
    const m0 = month + "-01";
    const m1 = month + "-31";
    Promise.all([
      supabase.from("opsfee_monthly").select("category,amount").eq("platform", "cdiscount").eq("month", m0),
      supabase.from("fx_rates").select("rate").eq("month", m0).limit(1),
      supabase.from("order_records").select("value_bucket,refund").eq("platform", "cdiscount").gte("order_date", m0).lte("order_date", m1).limit(5000),
    ]).then(([op, fx, orr]) => {
      if (op.error) setErr("读取运维费用失败：" + op.error.message); else setErr("");
      const m = {};
      (op.data || []).forEach(r => { m[r.category] = (m[r.category] || 0) + Number(r.amount || 0); });
      setStoreCost(m);
      const rt = Number((fx.data && fx.data[0] && fx.data[0].rate) || 0) || 7.2;
      setRate(rt);
      const rows = orr.data || [];
      setRev({
        n: rows.length,
        eur: rows.filter(r => String(r.refund || "否") !== "是").reduce((a, r) => a + Number(r.value_bucket || 0), 0),
        refN: rows.filter(r => String(r.refund || "否") === "是").length,
      });
      setLoaded(true);
    }).catch(e => { setErr(String(e)); setLoaded(false); });
  }, [month]);

  const E = (k) => Number(storeCost[k] || 0);
  const COST_CATS = ["平台月费/服务费", "平台佣金", "配送履约费", "仓储", "平台服务费", "其他平台费用(兜底)"];
  const costEur = COST_CATS.reduce((a, c) => a + E(c), 0);
  const revEur = rev ? rev.eur : 0;
  const SEP = { ok: [C.brand, "可拆"], part: [C.watch, "部分"], no: [C.ref, "不可拆"], none: [C.faint, "—"] };
  const fmtEur = (v) => v === null || v === undefined ? "—" : "€" + Number(v).toFixed(2);
  const fmtCny = (v) => v === null || v === undefined ? "—" : "¥" + Number(v).toFixed(2);
  const amtOf = (r) => {
    if (r.g) return null;
    if (r.ref.startsWith("Sale")) return revEur;
    if (r.sep === "none") return null;
    return E(r.cat);
  };
  const COLS = "232px 150px 168px 100px 112px 1fr";

  return (
    <div>
      {err && <div style={{ background: "rgba(192,91,82,.14)", border: `1px solid ${C.drop}`, color: C.ink, borderRadius: 8, padding: "10px 14px", fontSize: 12, marginBottom: 12 }}>{err}</div>}

      <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 10, overflow: "hidden" }}>
        <div style={{ display: "grid", gridTemplateColumns: COLS, background: "#1f3a68", color: "#fff", fontSize: 11, fontWeight: 600 }}>
          {["平台账单科目（流水）", "归属费用类别", "平台能否拆到订单", "本期 €", "本期 ¥", "说明"].map(h => (
            <div key={h} style={{ padding: "9px 10px", borderRight: "1px solid rgba(255,255,255,.12)" }}>{h}</div>
          ))}
        </div>
        {LEDGER_ROWS.map((r, i) => {
          if (r.g) {
            return (
              <div key={"g" + i} style={{ background: C.panel2, padding: "7px 10px", fontSize: 11, fontWeight: 700, color: C.brand, borderTop: `1px solid ${C.line}`, borderBottom: `1px solid ${C.line}` }}>
                {r.g}
              </div>
            );
          }
          const amt = amtOf(r);
          const sc = SEP[r.sep] || SEP.none;
          const noData = amt === null || amt === undefined;
          return (
            <div key={r.ref} style={{ display: "grid", gridTemplateColumns: COLS, fontSize: 11, borderBottom: `1px solid ${C.line}`, background: i % 2 ? C.bg : "transparent" }}>
              <div style={{ padding: "8px 10px", borderRight: `1px solid ${C.line}`, color: C.ink }}>
                <div style={{ fontFamily: "ui-monospace, Menlo, monospace", fontSize: 10.5 }}>{r.ref}</div>
                <div style={{ color: C.faint, fontSize: 10, marginTop: 1 }}>{r.cn}</div>
              </div>
              <div style={{ padding: "8px 10px", borderRight: `1px solid ${C.line}`, color: r.sep === "none" ? C.faint : C.ink, fontWeight: 600 }}>{r.cat}</div>
              <div style={{ padding: "8px 10px", borderRight: `1px solid ${C.line}`, color: sc[0], fontWeight: 600 }}>{r.how}</div>
              <div style={{ padding: "8px 10px", borderRight: `1px solid ${C.line}`, textAlign: "right", fontWeight: 600, color: noData ? C.faint : C.ink }}>{noData ? "—" : fmtEur(amt)}</div>
              <div style={{ padding: "8px 10px", borderRight: `1px solid ${C.line}`, textAlign: "right", fontWeight: 600, color: noData ? C.faint : C.ink }}>{noData ? "—" : fmtCny(amt * rate)}</div>
              <div style={{ padding: "8px 10px", color: C.sub, lineHeight: 1.55 }}>{r.note}</div>
            </div>
          );
        })}
        <div style={{ display: "grid", gridTemplateColumns: COLS, fontSize: 11, background: C.panel2, fontWeight: 700, borderTop: `2px solid ${C.line}` }}>
          <div style={{ padding: "9px 10px", borderRight: `1px solid ${C.line}`, color: C.ink }}>计入运维费用合计（B 组 6 类）</div>
          <div style={{ padding: "9px 10px", borderRight: `1px solid ${C.line}` }} />
          <div style={{ padding: "9px 10px", borderRight: `1px solid ${C.line}` }} />
          <div style={{ padding: "9px 10px", borderRight: `1px solid ${C.line}`, textAlign: "right", color: C.ink }}>{fmtEur(costEur)}</div>
          <div style={{ padding: "9px 10px", borderRight: `1px solid ${C.line}`, textAlign: "right", color: C.ref }}>{fmtCny(costEur * rate)}</div>
          <div style={{ padding: "9px 10px", color: C.faint, fontWeight: 400 }}>
            {loaded && revEur > 0 ? `占当月销售额 ${(costEur * rate / (revEur * rate) * 100).toFixed(1)}%` : "当月无销售"}
          </div>
        </div>
      </div>

      {loaded && rev && (
        <div style={{ marginTop: 12, display: "flex", gap: 22, flexWrap: "wrap", background: C.panel, border: `1px solid ${C.line}`, borderRadius: 10, padding: "13px 16px" }}>
          {[
            ["当月订单", rev.n + " 单（退款 " + rev.refN + " 单）", C.ink],
            ["销售额（取值栏）", fmtCny(revEur * rate), C.brand],
            ["运维费用", fmtCny(costEur * rate), C.ref],
            ["汇率", "€1 = ¥" + rate, C.sub],
          ].map(([l, v, col]) => (
            <div key={l}>
              <div style={{ color: C.faint, fontSize: 10, marginBottom: 2 }}>{l}</div>
              <div style={{ fontWeight: 700, color: col, fontSize: 13 }}>{v}</div>
            </div>
          ))}
        </div>
      )}

      <div style={{ marginTop: 12, background: "rgba(226,86,76,.09)", border: `1px solid ${C.ref}`, borderRadius: 10, padding: "12px 15px", fontSize: 11.5, lineHeight: 1.85, color: C.sub }}>
        <div style={{ color: C.ref, fontWeight: 700, marginBottom: 3 }}>为什么「广告」「生产者延伸费」在费用表里是 0</div>
        这两笔钱<b>都花了</b>，只是被装进 <span style={{ fontFamily: "ui-monospace, Menlo, monospace" }}>Facture service</span> 这一张发票里，平台在 API 层只给总额、不给子项，所以归集时整张票进了「平台服务费」。
        证据：2024-12～2025-06「广告」每月还有独立一笔（€12.84～87.79，运营从后台导出表按 Type 拆的），2025-07 起消失，同月「平台服务费」从 €1.90 跳到 €55.27 —— 就是合并点；2026 年每月都有一笔 €40～363 的服务费大额，量级与广告投放吻合。
        <div style={{ marginTop: 5 }}>
          想把广告拆出来看清，唯一办法是后台 <b>Mes finances → payment details</b> 导出（那份 CSV 有 Type 字段），API 拿不到这个颗粒度。费用总额不受影响：整张票都扣了。
        </div>
      </div>
    </div>
  );
}

// ═══════════ 成本台账（亚马逊 / ManoMano 沿用旧视图，2026-12-12 只改 CD） ═══════════
// 旧原则：所有成本项必须在这里有位置 —— 能归单的归订单级，归不了单的归店铺级，
// 连归级都做不到的单列「未归级」，绝不并入其他项。缺失的必须显性标出来，因为它直接影响毛利判断。
function LegacyCostBook({ plat, month }) {
  const [items, setItems] = useState([]);
  const [ord, setOrd] = useState({ n: 0 });
  const [storeCost, setStoreCost] = useState({});
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    setLoaded(false);
    const m0 = month + "-01";
    const m1 = month + "-31";
    Promise.all([
      supabase.from("cost_items").select("*").eq("platform", plat).order("sort_no"),
      supabase.from("order_records").select("qty,revenue_ttc,vat_amount,commission_amt,service_fee,fbc_fee,eco_tax,refund_loss,net_revenue,gross_profit,pnl_exclude").eq("platform", plat).gte("order_date", m0).lte("order_date", m1),
      supabase.from("opsfee_monthly").select("category,amount").eq("platform", plat).eq("month", m0),
    ]).then(([ci, orr, opf]) => {
      if (ci.error) setErr("读取 cost_items 失败(请先跑 sql/cost_items.sql): " + ci.error.message);
      else setErr("");
      setItems(ci.data || []);
      const rows = (orr.data || []).filter(r => !r.pnl_exclude);   // 直发单不进成本核算 — KK 2026-12-07
      const s = (k) => rows.reduce((a, r) => a + Number(r[k] || 0), 0);
      setOrd(rows.length ? {
        n: rows.length, qty: s("qty"), ttc: s("revenue_ttc"), vat: s("vat_amount"),
        comm: s("commission_amt"), svc: s("service_fee"), fbc: s("fbc_fee"), eco: s("eco_tax"),
        loss: s("refund_loss"), net: s("net_revenue"), gp: s("gross_profit"),
      } : { n: 0 });
      const m = {};
      (opf.data || []).forEach(r => { m[r.category] = (m[r.category] || 0) + Number(r.amount || 0); });
      setStoreCost(m);
      setLoaded(true);
    }).catch(e => { setErr(String(e)); setLoaded(false); });
  }, [plat, month]);

  // 订单级金额：直接取订单记录当月汇总（EUR）
  const ORDER_AMT = {
    revenue_ttc: ord.ttc, vat: ord.vat, commission: ord.comm, service_fee: ord.svc,
    fbc_fee: ord.fbc, eco_tax: ord.eco, refund_loss: ord.loss,
  };
  // 店铺级金额：取运维费用当月已录入（¥）；key 对齐 cost_items.code
  // Cdiscount 名目（2026-11-28 改 8 类归集口径）：平台月费/服务费 / 平台佣金 / 平台服务费 / 配送履约费 / 仓储 / 广告 / 生产者延伸费 / 其他平台费用(兜底)
  // 旧名（仓储费/入库费用/弃置费用/广告费/平台月租/服务订阅…）保留在后面做兼容，防历史行取不到
  const pick = (...names) => { for (const n of names) if (storeCost[n] !== undefined) return storeCost[n]; return undefined; };
  const STORE_AMT = {
    storage: pick("仓储", "仓储费", "长期仓储费"),
    storage_long: pick("长期仓储费", "长期仓储"),
    inbound: pick("入库接收费", "入库费用"),
    return_handling: pick("退货处置费", "亚马逊物流客户退货费(非服装和非鞋类)"),
    destruction: pick("销毁费", "弃置费用"),
    removal: pick("撤仓运费"),
    // 平台月费/服务费 = 原「店铺月租」；「平台服务费」是 CD 的独立类目，不能再当它的别名（否则串项，KK 2026-12-02）
    subscription: pick("平台月费/服务费", "店铺月租", "平台月租", "服务订阅"),
    platform_service: pick("平台服务费"),
    ads: pick("广告", "广告费"),
    penalty: pick("平台罚款", "其他平台费用(兜底)"),
    fx: pick("汇兑手续费"),
  };
  const ST = {
    ok: { t: "已归集", c: C.brand }, partial: { t: "部分", c: C.watch },
    missing: { t: "缺失", c: C.drop },
  };
  const visible = items.filter(i => i.direction === "cost");
  const missing = visible.filter(i => i.status === "missing");
  const partial = visible.filter(i => i.status === "partial");
  const LEVELS = [["order", "订单级（可归到单）"], ["store", "店铺级（月度归集，无法落到单）"], ["unmapped", "未归级（发现即单列）"]];
  const fmt = (v, unit) => (v === null || v === undefined || v === "") ? "—"
    : (unit === "eur" ? "€" + Number(v).toFixed(2) : "¥" + Number(v).toFixed(2));

  return (
    <div>
      {err && <div style={{ background: "rgba(192,91,82,.14)", border: `1px solid ${C.drop}`, color: C.ink, borderRadius: 8, padding: "10px 14px", fontSize: 12, marginBottom: 12 }}>{err}</div>}

      {/* 缺失警示条 —— 直接影响毛利判断 */}
      {loaded && (missing.length > 0 || partial.length > 0) && (
        <div style={{ background: "rgba(226,86,76,.12)", border: `1px solid ${C.ref}`, borderRadius: 8, padding: "11px 14px", marginBottom: 14, fontSize: 12, lineHeight: 1.8 }}>
          <span style={{ color: C.ref, fontWeight: 700 }}>⚠ 本期毛利不含 {missing.length} 项成本</span>
          <span style={{ color: C.sub }}>：{missing.map(i => i.name).join(" · ")}</span>
          {partial.length > 0 && (
            <div style={{ color: C.sub, marginTop: 2 }}>
              另有 {partial.length} 项只拿到部分：{partial.map(i => `${i.name}（${i.note || "部分"}）`).join(" · ")}
            </div>
          )}
        </div>
      )}

      <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 10, overflow: "hidden" }}>
        <div style={{ display: "grid", gridTemplateColumns: "210px 180px 62px 96px 1fr 130px", background: "#1f3a68", color: "#fff", fontSize: 11, fontWeight: 600 }}>
          {["成本项", "平台账单科目", "状态", "本期金额", "如何获取", "影响决策"].map(h => (
            <div key={h} style={{ padding: "9px 10px", borderRight: "1px solid rgba(255,255,255,.12)" }}>{h}</div>
          ))}
        </div>
        {LEVELS.map(([lv, label]) => {
          const rows = visible.filter(i => i.level === lv);
          if (!rows.length) return null;
          return (
            <div key={lv}>
              <div style={{ background: C.panel2, padding: "7px 10px", fontSize: 11, fontWeight: 700, color: lv === "unmapped" ? C.ref : C.brand, borderTop: `1px solid ${C.line}`, borderBottom: `1px solid ${C.line}` }}>
                {label} · {rows.length} 项
              </div>
              {rows.map((it, i) => {
                const st = ST[it.status] || ST.missing;
                const amt = lv === "order" ? ORDER_AMT[it.code] : (lv === "store" ? STORE_AMT[it.code] : null);
                const unit = lv === "order" ? "eur" : "cny";
                const noData = amt === null || amt === undefined;
                return (
                  <div key={it.code} style={{ display: "grid", gridTemplateColumns: "210px 180px 62px 96px 1fr 130px", fontSize: 11, borderBottom: `1px solid ${C.line}`, background: i % 2 ? C.bg : "transparent" }}>
                    <div style={{ padding: "8px 10px", borderRight: `1px solid ${C.line}`, color: C.ink, fontWeight: it.status === "missing" ? 600 : 400 }}>{it.name}</div>
                    <div style={{ padding: "8px 10px", borderRight: `1px solid ${C.line}`, color: C.faint, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={it.name_plat || ""}>{it.name_plat || "—"}</div>
                    <div style={{ padding: "8px 10px", borderRight: `1px solid ${C.line}`, color: st.c, fontWeight: 600 }}>{st.t}</div>
                    <div style={{ padding: "8px 10px", borderRight: `1px solid ${C.line}`, textAlign: "right", fontWeight: 600, color: noData ? C.faint : (it.direction === "income" ? C.ink : C.ink) }}>
                      {noData ? "待取数" : fmt(amt, unit)}
                    </div>
                    <div style={{ padding: "8px 10px", borderRight: `1px solid ${C.line}`, color: C.sub, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={it.how_to_get || ""}>{it.how_to_get || "—"}</div>
                    <div style={{ padding: "8px 10px", color: C.faint }}>{it.affected || "—"}</div>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      {/* 月度小结：订单级算出来的实数 */}
      {loaded && ord.n > 0 && (
        <div style={{ marginTop: 14, background: C.panel, border: `1px solid ${C.line}`, borderRadius: 10, padding: "14px 16px" }}>
          <div style={{ fontSize: 12, color: C.sub, marginBottom: 8 }}>
            {month} 订单级实数（{ord.n} 行 · {ord.qty} 件｜单位 EUR）
          </div>
          <div style={{ display: "flex", gap: 22, flexWrap: "wrap", fontSize: 12 }}>
            {[["售价含税", ord.ttc], ["VAT", ord.vat], ["佣金", ord.comm], ["处理费", ord.svc],
              ["FBC配送", ord.fbc], ["环保金", ord.eco], ["退款损失(¥)", ord.loss, "cny"], ["到手", ord.net]].map(([l, v, u]) => (
              <div key={l}>
                <div style={{ color: C.faint, fontSize: 10, marginBottom: 2 }}>{l}</div>
                <div style={{ fontWeight: 600, color: u === "cny" ? C.ref : C.ink }}>{fmt(v, u || "eur")}</div>
              </div>
            ))}
            <div>
              <div style={{ color: C.faint, fontSize: 10, marginBottom: 2 }}>毛利合计</div>
              <div style={{ fontWeight: 700, color: C.brand }}>{fmt(ord.gp, "cny")}</div>
            </div>
          </div>
        </div>
      )}
      {loaded && ord.n === 0 && (
        <div style={{ marginTop: 14, fontSize: 12, color: C.faint }}>该月没有订单记录</div>
      )}
    </div>
  );
}

// ═══════════════ 库存对账：每天库存减少 vs 当天订单出单（KK 2026-11-26） ═══════════════
// 数据链：cd_sync 拉库存/订单 → push_cd_to_west 写 inventory → cd_recon 存快照+对账
// 判定：可卖量减少 = 订单件数 → 一致；少减 = 有入库/退货回仓（不算异常）；多减 = 需人工核对
// ═══════════════ 商品信息以及平台 SKU 映射（原「在线SKU映射管理」）(2026-12-16 KK / 12-31 改名) ═══════════════
const SKU_EMPTY = {
  category: "", tag: "", product_name: "", warehouse_sku: "",
  amazon_asin: "", cd_id: "", mano_ean: "", barcode: "", image_url: "",
  length_cm: "", width_cm: "", height_cm: "", weight_kg: "", carton_qty: "",
  supplier: "", purchase_url: "", purchase_price: "",
  hs_code: "", customs_desc_en: "", origin_country: "", customs_value: "", flags: "",
  amz_grade: "", cd_grade: "", mano_grade: "",
};
const SKU_NUM_KEYS = ["length_cm", "width_cm", "height_cm", "weight_kg", "carton_qty", "purchase_price", "customs_value"];
const SKU_PLATS = [
  { key: "amz", label: "AMZ", name: "亚马逊", idCol: "amazon_asin", gradeCol: "amz_grade", salesPlatform: "amazon" },
  { key: "cd", label: "CD", name: "Cdiscount", idCol: "cd_id", gradeCol: "cd_grade", salesPlatform: "cdiscount" },
  { key: "mm", label: "MM", name: "ManoMano", idCol: "mano_ean", gradeCol: "mano_grade", salesPlatform: "manomano" },
];
const SKU_GRADES = ["A", "B", "C", "D"];
const SKU_GRADE_COLOR = { A: "#4db6a4", B: "#5aa9ea", C: "#e0a34a", D: "#d9635b" };

function SkuSection({ title, children }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: C.brand, paddingBottom: 6, marginBottom: 10, borderBottom: `1px solid ${C.line}` }}>{title}</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px 12px" }}>{children}</div>
    </div>
  );
}

function SkuField({ label, k, val, setF, inp, placeholder, wide, mono }) {
  return (
    <div style={{ gridColumn: wide ? "1 / -1" : undefined }}>
      <div style={{ fontSize: 11, color: C.sub, marginBottom: 4 }}>{label}</div>
      <input value={val} onChange={e => setF(k, e.target.value)} placeholder={placeholder || ""}
        type={SKU_NUM_KEYS.includes(k) ? "number" : "text"} step={SKU_NUM_KEYS.includes(k) ? "any" : undefined}
        style={{ ...inp, ...(mono ? { fontFamily: "ui-monospace,Consolas,monospace", fontSize: 12 } : {}) }} />
    </div>
  );
}

function SkuMapping() {
  const EMPTY = SKU_EMPTY;
  const [rows, setRows] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");   // all | incomplete | noimg | complete
  const [drawer, setDrawer] = useState(null);    // null | "new" | uuid
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [gradePop, setGradePop] = useState(null);   // 平台等级评定小弹窗的 row
  const [salesKeys, setSalesKeys] = useState(new Set());  // 实际在售平台+SKU（来自视图 sku_platform_sales）

  const load = () => {
    supabase.from("sku_mapping").select("*").order("product_name", { ascending: true })
      .then(({ data, error }) => {
        setLoaded(true);
        if (error) { setErr(error.message); setRows([]); return; }
        setErr("");
        setRows(data || []);
      });
  };
  useEffect(() => {
    load();
    supabase.from("sku_platform_sales").select("platform,plat_key").then(({ data }) => {
      setSalesKeys(new Set((data || []).map(x => x.platform + "|" + x.plat_key)));
    });
  }, []);

  const isSelling = (r, p) => {
    const id = r[p.idCol];
    if (!id) return false;
    if (salesKeys.has(p.salesPlatform + "|" + id)) return true;
    return p.key === "amz" && !!r.warehouse_sku && salesKeys.has("amazon|" + r.warehouse_sku);
  };

  const fromRow = (r) => {
    const f = { ...EMPTY };
    Object.keys(EMPTY).forEach(k => { f[k] = r[k] === null || r[k] === undefined ? "" : String(r[k]); });
    return f;
  };
  const startAdd = () => { setForm({ ...EMPTY }); setDrawer("new"); setErr(""); };
  const startEdit = (r) => { setForm(fromRow(r)); setDrawer(r.id); setErr(""); };
  const closeDrawer = () => { setDrawer(null); setForm({ ...EMPTY }); };
  const setF = (k, v) => setForm(p => ({ ...p, [k]: v }));

  const missingOf = (r) => {
    const m = [];
    if (!r.hs_code) m.push("缺HS");
    if (!r.customs_desc_en) m.push("缺英文品名");
    if (!r.image_url) m.push("缺图");
    return m;
  };
  const completeCount = rows.filter(r => missingOf(r).length === 0).length;

  const save = async () => {
    if (busy) return;
    const payload = {};
    Object.keys(EMPTY).forEach(k => {
      payload[k] = SKU_NUM_KEYS.includes(k)
        ? (form[k] === "" || form[k] === null ? null : Number(form[k]))
        : String(form[k] || "").trim();
    });
    if (!payload.product_name) { alert("请填写产品名字"); return; }
    setBusy(true);
    const res = drawer === "new"
      ? await supabase.from("sku_mapping").insert(payload)
      : await supabase.from("sku_mapping").update({ ...payload, updated_at: new Date().toISOString() }).eq("id", drawer);
    setBusy(false);
    if (res.error) { alert("保存失败：" + res.error.message); return; }
    closeDrawer(); load();
  };

  const del = async () => {
    if (drawer === "new") return;
    if (!window.confirm(`确认删除「${form.product_name || "未命名"}」这条商品信息？`)) return;
    setBusy(true);
    const { error } = await supabase.from("sku_mapping").delete().eq("id", drawer);
    setBusy(false);
    if (error) { alert("删除失败：" + error.message); return; }
    closeDrawer(); load();
  };

  const uploadImg = async (file) => {
    if (!file) return;
    setUploading(true);
    const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
    const sku = (form.warehouse_sku || "new").replace(/[^a-zA-Z0-9_-]/g, "_");
    const key = `sku_images/${sku}_${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from("cd-products").upload(key, file, { upsert: true, contentType: file.type });
    setUploading(false);
    if (error) { alert("图片上传失败：" + error.message); return; }
    setF("image_url", supabase.storage.from("cd-products").getPublicUrl(key).data.publicUrl);
  };

  const saveGrade = async (row, plat, g) => {
    if (busy) return;
    setBusy(true);
    const { error } = await supabase.from("sku_mapping")
      .update({ [plat.gradeCol]: g, updated_at: new Date().toISOString() })
      .eq("id", row.id);
    setBusy(false);
    if (error) { alert("等级保存失败：" + error.message); return; }
    setRows(prev => prev.map(r => r.id === row.id ? { ...r, [plat.gradeCol]: g } : r));
    setGradePop(prev => prev && prev.id === row.id ? { ...prev, [plat.gradeCol]: g } : prev);
  };

  const kw = q.trim().toLowerCase();
  const view = rows.filter(r => {
    if (filter === "incomplete" && missingOf(r).length === 0) return false;
    if (filter === "noimg" && r.image_url) return false;
    if (filter === "complete" && missingOf(r).length > 0) return false;
    if (!kw) return true;
    return Object.keys(EMPTY).some(k => String(r[k] || "").toLowerCase().includes(kw));
  });

  const inp = { width: "100%", padding: "7px 9px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, outline: "none" };
  const th = { padding: "10px 12px", fontSize: 12, color: "#fff", fontWeight: 600, textAlign: "left", borderRight: "1px solid #2a4a78", whiteSpace: "nowrap" };
  const td = { padding: "8px 12px", borderRight: `1px solid ${C.line}`, verticalAlign: "middle" };
  const code = { fontFamily: "ui-monospace,Consolas,monospace", fontSize: 12 };
  const btn = { padding: "4px 10px", borderRadius: 6, fontSize: 11, cursor: "pointer", background: "transparent" };
  const platChip = (p, r) => {
    const on = isSelling(r, p);
    const g = r[p.gradeCol] || "";
    const tip = on
      ? `${p.name} 在售 · ${r[p.idCol]} · 等级 ${g || "未评定"}（点击评定）`
      : (r[p.idCol] ? `${p.name} 已填映射但库存/订单无在售记录` : `${p.name} 无在售记录`);
    return (
      <span key={p.key} title={tip}
        onClick={e => { e.stopPropagation(); if (on) setGradePop(r); }}
        style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "2px 6px", borderRadius: 5, fontSize: 11,
          fontFamily: "ui-monospace,Consolas,monospace",
          border: `1px solid ${on ? C.brand + "88" : C.line}`, color: on ? C.brand : C.faint,
          background: on ? C.brand + "14" : "transparent", cursor: on ? "pointer" : "default" }}>
        {p.label}
        {on && g && <b style={{ color: SKU_GRADE_COLOR[g] || C.ink, fontSize: 11, fontWeight: 700 }}>{g}</b>}
      </span>
    );
  };
  const fld = (label, k, extra = {}) => <SkuField key={k} label={label} k={k} val={form[k]} setF={setF} inp={inp} {...extra} />;
  const sec = (title, children) => <SkuSection title={title}>{children}</SkuSection>;

  const vol = [form.length_cm, form.width_cm, form.height_cm].every(v => v !== "");
  const volM3 = vol ? (Number(form.length_cm) * Number(form.width_cm) * Number(form.height_cm) / 1000000) : null;
  const volWeight = volM3 !== null ? volM3 * 167 : null;

  return (
    <div>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
        <div>
          <div style={{ fontSize: 17, fontWeight: 700 }}>商品信息以及平台 SKU 映射</div>
          <div style={{ fontSize: 12, color: C.sub, marginTop: 4 }}>点行维护商品档案；平台标签按库存/订单实际在售自动亮灰，点亮的标签可单独评 A/B/C/D 等级。</div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="搜索产品 / SKU / ASIN / EAN / HS"
            style={{ width: 280, padding: "8px 12px", background: C.panel, border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 12, color: C.ink, outline: "none" }} />
          <select value={filter} onChange={e => setFilter(e.target.value)}
            style={{ padding: "8px 10px", background: C.panel, border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 12, color: C.ink, outline: "none" }}>
            <option value="all">全部</option>
            <option value="incomplete">申报 / 图片待补</option>
            <option value="noimg">缺商品图</option>
            <option value="complete">资料齐全</option>
          </select>
          <button onClick={startAdd}
            style={{ padding: "8px 14px", borderRadius: 8, border: "none", background: C.brand, color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>＋ 新增商品</button>
        </div>
      </div>

      {err && (
        <div style={{ background: "#b8433a18", border: "1px solid #b8433a66", borderRadius: 8, padding: "10px 14px", marginBottom: 12, fontSize: 12, color: "#b8433a" }}>
          读取失败（请确认已执行 sql/sku_mapping_product_info_20261231.sql）：{err}
        </div>
      )}

      {!loaded ? (
        <div style={{ padding: 30, textAlign: "center", color: C.faint, fontSize: 12 }}>加载中…</div>
      ) : (
        <>
          <div style={{ fontSize: 12, color: C.sub, marginBottom: 8 }}>
            共 <b style={{ color: C.ink }}>{rows.length}</b> 条 · 资料齐全 <b style={{ color: C.brand }}>{completeCount}</b> · 待补 <b style={{ color: "#e0a34a" }}>{rows.length - completeCount}</b>{kw || filter !== "all" ? `，当前显示 ${view.length} 条` : ""}
          </div>
          <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, overflow: "hidden" }}>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, minWidth: 900 }}>
                <thead>
                  <tr style={{ background: "#1f3a68" }}>
                    <th style={{ ...th, width: 56 }}>图</th>
                    <th style={{ ...th, width: "25%" }}>产品名字</th>
                    <th style={{ ...th, width: "15%" }}>仓库SKU</th>
                    <th style={{ ...th, width: "22%" }}>平台 ID</th>
                    <th style={{ ...th, width: "18%" }}>类目 / 标记</th>
                    <th style={{ ...th, width: "14%", borderRight: "none" }}>申报状态</th>
                  </tr>
                </thead>
                <tbody>
                  {view.map((r, i) => {
                    const bg = drawer === r.id ? "#163a3a" : (i % 2 ? C.bg : C.panel);
                    const miss = missingOf(r);
                    return (
                      <tr key={r.id} onClick={() => startEdit(r)}
                        style={{ background: bg, borderTop: `1px solid ${C.line}`, cursor: "pointer" }}>
                        <td style={td}>
                          {r.image_url
                            ? <img src={r.image_url} alt="" style={{ width: 34, height: 34, objectFit: "cover", borderRadius: 5, border: `1px solid ${C.line}` }} />
                            : <div style={{ width: 34, height: 34, borderRadius: 5, border: `1px dashed ${C.line}`, color: C.faint, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11 }}>—</div>}
                        </td>
                        <td style={{ ...td, fontWeight: 600 }}>{r.product_name || "—"}</td>
                        <td style={td} title={r.warehouse_sku ? r.warehouse_sku : "暂无仓库SKU，暂显平台ID"}>
                          {r.warehouse_sku
                            ? <span style={code}>{r.warehouse_sku}</span>
                            : (r.cd_id || r.mano_ean || r.amazon_asin)
                              ? <span style={{ ...code, color: C.faint }}>{r.cd_id || r.mano_ean || r.amazon_asin}</span>
                              : <span style={{ color: C.faint }}>—</span>}
                        </td>
                        <td style={td} onClick={e => e.stopPropagation()}><div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>{SKU_PLATS.map(p => platChip(p, r))}</div></td>
                        <td style={{ ...td, color: C.sub }}>
                          {[r.category, r.tag].filter(Boolean).join(" / ") || <span style={{ color: C.faint }}>—</span>}
                        </td>
                        <td style={{ ...td, borderRight: "none" }} title={miss.length ? miss.join(" / ") : "资料齐全"}>
                          {miss.length === 0
                            ? <span style={{ padding: "2px 8px", borderRadius: 10, background: "#4db6a420", color: C.brand, fontSize: 11, fontWeight: 600 }}>齐全</span>
                            : <span style={{ padding: "2px 8px", borderRadius: 10, background: "#e0a34a20", color: "#e0a34a", fontSize: 11, fontWeight: 600 }}>{miss[0]}{miss.length > 1 ? ` +${miss.length - 1}` : ""}</span>}
                        </td>
                      </tr>
                    );
                  })}
                  {view.length === 0 && (
                    <tr>
                      <td colSpan={6} style={{ padding: "42px 20px", textAlign: "center", color: C.faint, fontSize: 13, borderTop: `1px solid ${C.line}` }}>
                        {rows.length === 0 ? "暂无商品信息，点右上「＋ 新增商品」开始建档" : "没有匹配筛选条件的商品"}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {drawer !== null && (
        <>
          <div onClick={closeDrawer} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 9998 }} />
          <div style={{ position: "fixed", right: 0, top: 0, bottom: 0, width: 520, maxWidth: "96vw", background: C.panel, borderLeft: `1px solid ${C.line}`, zIndex: 9999, display: "flex", flexDirection: "column" }}>
            <div style={{ padding: "14px 18px", borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "center" }}>
              <span style={{ fontSize: 15, fontWeight: 700 }}>{drawer === "new" ? "新增商品" : "商品档案"}</span>
              {drawer !== "new" && <span style={{ marginLeft: 10, ...code, color: C.sub }}>{form.warehouse_sku || ""}</span>}
              <button onClick={closeDrawer} style={{ marginLeft: "auto", background: "transparent", border: "none", color: C.sub, fontSize: 18, cursor: "pointer" }}>×</button>
            </div>

            <div style={{ flex: 1, overflowY: "auto", padding: "16px 18px" }}>
              <div style={{ display: "flex", gap: 14, alignItems: "center", marginBottom: 18 }}>
                {form.image_url
                  ? <img src={form.image_url} alt="" style={{ width: 84, height: 84, objectFit: "cover", borderRadius: 8, border: `1px solid ${C.line}` }} />
                  : <div style={{ width: 84, height: 84, borderRadius: 8, border: `1px dashed ${C.line}`, background: C.bg, display: "flex", alignItems: "center", justifyContent: "center", color: C.faint, fontSize: 12 }}>暂无图片</div>}
                <div style={{ flex: 1 }}>
                  <label style={{ display: "inline-block", padding: "7px 12px", borderRadius: 6, background: C.brand, color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer", marginBottom: 8 }}>
                    {uploading ? "上传中…" : "上传商品图"}
                    <input type="file" accept="image/*" style={{ display: "none" }} onChange={e => uploadImg(e.target.files[0])} />
                  </label>
                  <input value={form.image_url} onChange={e => setF("image_url", e.target.value)} placeholder="或粘贴图片链接"
                    style={{ ...inp, fontSize: 11 }} />
                </div>
              </div>

              {sec("基础信息", <>
                {fld("产品名字（必填）", "product_name", { placeholder: "商品名称", wide: true })}
                {fld("类目", "category", { placeholder: "如 宠物 / 家居" })}
                {fld("标记", "tag", { placeholder: "如 主推 / 新品" })}
              </>)}

              {sec("单品包装尺寸", <>
                {fld("长 (cm)", "length_cm")}
                {fld("宽 (cm)", "width_cm")}
                {fld("高 (cm)", "height_cm")}
                {fld("重量 (kg)", "weight_kg")}
                {fld("标准箱规数量 (件/箱)", "carton_qty", { wide: true })}
                {volM3 !== null && (
                  <div style={{ gridColumn: "1 / -1", fontSize: 11, color: C.sub, background: C.bg, padding: "7px 10px", borderRadius: 6 }}>
                    体积 {volM3.toFixed(4)} m³ · 体积重约 {volWeight.toFixed(2)} kg（长×宽×高÷6000）
                  </div>
                )}
              </>)}

              {sec("采购信息", <>
                {fld("供应商", "supplier", { placeholder: "供应商名称" })}
                {fld("采购价 (¥)", "purchase_price")}
                {fld("采购链接", "purchase_url", { placeholder: "1688 / 采购单链接", wide: true, mono: true })}
              </>)}

              {sec("平台映射", <>
                {fld("仓库 SKU", "warehouse_sku", { mono: true })}
                {fld("条码 EAN / UPC", "barcode", { mono: true })}
                {fld("亚马逊 ASIN", "amazon_asin", { mono: true })}
                {fld("CD ID", "cd_id", { mono: true })}
                {fld("Mano EAN", "mano_ean", { mono: true })}
              </>)}

              {sec("申报信息", <>
                {fld("HS code", "hs_code", { placeholder: "如 8509809000", mono: true })}
                {fld("原产国", "origin_country", { placeholder: "CN" })}
                {fld("英文申报名", "customs_desc_en", { placeholder: "Customs description (EN)", wide: true })}
                {fld("申报价值", "customs_value", { placeholder: "USD / EUR 申报金额" })}
                {fld("敏感标记", "flags", { placeholder: "电池 / 液体 / 磁性 / 含木" })}
              </>)}
            </div>

            <div style={{ padding: "12px 18px", borderTop: `1px solid ${C.line}`, display: "flex", gap: 8, justifyContent: "flex-end" }}>
              {drawer !== "new" && <button onClick={del} disabled={busy} style={{ ...btn, marginRight: "auto", color: "#b8433a", border: "1px solid #b8433a66" }}>删除</button>}
              <button onClick={closeDrawer} style={{ ...btn, padding: "7px 14px", color: C.sub, border: `1px solid ${C.line}` }}>取消</button>
              <button onClick={save} disabled={busy} style={{ ...btn, padding: "7px 18px", background: C.brand, color: "#fff", border: "none", fontWeight: 600 }}>
                {busy ? "保存中…" : "保存"}
              </button>
            </div>
          </div>
        </>
      )}

      {gradePop && (
        <>
          <div onClick={() => setGradePop(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 10000 }} />
          <div style={{ position: "fixed", left: "50%", top: "50%", transform: "translate(-50%,-50%)", width: 420, maxWidth: "94vw", background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, zIndex: 10001, overflow: "hidden" }}>
            <div style={{ padding: "14px 18px", borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "center" }}>
              <span style={{ fontSize: 15, fontWeight: 700 }}>平台等级评定</span>
              <button onClick={() => setGradePop(null)} style={{ marginLeft: "auto", background: "transparent", border: "none", color: C.sub, fontSize: 18, cursor: "pointer" }}>×</button>
            </div>
            <div style={{ padding: "14px 18px" }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>{gradePop.product_name || "未命名"}</div>
              <div style={{ fontSize: 11, color: C.sub, marginTop: 2, ...code }}>{gradePop.warehouse_sku || ""}</div>
              {SKU_PLATS.filter(p => isSelling(gradePop, p)).map(p => {
                const cur = gradePop[p.gradeCol] || "";
                return (
                  <div key={p.key} style={{ marginTop: 16, paddingTop: 14, borderTop: `1px solid ${C.line}` }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                      <span style={{ fontSize: 12, fontWeight: 600 }}>{p.name}</span>
                      <span style={{ fontSize: 11, color: C.faint, ...code }}>{gradePop[p.idCol]}</span>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 8 }}>
                      {SKU_GRADES.map(g => {
                        const col = SKU_GRADE_COLOR[g];
                        const active = cur === g;
                        return (
                          <button key={g} disabled={busy} onClick={() => saveGrade(gradePop, p, g)}
                            style={{ padding: "9px 0", borderRadius: 8, cursor: busy ? "default" : "pointer", fontSize: 15, fontWeight: 700,
                              background: active ? col + "28" : C.bg, border: `1px solid ${active ? col : C.line}`, color: col }}>
                            {g}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              <div style={{ fontSize: 11, color: C.faint, marginTop: 14, textAlign: "center" }}>点击等级立即保存 · A / B / C / D 四级</div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function StockRecon() {
  const [role, setRole] = useState(null);
  const [days, setDays] = useState([]);
  const [day, setDay] = useState("");
  const [rows, setRows] = useState([]);
  const [showOk, setShowOk] = useState(false);
  const [err, setErr] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [cum, setCum] = useState(null);   // 期初批核实（累计口径）
  const [cumOpen, setCumOpen] = useState(true);
  const [retStat, setRetStat] = useState(null);   // 退货在仓（库存侧 qty_return）

  // 退货在仓：客户已退回、待质检（不含已移出）。库存勾稽的第三个变量（KK 2026-11-26）
  useEffect(() => {
    (async () => {
      const l = await supabase.from("inventory_daily").select("snap_date")
        .eq("platform", "cdiscount").order("snap_date", { ascending: false }).limit(1);
      const d0 = l.data && l.data[0] && l.data[0].snap_date;
      if (!d0) { setRetStat({ date: null, qty: 0, rows: [] }); return; }
      const { data } = await supabase.from("inventory_daily")
        .select("sku,product_name,qty_return,stock_qty").eq("platform", "cdiscount").eq("snap_date", d0).limit(5000);
      const list = (data || []).filter(r => Number(r.qty_return || 0) > 0)
        .map(r => ({ sku: r.sku, name: r.product_name, qty: Number(r.qty_return || 0) }))
        .sort((a, b) => b.qty - a.qty);
      setRetStat({ date: d0, qty: list.reduce((s, r) => s + r.qty, 0), rows: list });
    })().catch(() => setRetStat({ date: null, qty: 0, rows: [] }));
  }, []);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data && data.user) setRole(getUserRole(data.user.email || ""));
    });
  }, []);

  // ── 期初批核实（累计口径）KK 2026-11-26 定 ──
  // CD 系统上线时，现有库存是多批货一次性拉进来的，拆不出每批卖了多少 → 整体视为「期初一批」，
  // 期初量 = 首个库存快照日的在库件数，成本 = 当时库存页到仓价。
  // 每天核实：期初 − 累计出单 = 应有剩余；与实际库存不符就是 CD 仓内损耗（丢件 / 未记录出库）。
  // 补货到仓那天起，这一天会体现为「有入库」，届时再按批次拆分。
  useEffect(() => {
    (async () => {
      const f = await supabase.from("inventory_daily").select("snap_date")
        .eq("platform", "cdiscount").order("snap_date", { ascending: true }).limit(1);
      const l = await supabase.from("inventory_daily").select("snap_date")
        .eq("platform", "cdiscount").order("snap_date", { ascending: false }).limit(1);
      const b0 = f.data && f.data[0] && f.data[0].snap_date;
      const b1 = l.data && l.data[0] && l.data[0].snap_date;
      if (!b0 || !b1) { setCum({ empty: true }); return; }
      if (b0 === b1) { setCum({ baseDate: b0, lastDate: b1, single: true, rows: [] }); return; }
      // 累计出单/入库取对账表 stock_recon（每天同步时从接口实时抓，比 order_records 及时：
      // 当天订单要等次日同步才入订单表，用订单表会误报「少货」）
      const [rb, ra, rr] = await Promise.all([
        supabase.from("inventory_daily").select("sku,product_name,stock_qty").eq("platform", "cdiscount").eq("snap_date", b0).limit(5000),
        supabase.from("inventory_daily").select("sku,product_name,stock_qty").eq("platform", "cdiscount").eq("snap_date", b1).limit(5000),
        supabase.from("stock_recon").select("sku,order_qty,inbound_qty,decrease_qty,recon_date")
          .gt("recon_date", b0).lte("recon_date", b1).limit(5000),
      ]);
      const sold = {}, inb = {};
      (rr.data || []).forEach(r => {
        sold[r.sku] = (sold[r.sku] || 0) + Number(r.order_qty || 0);
        inb[r.sku] = (inb[r.sku] || 0) + Number(r.inbound_qty || 0);
      });
      const base = {}, actual = {}, name = {};
      (rb.data || []).forEach(r => { base[r.sku] = Number(r.stock_qty || 0); name[r.sku] = r.product_name; });
      (ra.data || []).forEach(r => { actual[r.sku] = Number(r.stock_qty || 0); if (!name[r.sku]) name[r.sku] = r.product_name; });
      const skus = Array.from(new Set([...Object.keys(base), ...Object.keys(actual)]));
      const rows2 = skus.map(sku => {
        const b = base[sku] ?? 0, a = actual[sku] ?? 0, sd = sold[sku] || 0, ib = inb[sku] || 0;
        const should = b - sd + ib;               // 期初 − 累计出单 + 累计入库 = 应有
        const diff = should - a;                  // >0 少货（仓内损耗）  <0 多货（未记录入库）
        return { sku, name: name[sku], base: b, sold: sd, inb: ib, should, actual: a, diff,
          status: diff === 0 ? "ok" : (diff > 0 ? "loss" : "inbound") };
      }).sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff));
      setCum({ baseDate: b0, lastDate: b1, rows: rows2 });
    })().catch(e => setCum({ error: String(e) }));
  }, []);

  useEffect(() => {
    supabase.from("recon_daily").select("*").order("recon_date", { ascending: false }).limit(180)
      .then(({ data, error }) => {
        setLoaded(true);
        if (error) { setErr(error.message); return; }
        const list = data || [];
        setDays(list);
        setDay(d => d || (list.length ? list[0].recon_date : ""));
      });
  }, []);

  useEffect(() => {
    if (!day) { setRows([]); return; }
    supabase.from("stock_recon").select("*").eq("recon_date", day).limit(2000)
      .then(({ data, error }) => {
        if (error) { setErr(error.message); setRows([]); } else { setErr(""); setRows(data || []); }
      });
  }, [day]);

  const cur = days.find(d => d.recon_date === day) || null;
  const baseline = cur && cur.status === "baseline";
  const bad = rows.filter(r => r.status === "short");
  const inb = rows.filter(r => r.status === "inbound" || r.status === "new");
  const gone = rows.filter(r => r.status === "gone");
  const ok = rows.filter(r => r.status === "ok");
  const show = [...bad, ...inb, ...gone, ...(showOk ? ok : [])];
  const ST = {
    short: ["需核对", C.ref], inbound: ["有入库", C.watch], new: ["新入库", C.watch],
    ok: ["一致", C.faint], gone: ["已下架", C.sub],
  };
  const dnum = (v) => (v === null || v === undefined || v === "") ? "—" : v;
  const sgn = (v) => (v === null || v === undefined) ? "—" : (Number(v) > 0 ? "+" + v : String(v));
  const R_GRID = "118px minmax(150px, 2fr) 56px 56px 56px 56px 62px 56px 66px minmax(150px, 1.6fr)";
  const card = (label, val, color, tip) => (
    <div title={tip || ""} style={{ background: C.panel2, border: `1px solid ${C.line}`, borderRadius: 8, padding: "8px 14px", minWidth: 96 }}>
      <div style={{ fontSize: 10, color: C.faint, marginBottom: 2 }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 700, color: color || C.ink }}>{val}</div>
    </div>
  );

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14, flexWrap: "wrap" }}>
        <div style={{ fontSize: 14, fontWeight: 700 }}>库存对账</div>
        <span style={{ fontSize: 12, color: C.sub }}>日期:</span>
        <select value={day} onChange={e => setDay(e.target.value)}
          style={{ padding: "5px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12 }}>
          {days.length === 0 && <option value="">暂无数据</option>}
          {days.map(d => (
            <option key={d.recon_date} value={d.recon_date}>
              {d.recon_date}{d.status === "baseline" ? "（基线）" : (Number(d.diff_sku || 0) > 0 ? `（${d.diff_sku} 项待核）` : "（一致）")}
            </option>
          ))}
        </select>
        {cur && !baseline && (
          <span style={{ fontSize: 12, fontWeight: 700, padding: "4px 12px", borderRadius: 6,
            color: bad.length ? C.ref : C.brand,
            background: bad.length ? "rgba(226,86,76,.12)" : "rgba(77,182,164,.12)",
            border: `1px solid ${bad.length ? C.ref : C.brand}` }}>
            {bad.length ? `需核对 ${bad.length} 项` : "当天账实相符"}
          </span>
        )}
        {cur && <span style={{ fontSize: 11, color: C.faint }}>快照 {String(cur.window_to || "").slice(0, 16).replace("T", " ")} UTC</span>}
      </div>

      {err && <div style={{ background: C.refBg, border: `1px solid ${C.ref}`, borderRadius: 8, padding: 10, color: C.ref, fontSize: 12, marginBottom: 12 }}>{err}</div>}

      {cur && baseline && (
        <div style={{ background: C.panel, border: `1px dashed ${C.line}`, borderRadius: 10, padding: 20, color: C.sub, fontSize: 13, lineHeight: 1.9, marginBottom: 12 }}>
          这一天是<b style={{ color: C.ink }}>库存基线</b>（第一次抓快照），没有前一天可比，所以不产出核对结果。<br />
          从<b style={{ color: C.ink }}>次日</b>起，每天会自动比对「库存减少」与「当天订单件数」，结果出现在这里。
        </div>
      )}

      {cur && !baseline && (
        <>
          <div style={{ display: "flex", gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
            {card("可卖量减少", cur.decrease_sum, C.ink, "当天可用库存的净减少件数")}
            {card("订单出单", cur.order_sum, C.ink, "核对窗口内 FBC 有效订单件数")}
            {card("入库/退货回仓", cur.inbound_sum || 0, C.watch, "库存净增的件数，抵消了减少")}
            {card("差异", cur.diff_sum, bad.length ? C.ref : C.brand, "减少 − 订单；为 0 即账实相符")}
            {cur.decrease_total !== null && cur.decrease_total !== undefined ? card("总在库减少", cur.decrease_total, C.sub, "含占用/锁/退货等状态，不含已移出；出库才减，滞后 1-3 天") : null}
            {retStat && retStat.qty > 0 ? card("退货在仓", retStat.qty, C.watch, `${retStat.date} 客户已退回待质检（库存侧 qty_return），勾稽时作独立变量单列`) : null}
            {card("SKU 数", cur.sku_total, C.sub, "当天在库 SKU 总数")}
          </div>
          {cur.detail && (
            <div style={{ background: C.panel2, border: `1px solid ${C.line}`, borderRadius: 8,
              padding: "9px 13px", marginBottom: 10, fontSize: 12, color: C.ink, lineHeight: 1.7 }}>
              <span style={{ color: C.faint, marginRight: 8 }}>勾稽</span>{cur.detail}
            </div>
          )}
          <div style={{ fontSize: 11, color: C.faint, marginBottom: 10, lineHeight: 1.7 }}>
            判定规则：<span style={{ color: C.brand }}>可卖量减少 = 订单件数</span> → 一致 ｜
            <span style={{ color: C.watch }}> 少减</span> → 有入库补货或退货回仓（正常，已单列）｜
            <span style={{ color: C.ref }}> 多减</span> → 丢件/盘亏/未记录出库，需人工核对<br />
            实物勾稽（总在库口径）：已出库 ＋ 退款已发货 － 库存减少 － 退货回仓 ＝ 补货净入库；算出负数即缺口
          </div>

          <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 10, overflow: "hidden" }}>
            <div style={{ display: "grid", gridTemplateColumns: R_GRID, background: "#1f3a68", fontSize: 10, color: "#fff", fontWeight: 600 }}>
              {["SKU", "品名", "上次", "本次", "减少", "订单", "差异", "入库", "状态", "说明"].map((h, i) => (
                <div key={h} style={{ padding: "7px 6px", borderRight: i < 9 ? "1px solid #2a4a78" : "none", whiteSpace: "nowrap" }}>{h}</div>
              ))}
            </div>
            {show.map((r, i) => {
              const [txt, col] = ST[r.status] || ["—", C.sub];
              return (
                <div key={r.sku} style={{ display: "grid", gridTemplateColumns: R_GRID, fontSize: 11,
                  borderTop: `1px solid ${C.line}`, background: r.status === "short" ? C.refBg : (i % 2 ? C.bg : "transparent"),
                  boxShadow: r.status === "short" ? `inset 3px 0 0 ${C.ref}` : "none" }}>
                  <div style={{ padding: "6px", borderRight: `1px solid ${C.line}`, fontFamily: "monospace", fontSize: 10 }}>{r.sku}</div>
                  <div title={r.product_name || ""} style={{ padding: "6px", borderRight: `1px solid ${C.line}`, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.product_name || "—"}</div>
                  <div style={{ padding: "6px", borderRight: `1px solid ${C.line}`, textAlign: "right", color: C.sub }}>{dnum(r.prev_qty)}</div>
                  <div style={{ padding: "6px", borderRight: `1px solid ${C.line}`, textAlign: "right" }}>{dnum(r.curr_qty)}</div>
                  <div style={{ padding: "6px", borderRight: `1px solid ${C.line}`, textAlign: "right" }}>{dnum(r.decrease_qty)}</div>
                  <div style={{ padding: "6px", borderRight: `1px solid ${C.line}`, textAlign: "right" }}>{dnum(r.order_qty)}</div>
                  <div style={{ padding: "6px", borderRight: `1px solid ${C.line}`, textAlign: "right", fontWeight: 700, color: Number(r.diff_qty) ? col : C.faint }}>{sgn(r.diff_qty)}</div>
                  <div style={{ padding: "6px", borderRight: `1px solid ${C.line}`, textAlign: "right", color: C.watch }}>{Number(r.inbound_qty) ? "+" + r.inbound_qty : "—"}</div>
                  <div style={{ padding: "6px", borderRight: `1px solid ${C.line}`, color: col, whiteSpace: "nowrap" }}>{txt}</div>
                  <div title={r.note || ""} style={{ padding: "6px", color: C.sub, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.note || "—"}</div>
                </div>
              );
            })}
            {ok.length > 0 && (
              <div onClick={() => setShowOk(v => !v)}
                style={{ padding: "8px 10px", borderTop: `1px solid ${C.line}`, background: C.panel2, fontSize: 11, color: C.sub, cursor: "pointer" }}>
                {showOk ? "▾" : "▸"} 一致 {ok.length} 个 SKU（点击{showOk ? "收起" : "展开"}）
              </div>
            )}
          </div>
        </>
      )}

      {/* ── 期初批核实（累计口径）：期初 − 累计出单 = 应有，对不上就是仓内损耗 ── */}
      {cum && !cum.error && !cum.empty && (
        <div style={{ marginTop: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8, flexWrap: "wrap" }}>
            <div onClick={() => setCumOpen(v => !v)} style={{ fontSize: 13, fontWeight: 700, cursor: "pointer", color: C.ink }}>
              {cumOpen ? "▾" : "▸"} 期初批核实 · 累计
            </div>
            <span style={{ fontSize: 11, color: C.faint }}>
              {cum.baseDate} → {cum.lastDate}　（系统上线时库存整体视为期初一批，之后每天核一次）
            </span>
            {(() => {
              const lb = (cum.rows || []).filter(r => r.status === "loss");
              return lb.length
                ? <span style={{ fontSize: 11, fontWeight: 700, padding: "3px 10px", borderRadius: 6, color: C.ref, background: "rgba(226,86,76,.12)", border: `1px solid ${C.ref}` }}>仓内损耗 {lb.length} 项</span>
                : <span style={{ fontSize: 11, fontWeight: 700, padding: "3px 10px", borderRadius: 6, color: C.brand, background: "rgba(77,182,164,.12)", border: `1px solid ${C.brand}` }}>累计账实相符</span>;
            })()}
          </div>

          {cum.single && (
            <div style={{ background: C.panel, border: `1px dashed ${C.line}`, borderRadius: 10, padding: 16, color: C.sub, fontSize: 12, lineHeight: 1.8 }}>
              目前只有一天快照（{cum.baseDate}），明天起这里会出现累计核实结果。
            </div>
          )}

          {cumOpen && !cum.single && (() => {
            const rs = cum.rows || [];
            const sum = (k) => rs.reduce((a, r) => a + Number(r[k] || 0), 0);
            const badRows = rs.filter(r => r.status !== "ok");
            const okRows = rs.filter(r => r.status === "ok");
            const CG = "112px minmax(150px,2fr) 56px 70px 56px 56px 56px 96px";
            const st = (r) => r.status === "loss" ? ["少货·仓损", C.ref] : (r.status === "inbound" ? ["多货·未记入库", C.watch] : ["一致", C.faint]);
            return (
              <>
                <div style={{ display: "flex", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
                  {card("期初件数", sum("base"), C.ink, `${cum.baseDate} 快照可用库存合计`)}
                  {card("累计出单", sum("sold"), C.ink, `${cum.baseDate} 之后到 ${cum.lastDate} 的 FBC 出单件数`)}
                  {card("累计入库", sum("inb"), C.watch, "期间补货到仓 / 退货回仓的件数")}
                  {card("应有剩余", sum("should"), C.ink, "期初 − 累计出单 + 累计入库")}
                  {card("实际库存", sum("actual"), C.ink, `${cum.lastDate} 快照可用库存合计`)}
                  {card("差异", sum("diff"), sum("diff") === 0 ? C.brand : C.ref, "应有 − 实际；0 即账实相符，正数=少货")}
                  {card("SKU 数", rs.length, C.sub, "在期初或今天出现的 SKU")}
                </div>
                <div style={{ fontSize: 11, color: C.faint, marginBottom: 8, lineHeight: 1.7 }}>
                  规则：<span style={{ color: C.ink }}>期初 − 累计出单 + 累计入库 = 应有剩余</span>。
                  <span style={{ color: C.ref }}> 应有 &gt; 实际</span> → 少货（丢件 / 盘亏 / 未记录出库），需雪梅核对；
                  <span style={{ color: C.watch }}> 应有 &lt; 实际</span> → 多货（有入库没记进对账表）。
                  补货到仓后，这里按批次拆开逐批核。
                </div>
                <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 10, overflow: "hidden" }}>
                  <div style={{ display: "grid", gridTemplateColumns: CG, background: "#1f3a68", fontSize: 10, color: "#fff", fontWeight: 600 }}>
                    {["SKU", "品名", "期初", "累计出单", "应有", "实际", "差异", "状态"].map((h, i) => (
                      <div key={h} style={{ padding: "7px 6px", borderRight: i < 7 ? "1px solid #2a4a78" : "none", whiteSpace: "nowrap" }}>{h}</div>
                    ))}
                  </div>
                  {[...badRows, ...(cumOpen ? okRows : [])].map((r, i) => {
                    const [txt, col] = st(r);
                    return (
                      <div key={r.sku} style={{ display: "grid", gridTemplateColumns: CG, fontSize: 11, borderTop: `1px solid ${C.line}`,
                        background: r.status === "loss" ? C.refBg : (i % 2 ? C.bg : "transparent"),
                        boxShadow: r.status === "loss" ? `inset 3px 0 0 ${C.ref}` : "none" }}>
                        <div style={{ padding: "6px", borderRight: `1px solid ${C.line}`, fontFamily: "monospace", fontSize: 10 }}>{r.sku}</div>
                        <div title={r.name || ""} style={{ padding: "6px", borderRight: `1px solid ${C.line}`, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.name || "—"}</div>
                        <div style={{ padding: "6px", borderRight: `1px solid ${C.line}`, textAlign: "right", color: C.sub }}>{r.base}</div>
                        <div style={{ padding: "6px", borderRight: `1px solid ${C.line}`, textAlign: "right" }}>{r.sold || "—"}</div>
                        <div style={{ padding: "6px", borderRight: `1px solid ${C.line}`, textAlign: "right" }}>{r.should}</div>
                        <div style={{ padding: "6px", borderRight: `1px solid ${C.line}`, textAlign: "right" }}>{r.actual}</div>
                        <div style={{ padding: "6px", borderRight: `1px solid ${C.line}`, textAlign: "right", fontWeight: 700, color: r.diff ? col : C.faint }}>{r.diff > 0 ? "+" + r.diff : r.diff}</div>
                        <div style={{ padding: "6px", color: col, whiteSpace: "nowrap" }}>{txt}</div>
                      </div>
                    );
                  })}
                  {badRows.length === 0 && (
                    <div style={{ padding: "8px 10px", borderTop: `1px solid ${C.line}`, background: C.panel2, fontSize: 11, color: C.brand }}>
                      全部 {rs.length} 个 SKU 累计账实相符。
                    </div>
                  )}
                </div>
              </>
            );
          })()}
        </div>
      )}

      {loaded && days.length === 0 && !err && (
        <div style={{ background: C.panel, border: `1px dashed ${C.line}`, borderRadius: 10, padding: 40, textAlign: "center", color: C.faint, fontSize: 13, lineHeight: 1.9 }}>
          还没有对账记录。<br />
          <span style={{ fontSize: 12 }}>每日 10:00 自动跑（任务 Kinzon-Cdiscount-DailySync）：拉库存 → 存快照 → 对订单 → 出核对结果。</span>
        </div>
      )}

      {role && !["admin", "fr", "cd_procurement", "finance", "cd_supplier", "cd_promotion"].includes(role) && (
        <div style={{ marginTop: 10, fontSize: 11, color: C.faint }}>当前账号为只读角色，如需核对请找 KK。</div>
      )}
    </div>
  );
}

function OpsFee() {
  // 平台维度 (KK 2026-11-25): 亚马逊 = 六店多站点; Cdiscount = 梦想店, 费用口径=回款单服务费;
  // ManoMano = 只有一个店, 店名「飞鸟」(与亚马逊那家飞鸟同名, 是两个平台的同名店)
  const PLAT_SITES = { amazon: OPS_SITES, cdiscount: ["CDiscount France"], manomano: ["ManoMano FR"] };
  const PLAT_STORES_OPS = { amazon: ALL_STORES, cdiscount: ["梦想"], manomano: ["飞鸟"] };
  const [plat, setPlat] = useState("amazon");
  const SITES = PLAT_SITES[plat] || OPS_SITES;
  const MONTHLY_SITE = OPS_MONTHLY_SITE;
  const MONTHLY_CATS = OPS_MONTHLY_CATS;
  // Cdiscount 费用名目按 CD 实际账单科目列（不套亚马逊）— KK 2026-11-26
  // 来源：回款单 API(servicesAmount / securityDepositAmount) + CD 结算单(Facture)实际扣费科目
  const CATS = plat === "amazon" ? OPS_CATS
    : plat === "cdiscount" ? OPS_CATS_CD
      : [FREIGHT, "平台服务费", "广告", "仓储", "长期仓储", "服务订阅", "店铺月租", "入库费用", "弃置费用", "生产者延伸费", "优惠券"];
  // 类目列宽只对 CD 加宽（法语科目名较长）；亚马逊 / ManoMano 保持原 250px，不动它们
  const CATW = plat === "cdiscount" ? 300 : 250;
  const CAT_MINW = plat === "cdiscount" ? 1470 : 1420;
  const cur = new Date();
  const YEARS = Array.from({ length: 6 }, (_, i) => cur.getFullYear() - 3 + i);   // 前3年 ~ 后2年
  const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"));
  const [month, setMonth] = useState(`${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}-01`);
  const [rows, setRows] = useState([]);
  const [filterStore, setFilterStore] = useState("飞鸟");                  // "" = 全部店铺汇总(只读)
  const [storeOpts, setStoreOpts] = useState(PLAT_STORES_OPS.amazon);
  const [loaded, setLoaded] = useState(false);
  const [opsRole, setOpsRole] = useState(null);
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data && data.user) setOpsRole(getUserRole(data.user.email || ""));
    });
  }, []);
  // 可录入: admin + 成都·供应链 + 成都·采购(黄丹) + 财务专员 + 成都·推广(诗琪, 2026-10-20)
  const canEdit = opsRole === "admin" || opsRole === "cd_supplier" || opsRole === "cd_procurement" || opsRole === "finance" || opsRole === "cd_promotion";
  // 数据按角色收窄: 黄丹(采购)只看三家 — 2026-09-18 KK 定
  const myStores = (opsRole && ROLE_STORES[opsRole]) || null;
  const load = () => {
    let q = supabase.from("opsfee_monthly").select("*").eq("month", month).eq("platform", plat).order("site, category");
    if (myStores) q = q.in("store", myStores);
    q.then(({ data, error }) => {
        if (error) { alert("读取失败(请先建表 opsfee_monthly): " + error.message); setRows([]); return; }
        setRows(data || []); setLoaded(true);
        // 店铺清单按平台给: 亚马逊六店(收窄角色只给三家) / Cdiscount=梦想 / ManoMano=飞鸟
        const base = PLAT_STORES_OPS[plat] || ALL_STORES;
        setStoreOpts(() => (myStores ? base.filter(s => myStores.includes(s)) : base.slice()));
      });
  };
  // 角色取回后才拉数 (黄丹只取三家, 不闪现其他店) — KK 2026-09-18
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (opsRole) load(); }, [month, opsRole, plat]);
  // 不选店铺 = 全部店铺汇总(只读); 选店铺 = 该店铺数据(单元格直接输入)
  const getVal = (site, category) => {
    const m = rows.filter(x => x.site === site && x.category === category);
    if (!filterStore) return m.reduce((s, x) => s + Number(x.amount || 0), 0);
    const r = m.find(x => x.store === filterStore);
    return r ? Number(r.amount || 0) : 0;
  };
  const isMonthly = (cat) => MONTHLY_CATS[cat] !== undefined;
  // 月固定费用取值: 有记录用记录, 没记录用默认值 (每店铺每月一份)
  const monthlyVal = (cat) => {
    const rs = rows.filter(x => x.category === cat && x.site === MONTHLY_SITE);
    if (!filterStore) return rs.length ? rs.reduce((s, x) => s + Number(x.amount || 0), 0) : MONTHLY_CATS[cat];
    const r = rs.find(x => x.store === filterStore);
    return r ? Number(r.amount || 0) : MONTHLY_CATS[cat];
  };
  const total = (category) => isMonthly(category) ? monthlyVal(category) : SITES.reduce((s, site) => s + getVal(site, category), 0);
  const SITE_CATS = CATS.filter(c => !isMonthly(c));        // 参加站点合计的类别
  const totalSite = (site) => SITE_CATS.reduce((s, cat) => s + getVal(site, cat), 0);
  // —— 币种核算 ——
  // 站点里录的都是欧元(€); 网络IP费用等"月固定"类别直接是人民币(¥), 不参与汇率折算
  // 汇率按「月」各自记录 (表 fx_rates) 且改动需密码: 见 <RateField />
  const [rate, setRate] = useState(8.0);
  const canEditRate = ["admin", "fr", "cd_procurement", "finance"].includes(opsRole);
  const eurTotal = SITE_CATS.reduce((s, c) => s + total(c), 0);                   // 欧元合计
  const monthlyRmb = CATS.filter(isMonthly).reduce((s, c) => s + monthlyVal(c), 0); // 月固定(人民币)小计
  const rmbTotal = eurTotal * rate + monthlyRmb;                                  // 月度核算费用(¥)
  const toRmb = (cat) => isMonthly(cat) ? monthlyVal(cat) : total(cat) * rate;
  const canEditCell = canEdit && !!filterStore;      // 汇总视图只读, 选店铺后直接录入
  const OPS_PWD = "852963";                          // 批量提交时的二次校验密码 (防手误误改)
  // 规则 (2026-09-14 KK 定):
  //   单项改动 → 4 秒后自动落库, 不弹框不输密码
  //   多项改动 → 底部浮条「确认提交」→ 一次性输密码校验 → 一起落库
  const [drafts, setDrafts] = useState({});          // 正在输入的值 (key = site|category)
  const [pendingMap, setPendingMap] = useState({});  // 待落库改动 key → { site, category, amount, oldV, existingId, store }
  const [pwdOpen, setPwdOpen] = useState(false);
  const [pwd, setPwd] = useState("");
  const [pwdErr, setPwdErr] = useState("");
  const pendingList = Object.values(pendingMap);
  const pendingCount = pendingList.length;
  const setDraft = (site, category, v) => setDrafts(p => ({ ...p, [`${site}|${category}`]: v }));
  const clearDraft = (site, category) => setDrafts(p => { const n = { ...p }; delete n[`${site}|${category}`]; return n; });
  const dropPending = (keys) => setPendingMap(p => { const n = { ...p }; keys.forEach(k => delete n[k]); return n; });
  // 失焦/回车 → 记入待提交队列 (不立刻写库)
  const requestCell = (site, category) => {
    const key = `${site}|${category}`;
    const raw = drafts[key];
    if (raw === undefined || !canEditCell) return;
    const existing = rows.find(x => x.site === site && x.category === category && x.store === filterStore);
    const oldV = existing ? Number(existing.amount || 0) : 0;
    const amount = raw.trim() === "" ? 0 : Number(raw);
    if (isNaN(amount)) { alert("金额必须是数字"); setDraft(site, category, oldV ? String(oldV) : ""); return; }
    if (existing && oldV === amount) { clearDraft(site, category); dropPending([key]); return; }   // 值没变
    if (!existing && raw.trim() === "") { clearDraft(site, category); dropPending([key]); return; } // 空值新建
    setPendingMap(p => ({ ...p, [key]: { key, site, category, amount, oldV, existingId: existing ? existing.id : null, store: filterStore, month } }));
  };
  // 真正落库 (单项自动 / 批量密码校验后)
  const writeAll = async () => {
    const list = Object.values(pendingMap);
    if (!list.length) return;
    const done = [], added = [];
    let errMsg = "";
    for (const it of list) {
      if (it.existingId) {
        const { error } = await supabase.from("opsfee_monthly").update({ amount: it.amount }).eq("id", it.existingId);
        if (error) { errMsg = error.message; continue; }
        done.push(it);
      } else {
        const { data, error } = await supabase.from("opsfee_monthly")
          .insert({ month: it.month || month, platform: plat, store: it.store, site: it.site, category: it.category, amount: it.amount }).select().single();
        if (error) { errMsg = error.message; continue; }
        if (data) added.push(data);
        done.push(it);
      }
    }
    if (done.length) {
      const upd = {};
      done.forEach(o => { if (o.existingId) upd[o.existingId] = o.amount; });
      setRows(prev => [...prev.map(r => (r.id in upd ? { ...r, amount: upd[r.id] } : r)), ...added]);
      setDrafts(p => { const n = { ...p }; done.forEach(o => delete n[`${o.site}|${o.category}`]); return n; });
      dropPending(done.map(o => o.key));
    }
    setPwdOpen(false); setPwd(""); setPwdErr("");
    if (errMsg) alert("部分保存失败: " + errMsg);
  };
  // 切换店铺/月份: 有未提交改动先拦住 (必须先提交或撤销, 不能带着未提交改动跳走)
  useEffect(() => { setDrafts({}); }, [filterStore, month]);
  const guardSwitch = () => {
    const n = pendingCount;
    if (n > 0) {
      alert(`还有 ${n} 项改动未提交。\n请先点底部「确认提交」输密码写入数据库, 或点「撤销全部」放弃改动。`);
      return false;
    }
    return true;
  };
  const submitAll = () => {
    if (!pendingCount) return;
    setPwd(""); setPwdErr(""); setPwdOpen(true);            // 不论改 1 项还是多项, 提交都要输密码
  };
  const confirmBatch = () => {
    if (pwd.trim() !== OPS_PWD) { setPwdErr("密码不正确, 请重新输入"); return; }
    writeAll();
  };
  const discardAll = () => { setPendingMap({}); setDrafts({}); setPwdOpen(false); setPwd(""); setPwdErr(""); };

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>店铺运维费用</div>
          <div style={{ fontSize: 12, color: C.sub, marginTop: 3 }}>
            月份 × 店铺 × 站点 × 费用类别 · 站点金额=欧元 € · 网络IP等月固定=人民币 ¥ · 右侧自动折算人民币 · 改完点底部「确认提交」输密码入库 · {
              !canEdit ? "只读"
                : filterStore ? `当前店铺「${filterStore}」可直接录`
                  : "全部店铺汇总(只读) · 选一个店铺即可录入"
            }
          </div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: 12, color: C.sub }}>平台:</span>
          <select value={plat} onChange={e => {
              if (!guardSwitch()) return;
              const np = e.target.value;
              setPlat(np);
              const first = (PLAT_STORES_OPS[np] || [])[0] || "";
              setFilterStore(first);
            }}
            style={{ padding: "5px 10px", background: C.bg, border: `1px solid ${plat !== "amazon" ? C.brand : C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, fontWeight: plat !== "amazon" ? 700 : 400 }}>
            <option value="amazon">亚马逊</option>
            <option value="cdiscount">Cdiscount</option>
            <option value="manomano">ManoMano</option>
          </select>
          <span style={{ fontSize: 12, color: C.sub }}>店铺:</span>
          <select value={filterStore} onChange={e => { if (!guardSwitch()) return; setFilterStore(e.target.value); }}
            style={{ padding: "5px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12 }}>
            <option value="">全部店铺(汇总)</option>
            {storeOpts.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <span style={{ fontSize: 12, color: C.sub }}>月份:</span>
          <select value={month.slice(0, 4)} onChange={e => { if (!guardSwitch()) return; setMonth(`${e.target.value}-${month.slice(5, 7)}-01`); }}
            style={{ padding: "5px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12 }}>
            {YEARS.map(y => <option key={y} value={String(y)}>{y}年</option>)}
          </select>
          <select value={month.slice(5, 7)} onChange={e => { if (!guardSwitch()) return; setMonth(`${month.slice(0, 4)}-${e.target.value}-01`); }}
            style={{ padding: "5px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12 }}>
            {MONTHS.map(m => <option key={m} value={m}>{Number(m)}月</option>)}
          </select>
          <RateField month={month} canEdit={canEditRate} pwd={OPS_PWD} onRate={setRate} />
        </div>
      </div>
      {!loaded && <div style={{ padding: 30, textAlign: "center", color: C.faint }}>加载中…</div>}
      {loaded && (
        <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, overflow: "auto" }}>
          <div style={{ minWidth: CAT_MINW }}>
            <div style={{ display: "grid", gridTemplateColumns: `${CATW}px repeat(${SITES.length}, 110px) 130px 130px`, background: "#1f3a68", fontSize: 12, color: "#fff", fontWeight: 600 }}>
              <div style={{ padding: "10px 12px", borderRight: `1px solid #2a4a78` }}>
                {month.slice(0, 7)} · {filterStore || "全部店铺"}
              </div>
              {SITES.map(s => <div key={s} style={{ padding: "10px 8px", textAlign: "right", borderRight: `1px solid #2a4a78` }}>{s}</div>)}
              <div style={{ padding: "10px 12px", textAlign: "right", borderRight: `1px solid #2a4a78` }}>合计 €</div>
              <div style={{ padding: "10px 12px", textAlign: "right" }}>折算人民币 ¥</div>
            </div>
            {CATS.map(cat => (
              isMonthly(cat) ? (() => {                       // 月固定费用行: 不区分站点, 只在合计列录入
                const v = monthlyVal(cat);
                const k = `${MONTHLY_SITE}|${cat}`;
                return (
                  <div key={cat} style={{ display: "grid", gridTemplateColumns: `${CATW}px repeat(${SITES.length}, 110px) 130px 130px`, borderTop: `1px solid ${C.line}`, fontSize: 12, background: "rgba(127,119,221,.10)" }}>
                    <div style={{ padding: "10px 12px", fontWeight: 600, color: C.ink }}>
                      {cat}
                      <span style={{ marginLeft: 6, fontSize: 10, color: "#5b4bbf", border: "1px solid #534AB7", background: "rgba(127,119,221,.18)", borderRadius: 4, padding: "1px 5px" }}>月固定 · 不分国家</span>
                    </div>
                    {SITES.map(site => (
                      <div key={site} style={{ padding: "8px 10px", textAlign: "right", color: C.faint }}>—</div>
                    ))}
                    <div style={{ padding: "8px 12px", textAlign: "right", color: C.faint }}>—</div>
                    <div style={{ padding: "3px 8px" }}>
                      {canEditCell ? (
                        <input
                          value={drafts[k] !== undefined ? drafts[k] : (v ? String(v) : "")}
                          onChange={e => setDraft(MONTHLY_SITE, cat, e.target.value)}
                          onFocus={e => e.target.select()}
                          onBlur={() => requestCell(MONTHLY_SITE, cat)}
                          onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
                          placeholder="—" inputMode="decimal" title="人民币金额 (¥)"
                          style={{ width: "100%", padding: "5px 8px", textAlign: "right", background: pendingMap[k] ? "#b0741420" : C.bg, border: `1px solid ${pendingMap[k] ? "#b07414" : C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, fontWeight: 600, outline: "none" }} />
                      ) : (
                        <div style={{ padding: "5px 4px", textAlign: "right", fontWeight: 700, color: v ? C.ink : C.faint }}>{v ? v.toFixed(2) : "—"}</div>
                      )}
                    </div>
                  </div>
                );
              })() : (
              <div key={cat} style={{ display: "grid", gridTemplateColumns: `${CATW}px repeat(${SITES.length}, 110px) 130px 130px`, borderTop: `1px solid ${C.line}`, fontSize: 12 }}>
                <div style={{ padding: "10px 12px", fontWeight: 600, color: C.ink, background: C.bg }}>
                  {cat}
                  {plat === "cdiscount" && OPS_CD_HINT[cat] && (
                    <span title={`账单科目：${OPS_CD_HINT[cat]}`} style={{ marginLeft: 6, fontSize: 10, color: C.faint, fontWeight: 500 }}>{OPS_CD_HINT[cat]}</span>
                  )}
                  {plat === "cdiscount" && OPS_CD_ORDER_CATS.includes(cat) && (
                    <span title="订单明细页有逐单的佣金/FBC/环保细分列（只展示、不参与核算）。新口径下（KK 2026-12-12）本页全部类目整块直接扣，这一类也照常计入"
                      style={{ marginLeft: 6, fontSize: 10, color: "#b07414", border: "1px solid #b07414", borderRadius: 4, padding: "1px 5px", fontWeight: 500 }}>订单级</span>
                  )}
                </div>
                {SITES.map(site => {
                  const v = getVal(site, cat);
                  const hasFreight = plat === "manomano" && cat === FREIGHT && rows.some(r=>r.site===site && r.category===cat && (!filterStore || r.store===filterStore) && r.amount!=null);
                  const k = `${site}|${cat}`;
                  if (!canEditCell) {                       // 汇总视图 / 无权限 → 纯文本
                    return (
                      <div key={site} style={{ padding: "8px 10px", textAlign: "right", fontWeight: v ? 600 : 400, color: v ? C.ink : C.faint }}>
                        {v || hasFreight ? v.toFixed(2) : "—"}
                      </div>
                    );
                  }
                  return (
                    <div key={site} style={{ padding: "3px 5px" }}>
                      <input
                        value={drafts[k] !== undefined ? drafts[k] : (v || hasFreight ? String(v) : "")}
                        onChange={e => setDraft(site, cat, e.target.value)}
                        onFocus={e => e.target.select()}
                        onBlur={() => requestCell(site, cat)}
                        onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
                        placeholder="—" inputMode="decimal"
                        style={{ width: "100%", padding: "5px 8px", textAlign: "right", background: pendingMap[k] ? "#b0741420" : C.bg, border: `1px solid ${pendingMap[k] ? "#b07414" : C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, fontWeight: v ? 600 : 400, outline: "none" }} />
                    </div>
                  );
                })}
                <div style={{ padding: "8px 12px", textAlign: "right", fontWeight: 700, color: C.brand, background: C.bg, borderRight: `1px solid ${C.line}` }}>
                  {total(cat).toFixed(2)}
                </div>
                <div style={{ padding: "8px 12px", textAlign: "right", fontWeight: 700, color: "#0f8b7e", background: "rgba(15,110,86,.15)" }}>
                  ¥{toRmb(cat).toFixed(2)}
                </div>
              </div>
              )
            ))}
            <div style={{ display: "grid", gridTemplateColumns: `${CATW}px repeat(${SITES.length}, 110px) 130px 130px`, borderTop: `2px solid ${C.line}`, background: C.bg, fontSize: 12 }}>
              <div style={{ padding: "10px 12px", fontWeight: 700, color: C.brand }}>站点合计</div>
              {SITES.map(site => (
                <div key={site} style={{ padding: "8px 10px", textAlign: "right", fontWeight: 700, color: C.brand }}>
                  {totalSite(site).toFixed(2)}
                </div>
              ))}
              <div style={{ padding: "8px 12px", textAlign: "right", fontWeight: 700, color: C.brand, borderRight: `1px solid ${C.line}` }}>
                {eurTotal.toFixed(2)}
              </div>
              <div style={{ padding: "8px 12px", textAlign: "right", fontWeight: 700, color: "#fff", background: "#0F6E56" }}>
                ¥{rmbTotal.toFixed(2)}
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: `${CATW}px repeat(${SITES.length}, 110px) 130px 130px`, borderTop: `1px solid ${C.line}`, background: C.panel, fontSize: 11 }}>
              <div style={{ padding: "8px 12px", color: C.faint }}>说明</div>
              <div style={{ gridColumn: `span ${SITES.length + 1}`, padding: "8px 12px", color: C.faint }}>
                站点金额均为欧元(€) · 本月汇率 €→¥ = {rate} · 月度核算费用 ¥ = (欧元合计 {eurTotal.toFixed(2)} × {rate}) + 网络IP等月固定 ¥{monthlyRmb.toFixed(2)}
              </div>
              <div style={{ padding: "8px 12px", textAlign: "right", fontWeight: 700, color: "#0f8b7e" }}>¥{rmbTotal.toFixed(2)}</div>
            </div>
          </div>
        </div>
      )}

      {/* 待提交浮条: 改动只缓存在页面, 点确认提交才输密码一次性入库 */}
      {pendingCount > 0 && !pwdOpen && (
        <div style={{ position: "fixed", left: "50%", transform: "translateX(-50%)", bottom: 26, zIndex: 110, background: C.panel, border: `1px solid #b07414`, boxShadow: "0 10px 30px rgba(0,0,0,.28)", borderRadius: 10, padding: "10px 16px", display: "flex", alignItems: "center", gap: 14 }}>
          <span style={{ fontSize: 12, color: C.ink }}>
            本次已改 <b style={{ color: C.brand, fontSize: 14 }}>{pendingCount}</b> 项 · 尚未入库, 点右侧确认提交(需密码)
          </span>
          <button onClick={discardAll} style={{ padding: "6px 12px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 6, fontSize: 12, cursor: "pointer" }}>撤销全部</button>
          <button onClick={submitAll} style={{ padding: "6px 16px", background: C.brand, color: "#fff", border: "none", borderRadius: 6, fontSize: 12, cursor: "pointer", fontWeight: 600 }}>确认提交</button>
        </div>
      )}

      {/* 提交确认框: 列出全部改动 + 输密码 852963 */}
      {pwdOpen && (
        <div onClick={() => { setPwdOpen(false); setPwd(""); setPwdErr(""); }} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 120 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 22, width: 460, maxHeight: "80vh", overflow: "auto" }}>
            <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>确认提交 {pendingCount} 项改动</div>
            <div style={{ fontSize: 11, color: C.faint, marginBottom: 14 }}>核对无误后输入密码, 一次性写入数据库</div>
            <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, padding: "8px 12px", fontSize: 12, marginBottom: 14 }}>
              <div style={{ display: "flex", color: C.sub, fontSize: 11, paddingBottom: 6, borderBottom: `1px solid ${C.line}` }}>
                <span style={{ width: 100 }}>费用类别</span>
                <span style={{ width: 70 }}>站点</span>
                <span style={{ flex: 1, textAlign: "right" }}>原值 → 新值</span>
              </div>
              {pendingList.map(it => (
                <div key={it.key} style={{ display: "flex", alignItems: "center", padding: "5px 0", borderBottom: `1px solid ${C.line}` }}>
                  <span style={{ width: 100, color: C.ink }}>{it.category}</span>
                  <span style={{ width: 70, color: C.sub }}>{it.site}</span>
                  <span style={{ flex: 1, textAlign: "right" }}>
                    <span style={{ color: C.faint }}>{it.oldV ? it.oldV.toFixed(2) : "—"}</span>
                    <span style={{ margin: "0 6px", color: C.faint }}>→</span>
                    <span style={{ color: C.brand, fontWeight: 700 }}>{it.amount.toFixed(2)} €</span>
                  </span>
                </div>
              ))}
            </div>
            <div style={{ fontSize: 11, color: C.sub, marginBottom: 4 }}>确认密码</div>
            <input type="password" value={pwd} autoFocus
              onChange={e => { setPwd(e.target.value); setPwdErr(""); }}
              onKeyDown={e => { if (e.key === "Enter") confirmBatch(); if (e.key === "Escape") { setPwdOpen(false); setPwd(""); setPwdErr(""); } }}
              placeholder="输入密码"
              style={{ width: "100%", padding: "9px 12px", background: C.bg, border: `1px solid ${pwdErr ? "#b8433a" : C.line}`, borderRadius: 6, color: C.ink, fontSize: 14, marginBottom: 6 }} />
            {pwdErr && <div style={{ fontSize: 11, color: "#b8433a", marginBottom: 6 }}>{pwdErr}</div>}
            <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
              <button onClick={() => { setPwdOpen(false); setPwd(""); setPwdErr(""); }} style={{ flex: 1, padding: "9px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 13, cursor: "pointer" }}>返回继续改</button>
              <button onClick={confirmBatch} style={{ flex: 1, padding: "9px", background: C.brand, color: "#fff", border: "none", borderRadius: 8, fontSize: 13, cursor: "pointer", fontWeight: 600 }}>确认提交</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------- 店铺月度核算 ----------------
// 口径 (KK 2026-09-16 定):
//   单位 = 人民币 ¥; 每个月独立一张表 (顶部选月份)
//   各项成本 = 店铺运维费用 (自动: 欧元合计 × 汇率 + 月固定¥)
//   人工 = 直接取人力系统(锁定只读); 场地 / 其他 = 手工录入 (表 store_monthly_costs) — KK 2026-09-27
//   店铺利润 = 收入 − 各项成本 − 店铺其他费用 ; 净利润 = 店铺利润 − 人工 − 场地 − 其他 (自动)
// 录入规则与店铺运维费用一致: 改动先缓存 → 底部「确认提交」→ 输密码 852963 → 一次性入库
// 权限: 管理层 = admin + 法国成员(fr) + 成都采购(黄丹, cd_procurement), 读写都只给这三个角色
function StoreMonthly() {
  const cur = new Date();
  const YEARS = Array.from({ length: 6 }, (_, i) => cur.getFullYear() - 3 + i);
  const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"));
  // —— 三家共享人工/场地 (KK 2026-09-17) ——
  // 飞鸟/野趣/屿阔 三家共用人工+场地: 只在「三家合计」列填一次, 三家合计利润里只扣一次
  // 「其他」(办公室费用明细) 改成自动从「办公室费用明细」Tab 汇总当月 office_expense 合计 (KK 2026-09-17)
  // 注: SHARE_GROUP / ALL_STORES / ROLE_STORES 已提到文件顶部统一定义
  const SHARE_ITEMS = ["人工", "场地", "其他"];   // 其他=办公室费用明细, 三家合并格里只读显示
  const SHARE_STORE = "__shared__";        // 共享费用在 store_monthly_costs 里的存放键 (仅人工/场地写入)
  // 科目 (KK 2026-09-17 定):
  //   店铺利润 = 收入 − 各项成本 − 店铺其他费用
  //   净利润   = 店铺利润 − 人工 − 场地 − 办公室费用明细
  // 注意: k = 数据库里的 item 键(保持不动, 历史数据不丢); l = 显示名
  // 亚马逊 / ManoMano 的科目表（保持不变）
  const ROWS_AMZ = [
    { k: "收入", type: "manual", lockAdmin: true },   // 只有 admin 可改 — KK 2026-09-19
    { k: "各项成本", type: "auto" },
    { k: "店铺其他费用", type: "storeother" },   // 自动汇总 store_other_expense 按店 (KK 2026-09-17 选 A 联动)
    { k: "店铺利润", type: "calc" },
    { k: "人工", type: "manual" },
    { k: "场地", type: "manual" },
    { k: "其他", l: "办公室费用明细", type: "manual" },
    { k: "净利润", type: "net" },
  ];
  // CD（Cdiscount）科目表 —— 二段直减口径（KK 2026-12-12 定版，取消原来的「平台费用差额」轧差行）
  //   ① 取值栏 − 到仓成本 = Σ(明细页「取值栏」×汇率 − 到仓价¥)；退款行收入冲销，只留货损
  //      「取值栏」= 总价 − VAT − 环保金 − 处理费，故意【不扣佣金与 FBC】——
  //      因为 ② 的运维费用账单里已经含了佣金和 FBC，若 ① 先扣一遍就会双扣（2026 年重复约 €8,700）
  //   ② 店铺运维费用 = 当月「运维费用」Tab 该店【全部类目】合计(€) × 汇率 —— 佣金/FBC/仓储/广告/订阅…
  //      一次性整块扣完，不挑科目、不再做「账单 − 订单已扣」轧差
  //   ③ 店铺其他费用 = store_other_expense 按店合计（照例拉进来）
  //   店铺利润 = ① − ② − ③ ；净利润 = 店铺利润 − 人工 − 场地（办公室费用是公司级，只在 amz 扣一次，这里不扣）
  const ROWS_CD = [
    { k: "收入", l: "取值栏 − 到仓成本", type: "gp" },
    { k: "店铺运维费用", type: "cdops" },
    { k: "店铺其他费用", type: "storeother" },
    { k: "店铺利润", type: "calc" },
    { k: "人工", type: "manual" },
    { k: "场地", type: "manual" },
    { k: "其他", l: "办公室费用明细", type: "manual" },
    { k: "净利润", type: "net" },
  ];
  const MANUAL = [...ROWS_AMZ, ...ROWS_CD].filter(r => r.type === "manual").map(r => r.k);
  const PWD = "852963";

  const [month, setMonth] = useState(`${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}-01`);
  // 平台切换（KK 2026-11-30）：amz / CD / Mano 一次看一个平台。
  // 必须分平台 —— ManoMano 的店也叫「飞鸟」，和亚马逊飞鸟同名，混在一列会把两个平台的钱加在一起。
  const [plat, setPlat] = useState("amazon");
  // 汇率按「月」各自记录 (表 fx_rates) 且改动需密码: 见 <RateField />
  const [rate, setRate] = useState(8.0);
  const [opsRows, setOpsRows] = useState([]);       // 店铺运维费用 (当月)
  const [costRows, setCostRows] = useState([]);     // 手工录入 (当月)
  const [officeRows, setOfficeRows] = useState([]); // 办公室费用明细 (当月, 取合计填入「其他」行)
  const [otherRows, setOtherRows] = useState([]);   // 店铺其他费用明细 (当月, 按店汇总填入「店铺其他费用」行)
  const [monthIssue,setMonthIssue]=useState(true);
  const [cdOrders, setCdOrders] = useState([]);     // CD 订单侧当月汇总源数据 (仅 cdiscount 平台加载)
  const [hrLabor, setHrLabor] = useState(null);     // 「人工」= 人力系统当月总人力成本 (直接取数, 锁定不可手填) — KK 2026-09-27
  const [loaded, setLoaded] = useState(false);
  const [role, setRole] = useState(null);
  const [roleReady, setRoleReady] = useState(false);   // 角色未取回前不渲染表格, 防止越权店铺闪现
  // 可见店铺 (按角色收窄) + 平台切换 + 三店共享开关 + 表格模板
  const lockedPlat = !!(role && ROLE_STORES[role]);        // 黄丹(采购)只有三家亚马逊, 锁死 amazon
  const PLAT = lockedPlat ? "amazon" : plat;
  const STORES = (role && ROLE_STORES[role]) || PLAT_ACCOUNTS[PLAT] || ALL_STORES;
  const shareOn = PLAT === "amazon" && SHARE_GROUP.every(s => STORES.includes(s));
  const GRID = `220px repeat(${Math.max(STORES.length, 1)}, minmax(150px, 1fr))`;
  const isCD = PLAT === "cdiscount";
  const mano = PLAT === "manomano";
  const loadToken = useRef(0);
  const [manoError,setManoError] = useState("");
  const getManoOrders = async (start,end) => {
    const data=[];
    for(let offset=0;;offset+=1000) {
      const page=await supabase.from("order_records")
        .select("store,qty,landed_cost,net_revenue,commission_amt,revenue_ht,promo_amt,eco_tax,refund,refund_amt,refund_qty,refund_shipped,refund_saleable,refund_reason,pnl_exclude")
        .eq("platform","manomano").gte("order_date",start).lt("order_date",end)
        .order("id").range(offset,offset+999);
      if(page.error) return page;
      data.push(...page.data);
      if(page.data.length<1000) return {data};
    }
  };
  // ★ 敏感行：人工 / 场地 / 办公室费用明细 / 净利润 —— 只有 admin(KK) 与 黄丹(采购) 可见
  //   KK 2026-11-30 定：黄丹放开（她本来就只有飞鸟/野趣/屿阔三家, 天然只看到三家版本）；
  //   夏蕾 / 诗琪 / 泺伊 看不到，表格止于「店铺利润」。amz / CD / Mano 三个平台同一套规则。
  const SENSITIVE_ROWS = ["人工", "场地", "其他", "净利润"];
  const canSeeSensitive = role === "admin" || role === "cd_procurement";
  // CD 走二段直减科目表（订单预计毛利 / 店铺运维费用 / ...），amz + Mano 走原表 — KK 2026-12-12
  const ROWS_ALL = isCD ? ROWS_CD : mano ? [
    {k:"配送前毛利",type:"manoBase"}, {k:"实付配送费",type:"manoFee"},
    {k:"各项成本",l:"其他运维费用",type:"auto"}, ...ROWS_AMZ.slice(2)
  ] : ROWS_AMZ;
  const ROWS = canSeeSensitive ? ROWS_ALL : ROWS_ALL.filter(r => !SENSITIVE_ROWS.includes(r.k));
  const [drafts, setDrafts] = useState({});
  const [pendingMap, setPendingMap] = useState({});
  const [pwdOpen, setPwdOpen] = useState(false);
  const [pwd, setPwd] = useState("");
  const [pwdErr, setPwdErr] = useState("");
  const pendingCount = Object.keys(pendingMap).length;

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data && data.user) setRole(getUserRole(data.user.email || ""));
    }).catch(() => {}).finally(() => setRoleReady(true));
  }, []);
  // 仅管理层可进页面；页内编辑权 = 只有 admin(KK)
  // 2026-11-30 收紧：人工/场地/办公室/净利润 已收为 admin 专属，黄丹与夏蕾改为只读
  const canEdit = role === "admin";
  // 汇率仍对 黄丹/夏蕾 开放（她们在「运维费用」录账单时要用），不影响敏感行可见性
  const canEditRate = role === "admin" || role === "cd_procurement" || role === "finance";
  // 「收入」只有 admin(KK) 可改, 其他角色一律只读 — KK 2026-09-19 定
  const canEditIncome = role === "admin";

  const load = () => {
    setLoaded(false);
    const [yy, mm] = month.slice(0, 7).split("-").map(Number);
    const offStart = `${month.slice(0, 7)}-01`;
    const offEnd = `${mm === 12 ? yy + 1 : yy}-${String(mm === 12 ? 1 : mm + 1).padStart(2, "0")}-01`;
    // 数据按角色收窄: 黄丹(采购)只取三家的行 (store_monthly_costs 还需带上共享键 __shared__) — KK 2026-09-18
    const sc = (role && ROLE_STORES[role]) || null;
    // 按平台过滤（KK 2026-11-30）：opsfee_monthly / store_monthly_costs / store_other_expense 都带 platform 列
    // 历史数据在加列时已默认归 amazon，所以切到 CD / Mano 不会看到亚马逊的数
    const scoped = (q, withShared) => {
      const qq = q.eq("platform", PLAT);
      return sc ? qq.in("store", withShared ? [...sc, SHARE_STORE] : sc) : qq;
    };
    const request=++loadToken.current;
    setMonthIssue(true);
    Promise.all([
      scoped(supabase.from("opsfee_monthly").select("*").eq("month", month)),
      scoped(supabase.from("store_monthly_costs").select("*").eq("month", month), true),
      // 办公室费用明细 = 公司级数据：只有 admin / 黄丹 需要（其余连请求都不发，RLS 也挡）
      canSeeSensitive
        ? supabase.from("office_expense").select("amount,region").gte("exp_date", offStart).lt("exp_date", offEnd)
        : Promise.resolve({ data: [], error: null }),
      scoped(supabase.from("store_other_expense").select("store, amount").gte("exp_date", offStart).lt("exp_date", offEnd)),
      // CD 平台额外取订单侧当月数据：贡献毛利(¥) + 已在毛利里扣过的平台费(€) — KK 2026-11-30
      mano ? getManoOrders(offStart,offEnd) : (async()=>{
        const rows=[];
        for(let i=0;;i+=1000){
          const {data,error}=await scoped(supabase.from("order_records").select("id,order_no,order_date,store,platform,pnl_exclude,gross_profit,commission_amt,fbc_fee,service_fee,eco_tax,refund_amt,value_bucket,refund,refund_saleable,refund_shipped,refund_reason,landed_cost,qty,region,fx_snapshot,revenue_ttc,vat_amount,vat_withheld,digital_fee,shipping_fee,shipping_tax,promo_amt,shipping_chargeback,refund_commission,commission_refund,digital_fee_refund,refund_qty,reimb_amt"))
            .gte("order_date",offStart).lt("order_date",offEnd).order("id").range(i,i+999);
          if(error) return {error};
          rows.push(...data.filter(r=>!r.pnl_exclude&&(isCD||!r.order_no||/^\d/.test(r.order_no))));
          if(data.length<1000)return {data:rows};
        }
      })(),
    ]).then(([a, b, c, d, e]) => {
      if (a.error) alert("读取运维费用失败: " + a.error.message);
      if(request!==loadToken.current) return;
      setMonthIssue(Boolean(a.error||b.error||c.error||d.error||e.error));
      setManoError(mano ? (a.error || b.error || d.error || e.error)?.message || "" : "");
      if (b.error) alert("读取手工录入失败(请先建表 store_monthly_costs): " + b.error.message);
      if (c.error) console.warn("读取办公室费用明细失败(请跑 sql/create_office_expense.sql): " + c.error.message);
      if (d.error) console.warn("读取店铺其他费用失败(请跑 sql/create_store_other_expense.sql): " + d.error.message);
      if (!mano && e && e.error) console.warn("读取 CD 订单记录失败: " + e.error.message);
      setOpsRows(a.data || []); setCostRows(b.data || []); setOtherRows(d.data || []); setCdOrders((e && e.data) || []); setLoaded(true);
      // 办公室费用: 带 region 取; 若 region 列还没建 (sql/office_expense_region.sql 未跑) → 退回只取 amount
      if (c.error && /column|schema cache|does not exist/i.test(c.error.message || "")) {
        supabase.from("office_expense").select("amount").gte("exp_date", offStart).lt("exp_date", offEnd)
          .then(({ data, error }) => {
            if (error) console.warn("读取办公室费用明细失败: " + error.message);
            setOfficeRows(data || []);
          });
      } else {
        setOfficeRows(c.data || []);
      }
    });
  };
  useEffect(() => { if (role !== null) load(); }, [month, role, PLAT]);

  // 「人工」= 直接取人力系统的当月总人力成本 (public.hr_labor_cost, 口径 = 人力面板底部「总人力成本」)
  //   取不到数(函数还没建 / 没权限) → 退回库里旧值, 前端一律只读, 谁都不能手填 — KK 2026-09-27
  useEffect(() => {
    let alive = true;
    setHrLabor(null);
    // 人工属敏感行（admin / 黄丹 可见）→ 其余角色不调这个接口，避免数字白下发到浏览器
    if (!canSeeSensitive) return () => { alive = false; };
    supabase.rpc("hr_labor_cost", { p_period: month.slice(0, 7) }).then(({ data, error }) => {
      if (!alive) return;
      if (error) { console.warn("读取人力系统人工失败(需先跑 打通运营系统_人工取数.sql): " + error.message); setHrLabor(null); return; }
      setHrLabor(data === null || data === undefined ? null : Number(data));
    });
    return () => { alive = false; };
  }, [month, canSeeSensitive]);

  // 「各项成本」= 运维费用: 欧元合计 × 汇率 + 月固定¥ (该店铺当月完全没数据则记 0)
  const opsCost = (store) => {
    if (!opsRows.some(r => r.store === store)) return 0;
    // 只统计运维费用页面定义的标准类别 —— 历史遗留的变体类别名不计入, 防虚增 (KK 2026-09-19)
    // CD 自 2026-11-28 起按 CD 账单 8 类归集口径记账（平台月费/服务费/平台佣金/平台服务费/配送履约费/仓储/广告/生产者延伸费/其他），需按行所属平台取对应类目表；
    // 亚马逊 / ManoMano 仍走 OPS_CATS，口径不变
    // CD 口径（KK 2026-11-30 定版）：月度核算的「收入」直接取订单毛利合计，
    //   而毛利里已经扣过佣金 / 配送履约 / 生产者延伸费三项 → 运维费用里这三类只用于账单核对，
    //   不能再进成本，否则重复扣两遍。剩下真正要扣的是「平台月费/服务费 + 仓储 + 广告 + 兜底」。
    const catOK = (r) => !(mano && r.category === FREIGHT) && (r.platform === "cdiscount"
      ? OPS_CATS_CD.includes(r.category) && !OPS_CD_ORDER_CATS.includes(r.category)
      : OPS_CATS.includes(r.category));
    const eur = opsRows.filter(r => r.store === store && catOK(r) && !Object.prototype.hasOwnProperty.call(OPS_MONTHLY_CATS, r.category))
      .reduce((s, x) => s + Number(x.amount || 0), 0);
    // 月固定 ¥ 项（网络IP）是亚马逊六店的固定开支，CD / Mano 不适用，不能默认加 88
    const fixed = PLAT !== "amazon" ? 0 : Object.entries(OPS_MONTHLY_CATS).reduce((s, [cat, def]) => {
      const rs = opsRows.filter(r => r.store === store && r.category === cat && r.site === OPS_MONTHLY_SITE);
      return s + (rs.length ? rs.reduce((a, x) => a + Number(x.amount || 0), 0) : def);
    }, 0);
    return eur * rate + fixed;
  };
  // 手工录入值 (null = 还没录)
  // 「其他」(办公室费用明细) = 当月 office_expense 合计 (自动汇总, 三家合计利润里扣一次)
  const officeTotal = officeRows.reduce((s, r) => s + Number(r.amount || 0), 0);
  // 按区域归集 (KK 2026-09-19): 中国公司 / 法国公司 / 未设置
  const offRegion = (k) => officeRows.filter(r => (r.region || "") === k).reduce((a, r) => a + Number(r.amount || 0), 0);
  const offCN = offRegion("中国"), offFR = offRegion("法国");
  const offNA = officeTotal - offCN - offFR;
  // 「店铺其他费用」= 当月 store_other_expense 按店合计 (自动汇总, 各店利润里扣各自的)
  const storeOtherTotal = (store) => otherRows.filter(r => r.store === store).reduce((s, r) => s + Number(r.amount || 0), 0);
  const manVal = (store, item) => {
    const r = costRows.find(x => x.store === store && x.item === item);
    return r ? Number(r.amount || 0) : null;
  };
  const manNum = (store, item) => { const v = manVal(store, item); return v === null ? 0 : v; };
  // —— CD 二段直减（KK 2026-12-12 定版：取消轧差）——
  //   ① 订单预计毛利 = Σ gross_profit（¥）= 明细页「到手¥ − 到仓成本¥」，细分列不参与核算
  //   ② 店铺运维费用 = 当月运维费用该店全部类目(€) × 汇率，整块直接扣
  const cdRowsOf = (store) => cdOrders.filter(r => (r.store || "梦想") === store);
  const cdGrossProfit = (store) => cdRowsOf(store).reduce((s, r) => s + Number(r.gross_profit || 0), 0);
  // 店铺层取数（KK 2026-12-12 定）：只拿「取值栏」去减运维费用，不用订单毛利
  //   为什么不能直接用毛利：毛利 = 取值栏 − 佣金 − FBC，若再减整块账单（账单里已含佣金与 FBC），
  //   佣金和 FBC 就被扣了两次（2026 年重复约 €8,700）。
  //   取值栏没扣佣金和 FBC，所以减整块账单正好只扣一次。
  //   退款行：收入已冲销（取值栏不参与），只留货损；未退佣金与 FBC 由账单承担。
  const cdStoreContribution = (store) => cdRowsOf(store).reduce((s, r) => {
    // 订单只加载「当月」→ 直接乘本月汇率 rate（与运维费用同一口径），不再逐行查 fx_rates
    // （上一版这里写了 rateOf(r) 但本组件没有这个函数，导致月度核算页整页报错，KK 2026-12-12 修）
    if (refundInfo(r).refunded) {
      const keep = r.refund_saleable === true || r.refund_reason === "shipping-refused";
      return s - (keep ? 0 : Number(r.landed_cost || 0) * Number(r.qty || 1));
    }
    return s + Number(r.value_bucket || 0) * rate - Number(r.landed_cost || 0) * Number(r.qty || 1);
  }, 0);
  const cdBillEur = (store) => opsRows.filter(r => r.store === store).reduce((s, r) => s + Number(r.amount || 0), 0);
  const cdOpsFee = (store) => cdBillEur(store) * rate;
  const cdHasOrders = (store) => cdRowsOf(store).length > 0;
  // 账单 8 类明细（参考块用，不参与计算）
  const cdBillCats = (store) => {
    const mp = {};
    opsRows.filter(r => r.store === store).forEach(r => {
      mp[r.category] = (mp[r.category] || 0) + Number(r.amount || 0);
    });
    return mp;
  };
  // 参考块的行序：先按 CD 8 类固定顺序，再补历史变体类别
  const cdCatUnion = (() => {
    const set = new Set();
    STORES.forEach(s => Object.keys(cdBillCats(s)).forEach(c => set.add(c)));
    return [...OPS_CATS_CD.filter(c => set.has(c)), ...[...set].filter(c => !OPS_CATS_CD.includes(c))];
  })();
  const manoResult = store => monthResult(cdOrders.filter(r=>r.store===store),
    opsRows.filter(r=>r.store===store),rate);
  const shopProfit = (store) => (mano
    ? (manoResult(store).after ?? 0) - opsCost(store) - storeOtherTotal(store)
    : isCD
    ? cdStoreContribution(store) - cdOpsFee(store) - storeOtherTotal(store)
    : manNum(store, "收入") - opsCost(store) - storeOtherTotal(store));
  // 办公室费用是公司级 → 只在 amz 平台扣一次；CD / Mano 的净利润 = 店铺利润 − 人工 − 场地（KK 2026-11-30）
  const netOf = (store) => {
    const otherDeduct = PLAT !== "amazon" ? 0
      : (SHARE_GROUP.includes(store) && shareOn ? 0 : manNum(store, "其他"));
    return shopProfit(store) - manNum(store, "人工") - manNum(store, "场地") - otherDeduct;
  };
  // 三家共享「人工」= 人力系统当月总人力成本 (锁定只读); 取不到数时退回库里旧值, 再退回 0 — KK 2026-09-27
  const laborShared = () => (hrLabor !== null ? hrLabor : manNum(SHARE_STORE, "人工"));
  // 三家共享「场地」= 可手填; 没单独录过的月份按默认 ¥3,800 计 (历史月份金额因此一分不变) — KK 2026-09-27 放开
  const siteShared = () => { const v = manVal(SHARE_STORE, "场地"); return v === null ? SHARED_SITE_FEE : Number(v); };
  // 三家共享组的合计净利润 = 三家店铺利润合计 − 共享人工 − 共享场地 − 当月办公室费用明细合计 (自动汇总)
  const shareIncomeEntered = () => SHARE_GROUP.every(st => incomeEntered(st));
  const orderMath=amazonOrderMath(()=>rate||7.2);
  const comparison=store=>{
    const rows=cdRowsOf(store);
    const values=rows.map(r=>isCD?(refundInfo(r).partial?null:r.gross_profit):orderMath.amzGpOf(r)).filter(v=>v!=null);
    return store+" 下单日已知毛利 "+(values.length?"¥"+values.reduce((a,b)=>a+Number(b),0).toFixed(2):"待核")+"（"+values.length+"/"+rows.length+" 行）";
  };
  const shareGroupProfit = () => SHARE_GROUP.reduce((s, st) => s + shopProfit(st), 0)
    - laborShared() - siteShared()
    - officeTotal;
  const incomeEntered = (store) => !monthIssue && opsRows.some(r=>r.store===store&&r.amount!=null&&/广告/.test(r.category)) &&
    !(isCD&&cdRowsOf(store).some(r=>refundInfo(r).partial||r.landed_cost==null||(!refundInfo(r).refunded&&r.value_bucket==null))) && (mano ? !manoError && manoResult(store).after !== null : isCD ? cdHasOrders(store) : manVal(store, "收入") !== null);

  // —— 录入: 同店铺运维费用 (缓存 → 确认提交 → 密码 → 入库) ——
  const setDraft = (store, item, v) => setDrafts(p => ({ ...p, [`${store}|${item}`]: v }));
  const clearDraft = (store, item) => setDrafts(p => { const n = { ...p }; delete n[`${store}|${item}`]; return n; });
  const dropPending = (keys) => setPendingMap(p => { const n = { ...p }; keys.forEach(k => delete n[k]); return n; });
  const requestCell = (store, item) => {
    const key = `${store}|${item}`;
    const raw = drafts[key];
    if (raw === undefined || !canEdit) return;
    const existing = costRows.find(x => x.store === store && x.item === item);
    const oldV = existing ? Number(existing.amount || 0) : 0;
    const amount = raw.trim() === "" ? 0 : Number(raw);
    if (isNaN(amount)) { alert("金额必须是数字"); setDraft(store, item, oldV ? String(oldV) : ""); return; }
    if (existing && oldV === amount) { clearDraft(store, item); dropPending([key]); return; }
    if (!existing && raw.trim() === "") { clearDraft(store, item); dropPending([key]); return; }
    setPendingMap(p => ({ ...p, [key]: { key, store, item, amount, oldV, existingId: existing ? existing.id : null, month, platform: PLAT } }));
  };
  const writeAll = async () => {
    const list = Object.values(pendingMap);
    if (!list.length) return;
    const done = [], added = [];
    let errMsg = "";
    for (const it of list) {
      if (it.existingId) {
        const { error } = await supabase.from("store_monthly_costs").update({ amount: it.amount }).eq("id", it.existingId);
        if (error) { errMsg = error.message; continue; }
      } else {
        const { data, error } = await supabase.from("store_monthly_costs")
          .insert({ month: it.month || month, store: it.store, item: it.item, amount: it.amount, platform: it.platform || PLAT }).select().single();
        if (error) { errMsg = error.message; continue; }
        if (data) added.push(data);
      }
      done.push(it);
    }
    if (done.length) {
      const upd = {};
      done.forEach(o => { if (o.existingId) upd[o.existingId] = o.amount; });
      setCostRows(prev => [...prev.map(r => (r.id in upd ? { ...r, amount: upd[r.id] } : r)), ...added]);
      setDrafts(p => { const n = { ...p }; done.forEach(o => delete n[`${o.store}|${o.item}`]); return n; });
      dropPending(done.map(o => o.key));
    }
    setPwdOpen(false); setPwd(""); setPwdErr("");
    if (errMsg) alert("部分保存失败: " + errMsg);
  };
  const guardSwitch = () => {
    if (pendingCount > 0) {
      alert(`还有 ${pendingCount} 项改动未提交。\n请先点底部「确认提交」输密码写入数据库, 或点「撤销全部」放弃改动。`);
      return false;
    }
    return true;
  };
  const submitAll = () => { if (!pendingCount) return; setPwd(""); setPwdErr(""); setPwdOpen(true); };
  const confirmBatch = () => {
    if (pwd.trim() !== PWD) { setPwdErr("密码不正确, 请重新输入"); return; }
    writeAll();
  };
  const discardAll = () => { setPendingMap({}); setDrafts({}); setPwdOpen(false); setPwd(""); setPwdErr(""); };

  const th = { padding: "10px 12px", fontSize: 12, color: "#fff", fontWeight: 600, textAlign: "right" };
  const td = { padding: "6px 10px", fontSize: 12, textAlign: "right" };
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>
            店铺月度核算
            <span style={{ fontSize: 10.5, fontWeight: 700, color: C.brand, border: `1px solid ${C.brand}77`, background: C.brand + "18", borderRadius: 4, padding: "1px 6px" }}>
              {PLAT_SHORT[PLAT] || PLAT}
            </span>
          </div>
          <div style={{ fontSize: 12, color: C.sub, marginTop: 3 }}>
            {mano ? <>{manoError ? "读取失败，暂停核算："+manoError : "单位 ¥ · 配送前毛利 − 实付配送费 − 其他运维费用 − 店铺其他费用。请在店铺运维费用 → 配送履约费录入实付欧元，确认无费用请填 0。"}</> : isCD ? (
              <>每月独立一张 · 单位：人民币 ¥ · <b style={{ color: C.ink }}>二段直减</b>：订单取值减货值 − 整月账单 − 店铺其他费用 = 店铺利润{canSeeSensitive ? "；净利润 = 店铺利润 − 人工 − 场地" : ""} · {month.slice(0, 7)} 订单 {cdOrders.length} 行 · {STORES.map(comparison).join(" / ")}</>
            ) : (
              <>每月独立一张 · 单位：人民币 ¥ · {STORES.map(comparison).join(" / ")} · 下单月追溯退款和赔付，仅供对照。店铺利润 = 手录结算收入−各项成本−店铺其他费用{canSeeSensitive ? ` · 净利润 = 店铺利润−人工−场地−办公室费用明细 · ${month.slice(0, 7)} 办公室费用明细汇总 ¥${officeTotal.toFixed(2)} ${officeRows.length ? `(${officeRows.length} 条)` : "(尚无明细)"}` : ""}</>
            )}
          </div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10 }}>
          {!lockedPlat && (
            <>
              <span style={{ fontSize: 12, color: C.sub }}>平台:</span>
              <div style={{ display: "flex", gap: 3, padding: 3, background: C.bg, border: `1px solid ${C.line}`, borderRadius: 7 }}>
                {Object.keys(PLAT_ACCOUNTS).map(k => {
                  const on = PLAT === k;
                  return (
                    <span key={k}
                      onClick={() => { if (k === PLAT) return; if (!guardSwitch()) return; setPlat(k); }}
                      title={`${PLAT_SHORT[k]} · ${(PLAT_ACCOUNTS[k] || []).join(" / ")}`}
                      style={{
                        cursor: on ? "default" : "pointer", fontSize: 11.5, fontWeight: 700,
                        padding: "4px 12px", borderRadius: 5,
                        color: on ? "#fff" : C.sub, background: on ? C.brand : "transparent",
                      }}>{PLAT_SHORT[k]}</span>
                  );
                })}
              </div>
            </>
          )}
          <span style={{ fontSize: 12, color: C.sub }}>月份:</span>
          <select value={month.slice(0, 4)} onChange={e => { if (!guardSwitch()) return; setMonth(`${e.target.value}-${month.slice(5, 7)}-01`); }}
            style={{ padding: "5px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12 }}>
            {YEARS.map(y => <option key={y} value={String(y)}>{y}年</option>)}
          </select>
          <select value={month.slice(5, 7)} onChange={e => { if (!guardSwitch()) return; setMonth(`${month.slice(0, 4)}-${e.target.value}-01`); }}
            style={{ padding: "5px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12 }}>
            {MONTHS.map(m => <option key={m} value={m}>{Number(m)}月</option>)}
          </select>
          <RateField month={month} canEdit={canEditRate} pwd={PWD} onRate={setRate} />
        </div>
      </div>

      {(!loaded || !roleReady) && <div style={{ padding: 30, textAlign: "center", color: C.faint }}>加载中…</div>}

      {loaded && roleReady && (
        <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, overflow: "auto" }}>
          <div style={{ minWidth: 900 }}>
            <div style={{ display: "grid", gridTemplateColumns: GRID, background: "#1f3a68" }}>
              <div style={{ ...th, textAlign: "left" }}>{month.slice(0, 7)} · 项目 (¥)</div>
              {STORES.map(s => (
                <div key={s} style={{ ...th, ...(shareOn && SHARE_GROUP.includes(s) ? { background: "#2a4a78" } : {}) }}
                  title={shareOn && SHARE_GROUP.includes(s)
                    ? (canSeeSensitive
                        ? `${SHARE_GROUP.join(" / ")} 三家: 人工/场地 共享(只扣一次), 办公室费用明细 = 当月明细页合计, 净利润按三家合计`
                        : `${SHARE_GROUP.join(" / ")} 三家 · 店铺利润各自计算`)
                    : `${PLAT_SHORT[PLAT]} 平台 · ${s}`}>
                  <div>{s}</div>
                  <div style={{ fontSize: 9.5, fontWeight: 500, color: "#9fb8d4", marginTop: 1 }}>{PLAT_SHORT[PLAT]}</div>
                </div>
              ))}
            </div>
            {ROWS.map((row, i) => {
              const isAuto = row.type === "auto";
              const isCalc = row.type === "calc";
              const isNet = row.type === "net";
              const isShared = SHARE_ITEMS.includes(row.k);
              const merged = shareOn && (isShared || isNet);      // 这三家上合并成一格
              const MERGE_SPAN = SHARE_GROUP.length;
              const firstIdx = STORES.findIndex(s => SHARE_GROUP.includes(s));
              return (
                <div key={row.k} style={{ display: "grid", gridTemplateColumns: GRID, borderTop: i ? `1px solid ${C.line}` : "none", background: isNet ? "rgba(77,182,164,.10)" : (isCalc ? "rgba(77,182,164,.05)" : (i % 2 ? C.bg : "transparent")) }}>
                  <div style={{ ...td, textAlign: "left", fontWeight: 600, color: (isNet || isCalc) ? C.brand : C.ink }}>
                    {row.l || row.k}
                    {isAuto && <span style={{ marginLeft: 6, fontSize: 10, color: C.sub, border: `1px solid ${C.line}`, borderRadius: 4, padding: "1px 5px" }}>自动·运维费用</span>}
                    {row.lockAdmin && <span style={{ marginLeft: 6, fontSize: 10, color: C.sub, border: `1px solid ${C.line}`, borderRadius: 4, padding: "1px 5px" }} title="仅 admin(KK) 可修改, 其他角色只读">仅 admin 可改</span>}
                    {isCalc && <span style={{ marginLeft: 6, fontSize: 10, color: C.brand, border: `1px solid ${C.brand}`, borderRadius: 4, padding: "1px 5px" }} title="收入 − 各项成本 − 店铺其他费用">自动计算</span>}
                    {row.type === "storeother" && <span style={{ marginLeft: 6, fontSize: 10, color: C.brand, border: `1px solid ${C.brand}`, borderRadius: 4, padding: "1px 5px" }} title="由「店铺其他费用」Tab 当月按店合计自动填入, 这里只读, 改去明细页维护">自动·明细页</span>}
                    {row.type === "gp" && <span style={{ marginLeft: 6, fontSize: 10, color: C.brand, border: `1px solid ${C.brand}`, borderRadius: 4, padding: "1px 5px" }} title="订单明细页「到手¥ − 到仓成本¥」的合计；佣金/FBC/环保等细分列只展示，不参与核算">自动·订单记录</span>}
                    {row.type === "cdops" && <span style={{ marginLeft: 6, fontSize: 10, color: C.brand, border: `1px solid ${C.brand}`, borderRadius: 4, padding: "1px 5px" }} title="当月「运维费用」该店全部类目合计(€) × 汇率，整块直接扣">自动·运维费用</span>}
                    {isNet && <span style={{ marginLeft: 6, fontSize: 10, color: C.brand, border: `1px solid ${C.brand}`, borderRadius: 4, padding: "1px 5px" }} title={`${SHARE_GROUP.join("/")} 三家合计: 店铺利润合计 − 共享人工 − 共享场地 − 当月办公室费用明细合计; 其余店铺各自 = 店铺利润 − 人工 − 场地 − 办公室费用明细`}>自动计算</span>}
                    {shareOn && isShared && row.k !== "其他" && <span style={{ marginLeft: 6, fontSize: 10, color: "#5b4bbf", border: "1px solid #534AB7", background: "rgba(127,119,221,.18)", borderRadius: 4, padding: "1px 5px" }}>三家共享·只扣一次</span>}
                    {shareOn && row.k === "其他" && <span style={{ marginLeft: 6, fontSize: 10, color: C.brand, border: `1px solid ${C.brand}`, borderRadius: 4, padding: "1px 5px" }} title="由「办公室费用明细」Tab 自动汇总, 不可手填">自动·明细页</span>}
                  </div>
                  {STORES.map((st, idx) => {
                    const k = `${st}|${row.k}`;
                    // 三家合并格 (只渲染一次, 横跨三家列)
                    if (merged && SHARE_GROUP.includes(st)) {
                      if (idx !== firstIdx) return null;
                      const sk = `${SHARE_STORE}|${row.k}`;
                      const style = { gridColumn: `${idx + 2} / ${idx + 2 + MERGE_SPAN}`, borderRight: `1px solid ${C.line}`, background: "rgba(127,119,221,.10)" };
                      if (isNet) {                                    // 三家合计净利润
                        const blank = !shareIncomeEntered();
                        const v = shareGroupProfit();
                        return (
                          <div key="merged" style={{ ...style, ...td, padding: "12px 10px", fontWeight: 700, background: "rgba(77,182,164,.10)", color: blank ? C.faint : (v >= 0 ? C.brand : "#b8433a") }}>
                            {blank ? "待核" : "暂估 "+v.toFixed(2)}
                          </div>
                        );
                      }
                      // 「人工」= 人力系统取数, 锁定只读 (本页谁都改不了) — KK 2026-09-27
                      if (row.k === "人工") {
                        const lv = laborShared();
                        return (
                          <div key="merged" style={{ ...style, ...td, padding: "10px 10px", fontWeight: lv ? 700 : 400, color: lv ? C.ink : C.faint }}>
                            <div style={{ display: "flex", alignItems: "center" }}>
                              {lv ? "¥" + lv.toFixed(2) : "—"}
                              <span style={{ marginLeft: 8, fontSize: 10, color: C.brand, border: `1px solid ${C.brand}`, borderRadius: 4, padding: "1px 5px" }}
                                title="人工由「人力系统」自动取数 = 成都团队当月总人力成本(应发 + 公司社保 + 公司公积金); 这里只读, 数据在人力面板维护">自动·人力系统</span>
                            </div>
                          </div>
                        );
                      }
                      const v = manVal(SHARE_STORE, row.k);            // 场地: 共享输入
                      if (!canEdit) {                                  // 只读角色: 同样显示生效值(没录过 = 默认 3,800)
                        const ro = row.k === "场地" ? siteShared() : v;
                        return <div key="merged" style={{ ...style, ...td, padding: "12px 10px", fontWeight: ro ? 600 : 400, color: ro ? C.ink : C.faint }}>{ro === null ? "—" : ro.toFixed(2)}</div>;
                      }
                      // 场地 在三家合并格内填一次 (人工已在上面只读返回)
                      if (row.k === "其他") {                                // 办公室费用明细 = 当月 office_expense 合计 (自动汇总, 只读)
                        return (
                          <div key="merged" style={{ ...style, ...td, padding: "10px 10px", fontWeight: officeTotal ? 700 : 400, color: officeTotal ? C.ink : C.faint }}>
                            <div style={{ display: "flex", alignItems: "center" }}>
                              {officeTotal ? "¥" + officeTotal.toFixed(2) : "—"}
                              <span style={{ marginLeft: 8, fontSize: 10, color: C.brand, border: `1px solid ${C.brand}`, borderRadius: 4, padding: "1px 5px" }}
                                title="由「办公室费用明细」Tab 当月合计自动填入, 这里只读, 改去明细页维护">自动·明细页</span>
                            </div>
                            {(offCN > 0 || offFR > 0 || offNA > 0) && (
                              <div style={{ fontSize: 10, fontWeight: 500, color: C.sub, marginTop: 3 }} title="按「办公室费用明细」的「区域」列归集">
                                法国公司 ¥{offFR.toFixed(2)} · 中国公司 ¥{offCN.toFixed(2)}{offNA > 0 ? ` · 未设置 ¥${offNA.toFixed(2)}` : ""}
                              </div>
                            )}
                          </div>
                        );
                      }
                      // 场地: 没单独录过的月份预填默认 3,800 (改了就以改的为准)
                      const shownV = row.k === "场地" ? siteShared() : v;
                      return (
                        <div key="merged" style={{ ...style, padding: "4px 8px" }}>
                          <input
                            value={drafts[sk] !== undefined ? drafts[sk] : (shownV === null ? "" : String(shownV))}
                            onChange={e => setDraft(SHARE_STORE, row.k, e.target.value)}
                            onFocus={e => e.target.select()}
                            onBlur={() => requestCell(SHARE_STORE, row.k)}
                            onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
                            placeholder={`${SHARE_GROUP.join("/")} 三家共享, 填一次`} inputMode="decimal"
                            title={row.k === "场地"
                              ? "三家共享场地费: 没录过的月份默认 ¥3,800/月, 可以直接改 (KK 2026-09-27 放开手填)"
                              : "三家共用的这笔费用: 填一次, 三家合计利润里只扣一次"}
                            style={{ width: "100%", padding: "6px 8px", textAlign: "right", background: pendingMap[sk] ? "#b0741420" : C.bg, border: `1px solid ${pendingMap[sk] ? "#b07414" : "#534AB7"}`, borderRadius: 6, color: C.ink, fontSize: 12, fontWeight: pendingMap[sk] ? 600 : 400, outline: "none" }} />
                        </div>
                      );
                    }
                    if (row.type === "manoBase" || row.type === "manoFee") {
                      const {base,freight} = manoResult(st);
                      const isFee=row.type==="manoFee";
                      const val=isFee ? freight : base;
                      return <div key={st} style={{...td,padding:"12px 10px"}}>{manoError ? "读取失败" : val===null ? (isFee ? "待录实付" : "订单数据不全") : val.toFixed(2)}</div>;
                    }
                    if (isAuto) {
                      const v = opsCost(st);
                      return <div key={st} style={{ ...td, padding: "12px 10px", color: v ? C.ink : C.faint, fontWeight: v ? 600 : 400 }}>{v ? v.toFixed(2) : "—"}</div>;
                    }
                    // ① CD 取值栏 − 到仓成本（订单侧自动，只读）— KK 2026-12-12
                    if (row.type === "gp") {
                      const ok = cdHasOrders(st)&&!cdRowsOf(st).some(r=>refundInfo(r).partial);
                      const v = cdStoreContribution(st);
                      const n = cdRowsOf(st).length;
                      return (
                        <div key={st} style={{ ...td, padding: "10px 10px", fontWeight: 700, color: !ok ? C.faint : (v >= 0 ? C.ink : "#b8433a") }}
                          title="= Σ(取值栏 × 当月汇率 − 到仓价)；退款行取值栏不计（收入已冲销），只扣货损，标了「可售」或拒收则为 0。取值栏 = 总价 − VAT − 环保金 − 处理费，故意不扣佣金与 FBC（它们在下面②的账单里整块扣，这里再扣就重复）">
                          {ok ? "暂估 "+v.toFixed(2) : "待核"}
                          {ok && <div style={{ fontSize: 10, fontWeight: 500, color: C.sub, marginTop: 2 }}>{n} 单 · 取值栏−到仓</div>}
                        </div>
                      );
                    }
                    // ② CD 店铺运维费用 = 当月运维费用全部类目 × 汇率，整块直接扣 — KK 2026-12-12
                    if (row.type === "cdops") {
                      const bill = cdBillEur(st);
                      const has = bill !== 0;
                      const v = -cdOpsFee(st);            // 负数 = 从利润里减
                      return (
                        <div key={st} style={{ ...td, padding: "10px 10px", fontWeight: 600, color: !has ? C.faint : "#b8433a" }}
                          title={`当月运维费用全部类目合计 €${bill.toFixed(2)} × 汇率 ${rate} = ¥${cdOpsFee(st).toFixed(2)}；佣金/FBC配送费/仓储/广告/订阅等全部类目一次整块扣完，不挑科目、不做轧差`}>
                          {has ? v.toFixed(2) : "—"}
                          {has && <div style={{ fontSize: 10, fontWeight: 500, color: C.sub, marginTop: 2 }}>账单 €{bill.toFixed(2)} × {rate}</div>}
                        </div>
                      );
                    }
                    // 办公室费用是公司级: CD / Mano 平台不重复扣, 也不允许在这里填 (KK 2026-11-30)
                    if (row.k === "其他" && PLAT !== "amazon") {
                      return (
                        <div key={st} style={{ ...td, padding: "12px 10px", fontSize: 11, color: C.faint }}
                          title="办公室费用是公司级费用，已在 amz 平台的三家合计里统一扣一次，这里不重复扣">
                          —
                        </div>
                      );
                    }
                    if (row.type === "storeother") {            // 店铺其他费用 = 当月 store_other_expense 按店合计 (自动, 只读)
                      const v = storeOtherTotal(st);
                      // 没录入的月份一律按 0 显示 — 全部店铺全部月份 (KK 2026-09-19)
                      return (
                        <div key={st} style={{ ...td, padding: "12px 10px", fontWeight: v ? 600 : 400, color: v ? C.ink : C.sub }}
                          title={v ? "由「店铺其他费用」Tab 当月按店合计自动填入" : "该月没有明细记录 → 按 0 计"}>
                          ¥{v.toFixed(2)}
                        </div>
                      );
                    }
                    if (isCalc || isNet) {
                      const ok = incomeEntered(st);
                      const v = isNet ? netOf(st) : shopProfit(st);
                      return <div key={st} style={{ ...td, padding: "12px 10px", fontWeight: 700, color: !ok ? C.faint : (v >= 0 ? C.ink : "#b8433a") }}>{ok ? "暂估 "+v.toFixed(2) : "待核"}</div>;
                    }
                    const v = manVal(st, row.k);
                    // 场地已放开: 走下面的通用输入框, 按店各填 (KK 2026-09-27)
                    const rowEditable = canEdit && (!row.lockAdmin || canEditIncome);
                    if (!rowEditable) {
                      return <div key={st} style={{ ...td, padding: "12px 10px", fontWeight: v ? 600 : 400, color: v ? C.ink : C.faint }} title={row.lockAdmin ? "收入仅 admin(KK) 可修改" : ""}>{v === null ? "—" : v.toFixed(2)}</div>;
                    }
                    return (
                      <div key={st} style={{ padding: "4px 8px" }}>
                        <input
                          value={drafts[k] !== undefined ? drafts[k] : (v === null ? "" : String(v))}
                          onChange={e => setDraft(st, row.k, e.target.value)}
                          onFocus={e => e.target.select()}
                          onBlur={() => requestCell(st, row.k)}
                          onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
                          placeholder="—" inputMode="decimal"
                          style={{ width: "100%", padding: "6px 8px", textAlign: "right", background: pendingMap[k] ? "#b0741420" : C.bg, border: `1px solid ${pendingMap[k] ? "#b07414" : C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, fontWeight: pendingMap[k] ? 600 : 400, outline: "none" }} />
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* CD 账单实扣明细：只作核对参考，不参与上方计算（上面只用「差额」一行）— KK 2026-11-30 */}
      {loaded && roleReady && isCD && (
        <div style={{ marginTop: 12, background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: "14px 16px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>CD 账单实扣明细</span>
            <span style={{ fontSize: 10, color: C.brand, border: `1px solid ${C.brand}`, borderRadius: 4, padding: "1px 6px" }}>整块参与上方扣除</span>
          </div>
          <div style={{ fontSize: 11.5, color: C.sub, lineHeight: 1.7, marginBottom: 10 }}>
            来源：「店铺运维费用」CD 8 类归集（欧元）。新口径下（KK 2026-12-12）整块合计 × 汇率直接进上方「店铺运维费用」一行，不再拆订单级、不再轧差。
          </div>
          {/* 护栏（KK 2026-12-12）：账单为 0 / 明显偏小 → 本月没导账单，运维费用会被漏扣、利润虚高 */}
          {STORES.length > 0 && cdHasOrders(STORES[0]) && cdBillEur(STORES[0]) === 0 && (
            <div style={{ marginBottom: 10, padding: "8px 11px", borderRadius: 7, fontSize: 11.5, lineHeight: 1.7,
              background: "rgba(224,165,79,.10)", border: "1px solid rgba(224,165,79,.45)", color: C.ink }}>
              ⚠ <b>本月没导 CD 账单</b>：运维费用为 €0，整块没扣 → <b>本月利润会虚高</b>。等 CD 结算单出全后去「运维费用」Tab 按 CD 平台录入/导入，这个月的数才算数。
            </div>
          )}
          <div style={{ overflow: "auto" }}>
            <div style={{ minWidth: 640, display: "grid", gridTemplateColumns: `200px repeat(${STORES.length}, minmax(130px, 1fr))`, border: `1px solid ${C.line}`, borderRadius: 8, overflow: "hidden" }}>
              <div style={{ padding: "8px 10px", fontSize: 11.5, fontWeight: 600, color: "#fff", background: "#1f3a68" }}>类目 (€)</div>
              {STORES.map((s, i) => (
                <div key={s} style={{ padding: "8px 10px", fontSize: 11.5, fontWeight: 600, color: "#fff", background: "#1f3a68", textAlign: "right", borderLeft: i ? `1px solid #2f4f7d` : "none" }}>{s}</div>
              ))}
              {cdCatUnion.length === 0 && (
                <div style={{ gridColumn: `1 / ${STORES.length + 2}`, padding: "14px 10px", fontSize: 11.5, color: C.faint }}>该月没有 CD 账单数据 — 去「运维费用」按 CD 平台录入/导入账单</div>
              )}
              {cdCatUnion.map((cat, ri) => (
                <React.Fragment key={cat}>
                  <div style={{ padding: "7px 10px", fontSize: 11.5, color: OPS_CD_ORDER_CATS.includes(cat) ? C.sub : C.ink, background: ri % 2 ? C.bg : "transparent" }}>
                    {cat}
                    {OPS_CD_ORDER_CATS.includes(cat) && <span style={{ marginLeft: 6, fontSize: 9.5, color: C.faint }}>订单级</span>}
                  </div>
                  {STORES.map((s, i) => {
                    const v = cdBillCats(s)[cat] || 0;
                    return (
                      <div key={s} style={{ padding: "7px 10px", fontSize: 11.5, textAlign: "right", fontVariantNumeric: "tabular-nums", color: v ? C.ink : C.faint, background: ri % 2 ? C.bg : "transparent", borderLeft: i ? `1px solid ${C.line}` : "none" }}>
                        {v ? v.toFixed(2) : "—"}
                      </div>
                    );
                  })}
                </React.Fragment>
              ))}
              {/* 合计（整块直接扣）— KK 2026-12-12 取消轧差，不再列订单侧已扣/差额 */}
              {[
                { lb: "账单合计（整块扣）", f: (s) => cdBillEur(s), bold: true, color: C.ink },
              ].map((r, ri) => (
                <React.Fragment key={r.lb}>
                  <div style={{ padding: "8px 10px", fontSize: 11.5, fontWeight: r.bold ? 700 : 400, color: r.color, borderTop: `1px solid ${C.line}`, background: C.panel2 || "#1e262e" }}>{r.lb}</div>
                  {STORES.map((s, i) => (
                    <div key={s} style={{ padding: "8px 10px", fontSize: 11.5, textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: r.bold ? 700 : 400, color: r.color, borderTop: `1px solid ${C.line}`, borderLeft: i ? `1px solid ${C.line}` : "none", background: C.panel2 || "#1e262e" }}>
                      {r.f(s).toFixed(2)}
                    </div>
                  ))}
                </React.Fragment>
              ))}
            </div>
          </div>
          {/* 平台费用构成 · 占比（KK 2026-11-30）：回答「平台费为什么这么高」——各科目占账单合计的比例 */}
          {(() => {
            const s0 = STORES[0];
            const tot = cdBillEur(s0);
            if (!tot) return null;
            const items = cdCatUnion.map(c => ({ c, v: cdBillCats(s0)[c] || 0 }))
              .filter(x => x.v > 0).sort((a, b) => b.v - a.v);
            return (
              <div style={{ marginTop: 14, borderTop: `1px solid ${C.line}`, paddingTop: 12 }}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 9 }}>
                  <span style={{ fontSize: 12, fontWeight: 700 }}>费用构成 · 占比</span>
                  <span style={{ fontSize: 10.5, color: C.faint }}>{s0}｜当月账单合计 €{tot.toFixed(2)}</span>
                </div>
                {/* 一条堆叠色带，长度 = 占比 */}
                <div style={{ display: "flex", height: 9, borderRadius: 5, overflow: "hidden", marginBottom: 11 }}>
                  {items.map((x, i) => (
                    <div key={x.c} title={`${x.c} ${(x.v / tot * 100).toFixed(1)}%`}
                      style={{ width: `${x.v / tot * 100}%`, background: BATCH_PALETTE[i % BATCH_PALETTE.length] }} />
                  ))}
                </div>
                <div style={{ display: "grid", gap: 7 }}>
                  {items.map((x, i) => {
                    const pct = x.v / tot * 100;
                    const col = BATCH_PALETTE[i % BATCH_PALETTE.length];
                    return (
                      <div key={x.c} style={{ display: "grid", gridTemplateColumns: "160px 92px 58px 1fr 88px", alignItems: "center", gap: 10, fontSize: 11.5 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, color: C.ink }}>
                          <i style={{ width: 8, height: 8, borderRadius: 2, background: col, display: "inline-block", flex: "0 0 auto" }} />
                          <span title={OPS_CD_HINT[x.c] || ""}>{x.c}</span>
                        </div>
                        <div style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", color: C.ink }}>€{x.v.toFixed(2)}</div>
                        <div style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", color: C.brand, fontWeight: 700 }}>{pct.toFixed(1)}%</div>
                        <div style={{ height: 6, background: "#243039", borderRadius: 3, overflow: "hidden" }}>
                          <i style={{ display: "block", height: "100%", width: `${pct}%`, background: col }} />
                        </div>
                        <div style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", color: C.sub }}>≈¥{Math.round(x.v * rate).toLocaleString()}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      <div style={{ marginTop: 10, fontSize: 11, color: C.faint, lineHeight: 1.8 }}>
        · <b>平台</b> amz / CD / Mano 三个切换，一次只看一个平台的店。ManoMano 的店也叫「飞鸟」，和亚马逊飞鸟<b>分开各算各的</b>，不混在一列；CD 的店是「梦想」<br />
        {mano ? <>· 配送前毛利按当月订单到手金额（未减预估配送）× 月汇率 − 到仓成本汇总，剔除直发。退款只计货损。实付配送费单独扣一次，未录入前不出最终利润。请勿在其他科目重复录入。<br /></> : isCD ? (
          <>
            · <b>订单预计毛利</b> = 订单明细页「到手¥ − 到仓成本¥」逐单合计；佣金/FBC/环保等细分列<b>只做展示、不参与核算</b>（KK 2026-12-12 定版）<br />
            · <b>店铺运维费用</b> = 当月「运维费用」该店全部类目合计(€) × 汇率，<b>整块直接扣</b>，不再做「账单 − 订单已扣」轧差<br />
            · <b>店铺利润</b> = 订单预计毛利 − 店铺运维费用 − 店铺其他费用<br />
            · 账单 8 类明细在下方「账单实扣明细」里核对；某月没导账单 → 运维费用为 0，利润会被高估<br />
          </>
        ) : (
          <>
            · <b>各项成本</b> 自动取自「店铺运维费用」当月数据 (欧元合计 × 汇率 + 月固定¥), 不用手填<br />
            · <b>收入</b> 按店铺手工录入<br />
            · 单店 <b>店铺利润</b> = 收入 − 各项成本 − 店铺其他费用<br />
          </>
        )}
        · <b>店铺其他费用</b> 由「店铺其他费用」Tab 当月按店合计自动填入 (只读, 改去明细页维护)<br />
        {canSeeSensitive ? (
          <>
            · <b>人工</b> 由「人力系统」自动取数(成都团队当月总人力成本 = 应发 + 公司社保 + 公司公积金), 在 amz 平台锁定不可手填；CD / Mano 平台按店手填 · <b>场地</b> {SHARE_GROUP.join("/")} 三家共享 <b>可手填</b>(没录过的月份按默认 ¥3,800 计), 三家合并成一格填一次, 不重复扣<br />
            · <b>办公室费用明细</b> 是公司级费用，只在 amz 平台的三家合并格里扣一次；CD / Mano 平台显示「—」，不重复扣<br />
            · <b>净利润</b>: {SHARE_GROUP.join("/")} = 三家店铺利润合计 − 共享人工 − 共享场地 − 当月办公室费用明细合计; amz 其余店铺各自 = 店铺利润 − 人工 − 场地 − 办公室费用明细; CD / Mano = 店铺利润 − 人工 − 场地
          </>
        ) : (
          <>· 表格止于<b style={{ color: C.ink }}>店铺利润</b>。人工 / 场地 / 办公室费用明细 / 净利润 属公司级数据，不对本角色开放（如需查看请联系 KK）</>
        )}
      </div>

      {pendingCount > 0 && !pwdOpen && (
        <div style={{ position: "fixed", left: "50%", transform: "translateX(-50%)", bottom: 26, zIndex: 110, background: C.panel, border: "1px solid #b07414", boxShadow: "0 10px 30px rgba(0,0,0,.28)", borderRadius: 10, padding: "10px 16px", display: "flex", alignItems: "center", gap: 14 }}>
          <span style={{ fontSize: 12, color: C.ink }}>
            本次已改 <b style={{ color: C.brand, fontSize: 14 }}>{pendingCount}</b> 项 · 尚未入库, 点右侧确认提交(需密码)
          </span>
          <button onClick={discardAll} style={{ padding: "6px 12px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 6, fontSize: 12, cursor: "pointer" }}>撤销全部</button>
          <button onClick={submitAll} style={{ padding: "6px 16px", background: C.brand, color: "#fff", border: "none", borderRadius: 6, fontSize: 12, cursor: "pointer", fontWeight: 600 }}>确认提交</button>
        </div>
      )}

      {pwdOpen && (
        <div onClick={() => { setPwdOpen(false); setPwd(""); setPwdErr(""); }} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 120 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 22, width: 460, maxHeight: "80vh", overflow: "auto" }}>
            <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>确认提交 {pendingCount} 项改动</div>
            <div style={{ fontSize: 11, color: C.faint, marginBottom: 14 }}>核对无误后输入密码, 一次性写入数据库</div>
            <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, padding: "8px 12px", fontSize: 12, marginBottom: 14 }}>
              <div style={{ display: "flex", color: C.sub, fontSize: 11, paddingBottom: 6, borderBottom: `1px solid ${C.line}` }}>
                <span style={{ width: 90 }}>项目</span>
                <span style={{ width: 90 }}>店铺</span>
                <span style={{ flex: 1, textAlign: "right" }}>原值 → 新值</span>
              </div>
              {Object.values(pendingMap).map(it => (
                <div key={it.key} style={{ display: "flex", alignItems: "center", padding: "5px 0", borderBottom: `1px solid ${C.line}` }}>
                  <span style={{ width: 90, color: C.ink }}>{it.item}</span>
                  <span style={{ width: 90, color: C.sub }}>{it.store}</span>
                  <span style={{ flex: 1, textAlign: "right" }}>
                    <span style={{ color: C.faint }}>{it.oldV ? it.oldV.toFixed(2) : "—"}</span>
                    <span style={{ margin: "0 6px", color: C.faint }}>→</span>
                    <span style={{ color: C.brand, fontWeight: 700 }}>{it.amount.toFixed(2)}</span>
                  </span>
                </div>
              ))}
            </div>
            <div style={{ fontSize: 11, color: C.sub, marginBottom: 4 }}>确认密码</div>
            <input type="password" value={pwd} autoFocus
              onChange={e => { setPwd(e.target.value); setPwdErr(""); }}
              onKeyDown={e => { if (e.key === "Enter") confirmBatch(); if (e.key === "Escape") { setPwdOpen(false); setPwd(""); setPwdErr(""); } }}
              placeholder="输入密码"
              style={{ width: "100%", padding: "9px 12px", background: C.bg, border: `1px solid ${pwdErr ? "#b8433a" : C.line}`, borderRadius: 6, color: C.ink, fontSize: 14, marginBottom: 6 }} />
            {pwdErr && <div style={{ fontSize: 11, color: "#b8433a", marginBottom: 6 }}>{pwdErr}</div>}
            <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
              <button onClick={() => { setPwdOpen(false); setPwd(""); setPwdErr(""); }} style={{ flex: 1, padding: "9px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 13, cursor: "pointer" }}>返回继续改</button>
              <button onClick={confirmBatch} style={{ flex: 1, padding: "9px", background: C.brand, color: "#fff", border: "none", borderRadius: 8, fontSize: 13, cursor: "pointer", fontWeight: 600 }}>确认提交</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------- 财务核算 ----------------
// 完整财务体系 4 大模块 (分阶段落地):
//   ① 订单量与营业额 (本期) - 已完成
//   ② 库存视角: 周转效率 / 库存天数 / 备货周期 / 滞销预警
//   ③ 利润体系: 单品利润 / 末端类目毛利 / 平台费 / 税费 / 净利
//   ④ 现金流体系 + 资本占用: 流入流出 / 应收回款 / 资金占用 / 90 天资金需求预测
// 权限: 仅 admin 可见可读写 (Tab 已在 App 层过滤, 此处兜底)
function Finance() {
  const [finRole, setFinRole] = useState(null);
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data && data.user) setFinRole(getUserRole(data.user.email || ""));
    });
  }, []);
  // 可见/可查: admin + 成都采购(黄丹) — 2026-09-18 KK 定
  const isAdmin = finRole === "admin" || finRole === "cd_procurement" || finRole === "finance";
  // 数据按角色收窄: 黄丹(采购)只见三家 (飞鸟/野趣/屿阔) — 2026-09-18 KK 定
  const myStores = (finRole && ROLE_STORES[finRole]) || null;

  // ---- ① 订单量与营业额 ----
  const [rows, setRows] = useState([]);
  const [fDate1, setFDate1] = useState("");       // 起
  const [fDate2, setFDate2] = useState("");       // 止
  const [fStore, setFStore] = useState("");       // 店铺
  const [fSite, setFSite] = useState("");         // 站点
  const [fAsin, setFAsin] = useState("");         // ASIN
  // 店铺下拉: 固定用当前 6 家店铺 (OPS_FIXED_STORES) — KK 2026-09-17
  // 「财务核算」的 store 口径 = 店铺 (不是品牌), 与发货/库存/运维/月度核算 统一为中文店名, 不再从库里去重
  const storeOpts = myStores || OPS_FIXED_STORES;   // 黄丹只见三家, 下拉同步收窄
  const [siteOpts, setSiteOpts] = useState([]);
  const [loaded, setLoaded] = useState(false);

  const loadSales = async () => {
    let q = supabase.from("finance_daily_sales").select("*");
    if (myStores) q = q.in("store", myStores);
    if (fDate1) q = q.gte("sale_date", fDate1);
    if (fDate2) q = q.lte("sale_date", fDate2);
    if (fStore) q = q.eq("store", fStore);
    if (fSite) q = q.eq("site", fSite);
    if (fAsin.trim()) q = q.ilike("asin", `%${fAsin.trim().toUpperCase()}%`);
    const { data, error } = await q.order("sale_date", { ascending: false }).limit(2000);
    if (error) { alert("读取失败(请先建表 finance_daily_sales): " + error.message); return; }
    setRows(data || []);
    // 首次加载时填充站点下拉 (店铺下拉固定用 OPS_FIXED_STORES)
    if (!loaded) {
      const { data: all } = await supabase.from("finance_daily_sales").select("site");
      const si = [...new Set((all || []).map(r => r.site).filter(Boolean))].sort();
      setSiteOpts(si); setLoaded(true);
    }
  };
  useEffect(() => { if (isAdmin) loadSales(); }, [isAdmin]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (isAdmin && loaded) loadSales(); }, [fDate1, fDate2, fStore, fSite, fAsin]);

  const totQty = rows.reduce((s, r) => s + (r.order_qty || 0), 0);
  const totRev = rows.reduce((s, r) => s + Number(r.revenue || 0), 0);

  // ---- ④ 现金流 ----
  const [cfRows, setCfRows] = useState([]);
  const [cfD1, setCfD1] = useState("");       // 起
  const [cfD2, setCfD2] = useState("");       // 止
  const [cfStore, setCfStore] = useState(""); // 店铺
  const [cfChannel, setCfChannel] = useState(""); // 渠道
  const cfStoreOpts = storeOpts;   // 同上: 固定 6 家中文店铺 (黄丹只见三家)
  const [cfChannelOpts, setCfChannelOpts] = useState([]);
  const [cfLoaded, setCfLoaded] = useState(false);

  const loadCashflow = async () => {
    let q = supabase.from("finance_cashflow").select("*");
    if (myStores) q = q.in("store", myStores);
    if (cfD1) q = q.gte("tx_date", cfD1);
    if (cfD2) q = q.lte("tx_date", cfD2);
    if (cfStore) q = q.eq("store", cfStore);
    if (cfChannel) q = q.eq("channel", cfChannel);
    const { data, error } = await q.order("tx_date", { ascending: false }).limit(3000);
    if (error) { alert("读取失败(请先建表 finance_cashflow): " + error.message); return; }
    setCfRows(data || []);
    // 首次加载时填充渠道下拉 (店铺下拉固定用 OPS_FIXED_STORES)
    if (!cfLoaded) {
      const { data: all } = await supabase.from("finance_cashflow").select("channel");
      const ch = [...new Set((all || []).map(r => r.channel).filter(Boolean))].sort();
      setCfChannelOpts(ch); setCfLoaded(true);
    }
  };
  useEffect(() => { if (isAdmin) loadCashflow(); }, [isAdmin]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (isAdmin && cfLoaded) loadCashflow(); }, [cfD1, cfD2, cfStore, cfChannel]);

  // 现金流汇总: 按币种分组 (流入/流出/净额)
  const cfByCur = useMemo(() => {
    const m = {};
    cfRows.forEach(r => {
      const c = r.currency || "CNY";
      if (!m[c]) m[c] = { income: 0, expense: 0 };
      if (r.type === "income") m[c].income += Number(r.amount || 0);
      else m[c].expense += Number(r.amount || 0);
    });
    return m;
  }, [cfRows]);

  // ⑤ 资本占用 & 资金成本: 拉 shipments 计算
  const [shipRows, setShipRows] = useState([]);
  useEffect(() => {
    if (!isAdmin) return;
    let q = supabase.from("shipments").select("store, ship_date, landed_cost, qty");
    if (myStores) q = q.in("store", myStores);
    q.then(({ data }) => setShipRows(data || []));
  }, [isAdmin]);

  const capitalUsage = useMemo(() => {
    const today = Date.now();
    let totalCost = 0, weightedDays = 0;
    const byStore = {};
    shipRows.forEach(r => {
      if (!r.ship_date || !r.landed_cost) return;
      const cost = Number(r.landed_cost) * Number(r.qty || 0);
      const days = (today - new Date(r.ship_date).getTime()) / 86400000;
      const safeDays = days > 0 ? days : 0;
      totalCost += cost;
      weightedDays += cost * safeDays;
      const st = r.store || "未分类";
      if (!byStore[st]) byStore[st] = { cost: 0, weighted: 0, count: 0 };
      byStore[st].cost += cost;
      byStore[st].weighted += cost * safeDays;
      byStore[st].count += 1;
    });
    const avgDays = totalCost > 0 ? weightedDays / totalCost : 0;
    const annualCost = totalCost * avgDays * 0.12 / 365;  // 12% 年化
    return { totalCost, avgDays, annualCost, byStore };
  }, [shipRows]);

  // 非 admin: 兜底拦截
  if (finRole !== null && !isAdmin) {
    return (
      <div style={{ padding: 60, textAlign: "center", color: C.faint, fontSize: 13, border: `1px dashed ${C.line}`, borderRadius: 12 }}>
        财务核算仅管理员可见
      </div>
    );
  }
  if (finRole === null) return <div style={{ color: C.faint, padding: 40 }}>加载中…</div>;

  return (
    <div>
      {/* 顶部 */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>财务核算</div>
          <div style={{ fontSize: 12, color: C.sub, marginTop: 3 }}>
            运营的财务视角透视：订单营业额 / 库存 / 利润 / 现金流 / 资本占用 · 仅管理员可见
          </div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 11, color: C.faint }}>数据更新于</span>
          <span style={{ fontSize: 12, color: C.ink, fontWeight: 600, padding: "3px 10px", borderRadius: 6, background: C.panel, border: `1px solid ${C.line}` }}>
            今日数据待录入
          </span>
        </div>
      </div>

      {/* ① 订单量与营业额 */}
      <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: "18px 20px", marginBottom: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
          <span style={{ fontSize: 14, fontWeight: 700, color: C.ink }}>① 订单量与营业额</span>
          <span style={{ fontSize: 10, color: C.brand, padding: "2px 8px", borderRadius: 10, border: `1px solid ${C.brand}` }}>已启用</span>
          <span style={{ marginLeft: "auto", fontSize: 11, color: C.faint }}>{rows.length} 行</span>
        </div>

        {/* 筛选器: 日期 / 店铺 / 站点 / ASIN */}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 14 }}>
          <input type="date" value={fDate1} onChange={e => setFDate1(e.target.value)}
            style={{ padding: "6px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12 }} />
          <span style={{ fontSize: 12, color: C.sub }}>至</span>
          <input type="date" value={fDate2} onChange={e => setFDate2(e.target.value)}
            style={{ padding: "6px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12 }} />
          <select value={fStore} onChange={e => setFStore(e.target.value)}
            style={{ padding: "6px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12 }}>
            <option value="">全部店铺</option>
            {storeOpts.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <select value={fSite} onChange={e => setFSite(e.target.value)}
            style={{ padding: "6px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12 }}>
            <option value="">全部站点</option>
            {siteOpts.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <input value={fAsin} onChange={e => setFAsin(e.target.value)} placeholder="ASIN 搜索"
            style={{ padding: "6px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12, width: 150 }} />
        </div>

        {/* 汇总 */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10, marginBottom: 14 }}>
          <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, padding: "12px 14px" }}>
            <div style={{ fontSize: 11, color: C.sub }}>总订单量</div>
            <div style={{ fontSize: 22, fontWeight: 700, color: C.ink, marginTop: 2 }}>{totQty.toLocaleString()}</div>
          </div>
          <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, padding: "12px 14px" }}>
            <div style={{ fontSize: 11, color: C.sub }}>总营业额 (EUR)</div>
            <div style={{ fontSize: 22, fontWeight: 700, color: C.brand, marginTop: 2 }}>€{totRev.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div>
          </div>
          <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, padding: "12px 14px" }}>
            <div style={{ fontSize: 11, color: C.sub }}>客单价 (EUR)</div>
            <div style={{ fontSize: 22, fontWeight: 700, color: C.ink, marginTop: 2 }}>
              {totQty ? "€" + (totRev / totQty).toFixed(2) : "—"}
            </div>
          </div>
        </div>

        {/* 明细表 */}
        {rows.length ? (
          <div style={{ border: `1px solid ${C.line}`, borderRadius: 8, overflow: "hidden" }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr .8fr .6fr 1.2fr .8fr .9fr", background: "#1f3a68", fontSize: 11, color: "#fff", fontWeight: 600 }}>
              {["日期", "店铺", "站点", "ASIN / 产品", "订单量", "营业额"].map(h => (
                <div key={h} style={{ padding: "8px 12px" }}>{h}</div>
              ))}
            </div>
            {rows.map((r, i) => (
              <div key={r.id} style={{ display: "grid", gridTemplateColumns: "1fr .8fr .6fr 1.2fr .8fr .9fr", borderTop: i ? `1px solid ${C.line}` : "none", fontSize: 12, background: i % 2 ? C.bg : "transparent", color: C.ink }}>
                <div style={{ padding: "7px 12px" }}>{r.sale_date}</div>
                <div style={{ padding: "7px 12px" }}>{r.store}</div>
                <div style={{ padding: "7px 12px", color: C.sub }}>{r.site}</div>
                <div style={{ padding: "7px 12px" }}>
                  <span style={{ fontWeight: 600 }}>{r.asin}</span>
                  {r.product_name && <span style={{ color: C.faint, marginLeft: 6, fontSize: 11 }}>{r.product_name}</span>}
                </div>
                <div style={{ padding: "7px 12px" }}>{r.order_qty}</div>
                <div style={{ padding: "7px 12px", color: C.brand, fontWeight: 600 }}>€{Number(r.revenue || 0).toFixed(2)}</div>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ padding: 30, textAlign: "center", color: C.faint, fontSize: 12, border: `1px dashed ${C.line}`, borderRadius: 8 }}>
            暂无数据 · 每天数据由 KK 提供给 WorkBuddy 写入 finance_daily_sales 表
          </div>
        )}
      </div>

      {/* ④ 现金流 */}
      <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: "18px 20px", marginBottom: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
          <span style={{ fontSize: 14, fontWeight: 700, color: C.ink }}>④ 现金流</span>
          <span style={{ fontSize: 10, color: C.brand, padding: "2px 8px", borderRadius: 10, border: `1px solid ${C.brand}` }}>已启用</span>
          <span style={{ marginLeft: "auto", fontSize: 11, color: C.faint }}>{cfRows.length} 行 · 每周账单导入</span>
        </div>

        {/* 筛选: 日期 / 店铺 / 渠道 */}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 14 }}>
          <input type="date" value={cfD1} onChange={e => setCfD1(e.target.value)}
            style={{ padding: "6px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12 }} />
          <span style={{ fontSize: 12, color: C.sub }}>至</span>
          <input type="date" value={cfD2} onChange={e => setCfD2(e.target.value)}
            style={{ padding: "6px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12 }} />
          <select value={cfStore} onChange={e => setCfStore(e.target.value)}
            style={{ padding: "6px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12 }}>
            <option value="">全部店铺</option>
            {cfStoreOpts.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <select value={cfChannel} onChange={e => setCfChannel(e.target.value)}
            style={{ padding: "6px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 6, color: C.ink, fontSize: 12 }}>
            <option value="">全部渠道</option>
            {cfChannelOpts.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>

        {/* 汇总: 按币种分组 */}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
          {Object.keys(cfByCur).length ? Object.entries(cfByCur).map(([cur, v]) => (
            <div key={cur} style={{ display: "flex", gap: 10, flex: 1, minWidth: 260 }}>
              <div style={{ flex: 1, background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, padding: "10px 12px" }}>
                <div style={{ fontSize: 11, color: C.sub }}>总流入 ({cur})</div>
                <div style={{ fontSize: 18, fontWeight: 700, color: C.brand, marginTop: 2 }}>+{v.income.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div>
              </div>
              <div style={{ flex: 1, background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, padding: "10px 12px" }}>
                <div style={{ fontSize: 11, color: C.sub }}>总流出 ({cur})</div>
                <div style={{ fontSize: 18, fontWeight: 700, color: C.drop, marginTop: 2 }}>-{v.expense.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div>
              </div>
              <div style={{ flex: 1, background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, padding: "10px 12px" }}>
                <div style={{ fontSize: 11, color: C.sub }}>净额 ({cur})</div>
                <div style={{ fontSize: 18, fontWeight: 700, color: (v.income - v.expense) >= 0 ? C.ink : C.drop, marginTop: 2 }}>
                  {(v.income - v.expense).toLocaleString(undefined, { maximumFractionDigits: 2 })}
                </div>
              </div>
            </div>
          )) : (
            <div style={{ width: "100%", padding: 16, textAlign: "center", color: C.faint, fontSize: 12 }}>暂无现金流数据</div>
          )}
        </div>

        {/* 明细表 */}
        {cfRows.length ? (
          <div style={{ border: `1px solid ${C.line}`, borderRadius: 8, overflow: "hidden" }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr .9fr .8fr .7fr 1fr .7fr 1.6fr", background: "#1f3a68", fontSize: 11, color: "#fff", fontWeight: 600 }}>
              {["日期", "店铺", "渠道", "类型", "金额", "币种", "备注"].map(h => (
                <div key={h} style={{ padding: "8px 12px" }}>{h}</div>
              ))}
            </div>
            {cfRows.map((r, i) => (
              <div key={r.id} style={{ display: "grid", gridTemplateColumns: "1fr .9fr .8fr .7fr 1fr .7fr 1.6fr", borderTop: i ? `1px solid ${C.line}` : "none", fontSize: 12, background: i % 2 ? C.bg : "transparent", color: C.ink }}>
                <div style={{ padding: "7px 12px" }}>{r.tx_date}</div>
                <div style={{ padding: "7px 12px" }}>{r.store}</div>
                <div style={{ padding: "7px 12px", color: C.sub }}>{r.channel}</div>
                <div style={{ padding: "7px 12px", color: r.type === "income" ? C.brand : C.drop, fontWeight: 600 }}>
                  {r.type === "income" ? "流入" : "流出"}
                </div>
                <div style={{ padding: "7px 12px", fontWeight: 600 }}>{Number(r.amount || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}</div>
                <div style={{ padding: "7px 12px", color: C.sub }}>{r.currency}</div>
                <div style={{ padding: "7px 12px", color: C.faint, fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.note || "—"}</div>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ padding: 24, textAlign: "center", color: C.faint, fontSize: 12, border: `1px dashed ${C.line}`, borderRadius: 8 }}>
            暂无数据 · 每周账单 Excel 导入 finance_cashflow 表
          </div>
        )}
      </div>

      {/* ⑤ 资本占用 & 资金成本 */}
      <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: "18px 20px", marginBottom: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
          <span style={{ fontSize: 14, fontWeight: 700, color: C.ink }}>⑤ 资本占用 & 资金成本</span>
          <span style={{ fontSize: 10, color: C.brand, padding: "2px 8px", borderRadius: 10, border: `1px solid ${C.brand}` }}>已启用</span>
          <span style={{ marginLeft: "auto", fontSize: 11, color: C.faint }}>公式: 成本 × 持有天数 × 年化 12% / 365</span>
        </div>
        <div style={{ fontSize: 12, color: C.sub, marginBottom: 14 }}>
          库存金额(到仓价×数量)/ 资金占用 / 未来 90 天资金需求预测 · 资金需求待日级分析 + 库存完善后接入
        </div>

        {/* 3 个核心数字 */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10, marginBottom: 14 }}>
          <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, padding: "12px 14px" }}>
            <div style={{ fontSize: 11, color: C.sub }}>资本占用 (库存金额)</div>
            <div style={{ fontSize: 20, fontWeight: 700, color: C.ink, marginTop: 2 }}>¥{capitalUsage.totalCost.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div>
            <div style={{ fontSize: 10, color: C.faint, marginTop: 2 }}>在途 ¥0 (暂无在途表)</div>
          </div>
          <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, padding: "12px 14px" }}>
            <div style={{ fontSize: 11, color: C.sub }}>资金成本 (年化 12%)</div>
            <div style={{ fontSize: 20, fontWeight: 700, color: C.drop, marginTop: 2 }}>¥{capitalUsage.annualCost.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div>
            <div style={{ fontSize: 10, color: C.faint, marginTop: 2 }}>平均持有 {capitalUsage.avgDays.toFixed(1)} 天</div>
          </div>
          <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, padding: "12px 14px" }}>
            <div style={{ fontSize: 11, color: C.sub }}>90 天资金需求预测</div>
            <div style={{ fontSize: 20, fontWeight: 700, color: C.faint, marginTop: 2 }}>待接入</div>
            <div style={{ fontSize: 10, color: C.faint, marginTop: 2 }}>需日级分析 + 库存周转</div>
          </div>
        </div>

        {/* 店铺维度明细 */}
        {Object.keys(capitalUsage.byStore).length ? (
          <div style={{ border: `1px solid ${C.line}`, borderRadius: 8, overflow: "hidden" }}>
            <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr 1fr 1fr 0.8fr", background: "#1f3a68", fontSize: 11, color: "#fff", fontWeight: 600 }}>
              {["店铺", "成本金额", "持有天加权", "平均持有", "记录数"].map(h => (
                <div key={h} style={{ padding: "8px 12px" }}>{h}</div>
              ))}
            </div>
            {Object.entries(capitalUsage.byStore).map(([st, v], i) => {
              const avg = v.cost > 0 ? v.weighted / v.cost : 0;
              return (
                <div key={st} style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr 1fr 1fr 0.8fr", borderTop: i ? `1px solid ${C.line}` : "none", fontSize: 12, background: i % 2 ? C.bg : "transparent", color: C.ink }}>
                  <div style={{ padding: "7px 12px", fontWeight: 600 }}>{st}</div>
                  <div style={{ padding: "7px 12px" }}>¥{v.cost.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div>
                  <div style={{ padding: "7px 12px", color: C.sub }}>¥{v.weighted.toLocaleString(undefined, { maximumFractionDigits: 0 })}</div>
                  <div style={{ padding: "7px 12px" }}>{avg.toFixed(1)} 天</div>
                  <div style={{ padding: "7px 12px", color: C.faint }}>{v.count}</div>
                </div>
              );
            })}
          </div>
        ) : (
          <div style={{ padding: 18, textAlign: "center", color: C.faint, fontSize: 12, border: `1px dashed ${C.line}`, borderRadius: 8 }}>
            暂无发货记录数据 · 等发货记录录入后自动计算
          </div>
        )}
      </div>

      {/* ②③ 待建模块占位 */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 14 }}>
        {[
          { t: "② 库存视角", d: "周转效率 / 库存天数 / 备货周期 / 滞销预警", ds: "products.st × FBA 库存 × 销售速率（需 SP-API）" },
          { t: "③ 利润体系", d: "单品利润 / 末端类目毛利 / 平台费 / 税费 / 净利", ds: "采购成本（finance_unit_cost）+ 售价（SP-API）+ 平台费 / 广告 / VAT" },
        ].map(m => (
          <div key={m.t} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: "18px 20px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
              <span style={{ fontSize: 14, fontWeight: 700, color: C.ink }}>{m.t}</span>
              <span style={{ fontSize: 10, color: C.faint, marginLeft: "auto", padding: "2px 8px", borderRadius: 10, border: `1px solid ${C.line}` }}>待建设</span>
            </div>
            <div style={{ fontSize: 12, color: C.sub, marginBottom: 8 }}>{m.d}</div>
            <div style={{ fontSize: 11, color: C.faint }}>{m.ds}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------- 品牌货架 (三层展开: 品牌 → 大类 → 类目) ----------------
function Shelf() {
  const [shelfErr, setShelfErr] = useState(null);
  useEffect(() => {
    (async () => {
      try { await fetchShelfData(); }
      catch (e) { console.error("Shelf fetch err:", e); setShelfErr(String(e)); }
    })();
  }, []);
  const brands = Object.keys(BRAND_SHELF);
  // 改状态权限: 按拖拽权限框住 (KK: 货架改状态与进度拖拽同权限)
  //   sFull (admin/fr) 全改; 角色只能改自己负责阶段的 leaf/product 状态
  const [shelfEmail, setShelfEmail] = useState("");
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => { if (data && data.user) setShelfEmail(data.user.email || ""); });
  }, []);
  const sRole = getUserRole(shelfEmail);
  const sFull = sRole === "admin" || sRole === "fr";
  // 类目(cat)改状态: admin/fr 全开; 成都·供应链(雪梅 cd_supplier) 也开放 — KK 2026-10-23
  const sCatSt = sFull || sRole === "cd_supplier";
  const sMyBoxes = sRole === "cd_supplier" ? ["h1"]
    : sRole === "cd_link" ? ["h2"]
    : sRole === "cd_promotion" ? ["h3", "h4"] : [];
  const canEditSt = (leafId) => sFull || sMyBoxes.includes(handoffMap[leafId]);
  // 一致性校验: 状态必须匹配当前阶段 (BOX_ALLOWED_ST)
  const checkStBox = (leafId, newSt) => {
    const box = handoffMap[leafId];
    if (!box) return null; // 不在交接框, 4 档自由
    const allowed = BOX_ALLOWED_ST[box];
    if (allowed && !allowed.includes(newSt)) {
      const boxTitle = (HANDOFF_BOXES.find(b => b.id === box) || {}).title || box;
      const stLabel = SHELF_ST[newSt] ? SHELF_ST[newSt].label : newSt;
      return `状态不一致：该类目当前在「${boxTitle}」，此阶段只允许「${allowed.map(s => SHELF_ST[s].label).join(" / ")}」，不能标为「${stLabel}」。\n请先在开发进度里把它拖到正确阶段（或由管理员操作）。`;
    }
    return null;
  };
  const [plat, setPlat] = useState("amz");     // 平台: amz / manomano / cd (KK 2026-12-13)
  const [openB, setOpenB] = useState({});      // 展开的品牌
  const [openG, setOpenG] = useState({});      // 展开的大类, key = brand|groupIdx
  const [openC, setOpenC] = useState({});      // 展开的类目, key = brand|groupIdx|catIdx
  const [filterC, setFilterC] = useState({});  // 每个类目的筛选: undefined|'selling'|'idle'
  const [openL, setOpenL] = useState({});      // 展开的末端类目, key = ckey|leafIdx
  const [projectFor, setProjectFor] = useState(null); // 跳转 Project 弹窗
  // 交接状态: leaf_id → box_key (供 leaf 行显示阶段标签, 与开发进度拖拽同步)
  const [handoffMap, setHandoffMap] = useState({});
  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.from("monitor_handoff").select("leaf_id, box_key");
      if (!error) {
        const m = {};
        (data || []).forEach(h => { m[h.leaf_id] = h.box_key; });
        setHandoffMap(m);
      }
    })();
  }, []);

  const countCats = (groups) => {
    const n = { total: 0, selling: 0, idle: 0, skip: 0, researched_skip: 0 };
    groups.forEach(g => g.cats.forEach(c => { n.total++; if (n[c.st] !== undefined) n[c.st]++; }));
    return n;
  };

  // 聚合某 cat 数组的在售 + 在调研数 (基于 CAT_DETAIL 查 leaves/products 的 st)
  const tallyScope = (catsArr) => {
    const n = { sell: 0, idle: 0 };
    for (const c of catsArr) {
      const d = CAT_DETAIL[c.name] || CAT_DETAIL[c.name + " || " + c.name];
      if (!d) continue;
      if (d.leaves) {
        for (const l of d.leaves) {
          if (l.st === "idle" && (!l.products || !l.products.length)) n.idle++;
          for (const p of (l.products || [])) {
            if (p.st === "selling") n.sell++;
            else if (p.st === "idle") n.idle++;
          }
        }
      } else if (d.products) {
        for (const p of d.products) {
          if (p.st === "selling") n.sell++;
          else if (p.st === "idle") n.idle++;
        }
      }
    }
    return n;
  };

  // —— 编辑功能 (P0) ——
  const [edit, setEdit] = useState(null);       // { type, table, id, st, label } 改状态弹窗
  const [addProd, setAddProd] = useState(null); // { leafId } 加产品弹窗
  const [prodName, setProdName] = useState("");
  const [prodAsin, setProdAsin] = useState("");
  const [addSup, setAddSup] = useState(null);   // { leafId } 加供应商弹窗
  const [supFactory, setSupFactory] = useState("");
  const [supContact, setSupContact] = useState("");
  const [supMain, setSupMain] = useState("");
  const [addLeaf, setAddLeaf] = useState(null); // { catId, catName } 加末端类目弹窗
  const [leafName, setLeafName] = useState("");
  const [leafPath, setLeafPath] = useState("");
  const [tick, setTick] = useState(0);

  // —— 类目侧栏 (KK 2026-11-27) ——
  // 四块: 在售产品 / 调研报告外链 / 判断选项 / 分析记录
  const [sideCat, setSideCat] = useState(null);
  const openSide = (c, path) => setSideCat({
    id: c.id, name: c.name, path: path || c.name, st: c.st,
    children: c.children || [],
    reports: Array.isArray(c.reports) ? c.reports : [],
    analysis: Array.isArray(c.analysis) ? c.analysis : [],
  });
  const patchSide = (patch) => setSideCat(s => (s ? { ...s, ...patch } : s));

  // 侧栏第三块改状态: 与类目状态点同一套值 + 同一套交接联动
  const sideSaveSt = async (newSt) => {
    if (!sideCat) return;
    if (!sCatSt) { alert("无权修改类目状态：仅管理员/法国、以及成都·供应链可改"); return; }
    const { error } = await supabase.from("shelf_cats").update({ st: newSt }).eq("id", sideCat.id);
    if (error) { alert("保存失败: " + error.message); return; }
    if (newSt === "idle") {
      await supabase.from("monitor_handoff").insert({ cat_id: sideCat.id, box_key: "h1", start_at: new Date().toISOString() });
    }
    if (newSt === "skip" || newSt === "researched_skip") {
      await supabase.from("monitor_handoff").delete().eq("cat_id", sideCat.id);
    }
    patchSide({ st: newSt });
    await refreshShelf();
  };

  // 侧栏第二/四块写库 (jsonb 整数组覆盖)
  const sideSaveField = async (field, next) => {
    if (!sideCat) return false;
    const { error } = await supabase.from("shelf_cats").update({ [field]: next }).eq("id", sideCat.id);
    if (error) { alert("保存失败: " + error.message); return false; }
    patchSide(field === "cat_reports" ? { reports: next } : { analysis: next });
    await refreshShelf();
    return true;
  };

  const refreshShelf = async () => {
    await fetchShelfData();
    setTick(t => t + 1);
  };

  const saveSt = async (newSt) => {
    if (!edit) return;
    // 权限: 改状态按拖拽权限框住 (只能改自己负责阶段的)
    if (edit.type === "leaf" && !canEditSt(edit.id)) {
      alert("无权操作：你只能修改自己负责阶段（拖拽范围内）的类目状态"); return;
    }
    if (edit.type === "product" && edit.leafId && !canEditSt(edit.leafId)) {
      alert("无权操作：你只能修改自己负责阶段（拖拽范围内）的产品状态"); return;
    }
    // 一致性: 新状态必须匹配当前阶段 (BOX_ALLOWED_ST)
    const boxLeafId = edit.type === "leaf" ? edit.id : (edit.type === "product" ? edit.leafId : null);
    if (boxLeafId) {
      const msg = checkStBox(boxLeafId, newSt);
      if (msg) { alert(msg); return; }
    }
    // leaf 离开 idle 状态时清掉 phase, 避免残留
    const payload = edit.type === "leaf" && newSt !== "idle" ? { st: newSt, phase: null } : { st: newSt };
    const { error } = await supabase.from(edit.table).update(payload).eq("id", edit.id);
    if (error) { alert("保存失败: " + error.message); return; }
    // 自动入框: cat 状态改为 idle 时, 同步加进 monitor_handoff h1 框 (KK 2026-08-10)
    if (edit.type === "cat" && newSt === "idle") {
      await supabase.from("monitor_handoff").insert({
        cat_id: edit.id,
        box_key: "h1",
        start_at: new Date().toISOString(),
      });
    }
    // 自动出框: cat 改为不做时, 从两个闭环消失 (KK 2026-08-10)
    if (edit.type === "cat" && (newSt === "skip" || newSt === "researched_skip")) {
      await supabase.from("monitor_handoff").delete().eq("cat_id", edit.id);
    }
    setEdit(null);
    await refreshShelf();
  };

  // 保存调研阶段 (仅 leaf 的 idle 细分): 同时把 st 置为 idle, phase 写入
  const savePhase = async (phase) => {
    if (!edit) return;
    const { error } = await supabase.from("shelf_leaves").update({ st: "idle", phase }).eq("id", edit.id);
    if (error) { alert("保存失败: " + error.message); return; }
    setEdit(null);
    await refreshShelf();
  };

  // 清除调研阶段 (回到笼统"在调研")
  const clearPhase = async () => {
    if (!edit) return;
    const { error } = await supabase.from("shelf_leaves").update({ phase: null }).eq("id", edit.id);
    if (error) { alert("保存失败: " + error.message); return; }
    setEdit(null);
    await refreshShelf();
  };

  // 行内下拉直接保存 (接受 leafId, 不依赖 edit state)
  const savePhaseFor = async (leafId, phase) => {
    const { error } = await supabase.from("shelf_leaves").update({ st: "idle", phase }).eq("id", leafId);
    if (error) { alert("保存失败: " + error.message); return; }
    await refreshShelf();
  };
  const clearPhaseFor = async (leafId) => {
    const { error } = await supabase.from("shelf_leaves").update({ phase: null }).eq("id", leafId);
    if (error) { alert("保存失败: " + error.message); return; }
    await refreshShelf();
  };

  const submitAddProduct = async () => {
    if (!addProd) return;
    if (!prodName.trim()) { alert("产品名不能为空"); return; }
    const { error } = await supabase.from("products").insert({
      leaf_id: addProd.leafId,
      name: prodName.trim(),
      asin: prodAsin.trim() || null,
      st: "idle",
      amazon_site: "FR",
    });
    if (error) { alert("添加失败: " + error.message); return; }
    setAddProd(null); setProdName(""); setProdAsin("");
    await refreshShelf();
  };

  const submitAddSupplier = async () => {
    if (!addSup) return;
    if (!supFactory.trim()) { alert("工厂名不能为空"); return; }
    const { error } = await supabase.from("suppliers").insert({
      leaf_id: addSup.leafId,
      factory: supFactory.trim(),
      contact: supContact.trim() || null,
      main_products: supMain.trim() || null,
    });
    if (error) { alert("添加失败: " + error.message); return; }
    setAddSup(null); setSupFactory(""); setSupContact(""); setSupMain("");
    await refreshShelf();
  };

  // 加末端类目 (leaf): leaf_name 必填, path 可空
  const submitAddLeaf = async () => {
    if (!addLeaf) return;
    if (!leafName.trim()) { alert("末端类目名不能为空"); return; }
    const { data, error } = await supabase.from("shelf_leaves").insert({
      cat_id: addLeaf.catId,
      leaf_name: leafName.trim(),
      path: leafPath.trim() || null,
      st: "ready",
    }).select().single();
    if (error) { alert("添加失败: " + error.message); return; }
    // 仅 phase=planning 的 leaf 才同步进 h1 框 (拉数据阶段)
    if (data && data.id && data.phase === "planning") {
      await supabase.from("monitor_handoff").upsert({
        leaf_id: data.id,
        box_key: "h1",
        start_at: new Date().toISOString(),
      }, { onConflict: "leaf_id" });
    }
    setAddLeaf(null); setLeafName(""); setLeafPath("");
    await refreshShelf();
  };

  // 状态点: 默认仅 sFull (admin/fr) 可点; 传入 enabled 可放开到"本阶段负责人"
  const stDot = (s, onClick, extra, enabled) => {
    const can = enabled === undefined ? sFull : enabled;
    return (
      <span onClick={can ? onClick : undefined}
        style={{ width: 8, height: 8, borderRadius: 2, background: SHELF_ST[s] ? SHELF_ST[s].color : C.faint, display: "inline-block", cursor: can ? "pointer" : "default", opacity: can ? 1 : 0.45, ...(extra || {}) }}
        title={can ? "点击修改状态" : "仅管理员/法国或本阶段负责人可修改"} />
    );
  };

  // 侧栏入口按钮 › (行尾) · 点行只展开, 点它才开侧栏 (东欧同款交互)
  const sideBtn = (c, path) => (
    <span onClick={(e) => { e.stopPropagation(); openSide(c, path); }}
      title="打开类目侧栏：在售产品 / 调研报告 / 判断 / 分析"
      style={{
        marginLeft: 8, minWidth: 22, height: 20, padding: "0 6px", borderRadius: 5,
        display: "inline-flex", alignItems: "center", justifyContent: "center",
        color: C.brand, border: `1px solid ${C.line}`, background: C.panel,
        cursor: "pointer", fontSize: 14, lineHeight: 1, flex: "0 0 auto",
      }}>›</span>
  );

  // 子类目递归渲染 (cat 嵌套: Transport et voyages > Accessoires voiture > leaves)
  const renderCatTree = (children, parentKey, depth) => children && children.length ? sortCatsBySt(children).map((sub, si) => {
    void si;
    // 展开状态 key 必须用类目 id。
    // 原用兄弟序号 si，但「根类目隐藏名字行」那段是把子类目逐个单独喂进来的
    // (renderCatTree([sub], `${gkey}|root${ci}`, 1))，单个元素 si 恒为 0，
    // 导致同层所有兄弟共用同一个 key → 点一个全都展开。KK 2026-11-27 报。
    const subKey = `${parentKey}|${sub.id != null ? sub.id : "sub" + si}`;
    const subOpen = !!openC[subKey];
    const pad = 58 + depth * 18;
    return (
      <div key={sub.id != null ? sub.id : "s" + si} style={{ borderTop: si ? `1px solid ${C.line}` : "none" }}>
        <div onClick={() => setOpenC(s => ({ ...s, [subKey]: !s[subKey] }))}
          style={{ display: "flex", alignItems: "center", gap: 9, padding: `10px 16px 10px ${pad}px`, cursor: "pointer", background: C.panel2 }}>
          <Caret open={subOpen} small />
          {stDot(sub.st, (e) => { e.stopPropagation(); setEdit({ type: "cat", table: "shelf_cats", id: sub.id, st: sub.st, label: sub.name }); }, null, sCatSt)}
          <span style={{ fontSize: 13, color: C.ink }}>{sub.name}</span>
          {(sub.st === "skip" || sub.st === "researched_skip") && (<span style={{ padding: "2px 8px", borderRadius: 4, fontSize: 10, fontWeight: 600, background: "#dc2626", color: "#fff", marginLeft: 8 }}>不做</span>)}
          <span style={{ marginLeft: "auto", fontSize: 11, display: "inline-flex", gap: 10 }}>
            {(() => {
              const t = tallyCatDeepV2(sub);
              return (
                <>
                  <span style={{ color: "#0f8b7e", fontWeight: 600 }}>在售 {t.sell}</span>
                  <span style={{ color: C.sub }}>在调研 {t.idle}</span>
                </>
              );
            })()}
          </span>
          {sideBtn(sub)}
        </div>
        {subOpen && sub.children && sub.children.length > 0 && (
          <div style={{ background: C.bg, borderTop: `1px solid ${C.line}` }}>
            {renderCatTree(sub.children, subKey, depth + 1)}
          </div>
        )}
      </div>
    );
  }) : null;


  return (
    <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
      {/* 左列: 货架树。右侧详情展开时这一列自动向左收缩, 不被遮罩盖住 (KK 2026-11-30) */}
      <div style={{ flex: 1, minWidth: 0 }}>
{false && (<>
            <SectionTitle t="品牌货架" sub="品牌 → 大类 → 类目，逐层点开。在售 / 还没动 / 不做 / 已调研不做" />

      {/* 图例 */}
      <div style={{ display: "flex", gap: 16, marginBottom: 18 }}>
        {Array.from(new Map(Object.entries(SHELF_ST).map(([k, v]) => [v.label, [k, v]])).values()).map(([k, v]) => (
          <div key={k} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: C.sub }}>
            <span style={{ width: 10, height: 10, borderRadius: 3, background: v.color, display: "inline-block" }} />{v.label}
          </div>
        ))}
      </div>
      </>)}

      {/* 平台切换 (KK 2026-12-13): 亚马逊 / ManoMano / Cdiscount */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14, flexWrap: "wrap" }}>
        <span style={{ fontSize: 12, color: C.sub }}>平台</span>
        <select value={plat} onChange={(e) => setPlat(e.target.value)}
          style={{ padding: "7px 10px", background: C.panel, color: C.ink, border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 13, outline: "none", minWidth: 160, cursor: "pointer" }}>
          <option value="amz">amazon 亚马逊</option>
          <option value="manomano">manomano</option>
          <option value="cd">cd Cdiscount</option>
        </select>
      </div>

      {plat === "manomano" && <OfficialShelf plat="manomano" canEditSt={sCatSt} me={shelfEmail} />}
      {plat === "cd" && <OfficialShelf plat="cd" canEditSt={sCatSt} me={shelfEmail} />}

      <div style={{ display: plat === "amz" ? "flex" : "none", flexDirection: "column", gap: 10 }}>
        {brands.map(b => {
          const info = BRAND_SHELF[b];
          const n = countCats(info.groups);
          const isOpen = !!openB[b];
          return (
            <div key={b} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, overflow: "hidden" }}>
              {/* 品牌行 */}
              <div onClick={() => setOpenB(s => ({ ...s, [b]: !s[b] }))}
                style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 16px", cursor: "pointer" }}>
                <Caret open={isOpen} />
                <span style={{ fontSize: 15, fontWeight: 700 }}>{info.fullName || b}</span>
                <span style={{ fontSize: 11, color: C.faint }}>{info.store}</span>
                <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
                  <span style={{ color: C.sub }}>
                    {info.flat ? `${n.total} 类目` : `${info.groups.length} 大类 · ${n.total} 二级类目`}
                  </span>
                  {(() => {
                    const t = tallyScope(info.flat ? info.groups[0].cats : info.groups.flatMap(g => g.cats));
                    return (
                      <>
                        <span style={{ color: SHELF_ST.selling.color, fontWeight: 600 }}>在售 {t.sell}</span>
                        <span style={{ color: C.sub }}>在调研 {t.idle}</span>
                      </>
                    );
                  })()}
                </span>
              </div>

              {/* 大类层 (flat 品牌: 类目竖向单列排列, 每行一项) */}
              {isOpen && info.flat && (
                <div style={{ borderTop: `1px solid ${C.line}` }}>
                  {info.groups[0].cats.map((c, ci) => {
                    return (
                      <div key={ci} style={{ display: "flex", alignItems: "center", gap: 9, padding: "11px 16px 11px 34px", borderTop: ci ? `1px solid ${C.line}` : "none" }}>
                        {stDot(c.st, (e) => { e.stopPropagation(); setEdit({ type: "cat", table: "shelf_cats", id: c.id, st: c.st, label: c.name }); }, null, sCatSt)}
                        <span style={{ fontSize: 13, color: C.ink }}>{c.name}</span>
                        <span style={{ marginLeft: "auto" }}>{sideBtn(c, c.name)}</span>
                      </div>
                    );
                  })}
                </div>
              )}
              {isOpen && !info.flat && (
                <div style={{ borderTop: `1px solid ${C.line}` }}>
                  {info.groups.map((g, gi) => {
                    const gkey = `${b}|${gi}`;
                    const gOpen = !!openG[gkey];
                    const gn = { selling: 0, ready: 0, idle: 0, skip: 0 };
                    g.cats.forEach(c => gn[c.st]++);
                    return (
                      <div key={gi} style={{ borderTop: gi ? `1px solid ${C.line}` : "none" }}>
                        <div onClick={() => { setOpenG(s => ({ ...s, [gkey]: !s[gkey] })); setOpenC(s => { const ns = {...s}; Object.keys(ns).forEach(k => { if (k.startsWith(gkey + "|")) delete ns[k]; }); return ns; }); }}
                          style={{ display: "flex", alignItems: "center", gap: 9, padding: "11px 16px 11px 34px", cursor: "pointer", background: C.panel2 }}>
                          <Caret open={gOpen} small />
                          <span style={{ fontSize: 13, fontWeight: 600 }}>{g.name}</span>
                          <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, fontSize: 11 }}>
                            <span style={{ color: C.faint }}>{g.cats.length} 项</span>
                            {(() => {
                              const t = tallyScope(g.cats);
                              return (
                                <>
                                  <span style={{ color: SHELF_ST.selling.color, fontWeight: 600 }}>在售 {t.sell}</span>
                                  <span style={{ color: C.sub }}>在调研 {t.idle}</span>
                                </>
                              );
                            })()}
                          </span>
                        </div>
                        {/* 类目层 (竖向单列, 可点开看 产品/供应商) */}
                        {gOpen && (
                          g.cats.length ? (
                            <div>
                              {sortCatsBySt(g.cats).map((c, ci) => {
                                // 根 cat (parent_cat_id = NULL): 自动展开其 children, 隐藏名字行 (避免与大类名重复)
                                if (c.parent_cat_id === null || c.parent_cat_id === undefined) {
                                  return c.children && c.children.length > 0 ? (
                                    <div key={ci} style={{ background: C.bg, borderTop: `1px solid ${C.line}` }}>
                                            {sortCatsBySt(c.children).map((sub, si) => {
                                        try { return renderCatTree([sub], `${gkey}|root${ci}`, 1); } catch (e) { console.error("root cat nested err:", e); return null; }
                                      })}
                                    </div>
                                  ) : null;
                                }
                                if (c.st === "skip" || c.st === "researched_skip") {
                                  return (
                                    <div key={ci} style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 16px 10px 58px", borderTop: `1px solid ${C.line}` }}>
                                      <span style={{ fontSize: 13, color: C.faint }}>{c.name}</span>
                                      <span style={{ marginLeft: "auto", padding: "2px 10px", borderRadius: 4, fontSize: 11, fontWeight: 600, background: "#fdecea", color: "#b8433a", border: "1px solid #efc4bf" }}>
                                        不做
                                      </span>
                                    </div>
                                  );
                                }
                                const ckey = `${gkey}|${c.id}`;
                                const cOpen = !!openC[ckey];
                                const detail = catDetail(c.name, g.name);
                                return (
                                  <div key={ci} style={{ borderTop: `1px solid ${C.line}` }}>
                                    <div onClick={() => setOpenC(st => ({ ...st, [ckey]: !st[ckey] }))}
                                      style={{ display: "flex", alignItems: "center", gap: 9, padding: "10px 16px 10px 58px", cursor: "pointer" }}>
                                      <Caret open={cOpen} small />
                                      {stDot(c.st, (e) => { e.stopPropagation(); setEdit({ type: "cat", table: "shelf_cats", id: c.id, st: c.st, label: c.name }); }, null, sCatSt)}
                                      <span style={{ fontSize: 13, color: C.ink }}>{c.name}</span>
                                      <span onClick={(e) => {
                                          e.stopPropagation();
                                          if (c.chatUrl) { window.open(c.chatUrl, "_blank", "noopener,noreferrer"); return; }
                                          setProjectFor({ name: c.name, path: `${g.name} › ${c.name}`, chatName: c.chatName });
                                        }}
                                        style={{ fontSize: 11, color: C.brand, cursor: "pointer", marginLeft: 6 }}>
                                        · 进入分析 →
                                      </span>
                                      {(() => {
                                        const prods = detail ? (detail.leaves ? detail.leaves.flatMap(l => l.products) : (detail.products || [])) : [];
                                        const leaves = detail && detail.leaves ? detail.leaves : [];
                                        const researchLeaves = leaves.filter(l => l.st === "idle" && (!l.products || !l.products.length)).length;
                                        const doneSkipLeaves = leaves.filter(l => l.st === "researched_skip").length;
                                        const sell = prods.filter(p => p.st === "selling").length;
                                        const res = prods.filter(p => p.st === "idle").length + researchLeaves;
                                        if (!prods.length && !researchLeaves && !doneSkipLeaves) return null;
                                        const cur = filterC[ckey];
                                        const toggle = (v, e) => { e.stopPropagation(); setFilterC(st => ({ ...st, [ckey]: st[ckey] === v ? undefined : v })); if (!openC[ckey]) setOpenC(st => ({ ...st, [ckey]: true })); };
                                        const chip = (active, color) => ({ cursor: "pointer", padding: "1px 7px", borderRadius: 10, border: `1px solid ${active ? color : "transparent"}`, background: active ? `${color}22` : "transparent", color });
                                        return (
                                          <span style={{ marginLeft: "auto", fontSize: 11, display: "flex", gap: 4 }}>
                                            <span onClick={(e) => toggle("selling", e)} style={chip(cur === "selling", SHELF_ST.selling.color)}>在售 {sell}</span>
                                            <span onClick={(e) => toggle("idle", e)} style={chip(cur === "idle", C.sub)}>在调研 {res}</span>
                                            <span onClick={(e) => toggle("researched_skip", e)} style={chip(cur === "researched_skip", C.faint)}>已调研不做 {doneSkipLeaves}</span>
                                          </span>
                                        );
                                      })()}
                                      {sideBtn(c, `${g.name} › ${c.name}`)}
                                    </div>
                                    {cOpen && ((c.children && c.children.length > 0) || (detail && detail.suppliers && detail.suppliers.length > 0)) && (
                                      <div style={{ background: C.bg, borderTop: `1px solid ${C.line}` }}>
                                        {/* 子类目 (cat 嵌套, 包 try-catch 防止渲染报错) */}
                                        {c.children && c.children.length > 0 && (() => {
                                          try { return renderCatTree(c.children, ckey, 1); } catch (e) { console.error("cat nested render err:", e); return null; }
                                        })()}
                                        {/* 产品不在树上展示, 统一在右侧类目详情面板看 (KK 2026-11-30) */}
                                        {/* 供应商: 显示在子类目之后 */}
                                        {detail && detail.suppliers && detail.suppliers.length > 0 && (
                                          <div style={{ padding: '0 16px 8px 82px' }}>
                                            <div style={{ fontSize: 11, color: C.sub, fontWeight: 700, letterSpacing: '.04em', marginBottom: 4 }}>供应商</div>
                                            {detail.suppliers.map((sp, si) => (
                                              <div key={si} style={{ fontSize: 12, padding: '4px 0', lineHeight: 1.6 }}>
                                                <span style={{ color: C.ink, fontWeight: 600 }}>{sp.factory}</span>
                                                <span style={{ color: C.sub }}> · {sp.contact}</span>
                                                <div style={{ color: C.faint, fontSize: 11 }}>主要产品：{sp.products}</div>
                                              </div>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    )}
                                      </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div style={{ fontSize: 12, color: C.faint, padding: "10px 16px 14px 58px", borderTop: `1px solid ${C.line}` }}>待录入</div>
                          )
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* 改状态浮层 */}
      {edit && (
        <div onClick={() => setEdit(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 120 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 22, width: 400, maxHeight: "80vh", overflow: "auto" }}>
            <div style={{ fontSize: 12, color: C.sub, marginBottom: 6 }}>修改状态</div>
            <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 16 }}>{edit.label}</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {Array.from(new Map(Object.entries(SHELF_ST).map(([k, v]) => [v.label, [k, v]])).values()).map(([k, v]) => (
                <div key={k} onClick={() => saveSt(k)}
                  style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 8, cursor: "pointer",
                    border: `1px solid ${edit.st === k ? v.color : C.line}`, background: edit.st === k ? `${v.color}22` : "transparent", color: C.ink, fontSize: 13 }}>
                  <span style={{ width: 10, height: 10, borderRadius: 3, background: v.color, display: "inline-block" }} />
                  {v.label}
                  {edit.st === k && <span style={{ marginLeft: "auto", fontSize: 11, color: v.color }}>当前</span>}
                </div>
              ))}
            </div>
            {edit.type === "leaf" && edit.st === "idle" && (
              <>
                <div style={{ fontSize: 11, color: C.sub, margin: "14px 0 8px", fontWeight: 600 }}>在调研细分阶段</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {Object.entries(LEAF_PHASE).map(([k, v]) => (
                    <div key={k} onClick={() => savePhase(k)}
                      style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 8, cursor: "pointer",
                        border: `1px solid ${edit.phase === k ? v.color : C.line}`, background: edit.phase === k ? `${v.color}22` : "transparent", color: C.ink, fontSize: 13 }}>
                      <span style={{ width: 10, height: 10, borderRadius: 3, background: v.color, display: "inline-block" }} />
                      {v.label}
                      {edit.phase === k && <span style={{ marginLeft: "auto", fontSize: 11, color: v.color }}>当前</span>}
                    </div>
                  ))}
                  {edit.phase && (
                    <div onClick={clearPhase}
                      style={{ padding: "8px 12px", borderRadius: 8, cursor: "pointer", border: `1px solid ${C.line}`, color: C.faint, fontSize: 12, textAlign: "center" }}>
                      清除阶段（回到笼统"在调研"）
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* 新增产品表单 */}
      {addProd && (
        <div onClick={() => setAddProd(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 120 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 22, width: 420 }}>
            <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 14 }}>新增产品</div>
            <div style={{ fontSize: 11, color: C.faint, marginBottom: 12 }}>产品名必填 · ASIN 可留空（上架后填）</div>
            <input value={prodName} onChange={(e) => setProdName(e.target.value)} placeholder="产品名（如 封口机01）"
              style={{ width: "100%", padding: "9px 12px", marginBottom: 10, background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, color: C.ink, fontSize: 13, outline: "none" }} />
            <input value={prodAsin} onChange={(e) => setProdAsin(e.target.value)} placeholder="ASIN（如 B0GLWV84HC）"
              style={{ width: "100%", padding: "9px 12px", marginBottom: 16, background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, color: C.ink, fontSize: 13, outline: "none" }} />
            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={() => setAddProd(null)}
                style={{ flex: 1, padding: "9px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 13, cursor: "pointer" }}>
                取消
              </button>
              <button onClick={submitAddProduct}
                style={{ flex: 1, padding: "9px", background: C.brand, color: "#fff", border: "none", borderRadius: 8, fontSize: 13, cursor: "pointer", fontWeight: 600 }}>
                保存
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 新增供应商表单 */}
      {addSup && (
        <div onClick={() => setAddSup(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 120 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 22, width: 420 }}>
            <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 14 }}>新增供应商</div>
            <div style={{ fontSize: 11, color: C.faint, marginBottom: 12 }}>工厂名必填 · 联系人/主要产品可留空</div>
            <input value={supFactory} onChange={(e) => setSupFactory(e.target.value)} placeholder="工厂名（如 深圳XX电子）"
              style={{ width: "100%", padding: "9px 12px", marginBottom: 10, background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, color: C.ink, fontSize: 13, outline: "none" }} />
            <input value={supContact} onChange={(e) => setSupContact(e.target.value)} placeholder="联系人（如 王经理）"
              style={{ width: "100%", padding: "9px 12px", marginBottom: 10, background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, color: C.ink, fontSize: 13, outline: "none" }} />
            <input value={supMain} onChange={(e) => setSupMain(e.target.value)} placeholder="主要产品（如 封口机/真空泵）"
              style={{ width: "100%", padding: "9px 12px", marginBottom: 16, background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, color: C.ink, fontSize: 13, outline: "none" }} />
            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={() => setAddSup(null)}
                style={{ flex: 1, padding: "9px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 13, cursor: "pointer" }}>
                取消
              </button>
              <button onClick={submitAddSupplier}
                style={{ flex: 1, padding: "9px", background: C.brand, color: "#fff", border: "none", borderRadius: 8, fontSize: 13, cursor: "pointer", fontWeight: 600 }}>
                保存
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 新增末端类目表单 */}
      {addLeaf && (
        <div onClick={() => setAddLeaf(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 120 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 22, width: 440 }}>
            <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 14 }}>新增末端类目</div>
            <div style={{ fontSize: 11, color: C.faint, marginBottom: 12 }}>所属二级类目：{addLeaf.catName}</div>
            <input value={leafName} onChange={(e) => setLeafName(e.target.value)} placeholder="末端类目名（如 Housses de rangement sous vide）"
              style={{ width: "100%", padding: "9px 12px", marginBottom: 10, background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, color: C.ink, fontSize: 13, outline: "none" }} />
            <input value={leafPath} onChange={(e) => setLeafPath(e.target.value)} placeholder="完整路径（可留空，如 Cuisine et Maison › ...）"
              style={{ width: "100%", padding: "9px 12px", marginBottom: 16, background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, color: C.ink, fontSize: 13, outline: "none" }} />
            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={() => setAddLeaf(null)}
                style={{ flex: 1, padding: "9px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 13, cursor: "pointer" }}>
                取消
              </button>
              <button onClick={submitAddLeaf}
                style={{ flex: 1, padding: "9px", background: C.brand, color: "#fff", border: "none", borderRadius: 8, fontSize: 13, cursor: "pointer", fontWeight: 600 }}>
                保存
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 跳转持续分析(Project) 弹窗 */}
      {projectFor && (
        <div onClick={() => setProjectFor(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 24, width: 460 }}>
            <div style={{ fontSize: 12, color: C.sub, marginBottom: 6 }}>持续分析 · 类目 Project</div>
            <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>{projectFor.name}</div>
            <div style={{ fontSize: 11, color: C.faint, marginBottom: 18 }}>{projectFor.path}</div>
            {projectFor.chatName ? (
              <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, padding: 14, marginBottom: 18 }}>
                <div style={{ fontSize: 11, color: C.sub, marginBottom: 4 }}>当前对应 · Claude Code 对话</div>
                <div style={{ fontSize: 14, color: C.ink, fontWeight: 600 }}>{projectFor.chatName}</div>
                <div style={{ fontSize: 11, color: C.faint, marginTop: 8, lineHeight: 1.6 }}>
                  这个类目当前在 Claude Code 里跟踪。请在终端 <code style={{ background: C.panel2, padding: "1px 5px", borderRadius: 3, color: C.brand }}>claude</code> 里恢复此对话继续。<br />
                  将来迁到 Claude 网页版 Project 后，这里会变成可点跳转链接。
                </div>
              </div>
            ) : (
              <div style={{ fontSize: 12, color: C.sub, lineHeight: 1.7, marginBottom: 18 }}>
                尚未关联持续分析对话。将来这里可以关联一个 Claude 网页版 Project，做持续的市场跟踪、竞品分析、供应商沟通记录，团队共享。
              </div>
            )}
            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={() => setProjectFor(null)}
                style={{ flex: 1, padding: "9px", background: C.brand, color: "#fff", border: "none", borderRadius: 8, fontSize: 13, cursor: "pointer", fontWeight: 600 }}>
                知道了
              </button>
            </div>
          </div>
        </div>
      )}
      </div>

      {/* 类目详情: 常驻右侧栏 (不遮罩、不抢焦点), 打开时左列货架自动向左收缩 (KK 2026-11-30) */}
      <CatSidePanel
        cat={sideCat}
        canEditSt={sCatSt}
        canEditProd={canEditSt}
        me={shelfEmail ? shelfEmail.split("@")[0] : ""}
        onClose={() => setSideCat(null)}
        onSetSt={sideSaveSt}
        onSaveField={sideSaveField}
        onAddProduct={(catId) => setAddProd({ catId })}
        onEditProduct={(p) => setEdit({ type: "product", table: "products", id: p.id, st: p.st, label: p.name, leafId: sideCat && sideCat.id })}
      />
    </div>
  );
}

// ---------------- 第三方平台官方类目树 (KK 2026-12-13) ----------------
// ManoMano: public/mm_cats.json ← partnersapi /api/v1/products/categories（4 级，finalNode 可挂 offer）
// Cdiscount: public/cd_cats.json ← Octopia seller/v2 /categories（3 级，L3 可挂商品；中文只翻前两级）
// 显示: 官方法语（中文）; i=ID n=原名 z=中文 l=层级 f=可挂货 c=子节点
// 交互同亚马逊: 点行只展开下一级; 点行尾 ▸ 三角 → 右侧弹出栏（判断 / 调研报告 / 分析记录）
// 弹出的内容存 official_cat_meta（主键 platform+cat_id）；官方树本身是静态 json 不落库
function OfficialShelf({ plat, canEditSt, me }) {
  const cfg = plat === "cd"
    ? { file: "/cd_cats.json", title: "Cdiscount 官方类目树", note: "点开逐级看 · 法语（中文）· 仅前两级带中文，末级按需补" }
    : { file: "/mm_cats.json", title: "ManoMano 官方类目树", note: "点开逐级看 · 名称＝官方法语（中文）" };
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [open, setOpen] = useState({});
  const [q, setQ] = useState("");
  const [side, setSide] = useState(null);      // { node, path } 弹出栏当前节点
  const [metas, setMetas] = useState({});      // cat_id → st（树上状态点用）
  useEffect(() => {
    setData(null); setErr(null); setOpen({}); setQ(""); setSide(null); setMetas({});
    (async () => {
      try {
        const r = await fetch(cfg.file);
        if (!r.ok) throw new Error("HTTP " + r.status);
        setData(await r.json());
      } catch (e) { console.error(cfg.file + " load err:", e); setErr(String(e)); }
    })();
    (async () => {
      const { data: rows, error } = await supabase.from("official_cat_meta").select("cat_id,st").eq("platform", plat);
      if (error) { console.error("official_cat_meta load err:", error); return; }
      const m = {};
      (rows || []).forEach(r => { m[r.cat_id] = r.st; });
      setMetas(m);
    })();
  }, [cfg.file, plat]);

  // 每个节点下的末级类目数
  const counts = useMemo(() => {
    const m = new Map();
    const walk = (n) => {
      let c = n.f ? 1 : 0;
      (n.c || []).forEach(k => { c += walk(k); });
      m.set(n.i, c);
      return c;
    };
    if (data) (data.tree || []).forEach(walk);
    return m;
  }, [data]);

  const kw = q.trim().toLowerCase();
  const view = useMemo(() => {
    if (!data) return [];
    if (!kw) return data.tree;
    const hit = (n) => (n.n || "").toLowerCase().includes(kw) || (n.z || "").includes(kw) || String(n.i) === kw;
    const filt = (list) => list.map(n => {
      const kids = n.c ? filt(n.c) : [];
      if (hit(n) || kids.length) return { ...n, c: kids, _openIfMatch: true };
      return null;
    }).filter(Boolean);
    return filt(data.tree);
  }, [data, kw]);

  const row = (n, depth, trail) => {
    const kids = n.c || [];
    const isOpen = kw ? true : !!open[n.i];
    const pathArr = trail || [];
    const pathStr = [...pathArr, n.n].filter(Boolean).join(" › ");
    const stInfo = metas[String(n.i)] ? (SHELF_ST[metas[String(n.i)]] || null) : null;
    return (
      <div key={n.i}>
        <div onClick={() => kids.length && setOpen(s => ({ ...s, [n.i]: !s[n.i] }))}
          style={{ display: "flex", alignItems: "center", gap: 8, padding: `8px 16px 8px ${16 + depth * 18}px`, cursor: kids.length ? "pointer" : "default", borderTop: depth ? `1px solid ${C.line}` : "none", background: depth % 2 ? C.panel : "transparent" }}>
          {kids.length ? <Caret open={isOpen} small /> : <span style={{ width: 12, display: "inline-block" }} />}
          {stInfo && <span title={`已判断：${stInfo.label}`} style={{ width: 7, height: 7, borderRadius: 2, background: stInfo.color, flex: "0 0 auto" }} />}
          <span style={{ fontSize: 13, color: C.ink }}>{n.n}</span>
          {n.z && <span style={{ fontSize: 12, color: C.sub }}>（{n.z}）</span>}
          {n.f && <span style={{ marginLeft: 6, padding: "1px 6px", borderRadius: 4, fontSize: 10, background: "#0f8b7e22", color: "#0f8b7e", border: "1px solid #0f8b7e44" }}>可挂货</span>}
          <span style={{ marginLeft: "auto", fontSize: 11, color: C.faint }}>{kids.length ? `${counts.get(n.i) || 0} 末级` : ""}</span>
          <span style={{ fontSize: 10, color: C.faint, minWidth: 46, textAlign: "right" }}>L{n.l} · {n.i}</span>
          <span onClick={(e) => { e.stopPropagation(); setSide({ node: n, path: pathStr }); }}
            title="打开类目弹出栏：判断 / 调研报告 / 分析记录"
            style={{ minWidth: 22, height: 20, padding: "0 6px", borderRadius: 5, display: "inline-flex", alignItems: "center", justifyContent: "center", color: C.brand, border: `1px solid ${C.line}`, background: C.panel, cursor: "pointer", fontSize: 11, lineHeight: 1, flex: "0 0 auto" }}>▸</span>
        </div>
        {isOpen && kids.map(k => row(k, depth + 1, [...pathArr, n.n]))}
      </div>
    );
  };

  if (err) return <div style={{ color: "#e06c62", fontSize: 13 }}>类目数据加载失败：{err}</div>;
  if (!data) return <div style={{ color: C.sub, fontSize: 13 }}>正在加载 {cfg.title}…</div>;

  const st = data.stat || {};
  return (
    <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
      <div style={{ flex: 1, minWidth: 0, background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 16px", flexWrap: "wrap" }}>
          <span style={{ fontSize: 15, fontWeight: 700 }}>{cfg.title}</span>
          <span style={{ fontSize: 11, color: C.sub }}>
            {Object.keys(st.levels || {}).length} 级 · {st.nodes} 节点 · {st.final} 个可挂货末级类目 · {st.zh || 0} 条中文
          </span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜类目 / ID（法语或中文都行）"
            style={{ marginLeft: "auto", width: 240, padding: "7px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, color: C.ink, fontSize: 12, outline: "none" }} />
          <span style={{ fontSize: 11, color: C.faint }}>{cfg.note}</span>
        </div>
        <div style={{ borderTop: `1px solid ${C.line}`, maxHeight: "72vh", overflow: "auto" }}>
          {view.length ? view.map(n => row(n, 0)) : <div style={{ padding: "18px 16px", fontSize: 12, color: C.faint }}>没搜到「{q}」</div>}
        </div>
      </div>
      {side && (
        <OfficialCatSide plat={plat} node={side.node} path={side.path} canEditSt={canEditSt} me={me}
          onClose={() => setSide(null)} onSaved={(cid, stv) => setMetas(m => ({ ...m, [cid]: stv }))} />
      )}
    </div>
  );
}

// 第三方平台官方类目 · 弹出栏 (KK 2026-12-22, 仿亚马逊 CatSidePanel)
// 四块: ① 官方类目信息(无关联产品) ② 调研报告外链 ③ 这个类目怎么判 ④ 分析记录(追加式)
// 数据存 official_cat_meta (platform + cat_id 主键)；判断权限同亚马逊类目状态 sCatSt
function OfficialCatSide({ plat, node, path, canEditSt, me, onClose, onSaved }) {
  const cid = String(node.i);
  const [meta, setMeta] = useState(null);
  const [repForm, setRepForm] = useState(null);
  const [anaText, setAnaText] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setMeta(null); setRepForm(null); setAnaText("");
    (async () => {
      const { data, error } = await supabase.from("official_cat_meta").select("st,reports,analysis").eq("platform", plat).eq("cat_id", cid).maybeSingle();
      if (!alive) return;
      if (error) console.error("official_cat_meta load err:", error);
      setMeta(data
        ? { st: data.st || "ready", reports: Array.isArray(data.reports) ? data.reports : [], analysis: Array.isArray(data.analysis) ? data.analysis : [] }
        : { st: "ready", reports: [], analysis: [] });
    })();
    return () => { alive = false; };
  }, [plat, cid]);

  useEffect(() => {
    const h = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  if (!node) return null;

  const cur = meta || { st: "ready", reports: [], analysis: [] };
  const reports = Array.isArray(cur.reports) ? cur.reports : [];
  const analysis = Array.isArray(cur.analysis) ? cur.analysis : [];
  const stInfo = SHELF_ST[cur.st] || { label: cur.st, color: C.faint };

  const box = { background: C.panel, border: `1px solid ${C.line}`, borderRadius: 10, padding: 14, marginBottom: 12 };
  const lbl = { fontSize: 11, color: C.sub, fontWeight: 700, letterSpacing: ".05em", marginBottom: 10, display: "flex", alignItems: "center", gap: 8 };
  const inp = { width: "100%", padding: "8px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 7, color: C.ink, fontSize: 12.5, outline: "none", boxSizing: "border-box", marginBottom: 8 };
  const btnP = { padding: "7px 14px", background: C.brand, color: "#fff", border: "none", borderRadius: 7, fontSize: 12.5, cursor: "pointer", fontWeight: 600 };
  const btnG = { padding: "7px 14px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 7, fontSize: 12.5, cursor: "pointer" };

  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const fmt = (iso) => {
    if (!iso) return "";
    const d = new Date(iso);
    return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  const persist = async (patch) => {
    const next = { st: cur.st, reports, analysis, ...patch };
    setBusy(true);
    const { error } = await supabase.from("official_cat_meta").upsert({
      platform: plat, cat_id: cid, cat_name: node.n || "", cat_path: path || "",
      st: next.st, reports: next.reports, analysis: next.analysis,
      updated_by: me || "", updated_at: new Date().toISOString(),
    }, { onConflict: "platform,cat_id" });
    setBusy(false);
    if (error) { alert("保存失败: " + error.message); return false; }
    setMeta(next);
    if (onSaved) onSaved(cid, next.st);
    return true;
  };

  const saveSt = async (newSt) => {
    if (!canEditSt) { alert("无权修改判断：仅管理员/法国、成都·供应链可改"); return; }
    if (cur.st === newSt) return;
    await persist({ st: newSt });
  };

  const saveReport = async () => {
    const f = repForm || {};
    if (!String(f.title || "").trim() && !String(f.url || "").trim()) { alert("标题或链接至少填一个"); return; }
    const rec = {
      id: newId(), title: String(f.title || "").trim(), url: String(f.url || "").trim(),
      verdict: f.verdict || null, summary: String(f.summary || "").trim(),
      author: me || "", at: new Date().toISOString(),
    };
    const ok = await persist({ reports: [rec, ...reports] });
    if (ok) setRepForm(null);
  };

  const delReport = async (id) => {
    if (!confirm("删除这条报告记录？")) return;
    await persist({ reports: reports.filter(r => r.id !== id) });
  };

  const saveAnalysis = async () => {
    if (!anaText.trim()) { alert("先写点内容"); return; }
    const rec = { id: newId(), body: anaText.trim(), author: me || "", at: new Date().toISOString() };
    const ok = await persist({ analysis: [rec, ...analysis] });
    if (ok) setAnaText("");
  };

  const delAnalysis = async (id) => {
    if (!confirm("删除这条分析？")) return;
    await persist({ analysis: analysis.filter(a => a.id !== id) });
  };

  return (
    <div style={{
      width: 400, flexShrink: 0, position: "sticky", top: 10,
      maxHeight: "calc(100vh - 132px)", minHeight: 380,
      background: C.panel, border: `1px solid ${C.line}`, borderRadius: 10,
      display: "flex", flexDirection: "column", overflow: "hidden",
    }}>
      {/* 头部 */}
      <div style={{ padding: "15px 16px 11px", borderBottom: `1px solid ${C.line}`, background: C.panel, flex: "0 0 auto" }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: C.ink, lineHeight: 1.35 }}>{node.n}{node.z ? ` ${node.z}` : ""}</div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 5, fontSize: 10.5, color: C.faint, flexWrap: "wrap" }}>
              <span style={{ width: 7, height: 7, borderRadius: 2, background: stInfo.color, display: "inline-block" }} />
              <span>{stInfo.label}</span>
              <span>·</span>
              <span>L{node.l}</span>
              {node.f && <><span>·</span><span>可挂货末级</span></>}
            </div>
            <div title={path} style={{ fontSize: 10.5, color: C.faint, marginTop: 5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{path}</div>
          </div>
          <button onClick={onClose} title="收起 (Esc)"
            style={{ cursor: "pointer", flex: "0 0 auto", fontSize: 11, padding: "3px 9px", borderRadius: 6,
              background: "transparent", border: `1px solid ${C.line}`, color: C.sub }}>收起</button>
        </div>
      </div>

      {/* 内容 */}
      <div style={{ flex: 1, overflowY: "auto", padding: "14px 15px 22px" }}>

        {/* ① 官方类目信息（官方树不挂 shelf 产品） */}
        <div style={box}>
          <div style={lbl}>官方类目</div>
          <div style={{ fontSize: 12.5, color: C.sub, lineHeight: 1.9 }}>
            <div>类目 ID　<span style={{ color: C.ink, fontFamily: "monospace" }}>{node.i}</span></div>
            <div>层级　L{node.l}{node.f ? " · 可挂货末级" : ""}</div>
            <div>名称　{node.n}{node.z ? `（${node.z}）` : ""}</div>
            <div style={{ fontSize: 11, color: C.faint, marginTop: 4 }}>官方类目树不关联亚马逊货架产品</div>
          </div>
        </div>

        {/* ② 调研报告外链 */}
        <div style={box}>
          <div style={lbl}>
            调研报告
            <span style={{ color: C.faint, fontWeight: 500 }}>{reports.length} 条</span>
            {!repForm && (
              <span onClick={() => setRepForm({ title: "", url: "", verdict: "", summary: "" })}
                style={{ marginLeft: "auto", color: C.brand, cursor: "pointer", fontWeight: 600 }}>+ 添加</span>
            )}
          </div>
          {reports.length === 0 && !repForm && (
            <div style={{ fontSize: 12, color: C.faint }}>还没有报告。点「+ 添加」贴一条外链。</div>
          )}
          {reports.map(r => {
            const v = REPORT_VERDICT[r.verdict];
            return (
              <div key={r.id} style={{ background: C.panel2, border: `1px solid ${C.line}`, borderRadius: 8, padding: 10, marginBottom: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 5 }}>
                  {v && <span style={{ fontSize: 10, padding: "1px 7px", borderRadius: 9, border: `1px solid ${v.color}`, color: v.color, fontWeight: 600 }}>{v.label}</span>}
                  <span style={{ fontSize: 10.5, color: C.faint }}>{fmt(r.at)}{r.author ? " · " + r.author : ""}</span>
                  <span onClick={() => delReport(r.id)} title="删除"
                    style={{ marginLeft: "auto", cursor: "pointer", color: C.faint, fontSize: 13 }}>×</span>
                </div>
                <div style={{ fontSize: 13, color: C.ink, fontWeight: 600, marginBottom: 4, lineHeight: 1.4 }}>{r.title || r.url}</div>
                {r.summary && <div style={{ fontSize: 11.5, color: C.sub, lineHeight: 1.55, marginBottom: 6 }}>{r.summary}</div>}
                {r.url && (
                  <a href={r.url} target="_blank" rel="noreferrer"
                    style={{ fontSize: 11.5, color: C.brand, textDecoration: "none" }}>打开报告 ›</a>
                )}
              </div>
            );
          })}
          {repForm && (
            <div style={{ background: C.panel2, border: `1px solid ${C.brand}`, borderRadius: 8, padding: 10 }}>
              <input autoFocus value={repForm.title} placeholder="报告标题（如 德国蒸汽清洁机市场调研）"
                onChange={(e) => setRepForm({ ...repForm, title: e.target.value })} style={inp} />
              <input value={repForm.url} placeholder="链接 https://..."
                onChange={(e) => setRepForm({ ...repForm, url: e.target.value })} style={inp} />
              <select value={repForm.verdict} onChange={(e) => setRepForm({ ...repForm, verdict: e.target.value })}
                style={{ ...inp, cursor: "pointer" }}>
                <option value="">结论：不填</option>
                <option value="fit">适合做</option>
                <option value="hold">待定</option>
                <option value="unfit">已否掉</option>
              </select>
              <textarea value={repForm.summary} placeholder="一句话结论" rows={2}
                onChange={(e) => setRepForm({ ...repForm, summary: e.target.value })}
                style={{ ...inp, resize: "vertical", fontFamily: "inherit" }} />
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => setRepForm(null)} style={btnG}>取消</button>
                <button onClick={saveReport} disabled={busy} style={{ ...btnP, opacity: busy ? .6 : 1 }}>{busy ? "保存中…" : "保存"}</button>
              </div>
            </div>
          )}
        </div>

        {/* ③ 判断选项 */}
        <div style={box}>
          <div style={lbl}>这个类目怎么判
            {!canEditSt && <span style={{ color: C.faint, fontWeight: 500 }}>（只读：仅管理员/法国、成都·供应链可改）</span>}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {CAT_VERDICT_OPTS.map(o => {
              const on = cur.st === o.k;
              const col = (SHELF_ST[o.k] || {}).color || C.faint;
              return (
                <div key={o.k} onClick={() => { if (!on) saveSt(o.k); }}
                  title={o.desc}
                  style={{
                    padding: "8px 14px", borderRadius: 8, fontSize: 12.5, cursor: on || !canEditSt ? "default" : "pointer",
                    border: `1px solid ${on ? col : C.line}`,
                    background: on ? `${col}22` : C.panel2,
                    color: on ? col : C.sub, fontWeight: on ? 700 : 400,
                    opacity: canEditSt ? 1 : .55,
                  }}>
                  {o.label}{on ? " ✓" : ""}
                </div>
              );
            })}
          </div>
        </div>

        {/* ④ 分析记录 */}
        <div style={box}>
          <div style={lbl}>分析记录
            <span style={{ color: C.faint, fontWeight: 500 }}>{analysis.length} 条 · 追加式</span>
          </div>
          <textarea value={anaText} onChange={(e) => setAnaText(e.target.value)} rows={3}
            placeholder="写一段对这个类目的分析（市场、竞品、供应链……）。保存后追加为一条记录，不会覆盖旧的。"
            style={{ ...inp, resize: "vertical", fontFamily: "inherit", lineHeight: 1.6 }} />
          <button onClick={saveAnalysis} disabled={busy} style={{ ...btnP, opacity: busy ? .6 : 1, marginBottom: analysis.length ? 12 : 0 }}>
            {busy ? "保存中…" : "保存这条分析"}
          </button>
          {analysis.map(a => (
            <div key={a.id} style={{ background: C.panel2, border: `1px solid ${C.line}`, borderRadius: 8, padding: 10, marginBottom: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 5 }}>
                <span style={{ fontSize: 10.5, color: C.faint }}>{fmt(a.at)}{a.author ? " · " + a.author : ""}</span>
                <span onClick={() => delAnalysis(a.id)} style={{ marginLeft: "auto", cursor: "pointer", color: C.faint, fontSize: 13 }}>×</span>
              </div>
              <div style={{ fontSize: 12.5, color: C.ink, lineHeight: 1.65, whiteSpace: "pre-wrap" }}>{a.body}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── 类目侧栏 ────────────────────────────────────────────────
// 四块从上到下: ① 在售产品 ② 调研报告外链 ③ 判断选项 ④ 分析记录
// 交互: 点类目行只展开下一级, 点行尾 › 才开侧栏; 打开时点别的类目是切换内容
function CatSidePanel({ cat, canEditSt, canEditProd, me, onClose, onSetSt, onSaveField, onAddProduct, onEditProduct }) {
  const [repForm, setRepForm] = useState(null); // { title, url, verdict, summary }
  const [anaText, setAnaText] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setRepForm(null); setAnaText(""); }, [cat && cat.id]);

  // ESC 关闭
  useEffect(() => {
    if (!cat) return;
    const h = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [cat, onClose]);

  if (!cat) return null;

  const own = catOwnProducts(cat.id);
  const selling = own.filter(p => p.st === "selling");
  const deepSell = catDeepSelling(cat);
  const reports = cat.reports || [];
  const analysis = cat.analysis || [];

  const box = { background: C.panel, border: `1px solid ${C.line}`, borderRadius: 10, padding: 14, marginBottom: 12 };
  const lbl = { fontSize: 11, color: C.sub, fontWeight: 700, letterSpacing: ".05em", marginBottom: 10, display: "flex", alignItems: "center", gap: 8 };
  const inp = { width: "100%", padding: "8px 10px", background: C.bg, border: `1px solid ${C.line}`, borderRadius: 7, color: C.ink, fontSize: 12.5, outline: "none", boxSizing: "border-box", marginBottom: 8 };
  const btnP = { padding: "7px 14px", background: C.brand, color: "#fff", border: "none", borderRadius: 7, fontSize: 12.5, cursor: "pointer", fontWeight: 600 };
  const btnG = { padding: "7px 14px", background: "transparent", color: C.sub, border: `1px solid ${C.line}`, borderRadius: 7, fontSize: 12.5, cursor: "pointer" };

  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const fmt = (iso) => {
    if (!iso) return "";
    const d = new Date(iso);
    return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  const saveReport = async () => {
    const f = repForm || {};
    if (!String(f.title || "").trim() && !String(f.url || "").trim()) { alert("标题或链接至少填一个"); return; }
    const rec = {
      id: newId(), title: String(f.title || "").trim(), url: String(f.url || "").trim(),
      verdict: f.verdict || null, summary: String(f.summary || "").trim(),
      author: me || "", at: new Date().toISOString(),
    };
    setBusy(true);
    const ok = await onSaveField("cat_reports", [rec, ...reports]);
    setBusy(false);
    if (ok) setRepForm(null);
  };

  const delReport = async (id) => {
    if (!confirm("删除这条报告记录？")) return;
    const next = reports.filter(r => r.id !== id);
    setBusy(true); await onSaveField("cat_reports", next); setBusy(false);
  };

  const saveAnalysis = async () => {
    if (!anaText.trim()) { alert("先写点内容"); return; }
    const rec = { id: newId(), body: anaText.trim(), author: me || "", at: new Date().toISOString() };
    setBusy(true);
    const ok = await onSaveField("cat_analysis", [rec, ...analysis]);
    setBusy(false);
    if (ok) setAnaText("");
  };

  const delAnalysis = async (id) => {
    if (!confirm("删除这条分析？")) return;
    setBusy(true); await onSaveField("cat_analysis", analysis.filter(a => a.id !== id)); setBusy(false);
  };

  return (
    <div style={{
      width: 400, flexShrink: 0, position: "sticky", top: 10,
      maxHeight: "calc(100vh - 132px)", minHeight: 380,
      background: C.panel, border: `1px solid ${C.line}`, borderRadius: 10,
      display: "flex", flexDirection: "column", overflow: "hidden",
    }}>
        {/* 头部 */}
        <div style={{ padding: "15px 16px 11px", borderBottom: `1px solid ${C.line}`, background: C.panel, flex: "0 0 auto" }}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: C.ink, lineHeight: 1.35 }}>{cat.name}</div>
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 5, fontSize: 10.5, color: C.faint, flexWrap: "wrap" }}>
                <span style={{ width: 7, height: 7, borderRadius: 2, background: (SHELF_ST[cat.st] || {}).color || C.faint, display: "inline-block" }} />
                <span>{(SHELF_ST[cat.st] || {}).label || cat.st}</span>
                <span>·</span>
                <span>在售 {selling.length} 款</span>
                {deepSell > selling.length && <span>· 含子类目 {deepSell} 款</span>}
              </div>
              <div style={{ fontSize: 10.5, color: C.faint, marginTop: 5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{cat.path}</div>
            </div>
            <button onClick={onClose} title="收起 (Esc)"
              style={{ cursor: "pointer", flex: "0 0 auto", fontSize: 11, padding: "3px 9px", borderRadius: 6,
                background: "transparent", border: `1px solid ${C.line}`, color: C.sub }}>收起</button>
          </div>
        </div>

        {/* 内容 */}
        <div style={{ flex: 1, overflowY: "auto", padding: "14px 15px 22px" }}>

          {/* ① 产品（树上不再展示产品，全部在这里；点状态点可改状态） */}
          <div style={box}>
            <div style={lbl}>
              产品
              {onAddProduct && (
                <span onClick={() => onAddProduct(cat.id)}
                  style={{ marginLeft: "auto", color: C.brand, cursor: "pointer", fontWeight: 600 }}>+ 产品</span>
              )}
            </div>
            <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginBottom: 4 }}>
              <span style={{ fontSize: 30, fontWeight: 800, color: C.brand, lineHeight: 1 }}>{selling.length}</span>
              <span style={{ fontSize: 12, color: C.sub }}>款在售</span>
              <span style={{ marginLeft: "auto", fontSize: 11, color: C.faint }}>含子类目共 {deepSell} 款</span>
            </div>
            {own.length > 0 && (
              <div style={{ fontSize: 11, color: C.faint, marginBottom: 8 }}>
                本节点共 {own.length} 款（在售 {selling.length} · 其它 {own.length - selling.length}）
              </div>
            )}
            <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: own.length ? 8 : 0 }}>
              {own.length === 0 ? (
                <div style={{ fontSize: 12, color: C.faint, padding: "6px 0" }}>本节点暂无产品，点右上「+ 产品」添加</div>
              ) : own.map(p => {
                const st = SHELF_ST[p.st] || { label: p.st, color: C.faint };
                const clickable = !!(canEditProd && canEditProd(cat.id));
                return (
                  <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 0", fontSize: 12.5, color: C.ink, borderBottom: `1px solid ${C.line}` }}>
                    <span onClick={clickable ? () => onEditProduct(p) : undefined}
                      title={clickable ? "点击修改状态" : "仅管理员/法国或本阶段负责人可改"}
                      style={{ width: 6, height: 6, borderRadius: 2, background: st.color, flex: "0 0 auto", cursor: clickable ? "pointer" : "default", opacity: clickable ? 1 : 0.5 }} />
                    <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</span>
                    <span style={{ fontSize: 10.5, color: st.color, flex: "0 0 auto" }}>{st.label}</span>
                    {p.spu ? <span style={{ fontSize: 10.5, color: C.faint, fontFamily: "monospace" }}>{p.spu}</span>
                      : p.asin ? <span style={{ fontSize: 10.5, color: C.faint, fontFamily: "monospace" }}>{p.asin}</span> : null}
                  </div>
                );
              })}
            </div>
          </div>

          {/* ② 调研报告外链 */}
          <div style={box}>
            <div style={lbl}>
              调研报告
              <span style={{ color: C.faint, fontWeight: 500 }}>{reports.length} 条</span>
              {!repForm && (
                <span onClick={() => setRepForm({ title: "", url: "", verdict: "", summary: "" })}
                  style={{ marginLeft: "auto", color: C.brand, cursor: "pointer", fontWeight: 600 }}>+ 添加</span>
              )}
            </div>
            {reports.length === 0 && !repForm && (
              <div style={{ fontSize: 12, color: C.faint }}>还没有报告。点「+ 添加」贴一条外链。</div>
            )}
            {reports.map(r => {
              const v = REPORT_VERDICT[r.verdict];
              return (
                <div key={r.id} style={{ background: C.panel2, border: `1px solid ${C.line}`, borderRadius: 8, padding: 10, marginBottom: 8 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 5 }}>
                    {v && <span style={{ fontSize: 10, padding: "1px 7px", borderRadius: 9, border: `1px solid ${v.color}`, color: v.color, fontWeight: 600 }}>{v.label}</span>}
                    <span style={{ fontSize: 10.5, color: C.faint }}>{fmt(r.at)}{r.author ? " · " + r.author : ""}</span>
                    <span onClick={() => delReport(r.id)} title="删除"
                      style={{ marginLeft: "auto", cursor: "pointer", color: C.faint, fontSize: 13 }}>×</span>
                  </div>
                  <div style={{ fontSize: 13, color: C.ink, fontWeight: 600, marginBottom: 4, lineHeight: 1.4 }}>{r.title || r.url}</div>
                  {r.summary && <div style={{ fontSize: 11.5, color: C.sub, lineHeight: 1.55, marginBottom: 6 }}>{r.summary}</div>}
                  {r.url && (
                    <a href={r.url} target="_blank" rel="noreferrer"
                      style={{ fontSize: 11.5, color: C.brand, textDecoration: "none" }}>打开报告 ›</a>
                  )}
                </div>
              );
            })}
            {repForm && (
              <div style={{ background: C.panel2, border: `1px solid ${C.brand}`, borderRadius: 8, padding: 10 }}>
                <input autoFocus value={repForm.title} placeholder="报告标题（如 德国蒸汽清洁机市场调研）"
                  onChange={(e) => setRepForm({ ...repForm, title: e.target.value })} style={inp} />
                <input value={repForm.url} placeholder="链接 https://..."
                  onChange={(e) => setRepForm({ ...repForm, url: e.target.value })} style={inp} />
                <select value={repForm.verdict} onChange={(e) => setRepForm({ ...repForm, verdict: e.target.value })}
                  style={{ ...inp, cursor: "pointer" }}>
                  <option value="">结论：不填</option>
                  <option value="fit">适合做</option>
                  <option value="hold">待定</option>
                  <option value="unfit">已否掉</option>
                </select>
                <textarea value={repForm.summary} placeholder="一句话结论" rows={2}
                  onChange={(e) => setRepForm({ ...repForm, summary: e.target.value })}
                  style={{ ...inp, resize: "vertical", fontFamily: "inherit" }} />
                <div style={{ display: "flex", gap: 8 }}>
                  <button onClick={() => setRepForm(null)} style={btnG}>取消</button>
                  <button onClick={saveReport} disabled={busy} style={{ ...btnP, opacity: busy ? .6 : 1 }}>{busy ? "保存中…" : "保存"}</button>
                </div>
              </div>
            )}
          </div>

          {/* ③ 判断选项 */}
          <div style={box}>
            <div style={lbl}>这个类目怎么判
              {!canEditSt && <span style={{ color: C.faint, fontWeight: 500 }}>（只读：仅管理员/法国、成都·供应链可改）</span>}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {CAT_VERDICT_OPTS.map(o => {
                const on = cat.st === o.k;
                const col = (SHELF_ST[o.k] || {}).color || C.faint;
                return (
                  <div key={o.k} onClick={() => { if (!on) onSetSt(o.k); }}
                    title={o.desc}
                    style={{
                      padding: "8px 14px", borderRadius: 8, fontSize: 12.5, cursor: on || !canEditSt ? "default" : "pointer",
                      border: `1px solid ${on ? col : C.line}`,
                      background: on ? `${col}22` : C.panel2,
                      color: on ? col : C.sub, fontWeight: on ? 700 : 400,
                      opacity: canEditSt ? 1 : .55,
                    }}>
                    {o.label}{on ? " ✓" : ""}
                  </div>
                );
              })}
            </div>
          </div>

          {/* ④ 分析记录 */}
          <div style={box}>
            <div style={lbl}>分析记录
              <span style={{ color: C.faint, fontWeight: 500 }}>{analysis.length} 条 · 追加式</span>
            </div>
            <textarea value={anaText} onChange={(e) => setAnaText(e.target.value)} rows={3}
              placeholder="写一段对这个类目的分析（市场、竞品、供应链……）。保存后追加为一条记录，不会覆盖旧的。"
              style={{ ...inp, resize: "vertical", fontFamily: "inherit", lineHeight: 1.6 }} />
            <button onClick={saveAnalysis} disabled={busy} style={{ ...btnP, opacity: busy ? .6 : 1, marginBottom: analysis.length ? 12 : 0 }}>
              {busy ? "保存中…" : "保存这条分析"}
            </button>
            {analysis.map(a => (
              <div key={a.id} style={{ background: C.panel2, border: `1px solid ${C.line}`, borderRadius: 8, padding: 10, marginBottom: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 5 }}>
                  <span style={{ fontSize: 10.5, color: C.faint }}>{fmt(a.at)}{a.author ? " · " + a.author : ""}</span>
                  <span onClick={() => delAnalysis(a.id)} style={{ marginLeft: "auto", cursor: "pointer", color: C.faint, fontSize: 13 }}>×</span>
                </div>
                <div style={{ fontSize: 12.5, color: C.ink, lineHeight: 1.65, whiteSpace: "pre-wrap" }}>{a.body}</div>
              </div>
            ))}
          </div>
        </div>
    </div>
  );
}
function Caret({ open, small }) {
  return <span style={{ display: "inline-block", transform: open ? "rotate(90deg)" : "none", transition: "transform .15s", color: C.sub, fontSize: small ? 10 : 12, width: 12 }}>▶</span>;
}
function Branch({ title, children }) {
  return (
    <div style={{ marginTop: 8, borderLeft: `2px solid ${C.line}`, paddingLeft: 12 }}>
      <div style={{ fontSize: 11, color: C.sub, fontWeight: 700, letterSpacing: ".04em", marginBottom: 2 }}>{title}</div>
      {children}
    </div>
  );
}
function Empty({ t }) {
  return <div style={{ fontSize: 12, color: C.faint, padding: "4px 0" }}>{t}</div>;
}

// ---------- small bits ----------
function SectionTitle({ t, sub }) {
  return <div style={{ marginBottom: 14 }}>
    <div style={{ fontSize: 14, fontWeight: 700 }}>{t}</div>
    {sub && <div style={{ fontSize: 12, color: C.sub, marginTop: 3 }}>{sub}</div>}
  </div>;
}
function Pill({ color, text }) {
  return <span style={{ fontSize: 11, color, border: `1px solid ${color}55`, background: `${color}18`, padding: "2px 8px", borderRadius: 20 }}>{text}</span>;
}
function Stat({ label, value, accent }) {
  return <div>
    <div style={{ fontSize: 11, color: C.sub }}>{label}</div>
    <div style={{ fontSize: 22, fontWeight: 700, color: accent || C.ink, marginTop: 2 }}>{value}</div>
  </div>;
}
const btn = (C) => ({ marginTop: 12, width: "100%", padding: "8px", background: "transparent", border: `1px solid ${C.line}`, color: C.sub, borderRadius: 8, fontSize: 12, cursor: "pointer" });

// ================= 监控指标体系 (仅 KK 本人可见) — 2026-11-23 KK 定 =================
// 五个数: 毛利润 / 毛利润率 / 资本占用 / 月度净现金流 / 超 90 天库存比例
// 口径与《西欧项目_集团监控体系_20261122.md》一致: 营收未税, 毛利润含广告、不含场地人工
const KPI_OWNER_EMAIL = "kinzon.eu@gmail.com";
// 资本占用不设上限 (KK 2026-11-23: "资本占用这个数额没有上限") → 只记录金额, 不判灯
const fmtWan = (n) => "¥" + (Number(n || 0) / 10000).toFixed(1) + " 万";
const fmtPct = (n) => (Number(n || 0)).toFixed(1) + "%";

function KpiCard({ label, value, unit, sub, status, note, calibre }) {
  const col = status === "green" ? C.rec : status === "amber" ? C.watch : status === "red" ? C.drop : status === "info" ? C.brand : C.faint;
  const stText = status === "green" ? "绿" : status === "amber" ? "黄" : status === "red" ? "红" : status === "info" ? "记录" : "缺数据";
  return (
    <div style={{ background: C.panel, border: `1px solid ${status === "none" ? C.drop + "55" : C.line}`, borderRadius: 12, padding: "14px 16px", flex: "1 1 172px", minWidth: 172 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <div style={{ fontSize: 12, color: C.sub }}>{label}</div>
        <Pill color={col} text={stText} />
      </div>
      <div style={{ fontSize: 23, fontWeight: 700, color: status === "none" ? C.faint : col, marginTop: 6 }}>
        {value}{unit ? <span style={{ fontSize: 13, fontWeight: 600, marginLeft: 2 }}>{unit}</span> : null}
      </div>
      {sub && <div style={{ fontSize: 13, fontWeight: 600, color: status === "none" ? C.faint : col, marginTop: 1, opacity: 0.85 }}>{sub}</div>}
      {note && <div style={{ fontSize: 11, color: status === "none" ? C.drop : C.sub, marginTop: 7, lineHeight: 1.55 }}>{note}</div>}
      {calibre && <div style={{ fontSize: 11, color: C.faint, marginTop: 4, lineHeight: 1.5 }}>{calibre}</div>}
    </div>
  );
}

function KpiDashboard() {
  const [inv, setInv] = useState([]);
  const [ship, setShip] = useState([]);
  const [pur, setPur] = useState([]);
  const [flow, setFlow] = useState({ pay: [], op: [], office: [], other: [], rec: [] });
  const [cnt, setCnt] = useState({ smc: null, rec: null, orders: null });
  const [smc, setSmc] = useState([]);
  const [cf, setCf] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  useEffect(() => {
    let on = true;
    const countOf = (t) => supabase.from(t).select("id", { count: "exact", head: true })
      .then(({ count, error }) => (error ? -1 : (count || 0))).catch(() => -1);
    Promise.all([
      supabase.from("inventory").select("store,product_name,asin,ship_date,landed_cost,stock_qty,listed_qty").limit(5000),
      supabase.from("shipments").select("store,product_name,ship_date,qty,landed_cost,goods_value,listed").limit(5000),
      supabase.from("store_monthly_costs").select("month,store,item,amount").limit(3000),
      countOf("recoveries"),
      countOf("order_records"),
      supabase.from("v_cashflow_monthly").select("period,total_in,total_out,recovery,net_core,net_all").order("period", { ascending: false }).limit(6),
      supabase.from("purchase_records").select("store,product_name,qty,total_amount,paid_amount,pay_status,receive_status").limit(2000),
      supabase.from("purchase_payments").select("amount,pay_date").limit(1000),
      supabase.from("opsfee_monthly").select("amount,month,category").limit(3000),
      supabase.from("office_expense").select("amount,month,exp_date").limit(1000),
      supabase.from("store_other_expense").select("amount,month,exp_date,store,category").limit(1000),
      supabase.from("recoveries").select("amount_cny,recv_date").limit(3000),
    ]).then(([a, b, c1, c2, c3, dv, pr, pp, op, of, ot, rc]) => {
      if (!on) return;
      if (a.error) setErr(a.error.message);
      setInv(a.data || []);
      setShip(b.data || []);
      setPur(pr && !pr.error && pr.data ? pr.data : []);
      setFlow({
        pay: pp && !pp.error ? (pp.data || []) : [],
        op: op && !op.error ? (op.data || []) : [],
        office: of && !of.error ? (of.data || []) : [],
        other: ot && !ot.error ? (ot.data || []) : [],
        rec: rc && !rc.error ? (rc.data || []) : [],
      });
      const smcRows = c1 && !c1.error && Array.isArray(c1.data) ? c1.data : [];
      setSmc(smcRows);
      setCnt({ smc: smcRows.length, rec: c2, orders: c3 });
      setCf(dv && !dv.error && dv.data ? dv.data : []);
      setLoading(false);
    }).catch((e) => { if (on) { setErr(String(e.message || e)); setLoading(false); } });
    return () => { on = false; };
  }, []);

  const stockOf = (r) => Number(r.stock_qty ?? r.listed_qty ?? 0);
  const ageOf = (r) => (r.ship_date ? Math.floor((Date.now() - new Date(r.ship_date + "T00:00:00").getTime()) / 86400000) : null);

  const agg = useMemo(() => {
    const st = {};
    let qty = 0, val = 0, o90qty = 0, o90val = 0, noDate = 0;
    inv.forEach((r) => {
      const q = stockOf(r), v = q * Number(r.landed_cost || 0), s = r.store || "未知";
      qty += q; val += v;
      if (!st[s]) st[s] = { qty: 0, val: 0, o90val: 0, o90qty: 0, sku: 0 };
      st[s].qty += q; st[s].val += v; if (q > 0) st[s].sku += 1;
      const a = ageOf(r);
      if (a === null) noDate += 1;
      else if (a > 90) { o90qty += q; o90val += v; st[s].o90val += v; st[s].o90qty += q; }
    });
    const inTransit = (ship || []).filter((r) => !r.listed);
    const tQty = inTransit.reduce((s, r) => s + Number(r.qty || 0), 0);
    const tVal = inTransit.reduce((s, r) => s + Number(r.qty || 0) * Number(r.landed_cost || 0), 0);
    // 采购已付但未收货入库: 钱已经出去了, 但 inventory / shipments 里都没有 → 属于存货占用, 之前漏算
    const preRows = (pur || []).filter((r) => r.pay_status === "paid" && r.receive_status !== "received");
    const preVal = preRows.reduce((s, r) => s + Number(r.paid_amount || r.total_amount || 0), 0);
    const preQty = preRows.reduce((s, r) => s + Number(r.qty || 0), 0);
    return {
      qty, val, o90qty, o90val, noDate,
      o90pct: val ? (o90val / val) * 100 : 0,
      stores: st,
      transitQty: tQty, transitVal: tVal, transitRows: inTransit.length,
      preQty, preVal, preRows: preRows.length,
      cap: val + tVal + preVal,
    };
  }, [inv, ship, pur]);

  // 现金口径（KK 2026-11-23 要求）：累计投入 = 付出去的现金；净投入 = 累计投入 − 累计回款
  // 注意：采购付款与"存货"不能相加（同一笔钱，一次是付款、一次是货），本式只用付款，不用存货
  const cash = useMemo(() => {
    const sum = (rows, k = "amount") => (rows || []).reduce((t, r) => t + Number(r[k] || 0), 0);
    const pay = sum(flow.pay), op = sum(flow.op), office = sum(flow.office), other = sum(flow.other);
    const out = pay + op + office + other;
    const inflow = sum(flow.rec, "amount_cny");
    return { pay, op, office, other, out, inflow, net: out - inflow, recRows: (flow.rec || []).length, payRows: (flow.pay || []).length };
  }, [flow]);

  // 月度还原（KK 2026-11-23）: 数据来自 store_monthly_costs(收入/人工/场地) + opsfee_monthly(平台费) + store_other_expense + office_expense
  // 口径提醒: opsfee_monthly 只含平台费(广告/仓储/月租/弃置等), 不含采购/头程/佣金/VAT/退货 → 本表算出的"店铺利润"是"销售额 − 平台费", 高于真实毛利
  const monthly = useMemo(() => {
    const M = {};
    const put = (k) => (M[k] = M[k] || { income: 0, labor: 0, site: 0, smcOther: 0, opsfee: 0, otherExp: 0, office: 0 });
    const mk = (r) => (r.month ? String(r.month).slice(0, 7) : String(r.exp_date || "").slice(0, 7));
    (smc || []).forEach((r) => {
      const k = mk(r); if (!k) return;
      const o = put(k);
      if (r.item === "收入") o.income += Number(r.amount || 0);
      else if (r.item === "人工") o.labor += Number(r.amount || 0);
      else if (r.item === "场地") o.site += Number(r.amount || 0);
      else o.smcOther += Number(r.amount || 0);
    });
    (flow.op || []).forEach((r) => { const k = mk(r); if (k) put(k).opsfee += Number(r.amount || 0); });
    (flow.other || []).forEach((r) => { const k = mk(r); if (k) put(k).otherExp += Number(r.amount || 0); });
    (flow.office || []).forEach((r) => { const k = mk(r); if (k) put(k).office += Number(r.amount || 0); });
    const rows = Object.keys(M).sort().map((k) => {
      const o = M[k];
      const profit = o.income - o.opsfee - o.otherExp - o.smcOther;
      const net = profit - o.labor - o.site - o.office;
      return { month: k, ...o, profit, net, margin: o.income ? (profit / o.income) * 100 : null };
    });
    // 最近一个"收入 > 0"的月份 = 唯一可信月
    const last = [...rows].reverse().find((r) => r.income > 0) || null;
    // 最近一个"人工 ≥ 2 万"的月份（判断人力是否录全）
    const lastLaborFull = [...rows].reverse().find((r) => r.labor >= 20000) || null;
    return { rows, last, lastLaborFull };
  }, [smc, flow]);


  const capStatus = "info";   // 资本占用不设上限, 只记录 (KK 2026-11-23)
  const cfLatest = (cf && cf.length) ? (cf.find((r) => Number(r.total_in) > 0) || cf[0]) : null;
  const o90Status = agg.o90pct > 15 ? "red" : agg.o90pct > 10 ? "amber" : "green";
  const lm = monthly.last;                       // 最近可信月
  const incomeGapFrom = "2026-09";               // 收入自 9 月起未录
  const laborGapFrom = "2026-10";                // 共享人工自 10 月起未分摊
  const missingRevenue = !lm;
  const missingCash = cnt.rec === 0;
  const hasIncomeGap = !!lm && lm.month < incomeGapFrom;

  if (loading) return <div style={{ fontSize: 12, color: C.sub }}>正在计算五个数…</div>;

  return (
    <div>
      <SectionTitle t="监控指标体系" sub={"集团只看五个数 · 毛利润 / 毛利润率 / 资本占用 / 月度净现金流 / 超 90 天库存比例 · 数据时点 " + new Date().toLocaleString("zh-CN", { hour12: false })} />
      {err && <div style={{ fontSize: 12, color: C.drop, marginBottom: 10 }}>读取失败: {err}</div>}

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 18 }}>
        <KpiCard label="毛利润" value={lm ? fmtWan(lm.profit) : "—"} status={lm ? "info" : "none"}
          sub={lm ? lm.month + " 口径未完整" : undefined}
          note={lm
            ? "＝ 销售额 − 平台费(广告/仓储/月租/弃置) − 店铺其他｜⚠️ 采购·头程·佣金·VAT·退货 未入账 → 此数偏高，暂不判灯"
            : "1–8 月有数，9 月起收入未录"}
          calibre="绿 ≥6.7 万 / 红 <3.34 万（口径补齐后才生效）" />
        <KpiCard label="毛利润率" value={lm && lm.margin !== null ? fmtPct(lm.margin) : "—"} status={lm ? "info" : "none"}
          sub={lm ? lm.month : undefined}
          note={lm ? "同口径，偏高｜分母＝销售额，真实分母应为未税营收" : "无收入即无率"}
          calibre="绿 ≥15% / 红 <12%（口径补齐后才生效）" />
        <KpiCard label="资本占用" value={fmtWan(agg.cap)} status={capStatus}
          note={"存货 " + fmtWan(agg.val + agg.transitVal) + " ＋ 采购已付未入库 " + fmtWan(agg.preVal)}
          calibre="纯存货口径 = 在仓 + 在途未上架 + 已付未收货｜不含应收/储备金｜不设上限，只记录" />
        <KpiCard label="月度净现金流" value={cfLatest ? fmtWan(cfLatest.net_all) : "—"}
          status={!cfLatest ? "none" : Number(cfLatest.net_all) >= 0 ? "green" : "red"}
          note={cfLatest
            ? cfLatest.period + " 回款 " + fmtWan(cfLatest.total_in) + " − 支出 " + fmtWan(cfLatest.total_out) + (cnt.rec === 0 ? " · 回款表仍为空" : "")
            : "缺回款：recoveries " + (cnt.rec ?? "?") + " 条 → v_cashflow_monthly 只有支出、无收入"}
          calibre="= 当月回款 − 采购付现 − 物流 − 人工 − 场地 − 其他" />
        <KpiCard label="超 90 天库存" value={fmtWan(agg.o90val)} sub={"占在仓 " + fmtPct(agg.o90pct) + " · " + agg.o90qty + " 件"} status={o90Status}
          note={"超 90 天 ¥" + Math.round(agg.o90val).toLocaleString() + " ÷ 在仓 ¥" + Math.round(agg.val).toLocaleString() + "（按 ship_date 起算）"}
          calibre="金额做判定，比例看趋势｜比例↓但金额↑ = 新货稀释老货 → 判黄" />
      </div>

      <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: "16px 18px", marginBottom: 14 }}>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>资本占用构成（纯存货口径）</div>
        <div style={{ display: "flex", gap: 28, flexWrap: "wrap" }}>
          <Stat label={"在仓存货（" + agg.qty + " 件）"} value={fmtWan(agg.val)} />
          <Stat label={"在途 / 未上架（" + agg.transitQty + " 件 · " + agg.transitRows + " 条）"} value={fmtWan(agg.transitVal)} />
          <Stat label={"采购已付未入库（" + agg.preQty + " 件 · " + agg.preRows + " 单）"} value={fmtWan(agg.preVal)} accent={agg.preVal > 0 ? C.watch : undefined} />
          <Stat label="资本占用合计" value={fmtWan(agg.cap)} accent={C.brand} />
          <Stat label="单件平均占用" value={"¥" + Math.round(agg.cap / Math.max(agg.qty + agg.transitQty + agg.preQty, 1))} />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 12px", fontSize: 11, marginTop: 12, paddingTop: 10, borderTop: `1px solid ${C.line}`, lineHeight: 1.7 }}>
          <div style={{ color: C.rec, fontWeight: 700 }}>已计入</div>
          <div style={{ color: C.sub }}>
            ① 在仓存货 = inventory.stock_qty × landed_cost<br />
            ② 在途未上架 = shipments(listed=false).qty × landed_cost<br />
            ③ 采购已付未入库 = purchase_records(已付 且 未收货).paid_amount
          </div>
          <div style={{ color: C.drop, fontWeight: 700 }}>未计入</div>
          <div style={{ color: C.sub }}>
            ① 应收账款（已售未回款）—— 缺订单/结算数据，recoveries 仅收录到账<br />
            ② 平台储备金 / 冻结资金 —— Amazon 结算周期内留存<br />
            ③ 应付账款 —— 现为全款先付，无账期，≈ 0<br />
            ④ 现金 —— 未投出去的钱，不算占用
          </div>
        </div>
        <div style={{ fontSize: 11, color: C.faint, marginTop: 8, lineHeight: 1.6 }}>
          资本占用不设上限，只作为记录值与回报率分母。金额变大本身不是坏事（备货增加会推高它）；
          判据是资本回报率 = 年化毛利润 ÷ 资本占用。注意：仅存货口径会低估占用、推高回报率，接入应收后才准。
        </div>
      </div>

      <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: "16px 18px", marginBottom: 14 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
          <div style={{ fontSize: 13, fontWeight: 700 }}>现金口径：累计投入 − 累计回款</div>
          <div style={{ fontSize: 11, color: C.faint }}>钱投进去多少、收回多少、还剩多少没回来</div>
        </div>
        <div style={{ display: "flex", gap: 26, flexWrap: "wrap", marginTop: 10 }}>
          <Stat label="累计投入（已付现金）" value={fmtWan(cash.out)} />
          <Stat label="累计回款" value={fmtWan(cash.inflow)} accent={cash.inflow > 0 ? C.rec : C.faint} />
          <Stat label="净投入（还压着）" value={fmtWan(cash.net)} accent={C.brand} />
        </div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, marginTop: 10 }}>
          <thead>
            <tr style={{ color: C.sub, textAlign: "right" }}>
              <th style={{ textAlign: "left", padding: "5px 8px", fontWeight: 500 }}>支出项</th>
              <th style={{ padding: "5px 8px", fontWeight: 500 }}>金额</th>
              <th style={{ padding: "5px 8px", fontWeight: 500 }}>条数</th>
              <th style={{ padding: "5px 8px", fontWeight: 500 }}>数据区间</th>
            </tr>
          </thead>
          <tbody>
            {[
              ["采购付款", cash.pay, cash.payRows, "仅 11 月，历史未录 ⚠️"],
              ["平台 / 运维费", cash.op, (flow.op || []).length, "2025-01 ~ 2026-10"],
              ["办公费用", cash.office, (flow.office || []).length, "2026-01 ~ 2026-11"],
              ["店铺其他", cash.other, (flow.other || []).length, "VAT/美工/说明书等"],
            ].map(([n, v, c, r], i) => (
              <tr key={i} style={{ borderTop: `1px solid ${C.line}`, textAlign: "right" }}>
                <td style={{ textAlign: "left", padding: "6px 8px" }}>{n}</td>
                <td style={{ padding: "6px 8px" }}>{fmtWan(v)}</td>
                <td style={{ padding: "6px 8px", color: C.sub }}>{c}</td>
                <td style={{ padding: "6px 8px", color: C.faint, textAlign: "left" }}>{r}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ fontSize: 11, color: C.drop, marginTop: 9, lineHeight: 1.75 }}>
          ⚠️ 这个数现在还不能用于决策，四处断点（按缺口金额排序）：<br />
          ① <b>历史采购付款未录</b> —— 存货 {fmtWan(agg.cap)}，付款记录只有 {fmtWan(cash.pay)}（仅 11 月），差额全在「已付未入账」<br />
          ② <b>收入自 2026-09 起未录</b> —— store_monthly_costs 共 {cnt.smc ?? "?"} 条，1–8 月月均 ¥7.5 万，9 月起为 0<br />
          ③ <b>共享人工自 2026-10 起未分摊</b> —— 1–9 月月均 ¥2.3 万（含共享），10 月起只剩俊业+乾霖 ¥8,600，月缺约 ¥2.3 万<br />
          ④ <b>回款表被 RLS 锁定</b> —— recoveries {cash.recRows} 条；后端账号实测 INSERT 返回 403，乾霖 53 笔进不来
        </div>
        <div style={{ fontSize: 11, color: C.faint, marginTop: 6, lineHeight: 1.6 }}>
          口径说明：采购付款与「存货」不能相加 —— 同一笔钱，付出去时算付款、到仓后算存货，加两次就是重复。
          所以本式只用支出流水，不掺存货；存货是「钱变成了什么形态」，用上面那个面板看。
        </div>
      </div>

      <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: "16px 18px", marginBottom: 14, overflowX: "auto" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
          <div style={{ fontSize: 13, fontWeight: 700 }}>月度还原（销售额 − 平台费 = 店铺利润）</div>
          <div style={{ fontSize: 11, color: C.faint }}>store_monthly_costs（收入/人工/场地）＋ opsfee_monthly（平台费）＋ 店铺其他 ＋ 办公</div>
        </div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead>
            <tr style={{ color: C.sub, textAlign: "right" }}>
              <th style={{ textAlign: "left", padding: "6px 8px", fontWeight: 500 }}>月份</th>
              <th style={{ padding: "6px 8px", fontWeight: 500 }}>收入</th>
              <th style={{ padding: "6px 8px", fontWeight: 500 }}>平台费</th>
              <th style={{ padding: "6px 8px", fontWeight: 500 }}>店铺其他</th>
              <th style={{ padding: "6px 8px", fontWeight: 500 }}>店铺利润</th>
              <th style={{ padding: "6px 8px", fontWeight: 500 }}>利润率</th>
              <th style={{ padding: "6px 8px", fontWeight: 500 }}>人工</th>
              <th style={{ padding: "6px 8px", fontWeight: 500 }}>场地</th>
              <th style={{ padding: "6px 8px", fontWeight: 500 }}>办公</th>
              <th style={{ padding: "6px 8px", fontWeight: 500 }}>净利</th>
              <th style={{ padding: "6px 8px", fontWeight: 500 }}>状态</th>
            </tr>
          </thead>
          <tbody>
            {monthly.rows.map((r) => {
              const noIncome = r.income <= 0;
              const laborShort = r.income > 0 && r.labor > 0 && r.labor < 20000;
              const dim = { color: noIncome ? C.faint : C.ink };
              return (
                <tr key={r.month} style={{ borderTop: `1px solid ${C.line}`, textAlign: "right", ...dim }}>
                  <td style={{ textAlign: "left", padding: "6px 8px" }}>{r.month}</td>
                  <td style={{ padding: "6px 8px" }}>{Math.round(r.income).toLocaleString()}</td>
                  <td style={{ padding: "6px 8px", color: C.sub }}>{Math.round(r.opsfee).toLocaleString()}</td>
                  <td style={{ padding: "6px 8px", color: C.sub }}>{Math.round(r.otherExp + r.smcOther).toLocaleString()}</td>
                  <td style={{ padding: "6px 8px", fontWeight: 600, color: noIncome ? C.faint : r.profit >= 0 ? C.rec : C.drop }}>
                    {noIncome ? "—" : Math.round(r.profit).toLocaleString()}
                  </td>
                  <td style={{ padding: "6px 8px", color: r.margin === null ? C.faint : r.margin >= 15 ? C.rec : r.margin >= 12 ? C.watch : C.drop }}>
                    {r.margin === null ? "—" : fmtPct(r.margin)}
                  </td>
                  <td style={{ padding: "6px 8px", color: laborShort ? C.watch : C.sub }}>{Math.round(r.labor).toLocaleString()}</td>
                  <td style={{ padding: "6px 8px", color: C.sub }}>{Math.round(r.site).toLocaleString()}</td>
                  <td style={{ padding: "6px 8px", color: C.sub }}>{Math.round(r.office).toLocaleString()}</td>
                  <td style={{ padding: "6px 8px", color: noIncome ? C.faint : r.net >= 0 ? C.rec : C.drop }}>
                    {noIncome ? "—" : Math.round(r.net).toLocaleString()}
                  </td>
                  <td style={{ padding: "6px 8px", textAlign: "left", fontSize: 11 }}>
                    {noIncome ? <span style={{ color: C.drop }}>收入未录</span>
                      : laborShort ? <span style={{ color: C.watch }}>人工未录全</span>
                        : <span style={{ color: C.rec }}>完整</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div style={{ fontSize: 11, color: C.drop, marginTop: 9, lineHeight: 1.7 }}>
          ⚠️ 口径缺口：本表「平台费」只含广告/仓储/月租/弃置/入库等平台实扣，<b>不含采购成本、头程、佣金、VAT、退货</b> →
          所以「店铺利润」是「销售额 − 平台费」，<b>比真实毛利高一个采购成本的量级</b>，不能直接当毛利用、也不能直接拿去判灯。
          补齐这 5 项，这张表才成为完整的月度损益表。
        </div>
      </div>

      <div style={{ background: C.panel, border: `1px solid ${C.brand}55`, borderRadius: 12, padding: "16px 18px", marginBottom: 14 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: C.brand }}>等式：把账闭成一个环（2026-11 起建基线）</div>
          <div style={{ fontSize: 11, color: C.faint }}>KK 2026-11-23：历史缺口不追求一次补齐，从本月起只做当期，逐月把缺口迭代掉</div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginTop: 12 }}>
          <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 10, padding: "12px 14px" }}>
            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>现金侧（钱）</div>
            <div style={{ fontSize: 12, lineHeight: 2, fontFamily: "monospace" }}>
              期初缺口 <span style={{ float: "right" }}>{fmtWan(Math.max(agg.cap - cash.net, 0))}</span><br />
              ＋ 本期流出 <span style={{ float: "right" }}>{fmtWan(cash.out)}</span><br />
              − 本期回款 <span style={{ float: "right", color: cash.inflow > 0 ? C.rec : C.drop }}>{fmtWan(cash.inflow)}</span><br />
              <span style={{ borderTop: `1px solid ${C.line}`, display: "block", paddingTop: 4 }}>
                ＝ 期末占用 <span style={{ float: "right", fontWeight: 700, color: C.brand }}>{fmtWan(Math.max(agg.cap - cash.net, 0) + cash.net)}</span>
              </span>
            </div>
          </div>
          <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 10, padding: "12px 14px" }}>
            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>实务侧（货）</div>
            <div style={{ fontSize: 12, lineHeight: 2, fontFamily: "monospace" }}>
              在仓 <span style={{ float: "right" }}>{fmtWan(agg.val)}</span><br />
              ＋ 在途未上架 <span style={{ float: "right" }}>{fmtWan(agg.transitVal)}</span><br />
              ＋ 已付未入库 <span style={{ float: "right" }}>{fmtWan(agg.preVal)}</span><br />
              <span style={{ borderTop: `1px solid ${C.line}`, display: "block", paddingTop: 4 }}>
                ＝ 资本占用 <span style={{ float: "right", fontWeight: 700, color: C.brand }}>{fmtWan(agg.cap)}</span>
              </span>
            </div>
          </div>
        </div>
        <div style={{ fontSize: 12, marginTop: 12, padding: "10px 12px", background: C.drop + "12", border: `1px solid ${C.drop}44`, borderRadius: 8, lineHeight: 1.75 }}>
          <b style={{ color: C.drop }}>两边对不上 = 历史缺口：</b>
          现金侧期末 {fmtWan(Math.max(agg.cap - cash.net, 0) + cash.net)} vs 实务侧资本占用 {fmtWan(agg.cap)}，
          差 <b style={{ color: C.drop }}>{fmtWan(Math.abs(agg.cap - (Math.max(agg.cap - cash.net, 0) + cash.net)))}</b>。
          这个差额就是「货已经买了、钱付了、但付款流水没进系统」的部分 —— 它是期初缺口，不是错误；
          从 11 月起每月补记当期付款与回款，缺口只会被利润和回款单向压降，不会自己扩大。
        </div>
      </div>

      <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: "16px 18px", marginBottom: 14, overflowX: "auto" }}>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>分店拆解（只注释，不改灯）</div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead>
            <tr style={{ color: C.sub, textAlign: "right" }}>
              <th style={{ textAlign: "left", padding: "6px 8px", fontWeight: 500 }}>店铺</th>
              <th style={{ padding: "6px 8px", fontWeight: 500 }}>件数</th>
              <th style={{ padding: "6px 8px", fontWeight: 500 }}>在仓货值</th>
              <th style={{ padding: "6px 8px", fontWeight: 500 }}>超 90 天货值</th>
              <th style={{ padding: "6px 8px", fontWeight: 500 }}>占比</th>
              <th style={{ padding: "6px 8px", fontWeight: 500 }}>判定</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(agg.stores).sort((a, b) => b[1].val - a[1].val).map(([s, b]) => {
              const pct = b.val ? (b.o90val / b.val) * 100 : 0;
              const c = pct > 15 ? C.drop : pct > 10 ? C.watch : C.rec;
              return (
                <tr key={s} style={{ borderTop: `1px solid ${C.line}`, textAlign: "right" }}>
                  <td style={{ textAlign: "left", padding: "7px 8px" }}>{s}</td>
                  <td style={{ padding: "7px 8px", color: C.sub }}>{b.qty}</td>
                  <td style={{ padding: "7px 8px" }}>{fmtWan(b.val)}</td>
                  <td style={{ padding: "7px 8px", color: C.sub }}>{fmtWan(b.o90val)}</td>
                  <td style={{ padding: "7px 8px", color: c, fontWeight: 600 }}>{fmtPct(pct)}</td>
                  <td style={{ padding: "7px 8px" }}><Pill color={c} text={pct > 15 ? "红" : pct > 10 ? "黄" : "绿"} /></td>
                </tr>
              );
            })}
            <tr style={{ borderTop: `1px solid ${C.line}`, textAlign: "right", fontWeight: 700 }}>
              <td style={{ textAlign: "left", padding: "8px" }}>合计</td>
              <td style={{ padding: "8px" }}>{agg.qty}</td>
              <td style={{ padding: "8px" }}>{fmtWan(agg.val)}</td>
              <td style={{ padding: "8px" }}>{fmtWan(agg.o90val)}</td>
              <td style={{ padding: "8px", color: o90Status === "red" ? C.drop : C.watch }}>{fmtPct(agg.o90pct)}</td>
              <td style={{ padding: "8px" }}><Pill color={o90Status === "red" ? C.drop : o90Status === "amber" ? C.watch : C.rec} text={o90Status === "red" ? "红" : o90Status === "amber" ? "黄" : "绿"} /></td>
            </tr>
          </tbody>
        </table>
        <div style={{ fontSize: 11, color: C.faint, marginTop: 8, lineHeight: 1.6 }}>
          库龄以「发货日 ship_date」起算，只计当前库存件数（stock_qty × 落地成本）。与「库存统计」页的货值口径一致。
          注：历史上 24.4% 那组是「死货 + 库龄预警」口径（另含无销判定），与本页的纯 90 天库龄口径不同，两个数不能直接比。
        </div>
      </div>

      <div style={{ background: C.panel, border: `1px solid ${C.drop}55`, borderRadius: 12, padding: "16px 18px" }}>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4, color: C.drop }}>还缺什么（按对结论的影响排序）</div>
        <div style={{ fontSize: 11, color: C.sub, marginBottom: 10 }}>
          人工与场地<b style={{ color: C.rec }}>本来就录了</b>（store_monthly_costs 共 {cnt.smc ?? "?"} 条，覆盖 1–12 月）——
          真正缺的是「收入从 9 月起断」「共享人工从 10 月起断」和「采购成本类 5 项从未入账」。
        </div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead>
            <tr style={{ color: C.sub, textAlign: "left" }}>
              <th style={{ padding: "6px 8px", fontWeight: 500 }}>缺的数</th>
              <th style={{ padding: "6px 8px", fontWeight: 500 }}>落在哪张表</th>
              <th style={{ padding: "6px 8px", fontWeight: 500 }}>现状</th>
              <th style={{ padding: "6px 8px", fontWeight: 500 }}>谁能补</th>
            </tr>
          </thead>
          <tbody>
            {[
              ["采购 / 头程 / 佣金 / VAT / 退货", "opsfee_monthly 无这 5 类", "从未入账 → 毛利算不准", "SP-API Settlement 或周报导入"],
              ["2026-09 起 营收", "store_monthly_costs item=收入", "1–8 月有，9–12 月为 0", "夏蕾 / 财务专员"],
              ["2026-10 起 共享人工", "store_monthly_costs item=人工 store=__shared__", "1–9 月有，10 月起为 0", "夏蕾"],
              ["历史采购付款", "purchase_payments", "仅 11 月有，之前空", "夏蕾（从本月起，历史不追）"],
              ["平台回款", "recoveries", "0 条（RLS 锁给 owner，后端 403）", "授权后由 AI 自动导入"],
            ].map((r) => (
              <tr key={r[0]} style={{ borderTop: `1px solid ${C.line}` }}>
                <td style={{ padding: "7px 8px" }}>{r[0]}</td>
                <td style={{ padding: "7px 8px", color: C.sub, fontFamily: "monospace" }}>{r[1]}</td>
                <td style={{ padding: "7px 8px", color: C.drop }}>{r[2]}</td>
                <td style={{ padding: "7px 8px", color: C.sub }}>{r[3]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {missingRevenue && <div style={{ fontSize: 11, color: C.watch, marginTop: 10 }}>⚠️ 一个月的收入都没有 → 毛利润、毛利润率、以及依赖它的提成与季度利润奖，全部悬空。</div>}
        {missingCash && <div style={{ fontSize: 11, color: C.watch, marginTop: 4 }}>⚠️ 回款一条都没有 → 月度净现金流只有支出、没有进项，net_all 全为负，不可用于判断。</div>}
      </div>
    </div>
  );
}

// =============================================================
// 广告分析页（2026-12-16 按《西欧运营体系-广告分析》格式重建）
// 数据：ad_analysis_snapshot (id=current JSON) + ad_analysis_actions (新增跟进)
// 权限：读=登录用户；新增跟进=admin/fr/cd_promotion（RLS 同步）
// 原表格编辑入口保留在页面底部，默认收起
// =============================================================
const ADX_FLAG = { FR: "法国", GB: "英国", DE: "德国", ES: "西班牙", IT: "意大利", BE: "比利时", NL: "荷兰", IE: "爱尔兰", PL: "波兰", SE: "瑞典" };
const ADX_STATES = { planned: "待执行", executed: "已执行", verified: "已复查" };
const ADX_PLATFORM_NAMES = { amazon: "Amazon", cd: "Cdiscount", mano: "ManoMano" };
const ADX_SUM_KEYS = ["impressions", "clicks", "cost", "orders", "sales"];
const ADX_ALLOW_EDIT = ["admin", "fr", "cd_promotion"];
const adxSym = (c) => (c === "EUR" ? "€" : c === "GBP" ? "£" : c + " ");
const adxNum = (x) => (x == null ? "—" : Number(x).toLocaleString("zh-CN", { maximumFractionDigits: 2 }));
const adxMoney = (x, c) => (x == null ? "—" : adxSym(c) + Number(x).toFixed(2));
const adxPct = (x) => (x == null ? "—" : (x * 100).toFixed(2) + "%");
const adxDiv = (a, b) => (a != null && b ? a / b : null);
const adxTime = (s) => (s ? s.slice(5).replace("-", "/") : "待定");
const adxRange = (a) => (a || []).map(adxTime).join(" – ");
const adxDelta = (v) => (v == null ? "—" : (v > 0 ? "+" : "") + adxNum(v));

function adxTotal(rs) {
  if (!rs || !rs.length) return null;
  const a = {};
  ADX_SUM_KEYS.forEach(k => { a[k] = rs.reduce((s, r) => s + Number(r[k] || 0), 0); });
  a.ctr = adxDiv(a.clicks, a.impressions);
  a.cpc = adxDiv(a.cost, a.clicks);
  a.acos = adxDiv(a.cost, a.sales);
  a.roas = adxDiv(a.sales, a.cost);
  a.cvr = adxDiv(a.orders, a.clicks);
  return a;
}
function adxGroup(rs, k) {
  const m = new Map();
  rs.forEach(r => { const key = r[k]; if (!m.has(key)) m.set(key, []); m.get(key).push(r); });
  return [...m].map(([key, part]) => [key, adxTotal(part)]).sort((a, b) => b[1].cost - a[1].cost);
}
function adxDiagnose(b) {
  if (!b) return null;
  const p = b.prev || {}, n = b.now || {}, missing = b.missing || [];
  const rate = (v) => adxDiv(v.items, v.sessions);
  const pr = rate(p), nr = rate(n);
  if (missing.length || p.items == null || n.items == null || pr == null || nr == null) {
    return { label: missing.length ? "缺日待核" : "样本不足", css: "neutral", pr, nr, incomplete: true };
  }
  const diff = n.items - p.items;
  const t = (n.sessions - p.sessions) * pr;
  const c = diff - t;
  const conflict = p.frOrders != null && n.frOrders != null && Math.sign(diff) !== Math.sign(n.frOrders - p.frOrders);
  let label = diff > 0 ? "单量上升" : diff === 0 ? (p.items ? "单量持平" : "两期无单")
    : (t < 0 && c < 0) ? (Math.abs(t) > Math.abs(c) ? "两项下降 · 以流量为主" : "两项下降 · 以转化为主")
    : t < 0 ? "流量下降" : "转化下降";
  return { label: conflict ? "先核对订单口径" : label, css: conflict ? "warm" : diff < 0 ? "risk" : diff === 0 ? "neutral" : "", pr, nr, diff, t, c, conflict };
}
function adxValidate(d) {
  const ok = (v, t) => { if (!v) throw new Error("数据格式错误，请核对 " + t); };
  ok(d && d.version === 1 && ["shops", "products", "facts", "actions"].every(k => Array.isArray(d[k])), "version / 数据数组");
  const validDay = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
  const ids = new Set(), ss = new Map(), pp = new Map();
  for (const k of ["amazon", "cd", "mano", "prev", "now"]) {
    const r = d.windows && d.windows[k];
    ok(Array.isArray(r) && r.length === 2 && r.every(validDay) && r[0] <= r[1], "windows." + k);
  }
  for (const s of d.shops) {
    ok(s.id && s.name && !ss.has(s.id) && Object.hasOwn(ADX_PLATFORM_NAMES, s.platform), "shops");
    ss.set(s.id, s);
  }
  for (const x of d.products) {
    ok(x.id && x.name && x.code && x.site && !pp.has(x.id) && ss.has(x.shop) && /^[A-Z]{3}$/.test(x.currency), "products");
    if (x.plan) ok(x.plan.review === null || validDay(x.plan.review), "plan.review");
    pp.set(x.id, x);
  }
  for (const f of d.facts) {
    ok(pp.has(f.product) && f.campaign && ADX_SUM_KEYS.every(k => Number.isFinite(f[k]) && f[k] >= 0), "facts");
  }
  for (const a of d.actions) {
    ok(a.id && !ids.has(a.id) && ss.has(a.shop) && Object.hasOwn(ADX_STATES, a.state) && validDay(a.day), "actions");
    ids.add(a.id);
  }
}

const ADX_CSS = `
.adx{--ink:#162f50;--sub:#58708c;--teal:#008679;--line:#dbe4ee;--bg:#edf2f8;--navy:#203b67;--fade:#f5f8fc;--red:#b64530;background:var(--bg);color:var(--ink);font:14px/1.55 "Microsoft YaHei",system-ui,sans-serif;font-variant-numeric:tabular-nums;border-radius:12px;padding:16px 20px 28px;border:1px solid var(--line)}
.adx *{box-sizing:border-box}
.adx .flex,.adx nav,.adx .tabs,.adx .actions,.adx .tools,.adx .bar{display:flex;align-items:center;flex-wrap:wrap;gap:10px}
.adx .push{margin-left:auto}
.adx button,.adx input,.adx select,.adx textarea{font:inherit;color:inherit;background:white;border:1px solid #d7e1ee;border-radius:6px;padding:7px 11px;min-height:34px;max-width:100%}
.adx button,.adx select{cursor:pointer}
.adx button{font-size:13px;font-weight:500;white-space:nowrap}
.adx button:hover{background:#edf9f7;color:#006e65;border-color:#89c4bf}
.adx button:focus-visible,.adx input:focus,.adx select:focus,.adx textarea:focus{outline:2px solid #36a99c;outline-offset:1px}
.adx button:disabled{opacity:.6;cursor:default}
.adx .primary,.adx select.plat{background:var(--teal);border-color:var(--teal);color:white;font-weight:600}
.adx .primary:hover{background:#006d64;color:white}
.adx select.plat option{background:white;color:var(--ink)}
.adx section,.adx .tile,.adx .box{background:white;border:1px solid var(--line);border-radius:11px;min-width:0}
.adx section{margin-bottom:13px;padding:15px 17px}
.adx h1,.adx h2,.adx h3,.adx p{margin:0}
.adx h1{font-size:17px}
.adx h2{font-size:16px}
.adx h3{font-size:14px;margin:15px 0 8px}
.adx p+p{margin-top:7px}
.adx small,.adx .muted{color:var(--sub);font-size:12px}
.adx small{display:block;margin-top:3px}
.adx .tools{padding-top:13px;border-top:1px solid #eaf0f6;margin-top:13px;font-size:13px}
.adx .tools label,.adx form label{font-size:12px;color:var(--sub)}
.adx .tools input,.adx .tools select{font-size:13px}
.adx .tools input[type=search]{width:230px;flex:1;min-width:190px}
.adx .dates{display:flex;gap:7px;align-items:center;flex-wrap:wrap}
.adx .tools input[type=date]{padding:5px 7px}
.adx .tools input[type=date]:disabled{background:#f1f5fa}
.adx .tabs{gap:5px}
.adx .tabs button{border-color:transparent;background:transparent;border-radius:6px;color:#45607d;padding:6px 12px}
.adx .tabs .active{background:#e5f6f3;border-color:#9edbd4;color:#00796d;font-weight:700}
.adx .tabs button:hover{color:#008577}
.adx .strip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:13px}
.adx .tile{padding:13px 18px;box-shadow:0 1px 2px #213c6203}
.adx .tile .label{color:var(--sub);font-size:13px;display:flex;align-items:center;gap:7px}
.adx .dot{display:inline-block;width:7px;height:7px;border-radius:50%;background:#0c9a8c}
.adx .tile:nth-child(2) .dot{background:#4674b3}
.adx .tile:nth-child(3) .dot{background:#d49a43}
.adx .tile:nth-child(4) .dot{background:#7182b8}
.adx .tile strong{font-size:25px;line-height:1.5;letter-spacing:-.4px}
.adx .tile .second{font-size:17px;font-weight:600;color:#486588;margin-left:9px}
.adx .tile small{margin-top:1px}
.adx .scroll{overflow:auto;border:1px solid var(--line);border-radius:8px;max-height:68vh}
.adx table{width:100%;border-spacing:0;border-collapse:separate;color:#1f3a56;text-align:left;font-size:13px;white-space:nowrap}
.adx th,.adx td{padding:10px 13px}
.adx th{position:sticky;top:0;z-index:1;background:var(--navy);color:#fff;font-weight:500;font-size:12px}
.adx td{border-bottom:1px solid #e2eaf2}
.adx tr:last-child td{border:0}
.adx tbody tr:nth-child(even){background:#f8fafd}
.adx tr.pick{cursor:pointer}
.adx tr.pick:hover{background:#ecf8f6}
.adx .num{text-align:right}
.adx .wrap{white-space:normal;min-width:160px;max-width:350px;overflow-wrap:anywhere}
.adx .link{border:0;padding:0;min-height:0;background:transparent;color:#007c72;font-size:13px;font-weight:650}
.adx .link:hover{text-decoration:underline}
.adx .tag{display:inline-block;border-radius:5px;padding:3px 8px;background:#e8f7f3;color:#007364;font-size:12px;white-space:nowrap}
.adx .tag.warm{color:#95530c;background:#fff1d9}
.adx .tag.risk{color:#a93e29;background:#ffebe7}
.adx .tag.neutral{background:#ecf2fa;color:#47658c}
.adx .delta{color:var(--red);margin-left:7px;font-size:12px}
.adx .up{color:#008275}
.adx .arrow{color:#859ab5;padding:0 5px}
.adx .heading{justify-content:space-between;margin-bottom:12px}
.adx .foot{margin-top:10px}
.adx .empty{padding:35px 12px;color:var(--sub);text-align:center;background:var(--fade);border-radius:9px}
.adx .note{padding:13px 16px;border-radius:8px;background:#eef8f6;color:#225454;line-height:1.8}
.adx .note.warn{background:#fff6e8;color:#7d501a}
.adx .inline{font-size:13px;line-height:1.8}
.adx .stores{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.adx .box{padding:16px}
.adx .box strong{font-size:17px}
.adx .box .summary{margin:12px 0;font-weight:600}
.adx .box p{color:var(--sub);font-size:13px}
.adx .two{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.adx .two .box{padding:13px}
.adx .two h3{margin:0 0 6px}
.adx summary{cursor:pointer}
.adx details{padding:12px 0;border-bottom:1px solid #e5ebf2}
.adx details:last-child{border:0}
.adx details p{margin:8px 0;white-space:pre-wrap;overflow-wrap:anywhere}
.adx .logdate{font-size:12px;color:var(--sub);margin:0 9px}
.adx .log{font-size:13px}
.adx form label{display:block;margin:12px 0}
.adx form input,.adx form textarea,.adx form select{display:block;width:100%;margin-top:5px;color:var(--ink);font-size:14px}
.adx textarea{min-height:84px;resize:vertical}
.adx svg{display:block;width:100%;overflow:visible}
.adx svg text{font:12px system-ui;fill:#58708c}
.adx .legend{display:flex;gap:16px;align-items:center;font-size:12px;color:var(--sub);margin-bottom:5px}
.adx .legend i{display:inline-block;width:10px;height:9px;background:#73bfb6;margin-right:5px}
.adx .legend i.blue{background:#28589d;height:3px;vertical-align:middle}
.adx .close{font-size:22px;line-height:1;border:0;color:var(--sub)}
.adx .adx-ov{position:fixed;inset:0;background:#152a4780;z-index:900;display:flex}
.adx .adx-ov.right{justify-content:flex-end}
.adx .adx-ov.center{align-items:center;justify-content:center;padding:16px}
.adx .adx-drawer{width:min(905px,100vw);height:100dvh;max-height:100dvh;background:#f3f6fb;overflow:auto;box-shadow:0 18px 60px #12294326}
.adx .adx-dhead{position:sticky;top:0;z-index:5;background:white;padding:16px 20px 11px;border-bottom:1px solid var(--line)}
.adx .adx-dhead h2{font-size:19px}
.adx .adx-dhead .tabs{margin-top:12px}
.adx .adx-dbody{padding:16px}
.adx .adx-dbody .strip{gap:7px}
.adx .adx-dbody .tile{padding:10px 12px}
.adx .adx-dbody .tile strong{font-size:21px}
.adx .adx-dbody .scroll{max-height:55vh}
.adx .adx-modal{background:white;border-radius:12px;width:min(640px,95vw);max-width:100vw;max-height:96dvh;overflow:auto;box-shadow:0 18px 60px #12294326}
.adx .panel{padding:21px}
.adx .panel p{margin:10px 0;color:#435c78}
.adx .panel h2{font-size:18px}
.adx .panel h3{margin-top:18px}
.adx .adx-toast{position:fixed;bottom:22px;left:50%;transform:translateX(-50%);background:#183554;color:white;padding:10px 18px;border-radius:8px;z-index:950}
.adx .adx-fail{color:#913418;padding:12px 20px;background:#ffece8;border-radius:8px}
@media(max-width:1050px){
  .adx .strip{grid-template-columns:repeat(2,minmax(0,1fr))}
  .adx .stores{grid-template-columns:1fr 1fr}
  .adx .tile strong{font-size:22px}
}
@media(max-width:650px){
  .adx{padding:9px}
  .adx section,.adx .box{padding:11px}
  .adx .tile,.adx .two .box{padding:10px}
  .adx .tile strong{font-size:19px}
  .adx .tile .second{font-size:14px;margin-left:5px}
  .adx .tools{gap:6px}
  .adx .tabs button{padding:4px 7px}
  .adx .strip{gap:7px}
  .adx .stores,.adx .two{grid-template-columns:1fr}
  .adx .tools input[type=date]{width:127px}
  .adx .push{margin-left:0}
  .adx .bar .push{margin-left:auto}
  .adx .logdate{margin:0 4px}
  .adx td,.adx th{padding:9px}
}
`;

function AdAnalysisPage() {
  const [role, setRole] = useState(null);
  const [email, setEmail] = useState("");
  const [snapshot, setSnapshot] = useState(null);
  const [extraActions, setExtraActions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState("");
  const [plat, setPlat] = useState("amazon");
  const [storeId, setStoreId] = useState("");
  const [site, setSite] = useState("");
  const [q, setQ] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [mode, setMode] = useState("products");
  const [filter, setFilter] = useState("all");
  const [orderBy, setOrderBy] = useState("默认排序");
  const [selId, setSelId] = useState(null);
  const [detailTab, setDetailTab] = useState(0);
  const [logState, setLogState] = useState("");
  const [logQ, setLogQ] = useState("");
  const [termQ, setTermQ] = useState("");
  const [infoOpen, setInfoOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [form, setForm] = useState({ day: "", state: "planned", title: "", detail: "", review: "" });
  const [formId, setFormId] = useState("");
  const [saveMsg, setSaveMsg] = useState("");
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState("");
  const [legacyOpen, setLegacyOpen] = useState(false);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data?.user) { setEmail(data.user.email || ""); setRole(getUserRole(data.user.email || "")); }
    });
  }, []);

  useEffect(() => {
    let on = true;
    (async () => {
      setLoading(true); setLoadErr("");
      try {
        const { data: sRow, error: e1 } = await supabase.from("ad_analysis_snapshot").select("data").eq("id", "current").maybeSingle();
        if (e1) throw e1;
        if (!sRow || !sRow.data) throw new Error("未找到广告分析快照数据（ad_analysis_snapshot）");
        const d = sRow.data;
        adxValidate(d);
        const { data: rows, error: e2 } = await supabase.from("ad_analysis_actions").select("*").order("created_at", { ascending: false });
        if (e2) throw e2;
        if (!on) return;
        setSnapshot(d);
        setExtraActions((rows || []).map(r => ({
          id: r.id, shop: r.shop, product: r.product, name: r.name, day: r.day, state: r.state,
          title: r.title, detail: r.detail, review: r.review || null, group: r.group_name || null,
        })));
        const w = d.windows.amazon;
        setPlat("amazon"); setStoreId(""); setSite(""); setQ(""); setFromDate(w[0]); setToDate(w[1]);
        setMode("products"); setFilter("all"); setOrderBy("默认排序"); setLogState(""); setLogQ(""); setSelId(null); setDetailTab(0);
        setLoading(false);
      } catch (e) {
        if (on) { setLoadErr(String(e?.message || e)); setLoading(false); }
      }
    })();
    return () => { on = false; };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  const shopsMap = useMemo(() => new Map((snapshot?.shops || []).map(s => [s.id, s])), [snapshot]);
  const items = useMemo(() => (snapshot?.products || []).map(x => ({ ...x, diag: adxDiagnose(x.biz) })), [snapshot]);
  const byId = useMemo(() => new Map(items.map(x => [x.id, x])), [items]);
  const factsMap = useMemo(() => {
    const m = new Map();
    (snapshot?.facts || []).forEach(f => { if (!m.has(f.product)) m.set(f.product, []); m.get(f.product).push(f); });
    return m;
  }, [snapshot]);
  const allLogList = useMemo(() => {
    const base = [...extraActions, ...(snapshot?.actions || [])];
    return base.sort((a, b) => String(b.day || "").localeCompare(String(a.day || "")));
  }, [extraActions, snapshot]);

  if (loading) return <div style={{ padding: 28, color: "#58708c", fontSize: 13 }}>加载广告分析数据…</div>;
  if (loadErr || !snapshot) return (
    <div>
      <style>{ADX_CSS}</style>
      <div className="adx"><div className="adx-fail">加载失败。{loadErr || "没有数据"}</div></div>
    </div>
  );

  const w = snapshot.windows[plat] || snapshot.windows.amazon;
  const canWrite = ADX_ALLOW_EDIT.includes(role || "");
  const storesForPlat = snapshot.shops.filter(s => s.platform === plat);
  const platItems = items.filter(x => shopsMap.get(x.shop)?.platform === plat);
  const siteOpts = [...new Set(platItems.map(x => x.site))].sort();
  const qq = q.trim().toLowerCase();
  const list = items.filter(x => {
    const sh = shopsMap.get(x.shop);
    return sh && sh.platform === plat && (!storeId || x.shop === storeId) && (!site || x.site === site)
      && (!qq || (x.name + " " + x.code).toLowerCase().includes(qq));
  });
  const curShop = storeId ? shopsMap.get(storeId) : null;
  const inactive = !!(curShop && !items.some(x => x.shop === curShop.id));
  const sel = selId ? byId.get(selId) : null;

  const changeDate = (which, val) => {
    let v = val;
    if (!v || v < w[0] || v > w[1]) v = w[which === "from" ? 0 : 1];
    let f = which === "from" ? v : fromDate;
    let t = which === "to" ? v : toDate;
    if (f > t) { if (which === "from") t = v; else f = v; }
    setFromDate(f); setToDate(t);
  };
  const switchPlatform = (p) => {
    const ww = snapshot.windows[p] || snapshot.windows.amazon;
    setPlat(p); setStoreId(""); setSite(""); setQ(""); setFromDate(ww[0]); setToDate(ww[1]);
    setMode("products"); setFilter("all"); setOrderBy("默认排序"); setLogState(""); setLogQ("");
    setSelId(null); setDetailTab(0); setTermQ("");
  };
  const resetFilters = () => {
    setStoreId(""); setSite(""); setQ(""); setFromDate(w[0]); setToDate(w[1]);
    setMode("products"); setFilter("all"); setOrderBy("默认排序"); setLogState(""); setLogQ("");
    setSelId(null); setDetailTab(0); setTermQ("");
  };
  const openShop = (s) => {
    const ww = snapshot.windows[s.platform] || snapshot.windows.amazon;
    setPlat(s.platform); setStoreId(s.id); setSite(""); setQ(""); setFromDate(ww[0]); setToDate(ww[1]);
    setFilter("all"); setOrderBy("默认排序"); setLogState(""); setLogQ(""); setSelId(null); setDetailTab(0); setTermQ("");
    setMode(items.some(x => x.shop === s.id) ? "products" : "logs");
  };
  const showProduct = (id, t) => {
    const x = byId.get(id); if (!x) return;
    setSelId(id); setDetailTab(t == null ? (x.plan ? 0 : 1) : t); setTermQ("");
  };
  const curFacts = (x) => (factsMap.get(x.id) || []).filter(f => !f.day || (f.day >= fromDate && f.day <= toDate));
  const logsFor = (x) => allLogList.filter(a => a.product === x.id || (!a.product && x.group && a.group === x.group));
  const reviewOf = (x) => logsFor(x).find(a => a.product === x.id && a.review)?.review || x.plan?.review;
  const who = (x) => { const s = shopsMap.get(x.shop); return (s ? s.name + " · " : "") + (ADX_FLAG[x.site] || x.site); };
  const prodCell = (x) => (
    <><button type="button" className="link" onClick={e => { e.stopPropagation(); showProduct(x.id); }}>{x.name}</button><small>{x.code}</small></>
  );

  const exportLogs = (logs) => {
    const blob = new Blob([JSON.stringify(logs, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "广告跟进-" + plat + ".json"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  };
  const openEditor = () => {
    if (!sel) return;
    setForm({ day: new Date().toLocaleDateString("sv-SE"), state: "planned", title: "", detail: "", review: "" });
    setFormId(typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : ("act-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8)));
    setSaveMsg("保存到当前登录账号可用的看板。");
    setEditorOpen(true);
  };
  const submitAction = async (e) => {
    e.preventDefault();
    if (!sel) return;
    const title = form.title.trim(), detail = form.detail.trim();
    if (!form.day || !title || !detail || (form.review && form.review < form.day)) {
      setSaveMsg("请填写完整内容，复查日不能早于记录日。"); return;
    }
    setSaving(true);
    const row = {
      id: formId, shop: sel.shop, product: sel.id, name: sel.name, day: form.day,
      state: form.state, title, detail, review: form.review || null,
      group_name: sel.group || null, created_by: email || null,
    };
    try {
      const { data: saved, error } = await supabase.from("ad_analysis_actions").insert(row).select().single();
      if (error) throw error;
      if (!saved || saved.id !== row.id) throw new Error("回读不符，请核实保存结果。");
      const act = {
        id: saved.id, shop: saved.shop, product: saved.product, name: saved.name, day: saved.day,
        state: saved.state, title: saved.title, detail: saved.detail, review: saved.review || null, group: saved.group_name || null,
      };
      setExtraActions(prev => prev.some(a => a.id === act.id) ? prev : [act, ...prev]);
      setEditorOpen(false);
      const p = shopsMap.get(sel.shop)?.platform;
      setDetailTab(p === "amazon" ? 4 : p === "cd" ? 1 : 2);
      setToast("已保存跟进记录");
    } catch (err) {
      setSaveMsg("保存未确认。" + String(err?.message || err));
    } finally { setSaving(false); }
  };

  const dataTable = (cols, rows, opts = {}) => {
    if (!rows.length) return <div className="empty">{opts.empty || "当前范围暂无记录"}</div>;
    return (
      <div className="scroll">
        <table>
          <thead>
            <tr>{cols.map((t, j) => <th key={j} className={opts.nums?.includes(j) ? "num" : ""}>{t}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={opts.keys ? opts.keys[i] : i} className={opts.keys ? "pick" : undefined}
                onClick={opts.keys && opts.onOpen ? () => opts.onOpen(opts.keys[i]) : undefined}>
                {row.map((v, j) => (
                  <td key={j} className={opts.nums?.includes(j) ? "num" : opts.wrap?.includes(j) ? "wrap" : ""}>{v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };
  const tile = (label, val, note, key) => (
    <div className="tile" key={key}>
      <div className="label"><i className="dot" />{label}</div>
      <strong>{val}</strong>
      {note != null && <small>{note}</small>}
    </div>
  );

  const renderStats = (plist) => {
    if (!plist.length) return null;
    if (plat === "cd") {
      const s = plist.filter(x => x.stock);
      return (
        <div className="strip">
          {tile("关注商品", plist.length, "12/15 调价记录", "s1")}
          {tile("可售库存", s.reduce((v, x) => v + (x.stock?.available || 0), 0) + " 件", "库存快照 " + adxTime(s[0]?.stock?.asOf), "s2")}
          {tile("七天销量目标", s.reduce((v, x) => v + (x.stock?.goal || 0), 0) + " 件", "12/22 检查完成情况", "s3")}
          {tile("继续投放", plist.filter(x => x.plan?.stage === "小额继续").length + " 款", "同期广告花费尚未导入", "s4")}
        </div>
      );
    }
    const map = [...new Set(plist.map(x => x.currency))].sort()
      .map(c => ({ c, v: adxTotal(plist.filter(x => x.currency === c).flatMap(x => curFacts(x))) }))
      .filter(t => t.v);
    if (!map.length) return <div className="empty">这段日期未返回广告明细</div>;
    const metric = (k, fn) => map.map(({ c, v }, i) => <span key={c} className={i ? "second" : ""}>{fn(v[k], c)}</span>);
    const sub = (k, title) => map.map(({ v, c }) => c + " " + adxNum(v[k])).join("　") + " " + title;
    return (
      <div className="strip">
        {tile("广告花费", metric("cost", adxMoney), sub("clicks", "点击"), "cost")}
        {tile("广告销售额", metric("sales", adxMoney), sub("orders", "广告单"), "sales")}
        {tile("广告费占比 · ACOS", metric("acos", (v, c) => c + " " + adxPct(v)), "各币种分别按总花费 ÷ 总销售额", "acos")}
        {tile("点击转化率", metric("cvr", (v, c) => c + " " + adxPct(v)), sub("impressions", "展示"), "cvr")}
      </div>
    );
  };

  const renderRecords = (logs) => logs.length ? logs.map(a => (
    <details className="log" key={a.id}>
      <summary>
        <span className={"tag " + (a.state === "planned" ? "warm" : a.state === "verified" ? "neutral" : "")}>{ADX_STATES[a.state] || a.state}</span>
        <span className="logdate">{a.day}</span><b>{a.name}</b>　{a.title}
      </summary>
      <p>{a.detail}</p>
      <small>{(a.review ? "复查日 " + a.review + "　" : "") + (a.product ? "商品记录" : "原记忆台 · 产品组记录")}</small>
    </details>
  )) : <div className="empty">暂无匹配的操作记录</div>;

  const renderPlan = (x) => {
    const r = x.plan;
    return r ? (
      <section>
        <div className="flex heading">
          <h2>调整与验收</h2>
          <span className={"tag " + (r.priority ? "warm" : "")}>{r.stage}</span>
        </div>
        <div className="two inline">
          <div className="box"><h3>上次做了什么</h3><p>{r.done}</p></div>
          <div className="box"><h3>{r.review ? adxTime(r.review) + " 复查" : "下次复查"}</h3><p>{r.check}</p></div>
        </div>
      </section>
    ) : <div className="empty">这个站点未登记复查计划。</div>;
  };
  const renderStock = (x) => (
    <section>
      <div className="flex heading"><h2>库存与目标</h2></div>
      {dataTable(
        ["快照日期", "可售数量", "调后售价", "七天销量目标"],
        [[x.stock?.asOf, adxNum(x.stock?.available), adxMoney(x.stock?.price, x.currency), adxNum(x.stock?.goal)]]
      )}
    </section>
  );
  const renderGridMetrics = (a, c) => {
    if (!a) return <div className="empty">所选日期没有广告记录。</div>;
    return (
      <div className="strip">
        {tile("广告费", adxMoney(a.cost, c), adxNum(a.clicks) + " 次点击", "m1")}
        {tile("广告销售额", adxMoney(a.sales, c), adxNum(a.orders) + " 个广告单", "m2")}
        {tile("ACOS", adxPct(a.acos), "ROAS " + adxNum(a.roas), "m3")}
        {tile("点击转化率", adxPct(a.cvr), "平均点击费 " + adxSym(c) + adxNum(a.cpc), "m4")}
      </div>
    );
  };
  const renderBusiness = (x) => {
    const b = x.biz, d = x.diag;
    if (!b) return <div className="empty">这个站点未配对业务报告，暂不归因。</div>;
    const stats = (t) => [adxNum(t.frOrders), adxNum(t.items), adxNum(t.sessions), adxPct(adxDiv(t.items, t.sessions)), adxNum(t.units), adxPct(adxDiv(t.units, t.sessions)), adxNum(t.pv)];
    const msg = d.incomplete ? "缺少商品日记录或有效会话，已报数据只作参考。"
      : d.conflict ? "订单表和业务报告方向不同。先核订单状态、日期和 SKU，暂不据此调价。"
      : "按上期下单率估算，流量变化贡献 " + adxDelta(d.t) + "，转化变化贡献 " + adxDelta(d.c) + "，合计 " + adxDelta(d.diff) + " 个订单商品。";
    return (
      <section>
        <div className="flex heading"><h2>单量变化 · {d.label}</h2></div>
        <div className={"note " + (d.conflict || d.incomplete ? "warn" : "")}>
          {msg}
          {b.note && <p>{b.note}</p>}
        </div>
        <h3>业务报告对比</h3>
        {dataTable(
          ["期间", "法国订单数", "订单商品数", "会话数", "下单率", "件数", "件数/会话", "浏览量"],
          [[adxRange(snapshot.windows.prev), ...stats(b.prev)], [adxRange(snapshot.windows.now), ...stats(b.now)]],
          { nums: [1, 2, 3, 4, 5, 6, 7] }
        )}
        <small>{b.source}</small>
        <small>法国订单数按已映射 SKU 的订单号去重。下单率用订单商品总数除以会话数。</small>
      </section>
    );
  };
  const renderTrend = (x, rows) => {
    const today = new Map(adxGroup(rows, "day"));
    const dates = [];
    const end = new Date(toDate);
    for (let d = new Date(fromDate); d <= end; d.setUTCDate(d.getUTCDate() + 1)) dates.push(d.toISOString().slice(0, 10));
    const series = dates.map(day => [day, today.get(day)]);
    const maxSpend = Math.max(...rows.map(r => (today.get(r.day)?.cost || 0)), 1);
    const maxOrders = Math.max(...series.map(([, v]) => v?.orders || 0), 1);
    const step = 740 / Math.max(series.length, 1);
    const mid = (i) => 20 + step * (i + 0.5);
    return (
      <section>
        <div className="flex heading"><h2>每日表现</h2></div>
        <div className="legend"><span><i />花费</span><span><i className="blue" />广告单</span>两项分别缩放，缺日留空</div>
        <svg style={{ minWidth: 0 }} viewBox="0 0 790 184" role="img" aria-label="每日花费与广告单">
          <path d="M10 143 H780" stroke="#d8e3ea" />
          {series.map(([day, v], i) => (
            <React.Fragment key={day}>
              <text x={mid(i)} y={164} textAnchor="middle">{adxTime(day)}</text>
              {v ? (
                <g>
                  <title>{day} · {adxMoney(v.cost, x.currency)} · {adxNum(v.orders)} 单</title>
                  <rect x={mid(i) - Math.min(19, step * 0.28)} y={143 - 96 * v.cost / maxSpend} width={Math.min(38, step * 0.56)} height={96 * v.cost / maxSpend} fill="#73bfb6" rx="3" />
                  <text x={mid(i)} y={18} textAnchor="middle">{adxMoney(v.cost, x.currency)}</text>
                </g>
              ) : null}
            </React.Fragment>
          ))}
          {series.map(([day, v], i) => v ? (
            <React.Fragment key={"l" + day}>
              {i && series[i - 1][1] ? (
                <line x1={mid(i - 1)} y1={143 - 103 * series[i - 1][1].orders / maxOrders} x2={mid(i)} y2={143 - 103 * v.orders / maxOrders} stroke="#28589d" strokeWidth="2" />
              ) : null}
              <circle cx={mid(i)} cy={143 - 103 * v.orders / maxOrders} r="4" fill="#28589d" />
              <text x={mid(i) + 10} y={138 - 103 * v.orders / maxOrders}>{v.orders}单</text>
            </React.Fragment>
          ) : null)}
        </svg>
        <div style={{ marginTop: 12 }}>
          {dataTable(
            ["日期", "展示", "点击", "点击率", "点击费", "花费", "广告单", "销售额", "ACOS"],
            series.map(([day, v]) => [adxTime(day), adxNum(v?.impressions), adxNum(v?.clicks), adxPct(v?.ctr), adxMoney(v?.cpc, x.currency), adxMoney(v?.cost, x.currency), adxNum(v?.orders), adxMoney(v?.sales, x.currency), adxPct(v?.acos)]),
            { nums: [1, 2, 3, 4, 5, 6, 7, 8] }
          )}
        </div>
      </section>
    );
  };
  const renderBreakdown = (x, rs, isTerm) => {
    const all = adxGroup(rs.filter(r => !isTerm || r.term), isTerm ? "term" : "campaign");
    const tq = termQ.trim().toLowerCase();
    const shown = tq ? all.filter(([n]) => String(n).toLowerCase().includes(tq)) : all;
    return (
      <section>
        <div className="flex heading"><h2>{(isTerm ? "搜索词" : "广告活动") + " · " + all.length}</h2></div>
        <div className="flex heading">
          <input type="search" value={termQ} onChange={e => setTermQ(e.target.value)} placeholder="输入名称筛选" aria-label="筛选明细" />
          <span className="muted">{isTerm ? "只显示报告披露的搜索词，合计可能小于活动总计" : "按所选广告日期汇总，花费从高到低"}</span>
        </div>
        {dataTable(
          [isTerm ? "搜索词" : "活动名称", "展示", "点击", "点击率", "点击费", "花费", "广告单", "销售额", "ACOS"],
          shown.map(([n, v]) => [n, adxNum(v.impressions), adxNum(v.clicks), adxPct(v.ctr), adxMoney(v.cpc, x.currency), adxMoney(v.cost, x.currency), adxNum(v.orders), adxMoney(v.sales, x.currency), adxPct(v.acos)]),
          { wrap: [0], nums: [1, 2, 3, 4, 5, 6, 7, 8] }
        )}
        {!!tq && !shown.length && all.length > 0 && <p>没有匹配记录</p>}
      </section>
    );
  };
  const renderProductTable = (plist) => {
    const modes = [
      ["all", "复查清单", plist.filter(x => x.plan)],
      ["down", "订单商品减少", plist.filter(x => x.diag?.diff < 0)],
      ["focus", "优先处理", plist.filter(x => x.plan?.priority)],
      ["missing", "缺日待核", plist.filter(x => x.diag?.incomplete)],
      ["site", "站点明细", plist],
    ];
    const effFilter = (filter === "all" && modes[0][2].length === 0 && plist.length) ? "site" : filter;
    const current = modes.find(m => m[0] === effFilter) || modes[0];
    const rows = current[2].slice();
    const sorter = (x) => (x.diag?.diff < 0 ? 0 : x.plan?.priority ? 1 : x.diag?.incomplete ? 3 : 2);
    const spend = (x) => adxTotal(curFacts(x))?.cost || 0;
    rows.sort((x, y) =>
      orderBy === "复查日期" ? String(reviewOf(x) || "z").localeCompare(String(reviewOf(y) || "z"))
        : orderBy === "花费从高到低" || effFilter === "site" ? (x.currency.localeCompare(y.currency) || spend(y) - spend(x))
          : (sorter(x) - sorter(y) || (x.diag?.diff || 0) - (y.diag?.diff || 0) || spend(y) - spend(x))
    );
    let body;
    if (effFilter === "site") {
      body = dataTable(
        ["商品 / ASIN", "店铺 · 站点", "展示", "点击", "点击率", "点击费", "花费", "广告单", "销售额", "ACOS", "ROAS", ""],
        rows.map(x => {
          const v = adxTotal(curFacts(x));
          return [
            prodCell(x), who(x), adxNum(v?.impressions), adxNum(v?.clicks), adxPct(v?.ctr),
            adxMoney(v?.cpc, x.currency), adxMoney(v?.cost, x.currency), adxNum(v?.orders),
            adxMoney(v?.sales, x.currency), adxPct(v?.acos), adxNum(v?.roas),
            <button type="button" onClick={e => { e.stopPropagation(); showProduct(x.id); }}>查看 ›</button>,
          ];
        }),
        { keys: rows.map(x => x.id), onOpen: id => showProduct(id), nums: [2, 3, 4, 5, 6, 7, 8, 9, 10] }
      );
    } else {
      const periods = adxRange(snapshot.windows.prev) + " → " + adxRange(snapshot.windows.now);
      body = (
        <>
          <div className="flex heading">
            <small>业务对比　{periods}　·　下单率 = 订单商品数 ÷ 会话数</small>
            <small>点击商品查看各站投放和复查记录</small>
          </div>
          {dataTable(
            ["商品 / ASIN", "店铺 · 站点", "订单商品数", "会话数", "下单率", "先查什么", "广告费", "广告单", "复查日", ""],
            rows.map(x => {
              const v = adxTotal(curFacts(x)), d = x.diag, b = x.biz;
              const change = (k) => b ? <>{adxNum(b.prev?.[k])}<span className="arrow">→</span>{adxNum(b.now?.[k])}</> : "—";
              return [
                prodCell(x), who(x),
                <>{change("items")}{d?.diff ? <b className={"delta " + (d.diff > 0 ? "up" : "")}>{adxDelta(d.diff)}</b> : null}</>,
                change("sessions"),
                d ? <>{adxPct(d.pr)}<span className="arrow">→</span>{adxPct(d.nr)}</> : "—",
                <><span className={"tag " + (d?.css || "")}>{d?.label || x.plan?.stage || ""}</span>{x.plan?.stage ? <small>{x.plan.stage}</small> : null}</>,
                adxMoney(v?.cost, x.currency), adxNum(v?.orders), adxTime(reviewOf(x)),
                <button type="button" onClick={e => { e.stopPropagation(); showProduct(x.id); }}>详情 ›</button>,
              ];
            }),
            { keys: rows.map(x => x.id), onOpen: id => showProduct(id), nums: [6, 7], empty: "这组筛选条件下没有对应商品。" }
          )}
        </>
      );
    }
    return (
      <section>
        <div className="flex heading">
          <div className="tabs">
            {modes.map(([id, t, r]) => (
              <button type="button" key={id} className={effFilter === id ? "active" : ""} onClick={() => setFilter(id)}>{t}  {r.length}</button>
            ))}
          </div>
          <select aria-label="排序" value={orderBy} onChange={e => setOrderBy(e.target.value)}>
            {["默认排序", "复查日期", "花费从高到低"].map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
        {body}
        <div className="foot muted">上方指标汇总筛选范围内全部站点，分类只切换下表。缺日仅列已报合计，不判断原因。订单商品数与独立订单数分开核对。</div>
      </section>
    );
  };
  const renderOther = (plist) => {
    if (plat === "cd") {
      return (
        <section>
          <div className="flex heading"><h2>清货进度与广告状态</h2><small>法国站 · 广告费缺失不填零</small></div>
          {dataTable(
            ["商品 / SKU", "可售", "调后售价", "广告状态", "七天目标", "复查日", "复查内容", ""],
            plist.map(x => [
              prodCell(x), adxNum(x.stock?.available), adxMoney(x.stock?.price, x.currency),
              <span className={"tag " + (x.plan?.stage === "已关闭" ? "neutral" : "")}>{x.plan?.stage || ""}</span>,
              adxNum(x.stock?.goal), adxTime(reviewOf(x)), x.plan?.check || "",
              <button type="button" onClick={e => { e.stopPropagation(); showProduct(x.id); }}>详情 ›</button>,
            ]),
            { keys: plist.map(x => x.id), onOpen: id => showProduct(id), wrap: [6] }
          )}
        </section>
      );
    }
    return (
      <>
        <section>
          <div className="flex heading"><h2>商品与广告归因</h2></div>
          {dataTable(
            ["商品 / SKU", "店铺", "展示", "点击", "广告费", "广告单", "销售额", "ACOS", ""],
            plist.map(x => {
              const v = adxTotal(curFacts(x));
              return [
                prodCell(x), who(x), adxNum(v?.impressions), adxNum(v?.clicks), adxMoney(v?.cost, x.currency),
                adxNum(v?.orders), adxMoney(v?.sales, x.currency), adxPct(v?.acos),
                <button type="button" onClick={e => { e.stopPropagation(); showProduct(x.id); }}>详情 ›</button>,
              ];
            }),
            { keys: plist.map(x => x.id), onOpen: id => showProduct(id) }
          )}
        </section>
        <section>
          <div className="flex heading"><h2>待核对</h2></div>
          {plist.map(x => <p key={x.id}>{x.plan?.done || ""} {x.plan?.check || ""}</p>)}
        </section>
      </>
    );
  };
  const renderLogs = () => {
    const allowed = list;
    const base = allLogList.filter(v =>
      shopsMap.get(v.shop)?.platform === plat
      && (!storeId || storeId === v.shop)
      && (!logState || logState === v.state)
      && ((!site && !qq) || allowed.some(x => v.product === x.id || (v.group && x.group === v.group)) || (!site && String(v.name || "").toLowerCase().includes(qq)))
    );
    const lq = logQ.trim().toLowerCase();
    const logs = base.filter(v => !lq || [v.name, v.title, v.detail].join(" ").toLowerCase().includes(lq));
    return (
      <section>
        <div className="flex heading"><h2>调整与复查 · {logs.length} 条</h2></div>
        <div className="flex heading">
          <div className="tabs">
            <button type="button" className={!logState ? "active" : ""} onClick={() => setLogState("")}>全部</button>
            {Object.entries(ADX_STATES).map(([k, t]) => (
              <button type="button" key={k} className={logState === k ? "active" : ""} onClick={() => setLogState(k)}>{t}</button>
            ))}
          </div>
          <input type="search" value={logQ} onChange={e => setLogQ(e.target.value)} placeholder="查找调整内容" aria-label="查找调整内容" />
          <button type="button" onClick={() => exportLogs(logs)}>导出当前记录</button>
        </div>
        <small>原记忆台按产品组留档，含历史计划和后续修订。日期按操作日显示，独立于上方广告窗口。</small>
        <div>{renderRecords(logs)}</div>
      </section>
    );
  };
  const renderShops = () => (
    <div className="stores">
      {snapshot.shops.map(s => {
        const own = items.filter(x => x.shop === s.id);
        const ww = snapshot.windows[s.platform];
        let desc = null;
        if (!own.length) desc = "本期无广告报表";
        else if (s.platform === "cd") desc = "关注 " + own.length + " 款 · 可售 " + own.reduce((n, x) => n + (x.stock?.available || 0), 0) + " 件";
        else desc = [...new Set(own.map(x => x.currency))].sort().map(c => {
          const v = adxTotal(own.filter(x => x.currency === c).flatMap(x => factsMap.get(x.id) || []));
          return v ? "花费 " + adxMoney(v.cost, c) + "　" + adxNum(v.orders) + " 单　ACOS " + adxPct(v.acos) : "无明细";
        });
        return (
          <div className="box" key={s.id}>
            <div className="flex"><strong>{s.name}</strong><span className="push"><span className={"tag " + (own.length ? "" : "warm")}>{s.status}</span></span></div>
            <small>{ADX_PLATFORM_NAMES[s.platform]} · {adxRange(ww)}</small>
            <div className="summary">
              {Array.isArray(desc) ? desc.map((d, i) => <React.Fragment key={i}>{i > 0 && <br />}{d}</React.Fragment>) : desc}
            </div>
            <p>{s.note}</p>
            <div style={{ marginTop: 12 }}><button type="button" onClick={() => openShop(s)}>{own.length ? "查看商品 ›" : "查看历史 ›"}</button></div>
          </div>
        );
      })}
    </div>
  );

  const info = inactive ? (
    <section>
      <div className="flex heading"><h2>{curShop.name} · {curShop.status}</h2></div>
      <p>{curShop.note}</p>
      <small>暂无本期数据，不按零销量处理。</small>
    </section>
  ) : null;

  let drawer = null;
  if (sel) {
    const p = shopsMap.get(sel.shop)?.platform;
    const rs = curFacts(sel);
    const others = items.filter(y => y.code === sel.code && y.shop === sel.shop);
    const tabs = p === "amazon" ? ["复查依据", "每日表现", "广告活动", "搜索词", "调整记录"]
      : p === "cd" ? ["清货复查", "调整记录"] : ["归因复核", "广告活动", "调整记录"];
    const tab = Math.min(detailTab, tabs.length - 1);
    let body;
    if (tab === tabs.length - 1) {
      body = (
        <section>
          <div className="flex heading"><h2>调整与复查记录</h2></div>
          <small>历史档案可能包含同一产品组的记录。以最新确认的实际操作为准。</small>
          {renderRecords(logsFor(sel))}
        </section>
      );
    } else if (p === "cd") {
      body = <>{renderStock(sel)}{renderPlan(sel)}</>;
    } else if (tab === 0) {
      body = <>{p === "amazon" ? renderBusiness(sel) : null}{renderPlan(sel)}{renderGridMetrics(adxTotal(rs), sel.currency)}</>;
    } else {
      body = <>{renderGridMetrics(adxTotal(rs), sel.currency)}{p === "amazon" && tab === 1 ? renderTrend(sel, rs) : renderBreakdown(sel, rs, tab === 3)}</>;
    }
    drawer = (
      <div className="adx-ov right" onClick={() => setSelId(null)}>
        <div className="adx-drawer" onClick={e => e.stopPropagation()}>
          <div className="adx-dhead">
            <div className="flex">
              <div>
                <h2>{sel.name}</h2>
                <small>{shopsMap.get(sel.shop)?.name} · {sel.code}　{adxTime(fromDate)} – {adxTime(toDate)}</small>
              </div>
              {canWrite && <button type="button" className="primary push" onClick={openEditor}>＋ 记一次调整</button>}
              <button type="button" className={"close" + (canWrite ? "" : " push")} onClick={() => setSelId(null)} aria-label="关闭详情">×</button>
            </div>
            <div className="tabs">
              {others.map(y => (
                <button type="button" key={y.id} className={y.id === sel.id ? "active" : ""}
                  onClick={() => showProduct(y.id, tab === 0 && !y.plan ? 1 : tab)}>{ADX_FLAG[y.site] || y.site}</button>
              ))}
            </div>
            <div className="tabs">
              {tabs.map((n, i) => (
                <button type="button" key={n} className={i === tab ? "active" : ""} onClick={() => { setDetailTab(i); setTermQ(""); }}>{n}</button>
              ))}
            </div>
          </div>
          <div className="adx-dbody">{body}</div>
        </div>
      </div>
    );
  }

  const helpModal = infoOpen ? (
    <div className="adx-ov center" onClick={() => setInfoOpen(false)}>
      <div className="adx-modal" onClick={e => e.stopPropagation()}>
        <div className="panel">
          <div className="flex"><h2>数据说明</h2><button type="button" className="close push" onClick={() => setInfoOpen(false)} aria-label="关闭">×</button></div>
          <p>当前使用线上数据。数据截至 {snapshot.asOf}。</p>
          <h3>亚马逊</h3>
          <p>广告筛选覆盖 {adxRange(snapshot.windows.amazon)}，同步更新指标、每日表现、活动及可见搜索词。上方指标含全部匹配站点；业务清单仅展示有复查安排的主投站点。</p>
          <p>业务比较 {adxRange(snapshot.windows.prev)} 和 {adxRange(snapshot.windows.now)}。业务报告未明确站点时按商品原复核范围显示，不当作该广告站点的独立转化。E11 业务跨店按日取较大会话数、订单商品数求和。会话来自业务报告，页面浏览量不替代会话。</p>
          <p>订单商品数是业务报告里的订单商品总数。法国订单数来自已映射 SKU，按订单号去重，另列核对。用上期下单率估算流量影响，其余变化列为转化影响。缺日期或分母无效时不判断；两源方向冲突先核口径。</p>
          <p>英镑、欧元分开汇总。广告归因可能回补，广告单不等于业务订单。没有原始明细的日期显示空缺。</p>
          <h3>其他平台</h3>
          <p>CD 为库存及调价记录，未取得同期广告明细。Mano 为历史广告系列汇总，无法按日拆分。其他平台独立显示。</p>
          <h3>记录</h3>
          <p>复查日期按原计划保留。操作记录区分待执行、已执行和已复查。本页面不调整广告账户。</p>
        </div>
      </div>
    </div>
  ) : null;

  const editorModal = editorOpen && sel ? (
    <div className="adx-ov center" onClick={() => setEditorOpen(false)}>
      <div className="adx-modal" onClick={e => e.stopPropagation()}>
        <form className="panel" onSubmit={submitAction}>
          <div className="flex"><h2>新增跟进</h2><button type="button" className="close push" onClick={() => setEditorOpen(false)} aria-label="关闭">×</button></div>
          <p>{sel.name} · {shopsMap.get(sel.shop)?.name} · {sel.site}</p>
          <div className="two">
            <label>记录日期<input type="date" name="day" required value={form.day} onChange={e => setForm(f => ({ ...f, day: e.target.value }))} /></label>
            <label>状态<select name="state" value={form.state} onChange={e => setForm(f => ({ ...f, state: e.target.value }))}>
              <option value="planned">待执行</option><option value="executed">已执行</option><option value="verified">已复查</option>
            </select></label>
          </div>
          <label>调整内容<input name="title" maxLength={100} placeholder="例如：降低自动广告竞价" required value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} /></label>
          <label>调整前后表现及下次检查要点<textarea name="detail" maxLength={3000} required value={form.detail} onChange={e => setForm(f => ({ ...f, detail: e.target.value }))} /></label>
          <label>下次复查日（选填）<input name="review" type="date" value={form.review} onChange={e => setForm(f => ({ ...f, review: e.target.value }))} /></label>
          <p>{saveMsg}</p>
          <button type="submit" className="primary" disabled={saving}>保存跟进</button>
        </form>
      </div>
    </div>
  ) : null;

  return (
    <div>
      <style>{ADX_CSS}</style>
      <div className="adx">
        <section id="controls">
          <div className="bar">
            <select className="plat" value={plat} onChange={e => switchPlatform(e.target.value)} aria-label="平台">
              <option value="amazon">Amazon</option><option value="cd">Cdiscount</option><option value="mano">ManoMano</option>
            </select>
            <h1>广告分析</h1>
            <nav className="tabs push">
              {[["products", "商品复查"], ["logs", "操作记录"], ["shops", "八店总览"]].map(([k, l]) => (
                <button type="button" key={k} className={mode === k ? "active" : ""}
                  onClick={() => { setMode(k); setLogState(""); setLogQ(""); }}>{l}</button>
              ))}
            </nav>
            <span className="tag">线上数据 · {snapshot.asOf}</span>
            <button type="button" onClick={() => setInfoOpen(true)}>数据说明</button>
          </div>
          <div className="tools" style={{ display: mode === "shops" ? "none" : "flex" }}>
            <select value={storeId} onChange={e => { setStoreId(e.target.value); setFilter("all"); }} aria-label="店铺">
              <option value="">全部店铺</option>
              {storesForPlat.map(s => (
                <option key={s.id} value={s.id}>{s.name + (platItems.some(x => x.shop === s.id) ? "" : " · " + s.status)}</option>
              ))}
            </select>
            <select value={site} onChange={e => { setSite(e.target.value); setFilter("all"); }} aria-label="站点">
              <option value="">全部站点</option>
              {siteOpts.map(m => <option key={m} value={m}>{ADX_FLAG[m] || m}</option>)}
            </select>
            <input type="search" value={q} onChange={e => { setQ(e.target.value); setFilter("all"); }}
              placeholder="搜索中文品名、ASIN 或 SKU" aria-label="商品搜索" />
            <div className="dates" style={{ display: mode === "logs" ? "none" : "flex" }}>
              <label htmlFor="adx-from">{plat === "amazon" ? "广告日期" : "历史窗口"}</label>
              <input id="adx-from" type="date" value={fromDate} min={w[0]} max={w[1]} disabled={plat !== "amazon"} onChange={e => changeDate("from", e.target.value)} />
              <span>至</span>
              <input id="adx-to" type="date" value={toDate} min={w[0]} max={w[1]} disabled={plat !== "amazon"} onChange={e => changeDate("to", e.target.value)} aria-label="截止日" />
            </div>
            <button type="button" onClick={resetFilters}>重置</button>
          </div>
        </section>
        <div id="view">
          {mode === "shops" ? renderShops() : (
            <>
              {info}
              {mode === "logs" ? renderLogs() : list.length === 0 ? (
                <section>
                  <div className="flex heading"><h2>当前筛选</h2></div>
                  <div className="empty">没有匹配的商品。可重置筛选或查看历史记录。</div>
                </section>
              ) : (
                <>
                  {renderStats(list)}
                  {plat === "amazon" ? renderProductTable(list) : renderOther(list)}
                </>
              )}
            </>
          )}
        </div>
        {drawer}
        {helpModal}
        {editorModal}
        {toast && <div className="adx-toast">{toast}</div>}
      </div>
      <div style={{ marginTop: 14 }}>
        <button type="button" onClick={() => setLegacyOpen(o => !o)}
          style={{ fontSize: 12, color: C.sub, background: C.panel, border: `1px solid ${C.line}`, padding: "6px 12px", borderRadius: 8, cursor: "pointer" }}>
          {legacyOpen ? "收起原表格编辑入口" : "原表格编辑入口（诗琪可维护 · 默认收起）"}
        </button>
        {legacyOpen && <div style={{ marginTop: 10 }}><PromoConfigTable page="adanalysis" storeScoped /></div>}
      </div>
    </div>
  );
}

// build trigger 1786350204773
