import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import {mkdtempSync,cpSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import plugin from './plugin/index.js';
const manifest=JSON.parse(readFileSync('plugin/openclaw.plugin.json'));
const {default:view,rank}=await import('./plugin/'+manifest.controlUi.entry);
const {parseHTML}=createRequire(resolve(process.argv[2],'package.json'))('linkedom');
const {window,document}=parseHTML('<html><body></body></html>');
window.location={search:''};
const memory=new Map();
Object.assign(globalThis,{window,document,sessionStorage:{getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,v)}});
const data=mkdtempSync(tmpdir()+'/v2-'),directory=data+'/app/sample';
cpSync('sample',directory,{recursive:true});
if(process.argv[3]){
 const src=data+'/.daily-review-private/sources';mkdirSync(src,{recursive:true});
 for(const path of ['industry.json','newsletters.json','linkedin.json','sample-config.json','media'])
  cpSync(process.argv[3]+'/'+path,src+'/'+path,{recursive:true});
 writeFileSync(data+'/app/private.enabled','verified')
}
process.env.RAILWAY_ENVIRONMENT_ID='8fdba460-45c5-46f4-a103-57bcd981289a';
let routes={},mount,fail=false;
plugin.register({pluginConfig:{directory},registerGatewayMethod(k,h,o){assert.equal(o.scope,'operator.admin');routes[k]=h}});
const invoke=(key,p={},scopes=['operator.admin'])=>new Promise((res,rej)=>routes['daily-review.'+key]({params:p,client:{connect:{scopes,client:{id:'openclaw-control-ui'}},authenticatedUserProfile:{profileId:'qa'}},respond:(ok,v,e)=>ok?res(v):rej(Error(e.message))}));
const host={ui:{registerPage:p=>{mount=p.mount;return ()=>{}},registerNavigation:()=>()=>{}},request:async(k,p)=>{
 if(fail)throw Error('offline');return invoke(k.split('.')[1],p)
}};
view.activate(host);
const wait=(t=15)=>new Promise(r=>setTimeout(r,t));
async function tab(search=''){
 window.location.search=search;
 const root=document.createElement('main'),c=new AbortController();
 document.body.append(root);mount(root,{host,signal:c.signal});await wait();
 return {q:s=>root.querySelector(s),all:s=>[...root.querySelectorAll(s)],close:()=>{c.abort();root.remove()}}
}
const rankItems=[{id:'a',title:'Off topic'},{id:'b',title:'B2B growth and AI agents'}];
assert.equal(rank([{items:rankItems}])[0].item.id,'b');
const affinity=[{id:'1',author:'A'},{id:'2',author:'B'},{id:'3',author:'B',verdict:'yes'}];
assert.equal(rank([{items:affinity}])[0].item.id,'2');
const rows=(await invoke('list')).sections;
const expected=process.argv[3]?42:3;
const first=rank(rows)[0].item;
assert.equal(rank(rows).length,expected);
await invoke('save',{id:first.id,verdict:'maybe',reason:'historic',revision:null});
let a=await tab();
assert.equal(a.all('article').length,expected);assert.equal(a.all('img').length,expected===42?9:1);
assert(!a.q('.dr-maybe'));assert.equal(a.q('textarea').value,'historic');
const order=a.all('.dr-title').map(x=>x.textContent);
assert.deepEqual(order,rank(rows).map(r=>r.item.title));
const stale=await tab();
a.q('.dr-yes').click();await wait();
a.q('.dr-comment').click();const area=a.q('textarea');area.value='Travel <script>note</script>';area.oninput();await wait(475);
assert.equal(a.q('.dr-status').textContent,'Saved');
stale.q('.dr-no').click();await wait();assert.match(stale.q('.dr-status').textContent,/elsewhere/);stale.close();
a.close();a=await tab();
assert.equal(a.q('textarea').value,area.value);assert.equal(a.q('.dr-yes').getAttribute('aria-pressed'),'true');
assert.equal(a.all('.dr-no')[1].getAttribute('aria-pressed'),'false');
assert.deepEqual(a.all('.dr-title').map(x=>x.textContent),order);
window.HTMLElement.prototype.showModal=function(){this.open=true};
window.HTMLElement.prototype.close=function(){this.onclose()};
a.q('.dr2').scrollTop=427;a.all('.dr-open')[1].click();assert(a.q('dialog'));a.q('.dr2').scrollTop=2;
a.q('.dr-back').click();assert.equal(a.q('.dr2').scrollTop,427);assert(!a.q('dialog'));
fail=true;a.q('.dr-no').click();await wait();assert.match(a.q('.dr-status').textContent,/Not saved/);
fail=false;a.q('.dr-actions button').click();await wait();assert.equal(a.q('.dr-no').getAttribute('aria-pressed'),'true');
const db=new DatabaseSync(directory+'/feedback.sqlite',{readOnly:true});
const snapshot=()=>db.prepare('select * from feedback order by rowid').all();
const before=snapshot();assert.deepEqual(before.map(x=>x.verdict),['maybe','yes','yes','no']);
assert(before.every(x=>x.item_id===first.id));
await assert.rejects(invoke('reset'));await assert.rejects(invoke('reset',{fixture:'dr2-sandbox'},['operator.read']));
a.close();
const qa='?drqa=dr2-sandbox';a=await tab(qa);assert.equal(a.all('article').length,3);assert.match(a.q('strong').textContent,/SANDBOX/);
a.q('.dr-no').click();await wait();a.close();a=await tab(qa);
assert.equal(a.q('.dr-no').getAttribute('aria-pressed'),'true');
a.q('.dr2 > button').click();await wait();assert.match(a.q('.dr-count').textContent,/0 \/ 3/);
assert.deepEqual(snapshot(),before);
console.log('PASS',expected,'ranked / historic / retry / conflict / notes / reload / skipped / simulated Back / QA isolation + reset');
db.close();a.close();
