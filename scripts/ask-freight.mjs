#!/usr/bin/env node
/**
 * 每周一问货代 · 自动生成问话清单（KK 2026-11-29）
 *
 * 做什么：
 *   从 Supabase 拉「还在途」的发货批次（口径 = v_ship_transit 视图，和前端口径一致），
 *   按物流商分组，每组装成一段可以直接粘到微信群的问话。
 *
 * 判定「该问」：
 *   从没跟进过，或最近一次跟进已超过 7 天。
 *   本周都问过了也仍然输出（附「本周已问过」标记），方便临事再查一遍。
 *
 * 用法：
 *   node scripts/ask-freight.mjs          # 只输出该问的
 *   node scripts/ask-freight.mjs --all    # 连本周已问过的也输出
 *
 * 凭据：运行时从 ../src/lib/supabase.js 里提取 URL 和 anon key，不落盘、不打印。
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const GAP_DAYS = 7;

function pickCreds() {
  const file = path.join(ROOT, "src", "lib", "supabase.js");
  const src = fs.readFileSync(file, "utf8");
  const url = (src.match(/https:\/\/[a-z0-9]+\.supabase\.co/) || [])[0];
  const key = (src.match(/(sb_publishable_[A-Za-z0-9_-]+|eyJ[A-Za-z0-9_.-]{40,})/) || [])[0];
  if (!url || !key) throw new Error("没能从 src/lib/supabase.js 提取到 URL / anon key");
  return { url, key };
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const md = (s) => String(s || "").slice(5);           // 2026-11-24 → 11-24
const esc = (s) => encodeURIComponent(String(s));

async function req(url, headers, p) {
  const r = await fetch(`${url}/rest/v1/${p}`, { headers });
  if (!r.ok) throw new Error(`${p} → ${r.status} ${await r.text()}`);
  return r.json();
}

async function main() {
  const all = process.argv.includes("--all");
  const { url, key } = pickCreds();
  const headers = { apikey: key, Authorization: `Bearer ${key}` };

  // 1) 在途批次（还有行没点「已上架」的）
  const transit = await req(url, headers, "v_ship_transit?select=*");
  if (!transit.length) {
    console.log(`每周一问货代 · ${today()}\n\n当前没有在途批次，本周不用问。`);
    return;
  }

  // 2) 运单号（视图里没有，单独补）
  const batchList = [...new Set(transit.map(r => r.ship_batch))];
  let lmMap = {};
  try {
    const q = `shipments?select=ship_batch,last_mile_no&ship_batch=in.(${batchList.map(esc).join(",")})&last_mile_no=not.is.null`;
    (await req(url, headers, q)).forEach(r => { if (!lmMap[r.ship_batch]) lmMap[r.ship_batch] = r.last_mile_no; });
  } catch { /* 没运单号也能问，忽略 */ }

  // 3) 该问 = 没跟进过 或 间隔 > GAP_DAYS
  const isDue = (r) => r.last_track_at == null || Number(r.since_track_days) > GAP_DAYS;
  const list = (all ? transit : transit.filter(isDue))
    .slice()
    .sort((a, b) => Number(b.transit_days || 0) - Number(a.transit_days || 0));

  if (!list.length) {
    console.log(`每周一问货代 · ${today()}\n\n在途 ${transit.length} 批，全部在 ${GAP_DAYS} 天内跟过了，本周不用再问。`);
    return;
  }

  // 4) 按物流商分组
  const groups = {};
  list.forEach(r => {
    const p = String(r.logistics_provider || "").trim() || "（未填物流商）";
    (groups[p] = groups[p] || []).push(r);
  });
  const names = Object.keys(groups).sort((a, b) => groups[b].length - groups[a].length);

  console.log(`每周一问货代 · ${today()} · 该问 ${list.length} 批 / ${names.length} 个货代\n`);
  console.log(`口径：还有行没点「已上架」= 还在途；距上次跟进 > ${GAP_DAYS} 天算该问。\n`);

  names.forEach(p => {
    const gs = groups[p];
    const body = gs.map((r, i) => {
      const lm = lmMap[r.ship_batch];
      const days = r.transit_days != null ? `已 ${r.transit_days} 天` : "";
      const asked = r.last_track_at ? `上次问 ${md(r.last_track_at)}` : "没问过";
      return `${i + 1}. ${r.ship_batch}${lm ? ` / 运单 ${lm}` : ""} / ${md(r.ship_date)} 发出（${days} · ${asked}）`;
    }).join("\n");
    const txt = `您好，麻烦帮查一下下面 ${gs.length} 批货现在到哪了：\n\n${body}\n\n有异常的麻烦单独说一下，都正常也回一句“正常”，辛苦！`;

    console.log(`--- ${p} · ${gs.length} 批 ---\n`);
    console.log("```");
    console.log(txt);
    console.log("```\n");
  });

  const noProv = groups["（未填物流商）"];
  if (noProv) {
    console.log(`⚠ ${noProv.length} 批没填物流商，先补齐才知道该问谁：`);
    console.log(noProv.map(r => `   ${r.ship_batch}`).join("\n"));
    console.log("");
  }
  console.log("问完货代回复后，去面板「发货记录」点「📋 粘贴回复」，整段粘进去自动入库。");
}

main().catch(e => { console.error("出错了：" + e.message); process.exit(1); });
