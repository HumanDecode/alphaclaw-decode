const fs=require("node:fs"),crypto=require("node:crypto");
const url="/api/models/preview-accounts", origin="https://humandecode-edna-staging.up.railway.app";
const types={OpenAI:["OAuth","API key"],Anthropic:["Setup token","API key"],Gemini:["API key"]};
const models={OpenAI:["GPT-5","GPT-5 mini"],Anthropic:["Claude Sonnet","Claude Opus"],Gemini:["Gemini Pro","Gemini Flash"]};
const companies={main:"Human Decode",luxo:"Full Beaker"};
module.exports=app=>{
 if(process.env.RAILWAY_SERVICE_ID!=="b07ee013-f0ce-4327-9338-a5238c6fa003"||process.env.RAILWAY_ENVIRONMENT_ID!=="8fdba460-45c5-46f4-a103-57bcd981289a")return;
 const dir="/dev/shm/hd-models-preview-v1", file=dir+"/accounts";
 const load=()=>{
 if(fs.statfsSync("/dev/shm").type!==0x01021994)throw Error();
 fs.mkdirSync(dir,{mode:0o700,recursive:true});
 const st=fs.lstatSync(dir);if(!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077))throw Error();
 try{return JSON.parse(fs.readFileSync(file,"utf8"))}catch(e){if(e.code==="ENOENT")return {accounts:[],pairs:{}};throw e}
 };
 const view=s=>({accounts:s.accounts.map(({id,name,company,provider,type})=>({id,name,company,provider,type,billing:type==="API key"?"Metered":"Subscription"})),pairs:s.pairs,build:process.env.RAILWAY_GIT_COMMIT_SHA||"server-accounts-v1"});
 app.all(url,(req,res)=>{
 res.set("Cache-Control","no-store");
 if(!process.env.SETUP_PASSWORD||req.hostname!==new URL(origin).hostname)return res.sendStatus(403);
 try{
 const s=load();if(req.method==="GET")return res.json(view(s));
 if(req.method!=="POST"||req.get("origin")!==origin||!req.is("application/json"))return res.sendStatus(403);
 const {action,id,name,company,provider,type,secret,agent,primary,secondary,first,second}=req.body;
 if(action==="add"){
 if(!Object.values(companies).includes(company)||!Object.hasOwn(types,provider)||!types[provider].includes(type)||typeof name!=="string"||!name.trim()||name.length>80||typeof secret!=="string"||!secret.trim()||secret.length>32768)return res.sendStatus(400);
 s.accounts.push({id:crypto.randomUUID(),name:name.trim(),company,provider,type,secret});
 }else if(action==="remove"){
 if(!s.accounts.some(x=>x.id===id))return res.sendStatus(404);
 s.accounts=s.accounts.filter(x=>x.id!==id);for(const [k,v] of Object.entries(s.pairs))if(v.first===id||v.second===id)delete s.pairs[k];
 }else if(action==="assign"){
 const match=(model,id)=>s.accounts.find(a=>a.id===id&&a.company===companies[agent]&&models[a.provider].includes(model));
 const a=match(primary,first),b=match(secondary,second);
 if(!Object.hasOwn(companies,agent)||!a||!b||a.provider===b.provider)return res.sendStatus(400);
 s.pairs[agent]={primary,secondary,first,second};
 }else return res.sendStatus(400);
 const tmp=dir+"/"+crypto.randomUUID();try{fs.writeFileSync(tmp,JSON.stringify(s),{flag:"wx",mode:0o600});fs.renameSync(tmp,file)}finally{fs.rmSync(tmp,{force:true})}
 return res.json(view(s));
 }catch{return res.sendStatus(503)}
 });
};
