
function mountTrends(node, rpc) {
const root=node.shadowRoot||node.attachShadow({mode:'open'})
let closed=false,seq=0,plan=false,week=null,memory={}
const html="<style>\n*{box-sizing:border-box}:host{margin:0;background:#f4f6f9;color:#162e43;font:14px/1.55 \"Microsoft YaHei\",sans-serif}header{background:#132d40;color:white;padding:16px 4%;display:flex;gap:28px;align-items:center}header strong{font:700 21px Arial}header span{color:#7ce1cb}main{max-width:1560px;padding:24px 3%;margin:auto}h1,h2,p{margin:0 0 8px}h1{font-size:26px}h2{font-size:18px}p,small{color:#61768a}button,input,select{font:inherit;border:1px solid #dce4ed;border-radius:8px;padding:8px 12px;background:white;color:inherit;max-width:100%}button{cursor:pointer}button:hover,.active{background:#e4f5f1;color:#006654;border-color:#6cbdaa}.bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:14px}.push{margin-left:auto}.grid{display:grid;grid-template-columns:1.15fr 1fr;gap:16px}section,article{background:white;border:1px solid #dfe6ed;border-radius:14px;padding:19px;min-width:0}.scroll{overflow:auto;max-height:660px}table{width:100%;border-collapse:collapse;text-align:left;font-variant-numeric:tabular-nums;white-space:nowrap}th,td{border-bottom:1px solid #edf1f5;padding:11px 6px}th{background:#f5f8fb;font-weight:500;color:#61768a;position:sticky;top:0}td button{padding:5px 8px;min-width:49px}td:first-child{font-weight:600}tr.pick{background:#f0faf8}small{display:block;font-weight:400}b,a{color:#00796b}a{text-decoration:none}.cards{display:flex;gap:10px;margin:16px 0}.cards div{flex:1;padding:12px;background:#f4f7fa;border-radius:10px}.cards strong{font-size:21px;display:block;margin-top:4px}.line{height:6px;background:#e8eff5;border-radius:8px;margin:7px 0 0;overflow:hidden}.line i{display:block;height:100%;background:#0b9686}.line.alt i{background:#567bcc}.item{display:grid;grid-template-columns:1fr 83px 83px;gap:14px;border-top:1px solid #e4ebf1;padding:15px 0}.title{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:12px;color:#54667b;margin-top:4px;word-break:break-word}#terms button{font-size:13px}#trend{padding:12px;background:#f5f8fb;border-radius:9px;margin-bottom:20px}svg{width:100%}footer{color:#687e91;margin-top:12px;font-size:12px}@media(max-width:1050px){.grid{grid-template-columns:1fr}.scroll{max-height:350px}}@media(max-width:550px){.item{grid-template-columns:1fr 60px 60px}.cards strong{font-size:16px}article,section{padding:10px}}\n:host{background:#f2f5f8;color:#182e40;font-family:\"Segoe UI\",\"Microsoft YaHei\",sans-serif}main{max-width:1650px;padding:23px 3.1%}header{padding:13px 3.1%;background:#112b39}h1{font-size:25px;margin:0 0 1px}header strong{letter-spacing:-1px}header strong:before{content:\"\";display:inline-block;vertical-align:middle;width:9px;height:19px;margin-right:10px;background:#51dfbd;transform:skew(-14deg)}#markets{display:grid;grid-template-columns:repeat(5,1fr);gap:12px;margin:3px 0 16px}.market{text-align:left;border-radius:12px;padding:13px 16px;box-shadow:0 2px 3px #18324704}.market .code{font-size:11px;border-radius:5px;letter-spacing:1px;padding:3px 6px;background:#ecf1f6;margin-right:8px;color:#40586f;font-weight:700}.market.active{background:#fff;border:1px solid #07957e;box-shadow:inset 0 3px #07957e}.market.active .code{color:white;background:#087666}.metric{font-size:24px;font-weight:650;letter-spacing:-.7px;font-variant-numeric:tabular-nums}.metric span{font-size:14px;font-weight:400;color:#678094;letter-spacing:0}.meter{height:4px;background:#e9eef3;border-radius:4px;margin:7px 0 3px}.meter div{height:100%;background:#7396b5;border-radius:4px}.active .meter div{background:#0e9e83}.market small{display:inline;float:right;line-height:36px}.grid{grid-template-columns:minmax(0,1.22fr) minmax(0,1fr)}article,section{padding:18px;border-radius:13px}td button{border:none;color:#203d54;padding:6px 7px;min-width:63px;font-weight:600;font-size:13px}td{padding:6px 3px}td:first-child{max-width:165px;white-space:normal;padding:9px 5px;font-size:13px}th{font-size:12px;color:#4e697f;text-align:center}th:first-child{text-align:left}td:not(:first-child){text-align:center}.delta{font-size:11px;color:#008367;display:block;font-weight:500}.down{color:#bd5e36}.muted{font-size:12px;color:#8795a4;font-weight:400}.scroll{max-height:590px}#count{font-size:12px}#terms{gap:5px;margin-bottom:8px}.cards div:first-child{background:#e5f6f1;color:#006f5e}.cards div{padding:12px 10px}.cards{margin:12px 0}.item{padding:10px 0}.title{font-size:12px}#trend{background:#f7f9fc;margin-bottom:12px}summary{color:#496981;cursor:pointer;font-size:12px}#week{font-weight:600}.heading{display:flex;align-items:center;justify-content:space-between;gap:5px}.heading small{font-size:11px;color:#357967}.market strong{font-weight:600}#markets button:hover{color:#0a6c5f;background:#f7fffd}@media(max-width:1150px){.grid{grid-template-columns:1fr}.scroll{max-height:360px}.market small{display:none}}@media(max-width:680px){main{padding:14px 10px}header{gap:8px}header small{display:none}#markets{gap:5px}.market{padding:9px 4px;text-align:center}.market .code{display:none}.metric,.metric span{font-size:13px}.bar{gap:6px}.grid{gap:10px}.push{margin-left:0}article,section{padding:12px}.cards strong{font-size:16px}td:first-child{min-width:106px;position:sticky;left:0;background:white;z-index:1}th{z-index:2}td button{min-width:54px;padding:4px}#q{width:100%}}\n#sort{font-size:13px;max-width:145px}#download{color:#086f60}#count{margin:0 0 10px}.heading small{font-size:12px}h2{font-size:17px}#matrix button:hover{background:#e3f3ef}td button.active{background:#cbefe7;color:#00594d}#matrix tr.pick{background:#eef8f6}.market small{font-size:14px}.muted{font-weight:400}#panel>p{font-size:12px;margin-top:8px}#panel .bar button{font-size:12px}#panel details p{max-height:160px;overflow:auto}#panel .item b{display:inline-block;background:#e5f6f0;width:19px;text-align:center;border-radius:4px;margin-right:5px}#markets .market .metric{margin-top:2px}#matrix button:focus-visible{outline:2px solid #08796a}#matrix td:first-child{overflow-wrap:anywhere}.market:focus-visible{outline:2px solid #08796a}#week{max-width:100%}#trend small{font-size:11px}.line i{min-width:0}#q{min-width:140px;flex:1}.grid{align-items:start}#panel{position:sticky;top:10px}#terms button.active{font-weight:600}footer{line-height:1.8}#markets{margin-bottom:12px}#markets .market{padding-top:10px;padding-bottom:10px}#panel .item{gap:9px}.title{margin-top:2px}.cards{gap:8px}.cards small{font-size:12px}#matrix td button{line-height:1.3}.scroll{scrollbar-width:thin}#count{display:flex;justify-content:space-between}#count span{color:#006d63}@media(max-width:680px){#count{display:block}#count span{display:block}#sort{max-width:100%}#panel .item{grid-template-columns:minmax(0,1fr) 60px 60px}}\n :host{display:block}main{padding:14px}th{background:#203c66;color:white}#manage{padding:10px;background:white;margin-bottom:12px;border-radius:8px}#manage input{margin:4px}#manage p{margin:5px}#state{color:#09806e}.delta{font-weight:500}button:disabled{opacity:.5;cursor:default}</style>\n<main><div class=bar><h2>Amazon　关键词趋势</h2><button id=live>在售产品</button><button id=plan>选品中</button><select id=week class=push></select><button id=reload>刷新</button><button id=download>导出本周 ↓</button></div>\n<details id=manage hidden><summary>维护关键词及选品方向</summary><p id=target></p><input id=word placeholder=\"输入一个新词\" maxlength=180><button id=add>加到当前词组</button> <button id=pause>停用当前词</button><div id=newplan><input id=idea placeholder=\"新选品方向\"><button id=create>新建方向并加入此词</button></div><p>同组产品共用词。新增词从下一次采集开始记录，停用保留历史。</p></details><p id=state></p><div id=markets></div><div class=grid><section><div class=heading><h2>产品 × 站点</h2><small>数字越小，排名越靠前</small></div><div class=bar><input type=search id=q placeholder=\"搜品名、ASIN 或词\" size=17><select id=shop><option value=\"\">全部店铺</option></select><select id=mode><option value=group>按词组</option><option value=all>逐个产品</option></select><select id=sort><option value=base>默认排序</option><option value=rank>本站排名优先</option><option value=up>本站上升最多</option><option value=miss>本站有未匹配词</option></select></div>\n<p id=count></p><div class=scroll><table><thead><tr><th>产品</th><th>法国</th><th>德国</th><th>英国</th><th>意大利</th><th>西班牙</th></tr></thead><tbody id=matrix></tbody></table></div><footer>数字为该产品已匹配词中的最佳排名，越小越靠前。点击单元格查看各词。<br>箭头为同一搜索词较上周的排名变化，缺少上周数据时不显示。</footer></section>\n<article id=panel></article></div><footer>来源 · Amazon Brand Analytics　|　同一个词在同一站点只保存一次。排名变化反映相对热度，不能换算成搜索次数。</footer></main>\n"
async function load(mutation){
 const current=++seq
 root.textContent='正在读取关键词趋势…'
 try{
 if(mutation)await rpc(mutation)
 const response=await rpc({action:'read',plan,week})
 if(closed||current!==seq)return
 root.innerHTML=html
 const bar=document.createElement('p')
 bar.id='syncStatus'
 bar.style.cssText='padding:10px 14px;background:#eaf3fa;color:#204569;border-radius:8px;white-space:pre-line'
 const states={SAVED:'已入库',REQUESTING:'申请中',IN_QUEUE:'排队中',IN_PROGRESS:'生成中',MISSING:'无任务',RETRY:'待重试',REVIEW:'需复核',CANCELLED:'已取消',FATAL:'失败',REUSE:'复用中',EMPTY:'无启用词'}
 bar.textContent=response.sync?.length?'最近完整周采集（周日起，更新时间为本地时间） · 全部周待复核 '+response.reviews+' 条\n'+response.sync.map(([c,d,state,time,n,issue])=>c+' '+d+' '+(states[state]||state)+(time?' '+new Date(time).toLocaleString('zh-CN'):'')+(issue?' '+issue+' ×'+n:'')+(time&&!['SAVED','EMPTY','REVIEW'].includes(state)&&Date.now()-Date.parse(time)>3600000?' 超过1小时未更新':'')).join('　｜　'):'未获取同步状态，请核对接口版本'
 root.querySelector('main').prepend(bar)

const [P,W,R,J,G,A,checked]=response.data,sites=['FR','DE','GB','IT','ES'],names=['法国','德国','英国','意大利','西班牙'], $=id=>root.getElementById(id),uniq=a=>[...new Set(a)],e=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),pct=x=>x==null?'—':(100*x).toFixed(2)+'%',num=x=>x?.toLocaleString('en-US')??'—';
const label=g=>['光学射击','干烧'].includes(g)?g:P.filter(x=>G[x[0]]===g).map(x=>x[1]).join(' / ')
let id=memory.id||P[0]?.[0],site=memory.site||'FR',term=memory.term;
const weeks=uniq(J.map(r=>r[1])).sort().reverse(),ready=(c,d)=>J.some(j=>j[0]===c&&j[1]===d),coverage=d=>sites.filter(c=>ready(c,d)).length,offset=(d,n)=>new Date(Date.parse(d)+86400000*n).toISOString().slice(0,10);
if(!weeks.length)weeks.push(response.sync?.[0]?.[1]||new Date().toISOString().slice(0,10))
for(let d of weeks)$('week').add(new Option(d+' 至 '+offset(d,6).slice(5)+'  ·  '+coverage(d)+' 站',d))
$('week').value=response.week||weeks.find(d=>coverage(d)===5)||weeks.slice().sort((a,b)=>coverage(b)-coverage(a))[0]
const prior=(c,t)=>R.find(r=>r[0]===c&&r[1]===offset($('week').value,-7)&&r[2]===t)?.[3]
function cell(i,c){
 let t=sorted(i,c)[0],v=rank(c,t),old=prior(c,t),change=old&&v?old-v:0
 return '<td><button data-i="'+e(i)+'" data-c="'+c+'" title="'+e(t)+'" class="'+(i===id&&site===c?'active':'')+'">'+(v?num(v):'<span class=muted>'+(ready(c,$('week').value)?(terms(i,c).some(z=>checked.some(x=>x[0]===c&&x[1]===z))?'未匹配':'待采集'):'缺周报')+'</span>')+(change?'<span class="delta '+(change<0?'down':'')+'">'+(change<0?'↓ ':'↑ ')+num(Math.abs(change))+'</span>':'')+'</button></td>'
}
$('markets').onclick=ev=>{let btn=ev.target.closest('button');if(btn){site=btn.dataset.c;term=null;draw()}}
const shops=v=>{const labels=(v||'').split(' · ').map(x=>x.trim()).filter(Boolean);return labels.length?labels:['未标注']}
for(let s of uniq(P.flatMap(r=>shops(r[2]))).filter(Boolean))$('shop').add(new Option(s))
const terms=(i,s)=>W.filter(r=>r[0]===i&&(!s||r[1]===s)).map(r=>r[2]),rank=(s,t)=>R.find(r=>r[0]===s&&r[1]===$('week').value&&r[2]===t)?.[3],sorted=(i,s)=>terms(i,s).sort((a,b)=>(rank(s,a)??1e10)-(rank(s,b)??1e10))
function draw(){
const d=$('week').value;
$('state').textContent=d?'匹配词数 / 已选词数 · 仅在对应周报完成后显示排名':'暂无周报，可先维护关注词'

$('markets').innerHTML=sites.map((c,i)=>{
const total=uniq(W.filter(x=>x[1]===c).map(x=>x[2])).length,matched=uniq(R.filter(x=>x[0]===c&&x[1]===d).map(x=>x[2])).length
return '<button class="market '+(site===c?'active':'')+'" data-c="'+c+'"><span class=code>'+c+'</span><strong>'+names[i]+'</strong><div class=metric><small>'+(ready(c,d)?Math.round(100*matched/total)+'%':'缺周报')+'</small>'+(ready(c,d)?matched:'—')+'<span> / '+total+'</span></div><div class=meter><div style="width:'+100*matched/total+'%"></div></div></button>'
}).join('')

let query=$('q').value.trim().toLowerCase(),list=P.filter(([i,n,s])=>(!$('shop').value||shops(s).includes($('shop').value))&&[n,G[i],...A[i],...terms(i)].some(x=>x.toLowerCase().includes(query)))
let grouping=$('mode').value==='group',total=list.length,all=list;
if(grouping)list=uniq(all.map(x=>G[x[0]])).map(g=>{let m=all.filter(x=>G[x[0]]===g);return [m[0][0],['光学射击','干烧'].includes(g)?g:m.map(x=>x[1]).join(' / '),m.length>1?m.length+' 款共用':m[0][2]]})
let order=$('sort').value
const best=i=>rank(site,sorted(i,site)[0])||1e9,change=i=>{let t=sorted(i,site)[0];return (prior(site,t)||-1e9)-best(i)}
if(order==='rank')list.sort((a,b)=>best(a[0])-best(b[0]))
if(order==='up')list=list.filter(x=>change(x[0])>0).sort((a,b)=>change(b[0])-change(a[0]))
if(order==='miss')list=list.filter(x=>ready(site,d)&&terms(x[0],site).some(t=>!rank(site,t)))
if(!list.some(x=>x[0]===id)){id=list[0]?.[0];term=null}
$('count').innerHTML=total+' 款产品 · '+uniq(all.map(x=>G[x[0]])).length+' 组 · '+uniq(W.filter(x=>list.some(y=>y[0]===x[0])).map(x=>x[1]+x[2])).length+' 个站点关键词<span>'+names[sites.indexOf(site)]+' · 显示 '+list.length+' 行</span>'
$('matrix').innerHTML=list.map(([i,n,s])=>'<tr class="'+(i===id?'pick':'')+'"><td>'+e(n)+'<small>'+e(s)+'</small></td>'+sites.map(c=>cell(i,c)).join('')+'</tr>').join('')
if(!id){$('target').textContent='先选择词组';$('pause').disabled=true;$('add').disabled=true;$('panel').textContent=order==='up'?'暂无可比较的上升记录。请选择有连续两周数据的站点或切回默认排序。':'没有符合条件的产品，请调整筛选。';return}
let ts=sorted(id,site);if(!ts.includes(term))term=ts.find(t=>query&&t.includes(query))||ts[0]
const checkedNow=checked.some(x=>x[0]===site&&x[1]===term)
$('target').textContent=G[id]+' · '+names[sites.indexOf(site)]+' · '+(term||'尚未选词')
$('pause').disabled=!term
$('add').disabled=!id
let rows=R.filter(r=>r[0]===site&&r[2]===term&&r[1]===$('week').value),hist=R.filter(r=>r[0]===site&&r[2]===term&&r[4]===1&&r[1]<=$('week').value).slice(-52)
let head='<h2>'+e(list.find(x=>x[0]===id)[1])+'　·　'+names[sites.indexOf(site)]+'</h2><div class=bar id=terms>'+ts.map((t,k)=>'<button data-k="'+k+'" class="'+(term===t?'active':'')+'">'+e(t)+'　'+num(rank(site,t))+'</button>').join('')+'</div>'
{const ns=all.filter(x=>grouping?G[x[0]]===G[id]:x[0]===id).map(x=>x[1]+' · '+A[x[0]].join(' / '));head+='<details><summary>查看关联产品（'+ns.length+'）</summary><p>'+ns.map(e).join('、')+'</p></details>'}
if(site==='FR'&&G[id].startsWith('汽修'))head+='<p>汽修与管道检查用途。机械专项词较少上榜。</p>'
if(site==='FR'&&G[id].startsWith('QS12'))head+='<p>太阳能词反映户外需求，圆顶词仅作外形参考。</p>'
if(site==='FR'&&G[id].startsWith('室内'))head+='<p>室内市场大词与迷你机型词分开查看。</p>'
if(site==='FR'&&G[id]==='60PSI皮筏艇充气泵')head+='<p>gonfleur electrique 是泛词，含车胎泵。看桨板泵请优先查看 gonfleur electrique paddle。</p>'
if(G[id]==='电子围栏'&&site!=='FR')head+='<p>仅跟踪无线电子围栏。实体围栏与宠物定位器已排除。</p>'
if(G[id]==='雪鞋'&&site==='GB')head+='<p>排除以雪地靴、防滑鞋爪为主的搜索结果。</p>'
if(!rows.length){$('panel').innerHTML=head+'<p>'+(!ts.length?'待选词 · 尚未关联此站点的关键词':J.some(j=>j[0]===site&&j[1]===$('week').value)?(checkedNow?'周报中未匹配该词':'该词在本周尚未采集'):'该站点当周报告尚未入库，选词排名待验证')+'</p>';return}
const sum=k=>rows.length===3&&rows.every(r=>r[k]!=null)?pct(rows.reduce((a,r)=>a+r[k],0)):'—'
let chart='仅有 1 周数据，暂无法比较趋势。'
if(hist.length>1){
const vs=hist.map(r=>r[3]),min=Math.min(...vs),max=Math.max(...vs),points=hist.map((r,j)=>[50+j*360/(hist.length-1),29+43*(r[3]-min)/(max-min||1)])
chart='<svg viewBox="0 0 460 105"><path d="M50 28 H410 M50 52 H410 M50 75 H410" stroke="#dce6ed" stroke-dasharray="4 4"/>'+points.map(([x,y],j)=>{let r=hist[j],last=points[j-1],link=last&&offset(hist[j-1][1],7)===r[1]?'<path d="M'+last.join(' ')+' L'+x+' '+y+'" stroke="#0e9983" stroke-width="2.5"/>':'';return link+'<circle cx="'+x+'" cy="'+y+'" r="5" stroke="white" stroke-width="2" fill="#008477"/><g text-anchor="middle" fill="#34516b" font-size="11"><text y="'+(y-10)+'" x="'+x+'" font-weight="600">'+num(r[3])+'</text><text x="'+x+'" y="96">'+(hist.length>26?(j%8===0?r[1].slice(5):''):hist.length>5?(j%3===0?r[1].slice(5):''):r[1].replaceAll('-','.'))+'</text></g>'}).join('')+'</svg>'}
$('panel').innerHTML=head+'<div class=cards>'+[['搜索频率排名',num(rows[0][3])],['前三点击占比',sum(6)],['前三转化份额',sum(7)]].map(([k,v])=>'<div><small>'+k+'</small><strong>'+v+'</strong></div>').join('')+'</div><div id=trend>排名走势 · 近 52 周，缺周断开<small>'+chart+'</small></div><h2>点击量前三商品</h2>'+rows.map(r=>'<div class=item><div><b>'+r[4]+'　</b><a target=_blank rel=noopener href="https://www.amazon.'+(site==='GB'?'co.uk':site.toLowerCase())+'/dp/'+encodeURIComponent(r[5])+'">'+e(r[5])+' ↗</a><div class=title title="'+e(r[8])+'">'+e(r[8]||'暂无商品名')+'</div></div>'+[6,7].map(k=>'<div><small>'+(k===6?'点击占比':'转化份额')+'</small>'+pct(r[k])+'<div class="line '+(k===7?'alt':'')+'"><i style="width:'+100*r[k]+'%"></i></div></div>').join('')+'</div>').join('')+'<small>转化份额为该商品占该词全部转化的比例。</small>'
}
$('matrix').onclick=ev=>{let b=ev.target.closest('button');if(b){id=b.dataset.i;if(site!==b.dataset.c)$('sort').value='base';site=b.dataset.c;term=null;draw();if(innerWidth<=1050)$('panel').scrollIntoView({behavior:'smooth'})}}
$('panel').onclick=ev=>{let b=ev.target.closest('button');if(b){term=sorted(id,site)[+b.dataset.k];draw()}}
let beforeFilter;for(let k of ['mode','shop','sort'])$(k).oninput=()=>{if(k==='sort'){if(['miss','up'].includes($('sort').value))beforeFilter??=id;else if(beforeFilter){id=beforeFilter;beforeFilter=null;term=null}}draw();root.querySelector('.scroll').scrollTop=0}
$('download').onclick=()=>{
let seen=new Set(),data=[['周起始日','词组','站点','关键词','本周排名','上周排名','排名提升','点击第1名 ASIN','点击占比','转化份额','点击第2名 ASIN','点击占比','转化份额','点击第3名 ASIN','点击占比','转化份额']]
for(let [i,c,t] of W){
let key=JSON.stringify([G[i],c,t]);if(seen.has(key))continue;seen.add(key)
let v=rank(c,t),o=prior(c,t),d=$('week').value,rows=R.filter(x=>x[0]===c&&x[1]===d&&x[2]===t)
data.push([d,label(G[i]),c,t,v||(ready(c,d)?(checked.some(x=>x[0]===c&&x[1]===t)?'未匹配':'待采集'):'缺周报'),o||'',o&&v?o-v:'',...[1,2,3].flatMap(k=>{let r=rows.find(x=>x[4]===k);return r?[r[5],pct(r[6]),pct(r[7])]:['','','']})])}
let a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+data.map(r=>r.map(x=>'"'+String(x).replace(/^[=+@-]/,"’$&").replaceAll('"','""')+'"').join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));a.download='ABA五站_'+$('week').value+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)
};
$('q').oninput=()=>{let query=$('q').value.trim().toLowerCase(),match=W.find(x=>x[2]===query);if(match){id=match[0];site=match[1];term=match[2]}else term=null;draw()};draw()

