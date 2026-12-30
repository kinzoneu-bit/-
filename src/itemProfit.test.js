import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareAds,summarize} from './itemProfit.js';

const history=[{store:'店',asin:'ASIN',week_start:'2026-11-27',spend:70,skus:['SKU']}];
const order={platform:'amazon',store:'店',sku:'SKU',order_date:'2026-11-27',rate:7,qty:1,revenue_ttc:30,gross_profit:100};
const run=(live=[],orders=[order])=>prepareAds({live,history,weekly:[],keys:[]},orders,new Map([['2026-11',7],['2026-12',8]]),9.6);
test('weekly spend uses inclusive days and monthly exchange rates',()=>{
 const a=run();
 const x=Object.values(summarize([order],a,'amazon','店','','2026-11-30',{}))[0];
 assert.equal(x.ad,280);
 assert.equal(x.gp,100);
 assert.equal(Object.values(summarize([],a,'amazon','店','2026-12-01','',{}))[0].ad,240);
});
test('new snapshot replaces same site day and aggregate history once',()=>{
 const row={platform:'amazon',store:'店',pid:'a_FR_ASIN',code:'ASIN',currency:'EUR',period:['2026-11-27','2026-11-27']};
 const a=run([{...row,v:1,costs:{'2026-11-27':50}},{...row,v:2,costs:{'2026-11-27':3}},
 {...row,pid:'a_GB_ASIN',currency:'GBP',v:2,costs:{'2026-11-27':5}}]);
 assert.equal(a.items.filter(x=>x.date==='2026-11-27').reduce((n,x)=>n+x.cost,0),69);
});
test('refund enters once, pending rows excluded from margin denominator',()=>{
 const [x]=Object.values(summarize([{...order,refund_amt:12,gross_profit:-42},{...order,gross_profit:null}],run(),'','','','',{}));
 assert.deepEqual([x.gp,x.returns,x.pending,x.base],[-42,1,1,0]);
});
test('shop filter separates identical SKU and zero sales still retain spend',()=>{
 const other={...order,store:'另一店'};
 const x=Object.values(summarize([other],run(),'','','','',{}));
 assert.equal(x.length,2);
 assert.equal(x[1].gp-x[1].ad,-520);
 assert.equal(Object.keys(summarize([],run(),'amazon','另一店','','',{})).length,0);
});

import {productIndex,matchesProduct} from './itemProfit.js';
test('product search covers names, raw SKU, compact model, ASIN and shop scope',()=>{
 const x={key:'amazon|店|SKU',sku:'SKU',name:'QS-12 摄像头'};
 const idx=productIndex([{...order,sku:'原始货号',plat_sku:'SKU'}],[],[],history,[]);
 for(const q of ['摄像','qs12','原始货号','sKu','asin','QS12 摄像'])assert.equal(matchesProduct(x,q,idx),true);
 assert.equal(matchesProduct({...x,key:'amazon|另一店|SKU'},'asin',idx),false);
 assert.equal(matchesProduct(x,'E11',idx),false);
});

