import plugin from './plugin/index.js';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,cpSync} from 'node:fs';
import {tmpdir} from 'node:os';
const directory=mkdtempSync(tmpdir()+'/review-');
cpSync('sample',directory,{recursive:true});
function boot(){
 const calls={};
 plugin.register({pluginConfig:{directory},registerGatewayMethod(k,fn,o){assert.equal(o.scope,'operator.admin');calls[k]=fn}});
 return (op,scope,params={})=>{
  let ret;
  calls['daily-review.'+op]({params,client:scope?{connect:{client:{id:'openclaw-control-ui'},scopes:[scope]},authenticatedUserProfile:{profileId:'session'}}:null,respond:(ok,result,error)=>ret={ok,result,error}});
  return ret;
 };
}
const call=boot(),admin='operator.admin',id='linkedin:demo';
for(const op of ['page','list','preview','save']){
 for(const scope of [null,'operator.read'])assert.equal(call(op,scope,{id,scopes:[admin],author:'spoof'}).error.code,'INVALID_REQUEST');
}
assert(call('page',admin).result.allowed);
assert.deepEqual(call('list',admin).result.sections.map(s=>s.items.length),[1,1,1]);
assert(call('preview',admin,{id}).result.src.startsWith('data:image/jpeg;base64,'));
assert(call('save',admin,{id,verdict:'maybe',reason:'test',author:'spoof',revision:null}).ok);
assert.equal(boot()('list',admin).result.sections[0].items[0].reason,'test');
const db=new DatabaseSync(directory+'/feedback.sqlite',{readOnly:true});
assert.equal(db.prepare('select author from feedback').get().author,'session');
console.log('4 methods × 3 access states; reopen and author passed');
