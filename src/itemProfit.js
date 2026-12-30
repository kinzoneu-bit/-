const day = date => Date.parse(date)/86400000;
const iso = n => new Date(n*86400000).toISOString().slice(0,10);
const campaigns = [
  [/^a15/i,"AABRZ65178"],[/^w02/i,"AABJW73087"],[/^封口机01/,"AACJB71032"],
  [/^门铃/,"AACUF47730"],[/^真空袋/,"AADPM30195"],[/^充电桩/,"AADPM46109"],
  [/^qs12/i,"AACCK03626"],[/^卷发棒白/,"AAARL11091"],[/^卷发棒-七合一/,"AABJR81531"],
  [/^宠物项圈/,"AABHY49755"],[/^车载宠物屋/,"AABRZ67469"]
];

// One winning source per shop, product, site and day. Imported Amazon weeks
// already include all sites, so suppress them when live site data is present.
export function prepareAds({live,history,keys,weekly},orders,rates,gbp){
  const aliases = new Map(), catalog = new Map(), known = new Set();
  for(const r of orders) known.add(r.store+'|'+(r.plat_sku||r.sku));
  for(const k of keys) if(k.platform==='amazon' && k.asin && k.sku){
    if(!catalog.has(k.asin)) catalog.set(k.asin,new Set());
    catalog.get(k.asin).add(k.sku);
  }
  const reports = live.map(r=>({...r,priority:3}));
  for(const h of history){
    if(h.skus?.length) aliases.set(h.store+'|'+h.asin,h.skus);
    reports.push({platform:'amazon',store:h.store,code:h.asin,period:[h.week_start,iso(day(h.week_start)+6)],
      costs:{weekly:h.spend},currency:h.store==='屿阔'?'GBP':'EUR',priority:1});
  }
  const grouped=new Map();
  for(const w of weekly){
    if(w.report_type!=='campaign'||w.platform!=='cd'||!(+w.spend>0)) continue;
    const code=campaigns.find(([re])=>re.test(w.campaign))?.[1];
    if(!code) continue;
    const id=[code,w.period_start,w.period_end].join('|');
    if(!grouped.has(id)) grouped.set(id,{platform:'cdiscount',store:'梦想',code,period:[w.period_start,w.period_end],
      costs:{weekly:0},priority:2,currency:w.currency,label:w.campaign});
    grouped.get(id).costs.weekly+=Number(w.spend);
  }
  reports.push(...grouped.values());
  const slots=new Map(),covered=new Set(),latest={};
  reports.sort((a,b)=>b.priority-a.priority || b.v-a.v || b.period[1].localeCompare(a.period[1]));
  for(const r of reports){
    const {platform,store,code,currency,costs,period}=r;
    const start=day(period[0]),end=day(period[1]);
    if(!code||!store||!Number.isFinite(start+end)||end<start||end-start>366) throw Error('广告周期或商品标识异常');
    const lookup=store+'|'+code;
    const matches=aliases.get(lookup)||[...(catalog.get(code)||[])].filter(s=>known.has(store+'|'+s));
    const sku=platform==='amazon' ? (matches.length===1?matches[0]:code) : code;
    const mixed=code.includes('/')||code.includes('配件类')||matches.length>1;
    const key=[platform,store,sku].join('|');
    const weeklyCost=costs.weekly;
    const site=platform==='amazon' ? r.pid?.split('_')[1]||'' : '';
    for(let n=start;n<=end;n++){
      const date=iso(n), group=[platform,store,code,date].join('|'), slot=group+'|'+site;
      if(slots.has(slot)||(r.priority===1&&covered.has(group))) continue;
      const amount=Number(costs[date]||0)+Number(weeklyCost||0)/(end-start+1);
      if(!Number.isFinite(amount)||!['EUR','GBP'].includes(currency)) throw Error('广告花费或币种待核对');
      const rate=currency==='GBP'?gbp:rates.get(date.slice(0,7))||7.2;
      slots.set(slot,{key,sku,code,store,platform,date,label:r.label||code,mixed,amount,currency,
        cost:amount*rate,source:r.priority===1?'历史周报':r.priority===2?'活动报表':'广告分析'});
      covered.add(group);
      if(!latest[platform]||latest[platform]<date) latest[platform]=date;
    }
  }
  return {items:[...slots.values()],latest,limited:!weekly.length,stores:new Set(orders.map(r=>[r.platform||"amazon",r.store].join("|")))};
}

export function summarize(view,ads,plat,account,from,to,names){
  const bySku=Object.create(null);
  function entry(key,sku,store,name){
    return bySku[key]??={key,sku,store,name:names[sku]||name||sku,sales:0,returns:0,
      revenue:0,base:0,settled:0,gp:0,ad:0,pending:0,days:new Set(),orders:new Set(),sources:new Set()};
  }
  for(const r of view){
    const sku=r.plat_sku||r.sku||'(无SKU)';
    const x=entry([r.platform||'amazon',r.store,sku].join('|'),sku,r.store,r.product);
    const qty=Number(r.qty||0),ref=r.refund==='是'||Number(r.refund_amt||0)!==0;
    const returned=ref?qty:0;
    x.returns+=returned;
    x.sales+=qty-returned;
    const sales=ref?0:Number(r.revenue_ttc||0)*r.rate;
    x.revenue+=sales;
    x.orders.add(String(r.order_date).slice(0,10));
    if(r.gross_profit==null) x.pending++;
    else { x.gp+=Number(r.gross_profit); x.base+=sales; x.settled++; }
  }
  for(const a of ads.items){
    if((plat&&a.platform!==plat)||(account&&a.store!==account)||(from&&a.date<from)||(to&&a.date>to)) continue;
    if(!a.cost&&!bySku[a.key]) continue;
    const x=entry(a.key,a.sku,a.store,a.label);
    x.ad+=a.cost;
    x.days.add(a.date);
    x.sources.add(a.source);
    x.mixed=a.mixed;
    x.noStore=!ads.stores.has(a.platform+"|"+a.store);
  }
  for(const x of Object.values(bySku)){
    x.missing=x.noStore||[...x.orders].some(d=>!x.days.has(d));
    x.note=[x.store,x.noStore?"该店暂无订单源":null,...x.sources,x.mixed?'混投单列':null,x.pending?x.pending+' 行待结算':null,
      x.missing?'部分下单日缺广告记录':null].filter(Boolean).join(' · ');
  }
  return bySku;
}

const normalize=v=>String(v??'').normalize('NFKC').toLowerCase().replace(/[\s_.\-/]+/g,'');
export function productIndex(orders,inventory,keys,history,items){
  const index=new Map();
  function add(key,...words){
    if(!index.has(key)) index.set(key,new Set());
    for(const word of words) if(word) index.get(key).add(normalize(word));
  }
  for(const r of orders) add([r.platform||'amazon',r.store,r.plat_sku||r.sku].join('|'),r.sku,r.product);
  for(const r of inventory) if(r.sku) add([r.platform,r.store,r.sku].join('|'),r.asin,r.product_name);
  for(const r of keys) add([r.platform,r.sku].join('|'),r.asin);
  for(const r of history) for(const sku of r.skus||[]) add(['amazon',r.store,sku].join('|'),r.asin);
  for(const a of items) add(a.key,a.code,a.label);
  return index;
}
export function matchesProduct(x,query,index){
  if(!query.trim()) return true;
  const aliases=[normalize(x.name),normalize(x.sku),...(index?.get(x.key)||[]),...(index?.get(x.key.split('|')[0]+'|'+x.sku)||[])];
  return query.trim().split(/\s+/).every(q=>aliases.some(alias=>alias.includes(normalize(q))));
}
