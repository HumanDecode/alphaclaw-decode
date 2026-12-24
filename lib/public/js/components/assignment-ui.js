import {h} from "preact";
import {useState} from "preact/hooks";
import htm from "htm";
import {catalog,companies,demo,billing} from "./assignment-demo.mjs";
const html=htm.bind(h), db=()=>demo(localStorage);
function picker(label,items,value,change){return html`<label class="block p-2">${label} <select class="rounded bg-field p-2" value=${value} onChange=${e=>change(e.target.value)}>${items.map(x=>html`<option selected=${value===x}>${x}</option>`)}</select></label>`}
const title="Routing preview · browser-only dummy data";
export function Demo({agent}){
 const [p,P]=useState(db().get(agent).active||"OpenAI"),[revision,R]=useState(0);
 const manager=!agent,c=companies[agent];
 const [company,C]=useState("Human Decode"),[type,T]=useState("OAuth");
 if(!manager&&!c)return html`<p>${title}: no fixtures for this agent. Use main or luxo.</p>`;
 const s=db().get(agent),rows=db().list(manager?company:c,p);
 return html`<section class="rounded-lg border border-border p-4 space-y-2"><strong>${title}</strong>
 <p>No login, runtime activation or automatic API fallback.</p>
 ${manager?picker("Company",Object.values(companies),company,C):html`<p>${agent} · ${c} · Active: ${s.active?s.choices[s.active].id+" · "+s.choices[s.active].m:"None"}</p>`}
 ${picker("Provider",Object.keys(catalog),p,v=>{P(v);T(catalog[v].types[0])})}
 ${manager?html`${picker("Credential type",catalog[p].types,type,T)}
 <ul>${rows.map(x=>html`<li>${x.id} · ${billing(x.type)}</li>`)}</ul>
 <button class="ac-btn-primary p-2" onClick=${()=>{db().add(company,p,type);R(revision+1)}}>Add named demo credential</button>`:
 html`<${Choice} key=${agent+p} rows=${rows} p=${p} saved=${s.choices[p]} submit=${(m,id)=>{db().save(agent,p,m,id);R(revision+1)}}/>`}</section>`
}
function Choice({p,rows,saved,submit}){const [m,M]=useState(saved?.m||catalog[p].models[0]),[id,I]=useState(saved?.id||rows[0].id);
return html`<div>${picker("Model",catalog[p].models,m,M)}${picker("Named credential",rows.map(x=>x.id),id,I)}<p>${billing(rows.find(x=>x.id===id).type)}</p><button class="ac-btn-primary p-2" onClick=${()=>submit(m,id)}>Save active demo assignment</button></div>`}
