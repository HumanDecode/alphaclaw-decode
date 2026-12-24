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
export const providerOf=m=>Object.keys(catalog).find(p=>catalog[p].models.includes(m));
export function savePair(store,a,primary,secondary,ids){
 const db=demo(store),p=providerOf(primary),s=providerOf(secondary);
 if(!companies[a]||!p||(secondary&&(!s||s===p)))throw Error("Invalid model pair");
 const state=db.get(a);
 for(const [provider,id] of Object.entries(ids)){
 if(!catalog[provider]||!db.list(companies[a],provider).some(x=>x.id===id))throw Error("Invalid account");
 state.choices[provider]={id,m:provider===p?primary:provider===s?secondary:state.choices[provider]?.m||catalog[provider].models[0]};
 }
 if(!state.choices[p]||(s&&!state.choices[s]))throw Error("Missing account");
 store.setItem("hd-demo-v1:agent:"+a,JSON.stringify({...state,active:p,primary,secondary}));
}
