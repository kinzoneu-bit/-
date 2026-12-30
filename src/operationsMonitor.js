import {supabase} from "./lib/supabase"

async function batches(kind){
 const {data,error}=await supabase.from("eu_monitor_feed").select("report_day,revision,items,received_at")
  .eq("kind",kind).order("report_day",{ascending:false}).order("revision",{ascending:false}).limit(40)
 if(error)throw error
 return data.filter((r,i)=>data.findIndex(b=>b.report_day===r.report_day)===i)
}
export async function readMonitor(){
 try{
  const [daily,organic]=await Promise.all([batches("daily"),batches("organic")])
  return {daily,organic:organic[0]||null}
 }catch{return {daily:[],error:true}}
}
const rating=r=>r?.stars!=null&&r?.ratings!=null?r.stars+"/"+r.ratings:null
export function mergeMonitor(payload,feed){
 const seed=payload.front,latest=feed.daily[0],day=latest?.report_day
 const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Paris"}).format(new Date())
 const monitor={day,today,organic:feed.organic,received:latest?.received_at,error:feed.error}
 if(!day||day<seed[0].date)return {...payload,monitor}
 // Latest report per ASIN, retaining its actual Paris day even across midnight.
 const own=new Set(seed.map(t=>t.asin)), records=new Map()
 for(const batch of feed.daily){
  if(batch.report_day<seed[0].date || Date.parse(day)-Date.parse(batch.report_day)>14*86400000)continue
  for(const item of batch.items)if(!records.has(item.asin))records.set(item.asin,{...item,date:batch.report_day})
 }
 const all=[...records.values()]
 monitor.coverage=[...new Set(all.map(x=>x.date))].map(date=>{
  const rows=all.filter(x=>x.date===date)
  return {date,total:rows.length,own:rows.filter(x=>own.has(x.asin)).length,unknown:rows.filter(x=>!x.postcode).length}
 })
 const front=seed.map(t=>{
  const r=records.get(t.asin)
  const base={name:t.name,asin:t.asin,site:t.site,date:r?.date||day,postcode:r?.postcode||null,inventory:[],return_state:"unknown",page:"未采集",source:"本批缺失"}
  if(!r||r.page!=="ok")return {...base,page:r?.page||base.page,source:r?.observed_at||base.source,reason:r?.page==="http_404"?"页面待复核":""}
  const compare=feed.daily.filter(b=>b.report_day<r.date).map(b=>({date:b.report_day,r:b.items.find(x=>x.asin===t.asin&&x.page==="ok"&&x.postcode&&x.postcode===r.postcode&&rating(x))})).find(x=>x.r)
  const old=compare?.r
  const reason=({unavailable:"不可购买",no_offer:"无主报价",unknown:"可售待核"})[r.availability]||(r.return_state==="present"?"退货徽章":"")
  const reviewChange=old&&rating(r)&&rating(r)!==rating(old)?(+r.ratings<+old.ratings?"评数减少 · 核对变体":+r.stars<+old.stars?"评分下降":"评分或评数更新"):""
  return {...base,page:r.page,offer:r.offer||({available:"可购买",unavailable:"不可购买",no_offer:"无主报价"})[r.availability]||"未知",price:r.price,bsr:r.bsr,
   purchase_raw:r.purchase_raw,return_state:r.return_state,source:r.observed_at,review_raw:rating(r)||"未知",baseline_date:compare?.date,baseline_review:rating(old),reason,reviewChange}
 })
 monitor.valid=front.filter(t=>t.page==="ok").length
 monitor.competitors=all.filter(x=>!own.has(x.asin))
 return {...payload,front,monitor,complianceSeed:seed.filter(t=>t.context)}
}
