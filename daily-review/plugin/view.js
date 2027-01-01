const label='Daily Review';
function mount(root,{host,signal}){
 const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e};
 const page=el('section','dr-page');root.replaceChildren(page);
 let rows=[],idx=0,renderId=0,dirty=false,timer,busy=false,alive=true;
 const drafts=new Map();
 const call=(method,args={})=>host.request('daily-review.'+method,args);
 function button(title,action,cls=''){
  const b=el('button',cls,title);b.type='button';b.onclick=action;return b
 }
 function load(){
  page.replaceChildren(el('p','dr-note','Loading daily review…'));
  call('page').then(p=>{if(!p?.allowed)throw Error('Denied');return call('list')}).then(data=>{
   if(!alive)return;
   sections=data.sections;day=data.day;
   select(0);
  }).catch(()=>{if(alive)page.replaceChildren(el('p','dr-note','Could not load this review.'),button('Retry',load))})
 }
 const names={linkedin:'LinkedIn',newsletters:'Newsletters',industry:'Industry'};
 const remembered=new Map();
 let sections=[],day,selected=0;
 const stamp=t=>t?t.slice(0,10)+' · '+t.slice(11,16)+' UTC':'Unknown';
 function select(i){
  selected=i;rows=sections[i].items;
  idx=remembered.get(i)??Math.max(0,rows.findIndex(x=>!x.verdict));
  draw();page.scrollTop=0
 }
 function draw(){
  const n=++renderId,row=rows[idx],section=sections[selected];
  const current=()=>alive&&renderId===n;
  remembered.set(selected,idx);
  clearTimeout(timer);dirty=false;busy=false;
  const head=el('header','dr-head'),brand=el('div'),count=el('span','dr-count'),meter=el('progress');
  const total=sections.reduce((t,x)=>t+x.items.length,0);
  meter.max=Math.max(total,1);meter.setAttribute('aria-label','Items reviewed');
  brand.append(el('small','dr-eyebrow','STAGING  /  '+day),el('h1','',label));head.append(brand,count);
  const tabs=el('nav','dr-tabs');tabs.setAttribute('aria-label','Review sections');
  sections.forEach((s,i)=>{
   const b=button('',()=>{if(i!==selected)select(i)});
   b.dataset.stream=s.stream;b.dataset.state=s.status;b.setAttribute('aria-pressed',String(i===selected));
   b.append(el('strong','',names[s.stream]),el('span','dr-tag',s.status),el('small','dr-tally'));
   tabs.append(b)
  });
  function totals(locked){
   let reviewed=0;
   sections.forEach((s,i)=>{
    const r=s.items.filter(it=>it.verdict).length;reviewed+=r;
    const b=tabs.children[i];b.disabled=locked;
    b.querySelector('.dr-tally').textContent=s.items.length?r+' / '+s.items.length:'—'
   });
   meter.value=reviewed;count.textContent=reviewed+' / '+total+' reviewed'
  }
  const info=el('div','dr-info');
  if(section.sample)info.append(el('strong','','Sample, not a shortlist'));
  info.append(el('span','','Covered through: '+stamp(section.through_utc)));
  if(section.scanned!=null)info.append(el('span','',section.scanned+' scanned'));
  const gaps=section.gaps.filter(g=>!section.sample||g!=='Sample, not a shortlist');
  if(gaps.length){
   const details=el('details','dr-gaps'),list=el('ul');
   details.append(el('summary','',gaps.length+' coverage '+(gaps.length===1?'note':'notes')));
   gaps.forEach(g=>list.append(el('li','',g)));details.append(list);info.append(details);
  }else info.append(el('span','',section.status==='complete'?'No gaps reported':'No gap details supplied'));
  if(!row){
   totals(false);
   const msg={complete:'No items in this completed report.',partial:'Partial report · coverage incomplete.',missing:'Missing report · file not received.',failed:'Collection failed · coverage unknown.',invalid:'Invalid report · file rejected.',disabled:'Collection disabled.'};
   const box=el('article','dr-empty');box.append(el('h2','',names[section.stream]),el('p','',msg[section.status]),button('Refresh reports',load,'dr-next'));
   page.replaceChildren(head,meter,tabs,info,box);return
  }
  const card=el('article','dr-card'),figure=el('div','dr-reading'),content=el('div','dr-content');
  const top=el('div','dr-row'),link=el('a','','Original ↗');
  top.append(el('span','',names[section.stream]+' · '+(idx+1)+' of '+rows.length));
  if(row.url&&row.url_status==='direct'){link.href=row.url;link.target='_blank';link.rel='noopener noreferrer';link.referrerPolicy='no-referrer';top.append(link)}
  else top.append(el('span','dr-unavailable','Original link unavailable'));
  const dates={received:'Received',estimated:'Estimated',updated:'Updated',exact:'Published',day:'Published'};
  const when=row.published_utc?(dates[row.published_precision]||'Date')+' '+(row.published_utc.length===10?row.published_utc:stamp(row.published_utc)):'Date unknown';
  const who=[row.author,row.publisher].filter(Boolean).join(' · ');
  const kinds={announcement:'Announcement',observed_result:'Observed result',opinion:'Opinion',rumor:'Rumor',unclassified:'Not classified'};
  const meta=el('div','dr-byline',who+' · '+when);
  const mark=el('div','dr-kind',kinds[row.kind]+(row.sponsored?' · Sponsored':'')+' · '+({original_opened:'Original opened',secondary_only:'Secondary source',not_checked:'Not checked'})[row.verification]);
  const media=row.media[0];
  const heading=el('h2','',row.title);
  const description=el('p','dr-summary',row.finding);
  const context=el('div','dr-context');
  if(row.finding!==row.title)context.append(description);
  if(row.body){
   const words=el('details','dr-body');
   words.append(el('summary','',row.body_status==='complete'?'Read full post':'Read captured text'),el('p','',row.body));context.append(words)
  }
  for(const [key,title] of [['counter','Counterpoint'],['why','Why it matters'],['question','Question']]){
   if(row[key]){const p=el('p');p.append(el('b','',title+' · '),document.createTextNode(row[key]));context.append(p)}
  }
  if(media){
   figure.classList.add('dr-media');
   figure.append(el('small','dr-note','Loading preview…'));
   const unavailable=()=>figure.replaceChildren(el('span','dr-note','Preview unavailable'));
   call('preview',{id:row.id}).then(({src})=>{
    if(!current())return;
    if(!src?.startsWith('data:image/jpeg;base64,'))throw Error();
    const img=el('img');img.alt=media.alt||'Saved preview';img.onerror=unavailable;img.src=src;figure.replaceChildren(img)
   }).catch(()=>{if(current())unavailable()});
   content.append(top,meta,heading,mark,context);
  }else{
   figure.append(top,meta,heading,mark,context);
   content.append(el('h2','dr-prompt','Worth following up?'));
  }
  const buttons=el('div','dr-choices'),reason=el('textarea'),status=el('div','dr-status'),actions=el('div','dr-actions');
  const reasonLabel=el('label','dr-label','Reason · optional');
  reason.rows=2;reason.maxLength=2000;reason.placeholder='Type or dictate a reason…';
  reason.value=drafts.get(row.id)??row.reason??'';reasonLabel.append(reason);
  status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const prev=button('← Back',()=>move(idx-1)),next=button('',()=>move((idx+1)%rows.length),'dr-next');
  const jump=button('Next unanswered',()=>{for(let i=1;i<=rows.length;i++){let k=(idx+i)%rows.length;if(!rows[k].verdict)return move(k)}});
  const nav=el('nav','dr-nav');nav.append(prev,jump,next);
  const choice={};let verdict=row.verdict,conflict=false;
  for(const value of ['yes','no','maybe']){
   const b=button(value[0].toUpperCase()+value.slice(1),()=>{verdict=value;dirty=true;save()},'dr-'+value);
   choice[value]=b;buttons.append(b)
  }
  function controls(){
   const done=rows.filter(r=>r.verdict).length;
   for(const [v,b] of Object.entries(choice)){b.disabled=busy||conflict;b.setAttribute('aria-pressed',String(v===verdict))}
   const locked=busy||conflict||(dirty&&!!verdict);
   totals(locked);prev.disabled=locked||idx===0;next.disabled=locked;
   jump.disabled=locked;jump.hidden=done===rows.length||(!row.verdict&&done===rows.length-1);
   updateStrip();next.textContent=(row.verdict?'Next':'Skip')+(idx===rows.length-1?' · first ↻':' →');
  }
  function move(k){
   if(k===idx||busy||conflict||k<0||k>=rows.length)return;
   if(dirty&&verdict)return;
   idx=k;draw();page.scrollTop=0
  }
  function message(s,error=false){status.textContent=s;status.classList.toggle('dr-error',error);actions.replaceChildren();controls()}
  async function save(){
   clearTimeout(timer);if(!current()||busy||!verdict||conflict)return;
   busy=true;const value=reason.value;
   message('Saving…');
   try{
    const result=await call('save',{id:row.id,verdict,reason:value,revision:row.revision});
    if(!current())return;
    busy=false;
    if(result.error==='conflict'){
     conflict=true;message('Changed elsewhere. Your draft has not been saved.',true);
     actions.append(button('Use saved answer',()=>{Object.assign(row,result.current);drafts.delete(row.id);draw()}),
       button('Keep my edit',()=>{Object.assign(row,result.current);conflict=false;save()}));return
    }
    if(!result.current)throw Error();
    Object.assign(row,result.current);
    if(reason.value!==value){dirty=true;save();return}
    dirty=false;drafts.delete(row.id);message('Saved ✓');
   }catch{
    if(!current())return;
    busy=false;dirty=true;message('Not saved. Check your connection and retry.',true);
    actions.append(button('Retry',save),button('Discard edit',()=>{drafts.delete(row.id);draw()}))
   }
  }
  reason.oninput=()=>{
   drafts.set(row.id,reason.value);dirty=true;clearTimeout(timer);
   if(conflict||busy)return;
   if(verdict){message('Saving…');timer=setTimeout(save,420)}
   else message('Choose an answer to save this note.')
  };
  reason.onchange=()=>{if(dirty&&verdict&&!busy&&!conflict)save()};
  content.append(buttons,reasonLabel,status,actions,nav);card.append(figure,content);
  const strip=el('div','dr-strip');strip.setAttribute('aria-label','Go to item');
  rows.forEach((item,i)=>{
   const b=button(String(i+1),()=>move(i));b.title='Item '+(i+1);b.setAttribute('aria-label',b.title);
   if(idx===i)b.setAttribute('aria-current','step');
   strip.append(b)
  });
  page.replaceChildren(head,meter,tabs,info,card,strip);
  const updateStrip=()=>[...strip.children].forEach((b,i)=>{
   b.dataset.done=String(!!rows[i].verdict);b.disabled=busy||conflict||(dirty&&!!verdict)
  });

  message(row.verdict?'Saved ✓':reason.value?'Choose an answer to save this note.':'Unanswered · skip leaves it open');
 }
 function warn(e){if(busy||dirty){e.preventDefault();e.returnValue=''}}
 window.addEventListener('beforeunload',warn);
 const dispose=()=>{alive=false;clearTimeout(timer);window.removeEventListener('beforeunload',warn)};
 signal.addEventListener('abort',dispose,{once:true});load();
 return {dispose}
}
export default {id:'daily-review',activate(host){
 const p=host.ui.registerPage({id:'review',label,mount});
 const nav=host.ui.registerNavigation({id:'review',label,page:{id:'review'},icon:'📋',defaultVisible:true,order:15});
 return ()=>{nav();p()}
}};
