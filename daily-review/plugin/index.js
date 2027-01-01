import {openStore} from './store.mjs';
export default {
 id:'daily-review', name:'Daily Review',
 register(api){
  let store;
  for(const op of ['page','list','preview','save']){
   api.registerGatewayMethod('daily-review.'+op,({params,respond,client,hasCurrentClientAuthority})=>{
    const scopes=client?.connect?.scopes;
    if(client?.invalidated||client?.internal?.syntheticClient||client?.connect?.client?.id!=='openclaw-control-ui'||
       !Array.isArray(scopes)||!scopes.includes('operator.admin')||hasCurrentClientAuthority?.()===false)
      return respond(false,undefined,{code:'INVALID_REQUEST',message:'Administrator access required'});
    if(op==='page')return respond(true,{allowed:true});
    const author=client.authenticatedUserProfile?.profileId || null;
    try {
     store??=openStore(api.pluginConfig.directory);
     respond(true,store[op](params,author));
    }catch{respond(false,undefined,{code:'UNAVAILABLE',message:'Review data unavailable'})}
   },{scope:'operator.admin'});
  }
 }
};
