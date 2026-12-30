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
