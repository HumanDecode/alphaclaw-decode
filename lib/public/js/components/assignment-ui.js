import {h} from "preact";
import {useEffect,useState} from "preact/hooks";
import htm from "htm";
import {catalog,companies,providerOf} from "./assignment-demo.mjs";
const html=htm.bind(h),url="/api/models/preview-accounts";
async function api(data){const r=await fetch(url,{cache:"no-store",...(data?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)}:{})});if(!r.ok)throw Error();return r.json()}
function pick(label,items,value,set){return html`<label class="block p-2">${label} <select value=${value} onChange=${e=>set(e.target.value)}>${items.map(([v,t])=>html`<option value=${v} selected=${value===v}>${t}</option>`)}</select></label>`}
const opts=a=>a.map(v=>[v,v]);
export function Demo({agent}){
 const [s,S]=useState(null),[notice,N]=useState(""),[p,P]=useState("OpenAI"),[t,T]=useState("OAuth"),[c,C]=useState("Human Decode"),[v,V]=useState({});
 useEffect(()=>{let active=true;api().then(x=>{if(active){S(x);V(x.pairs[agent]||{})}}).catch(()=>N("Account service unavailable."));return()=>{active=false}},[agent]);
 async function save(payload){try{S(await api(payload));N("Saved.")}catch{N("Not saved. Check the selections or reload.")}}
 if(!s)return html`<p>${notice||"Loading accounts…"}</p>`;
 const rows=s.accounts,modelList=Object.values(catalog).flatMap(x=>x.models);
 const field=(k,val)=>V({...v,[k]:val});
 return html`<section class="p-4 space-y-3"><strong>Named provider accounts</strong><p>Temporary staging · Build ${s.build}. No provider calls or automatic fallback.</p>
 ${!agent?html`<form autocomplete="off" onSubmit=${e=>{e.preventDefault();const f=e.currentTarget,payload={action:"add",provider:p,type:t,company:c,name:f.elements.accountName.value,secret:f.elements.credential.value};f.elements.credential.value="";save(payload)}}>
 ${pick("Provider",opts(Object.keys(catalog)),p,x=>{P(x);T(catalog[x].types[0])})}
 ${pick("Credential type",opts(catalog[p].types),t,T)}${pick("Company",opts(Object.values(companies)),c,C)}
 <label>Account name <input required maxlength="80" name="accountName"/></label>
 <label>Credential <input required type="password" autocomplete="new-password" name="credential"/></label>
 <button>Add account</button></form>
 ${rows.map(x=>html`<p>${x.provider} · ${x.name} · ${x.company} · ${x.type} · ${x.billing} <button onClick=${()=>save({action:"remove",id:x.id})}>Remove</button></p>`)}`:
 !companies[agent]?html`<p>No company mapping for this agent.</p>`:html`<p>${agent} · ${companies[agent]}</p>
 ${["primary","secondary"].map((k,i)=>{const id=i?"second":"first";return html`<div>${pick(k+" model",[["","Choose model"],...opts(modelList.filter(m=>!i||providerOf(m)!==providerOf(v.primary)))],v[k]||"",x=>V({...v,[k]:x,[id]:"",...(!i&&providerOf(x)===providerOf(v.secondary)?{secondary:"",second:""}:{})}))}
 ${pick("Named account",[["","Choose account"],...rows.filter(a=>a.company===companies[agent]&&a.provider===providerOf(v[k])).map(a=>[a.id,a.name+" · "+a.company+" · "+a.billing])],v[id]||"",x=>field(id,x))}</div>`})}
 <button onClick=${()=>save({action:"assign",agent,...v})}>Save assignments</button>`}
 <p role="status">${notice}</p></section>`
}
