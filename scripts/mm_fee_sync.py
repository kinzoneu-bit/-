# -*- coding: utf-8 -*-
"""ManoMano 订单费用真值同步（读后台导出的两份 CSV）

为什么要有这个脚本：
  Partners API 的 /orders/v1/orders 只给订单/客户/地址/金额，
  **不返回佣金、优惠券、环保金** 等任何扣费项 —— 之前只能按「HT × 15%」拍预估，
  而真实账单里佣金是 HT 的 20%，还有卖家优惠券、生态贡献金在扣，
  预估口径的毛利必然虚高（KK 2026-12-11 发现）。

数据源（ManoMano 卖家后台 → 财务/账单 导出，保存在 Super Browser 下载目录）：
  1) export_sales-and-turnover_*.csv   每单一行：售价/佣金/卖家券/净额（含税与不含税两套）
  2) export_ledger-live-total-entries_*.csv  每笔台账分录：佣金、卖家券、环保金、VAT…

写入 order_records（platform='manomano'）：
  commission_amt  = |COMMISSION_VAT_EXCL|         佣金（不含税，与亚马逊/ CD 同口径）
  promo_amt       = |SELLER_COUPON_VAT_EXCL|      卖家承担的优惠券
  eco_tax         = |ECO_CONTRIBUTION_VAT_EXCL|   生态贡献金（EPR/环保金）
  net_revenue     = 商品 HT − 佣金 − 优惠券 − 环保金   真「到手」（不含 VAT）
  converted / gross_profit / gross_margin = 按该行汇率重算

用法：
  python mm_fee_sync.py --sales "export_sales-and-turnover_*.csv" --ledger "export_ledger-*.csv" --dry
  python mm_fee_sync.py ... --write
"""
import argparse
import csv
import glob
import json
import os
import sys
import urllib.parse
import urllib.request

PLATFORM = "manomano"
BASE = "https://hsyuopmmndpcabhegics.supabase.co/rest/v1/"
CRED = os.path.expanduser("~/.kinzon-ops/west.json")
DEFAULT_FX = 7.2


def cred():
    p = json.load(open(CRED))
    return p["url"], p["secret_key"]


def rest(path, method="GET", body=None, prefer=None):
    url, key = cred()
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url + "/rest/v1/" + path if not path.startswith("http") else path,
                                 data=data, method=method)
    req.add_header("apikey", key)
    req.add_header("Authorization", "Bearer " + key)
    req.add_header("Accept", "application/json")
    if data:
        req.add_header("Content-Type", "application/json")
    if prefer:
        req.add_header("Prefer", prefer)
    with urllib.request.urlopen(req, timeout=90) as r:
        raw = r.read().decode() or "{}"
        return json.loads(raw)


