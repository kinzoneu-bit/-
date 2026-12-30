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
  // Only attribute shop totals when a single product reconciles to the entire period.
  const daily = new Map();
  for(const w of weekly){
    if(w.platform!=='mano'||w.report_type!=='daily'||!w.report_day||w.spend==null) continue;
    const id=[w.period_start,w.period_end,w.currency].join('|');
    if(!daily.has(id)) daily.set(id,new Map());
    const days=daily.get(id);
    if(!days.has(w.report_day)) days.set(w.report_day,new Map());
    days.get(w.report_day).set(w.campaign||'',Number(w.spend));
  }
  for(const [id,days] of daily){
    const [start,end,currency]=id.split('|');
    const rows=reports.filter(r=>r.platform==='manomano'&&r.store==='飞鸟'&&[...r.period,r.currency].join('|')===id);
    if(rows.length!==1||days.size!==day(end)-day(start)+1) continue;
    const costs={};
    for(const [date,m] of days) if(date>=start&&date<=end)
      costs[date]=m.get('')??[...m.values()].reduce((a,b)=>a+b,0);
    if(Object.keys(costs).length===days.size&&Math.abs(Object.values(costs).reduce((a,b)=>a+b,0)-Number(rows[0].costs.weekly))<0.005)
      rows[0].costs=costs;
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
  const slots=new Map(),covered=new Map(),latest={};
  // Process actual days first, even when a newer snapshot has only weekly totals.
  for(const r of reports){
    if(r.costs.weekly==null) r.priority=4;
    else if(Object.keys(r.costs).length>1){
      const {weekly,...costs}=r.costs;
      reports.push({...r,costs,priority:4});
      r.costs={weekly};
    }
  }
  reports.sort((a,b)=>b.priority-a.priority || b.v-a.v || b.period[1].localeCompare(a.period[1]));
  for(const r of reports){
    const {platform,store,code,currency,costs,period}=r;
    const start=day(period[0]),end=day(period[1]);
    if(!code||!store||!Number.isFinite(start+end)||end<start||end-start>366) throw Error('广告周期或商品标识异常');
    const lookup=store+'|'+code;
    const matches=aliases.get(lookup)||[...(catalog.get(code)||[])].filter(s=>known.has(store+'|'+s));
    const sku=platform==='amazon' ? (matches.length===1?matches[0]:code) : code;
    const mixed=(platform==='amazon'&&!matches.length&&!known.has(lookup))||code.includes('/')||code.includes('配件类')||matches.length>1;
    const key=[platform,store,sku].join('|');
    const weeklyCost=costs.weekly;
    const site=platform==='amazon' ? r.pid?.split('_')[1]||'' : '';
    for(let n=start;n<=end;n++){
      const date=iso(n), group=[platform,store,code,date].join('|'), slot=group+'|'+site;
      if(weeklyCost==null && costs[date]==null) continue;
      if(slots.has(slot)) continue;
      if(r.priority===1&&covered.has(group)){
        // A site breakdown cannot be added to the all-site report.
        // A discrepancy makes the site coverage uncertain.
        const winners=covered.get(group);
        if(winners.some(x=>x.currency!==currency)||Math.abs(winners.reduce((sum,x)=>sum+x.amount,0)-Number(weeklyCost)/(end-start+1))>.005)
          for(const x of winners) x.incomplete=true;
        continue;
      }
      const amount=Number(costs[date]||0)+Number(weeklyCost||0)/(end-start+1);
      if(!Number.isFinite(amount)||!['EUR','GBP'].includes(currency)) throw Error('广告花费或币种待核对');
      const rate=currency==='GBP'?gbp:rates.get(date.slice(0,7))||7.2;
      slots.set(slot,{key,sku,code,store,platform,date,label:r.label||code,mixed,amount,currency,site,estimated:weeklyCost!=null||currency==='GBP'||!rates.get(date.slice(0,7)),
        cost:amount*rate,source:r.priority===1?'历史周报':r.priority===2?'活动报表':'广告分析'});
      if(!covered.has(group)) covered.set(group,[]);
      covered.get(group).push(slots.get(slot));
      if(!latest[platform]||latest[platform]<date) latest[platform]=date;
    }
  }
  return {items:[...slots.values()],latest,limited:!weekly.some(w=>w.platform==='cd'),stores:new Set(orders.map(r=>[r.platform||"amazon",r.store].join("|")))};
}

export function refundInfo(r){
  const qty=Number(r.qty??1);
  const refunded=r.refund==='是'||Number(r.refund_amt||0)!==0||Number(r.refund_qty)>0;
  const raw=r.refund_qty==null||r.refund_qty==='' ? (qty===1?1:null) : Number(r.refund_qty);
  const units=!refunded?0:Number.isInteger(raw)&&raw>=0&&raw<=qty?raw:null;
  const restored=r.refund_saleable===true&&r.refund_shipped!==false ? units??0 : 0;
  return {refunded,units,restored,partial:refunded&&(units==null||units<qty)};
}

// Absence of a sale in the selected rows alone never proves zero orders.
export function verifiedDays(rows){
  return new Set(rows.map(r=>[r.platform,r.store,r.business_day].join('|')));
}
export function netProfit(x){
  return (!x.settled&&!x.zeroVerified)||x.pending||x.missing||x.mixed||x.noStore||!x.days.size ? null : x.gp-x.ad;
}

