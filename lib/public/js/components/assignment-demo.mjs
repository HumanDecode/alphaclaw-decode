export const companies={main:"Human Decode",luxo:"Full Beaker"};
export const catalog={OpenAI:{types:["OAuth","API key"],models:["GPT-5","GPT-5 mini"]},Anthropic:{types:["Setup token","API key"],models:["Claude Sonnet","Claude Opus"]},Gemini:{types:["API key"],models:["Gemini Pro","Gemini Flash"]}};
export const billing=t=>t==="API key"?"Metered":"Subscription";
export const enabled=()=>location.hostname==="humandecode-edna-staging.up.railway.app";
export function demo(store){
 const read=(k,f)=>JSON.parse(store.getItem("hd-demo-v1:"+k)||JSON.stringify(f));
 const write=(k,v)=>store.setItem("hd-demo-v1:"+k,JSON.stringify(v));
 function list(c,p){return catalog[p].types.flatMap(t=>Array.from({length:read([c,p,t],2)},(_,i)=>({id:[c,p,t,i+1].join(" · "),type:t})))}
 function add(c,p,t){if(!Object.values(companies).includes(c)||!catalog[p]?.types.includes(t))throw Error("Invalid fixture");write([c,p,t],read([c,p,t],2)+1)}
 function get(a){return read("agent:"+a,{active:null,choices:{}})}
 function save(a,p,m,id){if(!companies[a]||!catalog[p]?.models.includes(m)||!list(companies[a],p).some(x=>x.id===id))throw Error("Invalid assignment");const s=get(a);s.active=p;s.choices[p]={m,id};write("agent:"+a,s)}
 return {list,add,get,save}
}
