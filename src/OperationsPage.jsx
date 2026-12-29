import {readMonitor,mergeMonitor} from "./operationsMonitor"
import React, {useEffect, useRef, useState} from "react"
import {supabase} from "./lib/supabase"
import template from "./OperationsView.txt?raw"

async function readNotes(){
 const notes=[]
 for(let offset=0;;offset+=500){
  const {data,error}=await supabase.from("eu_ops_notes").select("entry").order("created_at").order("id").range(offset,offset+499)
  if(error)throw error
  notes.push(...data.map(r=>r.entry))
  if(data.length<500)return notes
 }
}
const validNote=r=>r&&["key","date","kind","text"].every(k=>typeof r[k]==="string")&&/^\d{4}-\d\d-\d\d$/.test(r.date)&&(!r.due||/^\d{4}-\d\d-\d\d$/.test(r.due))&&r.text.trim()&&r.text.length<=8000
export default function OperationsPage({page,role}){
 const frame=useRef(null), dialog=useRef(null),notes=useRef([])
 const [src,setSrc]=useState(""),[error,setError]=useState(""),[pending,setPending]=useState(null),[sending,setSending]=useState(false)
 const [retry,setRetry]=useState(0)
 const canWrite=["admin","fr","cd_promotion"].includes(role)
 useEffect(()=>{
  let live=true
  setSrc("");setError("")
  Promise.all([supabase.from("eu_ops_snapshot").select("payload").eq("id","current").single(),readNotes(),readMonitor()]).then(([result,rows,feed])=>{
   if(!live)return
   if(result.error||!result.data?.payload)throw Error()
   const payload=mergeMonitor(result.data.payload,feed)
   notes.current=rows.filter(validNote)
   const initial={payload,notes:notes.current,route:page==="asinlife"?"archives":"",canWrite}
   setSrc(template.replace("__PAYLOAD__",()=>JSON.stringify(initial).replaceAll("<","\\u003c")))
  }).catch(()=>{if(live)setError("共享数据暂时无法读取，请核对登录状态和访问权限。")})
  return ()=>{live=false}
 },[page,canWrite,retry])
 useEffect(()=>{
  const receive=e=>{
   if(!canWrite||!frame.current||e.source!==frame.current.contentWindow||e.data?.type!=="eu-submit")return
   if(!validNote(e.data.entry))return
   setPending(e.data)
  }
  window.addEventListener("message",receive)
  return ()=>window.removeEventListener("message",receive)
 },[canWrite])
 useEffect(()=>{if(pending)dialog.current?.showModal()},[pending])
 function finish(ok,error){
  frame.current?.contentWindow.postMessage({type:"eu-result",id:pending.id,ok,error},"*")
  dialog.current?.close();setPending(null)
 }
 async function submit(e){
  e.preventDefault()
  const input=e.currentTarget.elements.confirmCode
  if(input.value.trim()!=="852963"){input.value="";input.placeholder="确认密码有误";return}
  setSending(true)
  try{
   const {id,entry}=pending
   const latest=await readNotes()
   if(latest.filter(r=>r.key===entry.key).length!==notes.current.filter(r=>r.key===entry.key).length){
    finish(false,"此事件有新进展，请复制草稿并刷新后再提交。");return
   }
   const result=await supabase.from("eu_ops_notes").insert({id,entry}).select("id").single()
   if(result.error||result.data?.id!==id)throw Error()
   notes.current.push(entry);finish(true)
  }catch{finish(false,"无法确认保存结果，请刷新核对共享记录。")}finally{setSending(false)}
 }
 if(error)return <div>{error} <button onClick={()=>setRetry(r=>r+1)}>重新读取</button></div>
 if(!src)return <div>正在读取共享看板…</div>
 return <>
  <iframe title={page==="track"?"日级跟进":"ASIN 生命周期"} ref={frame} sandbox="allow-scripts allow-forms allow-downloads allow-modals" srcDoc={src} style={{display:"block",border:0,width:"100%",height:"calc(100vh - 150px)",minHeight:520}}/>
  {pending&&<dialog ref={dialog} onCancel={e=>{e.preventDefault();if(!sending)finish(false)}} style={{border:"1px solid #d9e4ec",borderRadius:14,color:"#18355c",maxWidth:460}}>
   <form onSubmit={submit}><h3>确认提交共享记录</h3>
    <p>{pending.entry.date}　{pending.entry.kind}</p>
    <p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:220,overflow:"auto"}}>{pending.entry.text}</p>
    {pending.entry.due&&<p>复查日 {pending.entry.due}</p>}
    <input type="password" name="confirmCode" required autoComplete="off" placeholder="输入看板确认密码" autoFocus/>
    <button type="button" disabled={sending} onClick={()=>finish(false)}>取消</button>
    <button disabled={sending}>{sending?"正在提交":"确认提交"}</button>
   </form>
  </dialog>}
 </>
}

