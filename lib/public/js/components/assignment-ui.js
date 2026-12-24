import {h} from "preact";
import {useState} from "preact/hooks";
import htm from "htm";
import {catalog,companies,demo,billing,providerOf,savePair} from "./assignment-demo.mjs";
const html=htm.bind(h), db=()=>demo(localStorage);
function picker(label,items,value,change){return html`<label class="block p-2">${label} <select class="rounded bg-field p-2" value=${value} onChange=${e=>change(e.target.value)}>${items.map(x=>html`<option selected=${value===x}>${x}</option>`)}</select></label>`}
const title="Routing preview · browser-only dummy data";
export function Demo({agent}){
 const [p,P]=useState(db().get(agent).active||"OpenAI"),[revision,R]=useState(0);
 const manager=!agent,c=companies[agent];
 const [company,C]=useState("Human Decode"),[type,T]=useState("OAuth");
 if(!manager&&!c)return html`<p>${title}: no fixtures for this agent. Use main or luxo.</p>`;
 if(!manager)return html`<${Pair} key=${agent} agent=${agent}/>`;
 const s=db().get(agent),rows=db().list(manager?company:c,p);
 return html`<section class="rounded-lg border border-border p-4 space-y-2"><strong>${title}</strong>
 <p>No login, runtime activation or automatic API fallback.</p>
 ${manager?picker("Company",Object.values(companies),company,C):html`<p>${agent} · ${c} · Active: ${s.active?s.choices[s.active].id+" · "+s.choices[s.active].m:"None"}</p>`}
 ${picker("Provider",Object.keys(catalog),p,v=>{P(v);T(catalog[v].types[0])})}
 ${picker("Credential type",catalog[p].types,type,T)}
 <ul>${rows.map(x=>html`<li>${x.id} · ${billing(x.type)}</li>`)}</ul>
 <button class="ac-btn-primary p-2" onClick=${()=>{db().add(company,p,type);R(revision+1)}}>Add named demo credential</button> </section>`
}

function Pair({agent}){
 const s=db().get(agent),c=companies[agent],models=Object.values(catalog).flatMap(x=>x.models);
 const [m,M]=useState(s.primary||s.choices[s.active]?.m||models[0]),[b,B]=useState(s.secondary||""),[ids,I]=useState(Object.fromEntries(Object.keys(catalog).map(p=>[p,s.choices[p]?.id||db().list(c,p)[0].id]))),[notice,N]=useState("");
 return html`<section class="rounded border p-4"><strong>${title}</strong><p>${agent} · ${c} · Active preview: ${s.primary||s.choices[s.active]?.m||"None"}</p>
 ${picker("Primary model",models,m,v=>{M(v);if(providerOf(v)===providerOf(b))B("");N("")})}
 ${picker("Secondary model (optional)",["None",...models.filter(x=>providerOf(x)!==providerOf(m))],b||"None",v=>{B(v==="None"?"":v);N("")})}
 ${Object.keys(catalog).map(p=>{const rows=db().list(c,p),labels=rows.map(x=>x.id+" · "+billing(x.type));return picker(p+" account",labels,labels[rows.findIndex(x=>x.id===ids[p])],v=>{I({...ids,[p]:rows[labels.indexOf(v)].id});N("")})})}
 <button class="ac-btn-primary p-2" onClick=${()=>{savePair(localStorage,agent,m,b,ids);N("Demo assignments saved.")}}>Save demo assignments</button>
 <p>${notice} Browser only. No provider calls or automatic fallback.</p></section>`
}
