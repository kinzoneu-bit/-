import { SUPABASE_URL, SUPABASE_ANON_KEY } from "../src/lib/supabase.js"

export default async function handler(req,res){
 res.setHeader("Cache-Control","no-store")
 if(req.method!=="POST")return res.status(405).json({error:"POST_only"})
 const match=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization||"")
 if(!match)return res.status(401).json({error:"unauthorized"})
 if(!req.headers["content-type"]?.startsWith("application/json"))return res.status(415).json({error:"json_required"})
 try{
  const body=JSON.stringify({batch:req.body})
  if(Buffer.byteLength(body)>300000)return res.status(413).json({error:"too_large"})
  const result=await fetch(SUPABASE_URL+"/rest/v1/rpc/eu_monitor_receive",{
   method:"POST",headers:{apikey:SUPABASE_ANON_KEY,"Content-Type":"application/json","x-monitor-key":match[1]},body,signal:AbortSignal.timeout(8000)
  })
  if(!result.ok)throw Error()
  const r=await result.json()
  res.status(r.ok?200:r.error==="unauthorized"?401:r.error==="revision_conflict"?409:422).json(r)
 }catch{res.status(503).json({error:"retry_later"})}
}
