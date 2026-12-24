const { DatabaseSync } = require("node:sqlite");
const { randomUUID } = require("node:crypto");

function emailOf(p) {
  try {
    const claims = JSON.parse(Buffer.from(p.access.split(".")[1], "base64url"));
    return claims["https://api.openai.com/profile"]?.email || p.email || "";
  } catch { return p.email || ""; }
}
function accounts(store) {
  return Object.entries(store.profiles || {}).flatMap(([id,p]) => {
    if (p.provider !== "openai" || p.type !== "oauth" || !p.accountId) return [];
    const email = emailOf(p);
    return [{id, email, plan:p.chatgptPlanType || "Unknown plan",
      status: !p.refresh || !p.access ? "Reconnect" : p.expires <= Date.now() ? "Refresh due" : "Connected"}];
  });
}
function addLogin(store, login) {
  if (!login.accountId) throw Error("Missing account identity");
  const matches = Object.entries(store.profiles).filter(([,p]) =>
    p.provider === "openai" && p.type === "oauth" && p.accountId === login.accountId);
  if (matches.length > 1) throw Error("Ambiguous login");
  const id = matches[0]?.[0] || "openai:" + randomUUID();
  const email = emailOf(login);
  if (!email || (matches.length && emailOf(matches[0][1]) !== email))
    throw Error("Cannot confirm account email");
  store.profiles[id] = {...store.profiles[id], ...login, email, type:"oauth",provider:"openai"};
  return id;
}
function eligible(agent, p) {
  const policy = JSON.parse(process.env.ALPHACLAW_SUBSCRIPTION_ALLOWLIST || "{}");
  const allowed = Object.hasOwn(policy,agent) ? policy[agent] : [];
  return p.status !== "Reconnect" && !!p.email && Array.isArray(allowed) && allowed.includes(p.email);
}
function validate(agent, ids, choices) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 2 ||
    new Set(ids).size !== ids.length || !ids.every(id => choices.some(p =>
      p.id === id && eligible(agent,p)))) throw Error("Invalid subscription order");
}
// Edit only the selected document under a write lock. Never rewrite credentials on order changes.
function update(file, kind, change) {
  const db = new DatabaseSync(file, {open:true});
  try {
    db.exec("BEGIN IMMEDIATE");
    const [table,key,col] = kind === "login" ?
      ["auth_profile_store","store_key","store_json"] :
      ["auth_profile_state","state_key","state_json"];
    const row = db.prepare("SELECT "+col+" AS doc FROM "+table+" WHERE "+key+"=?").get("primary");
    const doc = row ? JSON.parse(row.doc) : {version:1, ...(kind === "login" ? {profiles:{}} : {})};
    change(doc);
    db.prepare("INSERT INTO "+table+" ("+key+","+col+",updated_at) VALUES (?,?,?) ON CONFLICT("+key+") DO UPDATE SET "+col+"=excluded."+col+",updated_at=excluded.updated_at")
      .run("primary",JSON.stringify(doc),Date.now());
    db.exec("COMMIT");
  } finally { db.close(); }
}
module.exports={accounts,addLogin,eligible,validate,update};
