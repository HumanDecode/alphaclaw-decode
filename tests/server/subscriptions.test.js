const {accounts,addLogin,validate,update}=require("../../lib/server/subscriptions");
const { DatabaseSync }=require("node:sqlite");
const fs=require("node:fs");
const path=require("node:path");
const os=require("node:os");
const login=(id)=>({email:id+"@example.org",accountId:id,access:"private",refresh:"private",expires:Date.now()+60000});
it("adds a second account, reconnects only that identity, and redacts credentials",()=>{
 const d={profiles:{}};
 const a=addLogin(d,login("a")),b=addLogin(d,login("b"));
 expect(a).not.toBe(b);
 expect(addLogin(d,{...login("b"),refresh:"new"})).toBe(b);
 expect(d.profiles[a].refresh).toBe("private");
 expect(JSON.stringify(accounts(d))).not.toContain("private");
 expect(()=>addLogin(d,{...login("a"),email:"other@example.org"})).toThrow();
});
it("rejects unapproved, missing, duplicate and API profiles",()=>{
 const d={profiles:{key:{type:"api_key",provider:"openai"}}};
 const a=addLogin(d,login("a")),b=addLogin(d,login("b"));
 const check=(agent,ids)=>validate(agent,ids,accounts(d));
 vi.stubEnv("ALPHACLAW_SUBSCRIPTION_ALLOWLIST",JSON.stringify({one:["a@example.org"],two:["a@example.org","b@example.org"]}));
 try {
  check("two",[b,a]);
  for(const ids of [[b],[a,a],["key"],[],["missing"]]) expect(()=>check("one",ids)).toThrow();
  expect(()=>check("unknown",[a])).toThrow();
 } finally { vi.unstubAllEnvs(); }
});
it("preserves unrelated state, including on rollback",()=>{
 const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"sub-")),"mock.sqlite");
 const db=new DatabaseSync(file);
 db.exec("CREATE TABLE auth_profile_state(state_key TEXT PRIMARY KEY,state_json TEXT,updated_at INTEGER)");
 update(file,"order",s=>{s.extra=1;s.order={other:["x"]};});
 update(file,"order",s=>{s.order.openai=["a"];});
 expect(()=>update(file,"order",s=>{s.extra=2;throw Error("stop");})).toThrow();
 expect(JSON.parse(db.prepare("SELECT state_json FROM auth_profile_state").get().state_json)).toMatchObject({extra:1,order:{other:["x"],openai:["a"]}});
 db.close();
});
