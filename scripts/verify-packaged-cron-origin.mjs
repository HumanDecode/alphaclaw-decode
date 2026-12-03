import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
const require=createRequire(import.meta.url);
const dist=path.join(require('../lib/server/openclaw-doctor-preflight.js').findOpenclawPackage().dir,'dist');
const file=fs.readdirSync(dist).find(x=>/^cron-creator-authority-grant-.*\.mjs$/.test(x));
if(!file)throw new Error('Packaged authority module not found');
// Export aliases are specific to the pinned 12.1 artifact; fail closed if they change.
const {i:scope,p:mint,m:provenance,g:revoke}=await import(pathToFileURL(path.join(dist,file)));
let checks=0;
for(const channel of ['slack','telegram']){
let current=true;const s=scope('fixture-'+channel,{kind:'external',channel},{source:'channel-owner',isCurrent:()=>current},undefined,{version:1,channel,accountId:'fixture',senderId:'owner'});const g=mint(s);assert.deepEqual(provenance(g,s.runId).callerOrigin,{kind:'external',channel});checks++;assert.equal(provenance(g,'wrong-run'),undefined);checks++;current=false;assert.equal(provenance(g,s.runId),undefined);checks++;current=true;revoke(s);assert.equal(provenance(g,s.runId),undefined);checks++;
}
const u=scope('unknown');const g=mint(u);assert.equal(provenance(g,u.runId).callerOrigin,undefined);checks++;revoke(u);
console.log(JSON.stringify({checks,passed:true,scope:'packaged creator provenance, cross-run refusal and owner/scope revocation; not end-to-end scheduling'}));
