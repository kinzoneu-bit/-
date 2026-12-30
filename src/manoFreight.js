import {refundInfo} from "./itemProfit.js";
export const FREIGHT = "配送履约费";
const missing = v => v == null || v === "";
const round = n => Number(n.toFixed(2));
const refunded = r => refundInfo(r).refunded;
export const commission = r => missing(r.commission_amt)
  ? round(Number(r.revenue_ht || 0) * .2) : Number(r.commission_amt);

// mm_fee_sync stores settlement net before fulfillment. Never write the estimate back.
export function beforeDelivery(r) {
  if (!missing(r.net_revenue) && !missing(r.commission_amt)) return Number(r.net_revenue);
  return round(Number(r.revenue_ht || 0) - Number(r.promo_amt || 0) - commission(r) - Number(r.eco_tax || 0));
}

export const manoSku = r => r.sku || r.plat_sku;
export function estimateOrders(rows, rates) {
  const groups = new Map(), fees = new Map();
  for (const r of rows) {
    if (r.platform !== "manomano" || r.pnl_exclude || (refunded(r) && r.refund_shipped === false)) continue;
    const key = r.order_no || r.ext_ref;
    const id = key ? JSON.stringify([r.store,key]) : r;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(r);
  }
  for (const lines of groups.values()) {
    const cost = lines.map(r => rates.get(manoSku(r)) ?? 4.5);
    const cents = Math.round(Math.max(...cost) * 100);
    const qty = lines.map(r => Math.max(1,Number(r.qty)||1));
    const total = qty.reduce((a,b)=>a+b,0);
    let units=0, allocated=0;
    lines.forEach((r,i)=>{
      units += qty[i];
      const next = Math.round(cents * units / total);
      fees.set(r,(next-allocated)/100);
      allocated=next;
    });
  }
  return fees;
}

export function contribution(r,rate) {
  if (r.pnl_exclude) return 0;
  if(refundInfo(r).partial) return null;
  const refund = refunded(r);
  if (refund && (r.refund_shipped === false || r.refund_saleable === true || r.refund_reason === "shipping-refused")) return 0;
  if (missing(r.landed_cost) || (!refund && missing(r.revenue_ht) && missing(r.net_revenue))) return null;
  return round((refund ? 0 : round(beforeDelivery(r)*rate)) - Number(r.landed_cost)*Number(r.qty || 1));
}

export function monthResult(orders, bills, rate) {
  const amounts = orders.map(r=>contribution(r,rate));
  const paid = bills.filter(r=>r.category===FREIGHT && !missing(r.amount));
  const freight = paid.length ? round(paid.reduce((s,r)=>s+Number(r.amount),0)*rate) : null;
  const base = amounts.includes(null) ? null : round(amounts.reduce((s,n)=>s+n,0));
  return {base,freight,after:base===null || freight===null ? null : round(base-freight)};
}

export function priceMap(rows) {
  const rates = new Map();
  for(const r of rows) if(r.platform==="manomano" && r.sku && !missing(r.fbc_fee_std) && Number(r.fbc_fee_std)>=0)
    rates.set(r.sku,Number(r.fbc_fee_std));
  return rates;
}
export function orderProfit(r,rate,fee) {
  const base=contribution(r,rate);
  if(base===null || r.pnl_exclude) return base;
  if(refunded(r)) return round(base-fee*rate);
  return round(round(round(beforeDelivery(r)-fee)*rate)-Number(r.landed_cost)*Number(r.qty||1));
}
