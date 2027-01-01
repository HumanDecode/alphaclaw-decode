import plugin from './plugin/index.js';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
const directory=mkdtempSync(tmpdir()+'/dr-');
mkdirSync(directory+'/sources');writeFileSync(directory+'/sources/sample-config.json','{}');
let methods={};
plugin.register({pluginConfig:{directory},registerGatewayMethod(n,f,opts){assert.equal(opts.scope,'operator.admin');methods[n]=f}});
for(const name of ['daily-review.list','daily-review.save','daily-review.preview']){
 const ui=scopes=>({connect:{client:{id:'openclaw-control-ui'},scopes}});
 function call(client,valid=true){
  let response;
  methods[name]({client,params:{author:'fake',scopes:['operator.admin']},hasCurrentClientAuthority:()=>valid,respond:(ok,result,error)=>response={ok,result,error}});
  return response;
 }
 for(const c of [undefined,ui(),ui(['operator.read']),ui('operator.admin'),{...ui(['operator.admin']),invalidated:true}]){
  assert.equal(call(c).error.code,'INVALID_REQUEST');
 }
 assert.equal(call(ui(['operator.admin']),false).error.code,'INVALID_REQUEST');
 const r=call(ui(['operator.admin']));assert(r.ok);if(name.endsWith('.list'))assert.equal(r.result.sections.length,3);else assert.equal(r.result.error,'invalid');
}
console.log('3 scoped methods passed: signed out, missing, read-only, malformed, revoked, admin');
