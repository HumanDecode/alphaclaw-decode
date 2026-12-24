import { h } from "preact";
import { useEffect, useState } from "preact/hooks";
import htm from "htm";
import { authFetch, fetchCronJobs } from "../../../lib/api.js";
const html = htm.bind(h);

export function Subscriptions({agent}) {
  const [data,setData]=useState(null);
  const [order,setOrder]=useState([]);
  const [notice,setNotice]=useState("");
  const [pins,setPins]=useState("Checking scheduled jobs…");
  const [busy,setBusy]=useState(false);
  const url="/api/codex/subscriptions?agentId="+encodeURIComponent(agent);
  async function load(save=false) {
    setBusy(true);
    try {
      const response=await authFetch(url,save ? {method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({order:order.filter(Boolean)})} : {});
      if (!response.ok) throw Error();
      const result=await response.json();
      setData(result);
      setOrder(result.order);
      setNotice(save ? "Order saved. Runtime selection not verified." :
        result.order.some(id=>!result.choices.some(p=>p.id===id)) ? "Existing order includes unavailable profiles." : "");
    } catch { setNotice("Could not verify subscription settings."); }
    finally {setBusy(false);}
  }
  useEffect(()=>{
    load();
    fetchCronJobs().then(({jobs})=>{
      const matches=jobs.filter(j=>(j.agentId||"main")===agent &&
        /@openai:/.test(j.payload?.model||j.model||""));
      setPins(matches.length ? "Pinned jobs may override priority: "+matches.map(j=>j.name||j.id).join(", ") : "");
    }).catch(()=>setPins("Scheduled overrides not verified."));
  },[agent]);
  return html`<section class="rounded-lg border border-border p-4 space-y-2 text-sm text-body">
    <strong>OpenAI subscriptions</strong>
    ${data && !data.choices.length && html`<p>No accounts allowed. Check the agent allowlist and connected accounts.</p>`}
    ${data?.choices.length > 0 && ["Primary","Backup"].map((label,i)=>html`
      <label class="block">${label}
        <select class="bg-field p-2 rounded ml-2" disabled=${busy} value=${order[i]||""}
          onChange=${e=>{const next=[...order];next[i]=e.target.value;setOrder(next);}}>
          <option value="">${i ? "None" : "Select account"}</option>
          ${data.choices.map(p=>html`<option value=${p.id} disabled=${p.id===order[1-i]}>${p.email} · ${p.status}</option>`)}
        </select>
      </label>`)}
    ${data?.choices.length>0 && html`<button class="ac-btn-primary px-3 py-2 rounded" disabled=${busy||!order[0]||order.length>2}
      onClick=${()=>load(true)}>Save subscription order</button>`}
    <p role="status">${notice}</p><p class="text-xs text-fg-muted">${pins}</p>
  </section>`;
}