// Gross margin uses matched order lines. Keep full refund losses in the
// numerator, but never combine a partial refund with an unknown TTC split.
export function grossRate(x){
  return x.base>0 ? x.rateProfit/x.base : null;
}
export function displayProfit(x){
  if(x.noAdRecord && x.settled) return x.gp;
  return netProfit(x);
}
export function displayRate(x){
  if(x.noAdRecord) return grossRate(x);
  const net=netProfit(x);
  return net!=null && x.base>0 ? net/x.base : null;
}

export function summarize(view,ads,plat,account,from,to,names){
  const bySku=Object.create(null);
  const bounds=new Map();
  function includeDate(shop,date){
    const span=bounds.get(shop)||[date,date];
    if(date<span[0])span[0]=date;
    if(date>span[1])span[1]=date;
    bounds.set(shop,span);
  }
  function entry(key,sku,store,name){
    return bySku[key]??={key,sku,store,name:names[sku]||name||sku,sales:0,returns:0,
      revenue:0,base:0,rateProfit:0,excluded:0,settled:0,gp:0,ad:0,pending:0,days:new Set(),orders:new Set(),sources:new Set()};
  }
  for(const r of view){
    const sku=r.plat_sku||r.sku||'(无SKU)';
    const x=entry([r.platform||'amazon',r.store,sku].join('|'),sku,r.store,r.product);
    const qty=Number(r.qty??1), {refunded:ref,units,partial,restored}=refundInfo(r);
    const returned=units??0;
    x.restored=(x.restored||0)+restored;
    x.unknownQty ||= units==null;
    x.review ||= partial||r.revenue_ttc==null;
    x.grossEstimated ||= r.estimated||r.platform==='manomano';
    x.estimated ||= x.grossEstimated;
    if(r.region&&(r.platform||'amazon')==='amazon') (x.sites??=new Set()).add(r.region);
    x.returns+=returned;
    x.sales+=qty-returned;
    const sales=ref?0:Number(r.revenue_ttc||0)*r.rate;
    x.revenue+=sales;
    x.orders.add(String(r.order_date).slice(0,10));
    includeDate([r.platform||'amazon',r.store].join('|'),String(r.order_date).slice(0,10));
    if(r.gross_profit==null) x.pending++;
    else {
      const gp=Number(r.gross_profit);
      x.gp+=gp;
      x.settled++;
      if(partial || (!ref && (r.revenue_ttc==null || !Number.isFinite(sales)))) x.excluded++;
      else { x.base+=sales; x.rateProfit+=gp; }
    }
  }
  const unresolved=new Set();
  for(const a of ads.items){
    if((plat&&a.platform!==plat)||(account&&a.store!==account)||(from&&a.date<from)||(to&&a.date>to)) continue;

    const x=entry(a.key,a.sku,a.store,a.label);
    x.ad+=a.cost;
    includeDate(a.platform+'|'+a.store,a.date);
    x.estimated ||= a.estimated;
    x.incomplete ||= a.incomplete;
    if(a.site) (x.coverage??=new Set()).add(a.date+'|'+a.site);
    else (x.allSites??=new Set()).add(a.date);
    x.days.add(a.date);
    x.sources.add(a.source);
    x.mixed ||= a.mixed;
    if(a.mixed&&a.cost) unresolved.add(a.platform+'|'+a.store);
    x.noStore=!ads.stores.has(a.platform+"|"+a.store);
  }
  for(const x of Object.values(bySku)){
    if(!x.orders.size && !x.ad){ delete bySku[x.key]; continue; }
    const dates=[...x.days,...x.orders].sort();

    const shop=x.key.split("|").slice(0,2).join("|");
    const range=x.orders.size?dates:bounds.get(shop);
    const start=day(from||range[0]),end=day(to||range.at(-1));
    const fullAds=x.days.size===end-start+1;
    const noOrders=!x.orders.size;
    x.zeroVerified=!!(noOrders&&x.ad>0&&fullAds&&!x.mixed&&!x.noStore&&!x.incomplete&&!unresolved.has(shop)
      &&ads.verified&&[...x.days].every(d=>ads.verified.has(shop+'|'+d)));
    x.noAdRecord=!noOrders&&!x.days.size&&!x.mixed&&!x.noStore;
    x.missing=!x.noAdRecord&&(x.incomplete||unresolved.has(shop)||x.noStore||x.review||(noOrders&&!x.zeroVerified)||!fullAds||
      [...x.days].some(d=>!x.allSites?.has(d)&&[...(x.sites||[])].some(site=>!x.coverage?.has(d+'|'+site))));
    x.status=x.noAdRecord&&x.settled?'按毛利':netProfit(x)==null?'待核':x.estimated?'暂估':'实算';
    x.note=[x.store,x.status,x.noAdRecord?'本期未匹配到广告，按已结算毛利展示':null,x.zeroVerified?"订单已核对，零销量，广告后利润为负广告费":null,'可售冲回 '+(x.restored||0)+' 件',x.excluded?x.excluded+' 行不计入毛利率':null,x.noStore?"该店暂无订单源":null,...x.sources,x.mixed?'混投单列':null,x.pending?x.pending+' 行待结算':null,
      x.missing?'订单或广告覆盖不足':null].filter(Boolean).join(' · ');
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