import {refundInfo,netProfit} from './itemProfit.js';
test('audit: ten refund lines retain 14 units without inventing TTC',()=>{
 const rows=[3,2,2,3,2,2,2,2,3,3].map((qty,i)=>({...order,qty,refund_qty:1,
   refund_amt:[11.98,18.21,16.32,7.91,18.33,16.32,13.33,23.52,11.98,7.91][i],
   refund_saleable:![4,6,9].includes(i)}));
 const [x]=Object.values(summarize(rows,run(),'','','','',{}));
 assert.deepEqual([x.sales,x.returns,x.restored,x.revenue,netProfit(x)],[14,10,7,0,null]);
 assert.equal(refundInfo({...rows[0],refund_shipped:false}).restored,0);
 assert.equal(refundInfo({...rows[0],refund_qty:null}).units,null);
 assert.equal(refundInfo({...rows[0],refund_qty:0}).units,0);
});
test('Mano daily totals override weekly amounts and campaign splits across months',()=>{
 const live=[],weekly=[];
 for(const [start,end,total,days] of [
   ['2026-11-27','2026-12-07',50.35,[3,4.65,4.5,7.65,6.2,6.5,4.75,2.45,3.4,3.2,4.05]],
   ['2026-12-07','2026-12-13',22.85,[4.05,3.05,4.55,4.3,2,2.9,2]]]){
   live.push({platform:'manomano',store:'飞鸟',code:'MNFN-CDZ-5m',period:[start,end],currency:'EUR',costs:{weekly:total}});
   days.forEach((spend,i)=>{
     const report_day=new Date(Date.parse(start)+86400000*i).toISOString().slice(0,10);
     const r={report_day,spend,platform:'mano',currency:'EUR',report_type:'daily',period_start:start,period_end:end};
     weekly.push(r);
     if(report_day==='2026-12-07')weekly.push({...r,campaign:'A',spend:3.6},{...r,campaign:'B',spend:.45});
   });
 }
 const {items}=prepareAds({live,weekly,history:[],keys:[]},[],new Map(),9);
 const sum=prefix=>items.filter(a=>a.date.startsWith(prefix)).reduce((n,a)=>n+a.amount,0).toFixed(2);
 assert.deepEqual([items.length,sum('2026-11'),sum('2026-12'),sum('')],[17,'19.80','49.35','69.15']);
});
test('missing days, unsettled lines and mixed ads suppress profit',()=>{
 const x={settled:1,days:new Set(['2026-11-27']),gp:100,ad:30};
 assert.equal(netProfit(x),70);
 for(const key of ['pending','missing','noStore','mixed'])assert.equal(netProfit({...x,[key]:1}),null);
 const [row]=Object.values(summarize([order],run(),'','','2026-11-26','2026-11-30',{}));
 assert.equal(netProfit(row),null);
});
import {verifiedDays} from './itemProfit.js';
test('verified zero orders: negative spend, no inferred profit on incomplete periods',()=>{
 const ads=run();
 const x=()=>Object.values(summarize([],ads,'amazon','店','2026-11-27','2026-12-03',{}))[0];
 assert.equal(netProfit(x()),null);
 ads.verified=verifiedDays(ads.items.map(a=>({...a,business_day:a.date})));
 assert.equal(netProfit(x()),-520);
 assert.equal(x().base,0);
 ads.verified.delete('amazon|店|2026-12-01');
 assert.equal(netProfit(x()),null);
 ads.verified.add('amazon|店|2026-12-01');
 ads.items[0].mixed=true;
 assert.equal(netProfit(x()),null);
});
test('verified no sales does not overwrite losses on returned orders',()=>{
 const ads=run();
 ads.verified=verifiedDays(ads.items.map(a=>({...a,business_day:a.date})));
 const [x]=Object.values(summarize([{...order,refund_amt:30,refund_qty:1,gross_profit:-24}],ads,'','','2026-11-27','2026-12-03',{}));
 assert.equal(x.zeroVerified,false);
 assert.equal(netProfit(x),-544);
});

import {grossRate,displayRate,displayProfit} from './itemProfit.js';
test('no matching ads: show settled margin even with an unpriced pending line',()=>{
 const [x]=Object.values(summarize([order,{...order,gross_profit:null,revenue_ttc:null}],{items:[]},'','','','',{}));
 assert.deepEqual([x.pending,x.noAdRecord,displayProfit(x),grossRate(x),displayRate(x)],[1,true,100,100/210,100/210]);
});
test('margin excludes both sides of split refunds but retains full refund losses',()=>{
 const rows=[order,{...order,qty:2,refund_qty:1,refund_amt:7,gross_profit:-16},{...order,refund_qty:1,refund_amt:10,gross_profit:-20}];
 const [x]=Object.values(summarize(rows,{items:[]},'','','','',{}));
 assert.deepEqual([x.gp,x.excluded,grossRate(x),displayRate(x),displayProfit(x)],[64,1,80/210,80/210,64]);
 const [y]=Object.values(summarize(rows,run(),'','','','',{}));
 assert.equal(grossRate(y),80/210);
 assert.equal(displayProfit(y),null);
});
test('no ads and no settled orders gives neither a fabricated margin nor profit',()=>{
 const [x]=Object.values(summarize([{...order,gross_profit:null}],{items:[]},'','','','',{}));
 assert.deepEqual([grossRate(x),displayRate(x),displayProfit(x)],[null,null,null]);
});
