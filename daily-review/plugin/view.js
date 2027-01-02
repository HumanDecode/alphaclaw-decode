const names={linkedin:'LinkedIn',newsletters:'Newsletter',industry:'Industry'};
const fixture='dr2-sandbox';
const el=(tag,cls='',text='')=>{
 const n=document.createElement(tag);n.className=cls;n.textContent=text;return n
};
function button(text,fn,cls=''){
 const b=el('button',cls,text);b.type='button';b.onclick=fn;return b
}
const byline=i=>[...new Set([i.author,i.publisher].filter(Boolean))].join(' · ');
const topics=[
 /\b(growth|b2b|demand gen\w*|pipeline|acquisition|conversion|marketing|gtm|go.to.market|revenue|seo)\b/i,
 /\b(automation|workflows?|agents?|ai|llms?|openclaw|anthropic|openai|claude)\b/i,
 /\b(founders?|leadership|linkedin|positioning|distribution|experiments?|benchmarks?)\b/i
];
function features(i){
 const words=[i.title,i.topic,i.finding,i.why,i.body?.slice(0,500)].join(' ');
 const matches=topics.map(re=>re.test(words));
 const signals=matches.flatMap((yes,n)=>yes?['interest:'+n]:[]);
 for(const key of ['author','publisher','topic','beat'])if(i[key])signals.push(key+':'+String(i[key]).trim().toLowerCase());
 return {signals,base:matches.reduce((v,m,n)=>v+(m?[6,5,3][n]:0),0)+
  ({demand_gen:4,workarounds:3,thought_leadership:2,ai_news:2}[i.beat]||0)+
  (i.kind==='observed_result'?3:i.kind==='rumor'?-3:0)+(i.verification==='original_opened'?1:0)+
  (i.freshness==='new'?2:0)-(i.sponsored?5:0)}
}
export function rank(sections){
 const rows=sections.flatMap(s=>s.items.map((item,index)=>({item,stream:s.stream,sample:s.sample,index,...features(item)})));
 const votes=new Map();
 for(const r of rows){
  const vote=r.item.verdict==='yes'?1:r.item.verdict==='no'?-1:0;
  for(const k of r.signals)votes.set(k,(votes.get(k)||0)+vote)
 }
 for(const r of rows){
  const own=r.item.verdict==='yes'?1:r.item.verdict==='no'?-1:0;
  const affinity=r.signals.reduce((sum,k)=>sum+Math.sign(votes.get(k)-own)*(k.startsWith('interest:')?1:3),0);
  r.score=r.base+Math.max(-6,Math.min(6,affinity))
 }
 return rows.sort((a,b)=>b.score-a.score||a.index-b.index||a.item.id.localeCompare(b.item.id))
}
// Keep a permutation, never story text, identifiers, comments or votes.
function ordered(data){
 const ranked=rank(data.sections),ids=data.sections.flatMap(s=>s.items.map(i=>i.id));
 let hash=0;for(const c of JSON.stringify(ids))hash=(Math.imul(hash,31)+c.charCodeAt(0))>>>0;
 const key='dr2:'+data.day+':'+hash;
 try{
  const old=JSON.parse(sessionStorage.getItem(key));
  const map=new Map(ranked.map(r=>[r.item.id,r]));
  if(Array.isArray(old)&&old.length===ids.length&&new Set(old).size===ids.length&&old.every(i=>Number.isInteger(i)&&ids[i]))
   return old.map(i=>map.get(ids[i]));
  sessionStorage.setItem(key,JSON.stringify(ranked.map(r=>ids.indexOf(r.item.id))))
 }catch{}
 return ranked
}
function mount(root,{host,signal}){
 const page=el('section','dr2'),params=new URLSearchParams(window.location.search);
 const qa=params.get('drqa');
 const call=(op,p={})=>host.request('daily-review.'+op,qa===null?p:{...p,fixture:qa});
 let alive=true,dialog,rows=[],observer;
 const pending=new Set(),timers=new Set();
 root.replaceChildren(page);
 const warn=e=>{if(pending.size){e.preventDefault();e.returnValue=''}};
 window.addEventListener('beforeunload',warn);
 function dispose(){
  alive=false;observer?.disconnect();for(const t of timers)clearTimeout(t);
  window.removeEventListener('beforeunload',warn);dialog?.close()
 }
 signal.addEventListener('abort',dispose,{once:true});
 const count=el('span','dr-count'),progress=el('progress');
 progress.setAttribute('aria-label','Rated stories');
 function totals(){
  const n=rows.filter(r=>['yes','no'].includes(r.item.verdict)).length;
  count.textContent=n+' / '+rows.length+' rated';progress.max=rows.length||1;progress.value=n
 }
 function image(item){
  const box=el('div','dr-image'),img=el('img');
  img.alt=item.media[0].alt||'Saved story image';box.append(img);
  const failed=()=>box.replaceChildren(el('small','','Preview unavailable'));
  img.onerror=failed;
  box.fetchPreview=async()=>{
   if(box.started)return;box.started=true;
   try{
    const {src}=await call('preview',{id:item.id});
    if(!src?.startsWith('data:image/jpeg;base64,'))throw Error();
    if(alive)img.src=src
   }catch{failed()}
  };
  if(observer)observer.observe(box);else box.fetchPreview();
  return box
 }
 function detail(r,trigger,picture){
  if(dialog)return;
  const i=r.item,top=page.scrollTop;
  const d=dialog=el('dialog','dr-detail'),body=el('div','dr-story');
  const back=button('← Back',()=>d.close(),'dr-back');
  d.setAttribute('aria-label','Story details');
  d.onclose=()=>{
   d.remove();dialog=null;
   if(alive){trigger.focus({preventScroll:true});page.scrollTop=top}
  };
  const bar=el('div','dr-bar');bar.append(back,el('small','',names[r.stream]));
  const link=el('a','','Original source ↗');
  if(i.url&&i.url_status==='direct'){
   link.href=i.url;link.rel='noopener noreferrer';link.target='_blank';link.referrerPolicy='no-referrer';bar.append(link)
  }else bar.append(el('small','','Original link unavailable'));
  body.append(el('h2','',i.title),el('p','dr-meta',[byline(i),i.published_utc?.slice(0,10)].filter(Boolean).join(' · ')));
  if(picture){const large=image(i);large.fetchPreview();body.append(large)}
  const used=new Set([i.title]);
  for(const [value,k] of [[i.finding,''],[i.body,i.body_status==='complete'?'':'Captured text'],[i.why,'Why it matters'],[i.counter,'Counterpoint'],[i.question,'Question'],[i.kind_note,'Source note']]){
   if(!value||used.has(value))continue;
   used.add(value);if(k)body.append(el('h3','',k));body.append(el('p','',value))
  }
  if(!i.body)body.append(el('small','',i.url?'Summary only. Open the original for more.':'This is all the text captured.'));
  d.append(bar,body);page.append(d);d.showModal();back.focus({preventScroll:true})
 }
 function card(r){
  const i=r.item,article=el('article','dr-item'),read=button('',()=>detail(r,read,picture),'dr-open');
  article.dataset.stream=r.stream;
  const top=el('span','dr-meta'),picture=i.media.length?image(i):null;
  top.append(el('span','dr-tag',names[r.stream]),el('span','dr-by',byline(i)));
  const snippet=[i.finding,i.body,i.why].find(t=>t&&t!==i.title);
  read.append(top,el('span','dr-title',i.title));
  if(snippet)read.append(el('span','dr-snippet',snippet.slice(0,420)));
  if(r.sample||i.sponsored||i.kind==='rumor')read.append(el('small','dr-note',[r.sample?'Sample, not a shortlist':'',i.sponsored?'Sponsored':'',i.kind==='rumor'?'Unconfirmed':''].filter(Boolean).join(' · ')));
  if(picture)read.append(picture);
  const controls=el('div','dr-controls'),comment=el('textarea'),status=el('small','dr-status'),actions=el('div','dr-actions');
  const note=button('',()=>{
   comment.hidden=!comment.hidden;note.setAttribute('aria-expanded',String(!comment.hidden));
   if(!comment.hidden)comment.focus()
  },'dr-comment');
  comment.rows=3;comment.maxLength=2000;comment.hidden=true;comment.value=i.reason||'';
  comment.placeholder='Type or dictate a comment…';comment.setAttribute('aria-label','Optional comment');
  note.setAttribute('aria-expanded','false');status.setAttribute('role','status');
  const buttons={};
  let choice=i.verdict,timer,inFlight=false,conflict=false;
  for(const v of ['yes','no']){
   buttons[v]=button(v==='yes'?'✓ Yes':'✕ No',()=>{choice=v;save()},'dr-'+v);
   controls.append(buttons[v])
  }
  function show(msg,error=false){
   for(const [v,b] of Object.entries(buttons)){
    b.setAttribute('aria-pressed',String(v===choice));b.disabled=conflict
   }
   note.textContent=comment.value.trim()?'Comment •':'Comment';
   status.textContent=msg;status.classList.toggle('dr-error',error);actions.replaceChildren()
  }
  function clear(){clearTimeout(timer);timers.delete(timer)}
  function revert(){
   choice=i.verdict;comment.value=i.reason||'';conflict=false;pending.delete(i.id);totals();
   show(choice==='maybe'?'Previous response kept':choice?'Saved':'')
  }
  async function save(){
   clear();if(!alive||conflict)return;
   if(!['yes','no'].includes(choice)){
    if(comment.value.trim()!==(i.reason||'')){pending.add(i.id);show('Choose Yes or No to save this comment.')}
    else revert();
    return
   }
   pending.add(i.id);show('Saving…');if(inFlight)return;
   const verdict=choice,reason=comment.value;
   inFlight=true;
   try{
    const ret=await call('save',{id:i.id,verdict,reason,revision:i.revision});
    inFlight=false;if(!alive)return;
    if(ret.error==='conflict'){
     conflict=true;show('Changed elsewhere. This edit is not saved.',true);
     actions.append(button('Use saved',()=>{Object.assign(i,ret.current);revert()}),
      button('Keep mine',()=>{Object.assign(i,ret.current);conflict=false;save()}));return
    }
    if(!ret.current)throw Error();
    Object.assign(i,ret.current);totals();
    if(choice!==verdict||comment.value!==reason)return save();
    pending.delete(i.id);show('Saved')
   }catch{
    inFlight=false;if(!alive)return;
    show('Not saved. Check your connection.',true);
    actions.append(button('Retry',save),button('Discard edit',revert))
   }
  }
  comment.oninput=()=>{
   if(conflict)return;
   pending.add(i.id);clear();
   if(!['yes','no'].includes(choice))return save();
   show('Saving…');timer=setTimeout(save,350);timers.add(timer)
  };
  comment.onblur=()=>{if(pending.has(i.id)&&!conflict)save()};
  controls.append(note);article.append(read,controls,comment,status,actions);revert();return article
 }
 async function load(){
  page.replaceChildren(el('p','','Loading stories…'));
  try{
   if(qa!==null&&qa!==fixture)throw Error();
   const access=await call('page');if(!access.allowed||!!access.fixture!==(qa!==null))throw Error();
   const data=await call('list');if(!alive)return;
   rows=ordered(data);totals();
   const head=el('header','dr-head'),title=el('div');
   title.append(el('small','dr-date',data.day),el('h1','','Daily Review'));
   head.append(title,count);
   const info=el('details','dr-info');
   info.append(el('summary','','For you · '+rows.length+' stories · Coverage & ranking'),
    el('p','','Ranked for growth, AI workflows and positioning, with source evidence and your ratings on related stories. Order stays fixed in this tab.'));
   for(const s of data.sections)info.append(el('p','',[names[s.stream],s.status,s.items.length+' stories',s.through_utc?'Through '+s.through_utc:'Coverage unknown',...s.gaps].join(' · ')));
   const list=el('div','dr-feed');
   if(typeof IntersectionObserver!=='undefined')observer=new IntersectionObserver(entries=>{
    for(const e of entries)if(e.isIntersecting){observer.unobserve(e.target);e.target.fetchPreview()}
   },{root:page,rootMargin:'500px'});
   page.replaceChildren(head,progress,info);
   if(qa)page.append(el('strong','','SANDBOX · Synthetic stories only'),button('Clear sandbox',async()=>{
    if(pending.size)return;
    const result=await call('reset');if(result.cleared){observer?.disconnect();load()}
   }));
   const gaps=data.sections.filter(s=>s.status!=='complete');
   if(gaps.length)page.append(el('small','dr-alert',gaps.map(s=>names[s.stream]+': '+s.status).join(' · ')));
   for(const r of rows)list.append(card(r));
   if(!rows.length)list.append(el('p','',gaps.length?'Coverage incomplete. See details above.':'No stories in this completed report.'));
   page.append(list)
  }catch{if(alive)page.replaceChildren(el('p','','Could not load this review.'),button('Retry',load))}
 }
 load();return {dispose}
}
export default {id:'daily-review',activate(host){
 const p=host.ui.registerPage({id:'review',label:'Daily Review',mount});
 const nav=host.ui.registerNavigation({id:'review',label:'Daily Review',page:{id:'review'},icon:'📋',defaultVisible:true,order:15});
 return ()=>{nav();p()}
}};