def read_csv(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        sample = f.read(4096)
        f.seek(0)
        delim = ";" if sample.count(";") > sample.count(",") else ","
        return list(csv.DictReader(f, delimiter=delim))


def num(v):
    try:
        return float(str(v).replace(",", ".").strip() or 0)
    except Exception:
        return 0.0


def parse_sales(path):
    """订单号 → {ttc, ht, vat, comm_excl, comm_incl, coupon_excl, coupon_incl, net_cash, qty, sku}"""
    out = {}
    for r in read_csv(path):
        if (r.get("type") or "").upper() != "ORDER":
            continue
        ref = (r.get("reference") or "").strip()
        if not ref:
            continue
        out[ref] = {
            "ttc": num(r.get("amountVatIncl")),
            "ht": num(r.get("amountVatExcl")),
            "vat": num(r.get("vatOnProduct")),
            "comm_excl": num(r.get("commissionVatExcl")),
            "comm_incl": num(r.get("commissionVatIncl")),
            "coupon_excl": num(r.get("sellerCouponVatExcl")),
            "coupon_incl": num(r.get("sellerCouponVatIncl")),
            "ship_ht": num(r.get("shippingPriceVatExcl")),
            "net_cash": num(r.get("netAmount")),
            "qty": int(num(r.get("quantity")) or 1),
            "sku": (r.get("sellerSku") or "").strip(),
        }
    return out


def parse_ledger(path):
    """订单号 → {entry_type: 合计}"""
    out = {}
    for r in read_csv(path):
        ref = (r.get("reference") or "").strip()
        if not ref:
            continue
        d = out.setdefault(ref, {})
        k = (r.get("entry_type") or "").strip()
        d[k] = d.get(k, 0.0) + num(r.get("amount"))
    return out


def build(sales_path, ledger_path):
    sales = parse_sales(sales_path)
    led = parse_ledger(ledger_path)
    rows = []
    for ref, s in sales.items():
        d = led.get(ref, {})
        comm = abs(d.get("COMMISSION_VAT_EXCL", -s["comm_excl"]))
        coupon = abs(d.get("SELLER_COUPON_VAT_EXCL", -s["coupon_excl"]))
        eco = abs(d.get("ECO_CONTRIBUTION_VAT_EXCL", 0.0))
        ht = s["ht"] or (s["ttc"] - s["vat"])
        net_ht = round(ht - comm - coupon - eco, 4)
        rows.append({
            "order_no": ref,
            "sku": s["sku"],
            "qty": s["qty"],
            "revenue_ttc": s["ttc"],
            "vat_amount": round(s["vat"], 2),
            "revenue_ht": round(ht, 2),
            "shipping_fee": round(s["ship_ht"], 2),
            "commission_amt": round(comm, 2),
            "promo_amt": round(coupon, 2),
            "eco_tax": round(eco, 4),
            "net_revenue": round(net_ht, 2),
            "net_cash_incl_vat": round(s["net_cash"], 2),
        })
    return rows


def apply(rows, write=False):
    exist = rest("order_records?" + urllib.parse.urlencode({
        "platform": "eq." + PLATFORM,
        "select": "id,order_no,sku,landed_cost,qty,converted,net_revenue,fx_snapshot,gross_profit",
        "limit": "5000",
    })) or []
    key = lambda r: (str(r.get("order_no")), str(r.get("sku") or ""))
    have = {}
    for r in exist:
        have.setdefault(key(r), []).append(r)
    done, miss = 0, []
    for r in rows:
        cand = have.get((r["order_no"], r["sku"]))
        if not cand:
            miss.append(r["order_no"] + "/" + r["sku"])
            continue
        cur = cand[0]
        rate = DEFAULT_FX
        try:
            if cur.get("net_revenue") and cur.get("converted"):
                rate = round(float(cur["converted"]) / float(cur["net_revenue"]), 4)
        except Exception:
            pass
        net = r["net_revenue"]
        conv = round(net * rate, 2)
        landed = cur.get("landed_cost")
        landed_tot = round(float(landed) * float(cur.get("qty") or r["qty"] or 1), 2) if landed not in (None, "") else None
        gp = round(conv - landed_tot, 2) if landed_tot is not None else None
        gm = round(gp / (r["revenue_ttc"] * rate), 4) if (gp is not None and r["revenue_ttc"] > 0) else None
        upd = {
            "revenue_ttc": r["revenue_ttc"], "vat_amount": r["vat_amount"],
            "revenue_ht": r["revenue_ht"], "shipping_fee": r["shipping_fee"],
            "commission_amt": r["commission_amt"], "promo_amt": r["promo_amt"],
            "eco_tax": r["eco_tax"], "net_revenue": net, "converted": conv,
            "gross_profit": gp, "gross_margin": gm,
        }
        print("  %-18s 佣金%6.2f 券%5.2f 环保%5.3f → 到手%7.2f € / ¥%8.2f  毛利 ¥%8.2f (%s%%)"
              % (r["order_no"], r["commission_amt"], r["promo_amt"], r["eco_tax"],
                 net, conv, gp if gp is not None else 0,
                 "%.2f" % (gm * 100) if gm is not None else "—"))
        if write:
            rest("order_records?id=eq." + cur["id"], "PATCH", upd, prefer="return=minimal")
        done += 1
    print("命中 %d 单，未找到 %d 单 %s" % (done, len(miss), ("：" + ", ".join(miss)) if miss else ""))
    return done


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sales", required=True, help="sales-and-turnover 导出 CSV（支持通配）")
    ap.add_argument("--ledger", required=True, help="ledger-live-total-entries 导出 CSV（支持通配）")
    ap.add_argument("--write", action="store_true")
    a = ap.parse_args()
    sales = sorted(glob.glob(a.sales))[-1]
    ledger = sorted(glob.glob(a.ledger))[-1]
    print("销售表:", sales)
    print("台账表:", ledger)
    rows = build(sales, ledger)
    print("解析出 %d 单" % len(rows))
    if not a.write:
        print("[dry-run] 加 --write 才写库")
    apply(rows, a.write)


if __name__ == "__main__":
    main()