$('manage').hidden=!response.edit
$('newplan').hidden=!plan
$(plan?'plan':'live').classList.add('active')
if(plan){$('shop').hidden=true;$('mode').hidden=true}
$('live').onclick=()=>{plan=false;week=null;memory={};load()}
$('plan').onclick=()=>{plan=true;week=null;memory={};load()}
const keep=()=>{memory={site,id,term}}
$('week').onchange=()=>{keep();week=$('week').value;load()}
$('reload').onclick=()=>{keep();week=null;load()}
function change(action){
 const group=action==='plan'?$('idea').value.trim():G[id]
 const word=action==='pause'?term:$('word').value.trim().toLowerCase()
 if(!word||!group){$('state').textContent='请填写关键词和对应方向';return}
 if(action==='pause'&&!window.confirm('本组所有产品将停用 '+site+' 的 '+word+'，保留原有历史。'))return
 keep()
 memory.term=word
 load({action,site,term:word,group,plan})
}
$('add').onclick=()=>change('add')
$('pause').onclick=()=>change('pause')
$('create').onclick=()=>change('plan')
 }catch(error){
 if(closed||current!==seq)return
 root.textContent='关键词趋势操作失败 · '+error.message+' '
 const btn=document.createElement('button');btn.textContent='重新读取';btn.onclick=()=>load();root.append(btn)
 }
}
load()
return ()=>{closed=true;root.replaceChildren()}
}


export { mountTrends }
