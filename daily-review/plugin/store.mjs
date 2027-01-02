import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync,realpathSync,lstatSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import validate from './schema.cjs';
const sources={linkedin:'remy',newsletters:'walle',industry:'edna'};
function read(root,name,limit=2000000){
 const path=join(root,name);
 if(realpathSync(path)!==path||!lstatSync(path).isFile()||lstatSync(path).size>limit)throw Error('Untrusted path');
 return readFileSync(path);
}
function safeLink(value,stream){
 if(value===null)return true;
 try{
  const u=new URL(value);
  return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.hostname.includes('.')&&
   !/(^|\.)(localhost|internal|local|mail\.google\.com)$|^[\d.]+$/i.test(u.hostname)&&
   ![...u.searchParams.keys()].some(k=>/^(utm_|token|access_token|key|signature|auth|redirect)/i.test(k))&&
   (stream!=='linkedin'||/^https:\/\/www\.linkedin\.com\/feed\/update\/urn:li:[a-zA-Z]+:\d+\/?$/.test(value))
 }catch{return false}
}
function report(root,stream,cfg){
 const empty=(status,msg)=>({stream,status,through_utc:null,gaps:[msg],items:[],scanned:null});
 try{
  const variants=readdirSync(root).map(name=>[name,/^([a-z]+)(?:-([1-9]\d*))?\.json$/.exec(name)])
   .filter(([,m])=>m?.[1]===stream).sort((a,b)=>Number(b[1][2]||1)-Number(a[1][2]||1));
  if(!variants.length)return empty('missing','No report file received.');
  const data=JSON.parse(read(root,variants[0][0]));
  if(!validate(data)||data.day!==cfg.day||data.stream!==stream||data.owner!==sources[stream])throw Error();
  const ids=new Set();
  for(const i of data.items){
   if(!i.id.startsWith(stream+':')||ids.has(i.id)||i.source_ref.owner!==data.owner||!safeLink(i.url,stream)||
     (i.url_status==='direct')!==!!i.url||i.media.some(m=>!/^\d+\.jpg$/.test(m.ref)||!cfg.checks[m.ref])||
     (stream==='newsletters'&&data.run_id===cfg.newsletterSample&&i.url!==null))throw Error();
   ids.add(i.id);
  }
  return {...data,sample:stream==='newsletters'&&data.run_id===cfg.newsletterSample};
 }catch{return empty('invalid','Report rejected. Check the latest JSON file and item IDs.')}
}
export function openStore(root,sandbox=false){
 root=realpathSync(root);
 const path=join(root,'feedback.sqlite');
 // Keep a single feedback DB. An import changes only the source directory.
 const marker=join(root,'..','private.enabled');
 const active=!sandbox&&process.env.RAILWAY_ENVIRONMENT_ID==='8fdba460-45c5-46f4-a103-57bcd981289a'
   && existsSync(marker)&&realpathSync(marker)===marker&&readFileSync(marker,'utf8')==='verified';
 const sourcesDir=active?join(root,'..','..','.daily-review-private','sources'):join(root,'sources');
 if(realpathSync(sourcesDir)!==sourcesDir)throw Error('Unsafe sources');
 root=sourcesDir;
 const cfg=JSON.parse(read(root,'sample-config.json'));
 if(existsSync(path)&&realpathSync(path)!==path)throw Error('Invalid feedback path');
 const db=new DatabaseSync(sandbox?':memory:':path);
 db.exec(`PRAGMA busy_timeout=2000;PRAGMA foreign_keys=ON;PRAGMA synchronous=FULL;
 CREATE TABLE IF NOT EXISTS feedback (
 format TEXT NOT NULL DEFAULT 'daily-review-feedback/1',feedback_id TEXT PRIMARY KEY NOT NULL,
 item_id TEXT NOT NULL,day TEXT NOT NULL,verdict TEXT NOT NULL CHECK(verdict IN ('yes','no','maybe')),
 reason TEXT,author TEXT,recorded_at TEXT NOT NULL,supersedes_id TEXT UNIQUE REFERENCES feedback(feedback_id));
 CREATE UNIQUE INDEX IF NOT EXISTS first_answer ON feedback(item_id) WHERE supersedes_id IS NULL;
 CREATE INDEX IF NOT EXISTS item_answers ON feedback(item_id);
 CREATE TRIGGER IF NOT EXISTS keep_history BEFORE DELETE ON feedback BEGIN SELECT RAISE(ABORT,'append-only');END;
 CREATE TRIGGER IF NOT EXISTS immutable_history BEFORE UPDATE ON feedback BEGIN SELECT RAISE(ABORT,'append-only');END;
 CREATE VIEW IF NOT EXISTS current_feedback AS SELECT * FROM feedback a WHERE NOT EXISTS(SELECT 1 FROM feedback b WHERE b.supersedes_id=a.feedback_id);`);
 const latest=db.prepare('SELECT feedback_id revision,verdict,reason,recorded_at saved FROM current_feedback WHERE item_id=?');
 const insert=db.prepare('INSERT INTO feedback(feedback_id,item_id,day,verdict,reason,recorded_at,supersedes_id,author) VALUES(?,?,?,?,?,?,?,?)');
 function list(){
  return {day:cfg.day,sections:Object.keys(sources).map(stream=>{
   const data=report(root,stream,cfg);
   data.items=data.items.map(i=>({...i,revision:null,verdict:null,reason:null,...latest.get(i.id)}));
   return data
  })};
 }
 function lookup(id){
  if(typeof id!=='string')return;
  const stream=id.split(':')[0];
  if(!Object.hasOwn(sources,stream))return;
  return report(root,stream,cfg).items.find(i=>i.id===id)
 }
 function preview({id}){
  const ref=lookup(id)?.media[0]?.ref;
  if(!ref)return {error:'invalid'};
  const b=read(root,'media/'+ref,650000);
  if(b.readUInt16BE()!==0xffd8||createHash('sha256').update(b).digest('hex')!==cfg.checks[ref])throw Error('Bad preview');
  return {src:'data:image/jpeg;base64,'+b.toString('base64')};
 }
 function save({id,verdict,reason='',revision},author){
  if(!['yes','no','maybe'].includes(verdict)||typeof reason!=='string'||reason.length>2000||
    !(revision===null||typeof revision==='string')||!lookup(id))return {error:'invalid'};
  const note=reason.trim()||null;
  db.exec('BEGIN IMMEDIATE');
  try{
   const prior=latest.get(id);
   if(prior?.verdict===verdict&&prior.reason===note){db.exec('COMMIT');return {current:prior}}
   if((prior?.revision??null)!==revision){db.exec('ROLLBACK');return {error:'conflict',current:prior}}
   insert.run('fb-'+randomUUID(),id,cfg.day,verdict,note,new Date().toISOString(),revision,author);
   const current=latest.get(id);db.exec('COMMIT');return {current};
  }catch(e){db.exec('ROLLBACK');throw e}
 }
 return {list,preview,save,close:()=>db.close()};
}
