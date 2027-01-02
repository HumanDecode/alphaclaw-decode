import {openStore} from './store.mjs';
export default {
 id:'daily-review', name:'Daily Review',
 register(api){
  let store,sandbox;
  for(const op of ['page','list','preview','save','reset']){
   api.registerGatewayMethod('daily-review.'+op,({params,respond,client,hasCurrentClientAuthority})=>{
    const scopes=client?.connect?.scopes;
    if(client?.invalidated||client?.internal?.syntheticClient||client?.connect?.client?.id!=='openclaw-control-ui'||
       !Array.isArray(scopes)||!scopes.includes('operator.admin')||hasCurrentClientAuthority?.()===false)
      return respond(false,undefined,{code:'INVALID_REQUEST',message:'Administrator access required'});
    const qa=Object.hasOwn(params||{},'fixture');
    if(qa&&(params.fixture!=='dr2-sandbox'||process.env.RAILWAY_ENVIRONMENT_ID!=='8fdba460-45c5-46f4-a103-57bcd981289a'))
     return respond(false,undefined,{code:'INVALID_REQUEST',message:'Invalid sandbox'});
    if(op==='page')return respond(true,{allowed:true,fixture:qa});
    if(op==='reset'){
     if(!qa)return respond(false,undefined,{code:'INVALID_REQUEST',message:'Sandbox only'});
     sandbox?.close();sandbox=undefined;
     return respond(true,{cleared:true});
    }
    const author=client.authenticatedUserProfile?.profileId || null;
    try {
     if(qa){
      sandbox??=openStore(api.pluginConfig.directory,true);
      return respond(true,sandbox[op](params,author));
     }
     store??=openStore(api.pluginConfig.directory);
     respond(true,store[op](params,author));
    }catch{respond(false,undefined,{code:'UNAVAILABLE',message:'Review data unavailable'})}
   },{scope:'operator.admin'});
  }
 }
};
