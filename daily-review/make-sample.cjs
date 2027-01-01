const fs=require('fs');
const validate=require('./plugin/schema.cjs');
const day='2027-01-01';
function base(stream,owner,run,status,scanned){
 return {format:'daily-review/1',day,stream,owner,run_id:run,status,scanned,window_from:null,through_utc:null,archive:null,gaps:[],items:[]};
}
function item(report,key,store){
 return {id:report.stream+':'+key,beat:null,topic:null,kind:'unclassified',kind_note:null,verification:'not_checked',counter:null,why:null,question:null,author:null,url:null,url_status:'none',freshness:'unknown',body:null,body_status:'none',media:[],evidence:[],source_ref:{owner:report.owner,store,key},prior_id:null};
}
for(const [stream,owner,title] of [['linkedin','remy','A shorter launch checklist'],['newsletters','walle','Three ideas for a weekly digest'],['industry','edna','Testing a simpler onboarding flow']]){
 const r=base(stream,owner,'demo','complete',1);
 r.through_utc='2027-01-01T09:00:00Z';
 const i={...item(r,'demo','sample'),publisher:'Fictional example',author:'Sample author',title:'Synthetic sample: '+title,finding:'This is a test item for the review controls, not a collected report.',retrieved_utc:r.through_utc,published_utc:null,published_precision:'unknown',sponsored:false};
 if(stream==='linkedin')i.media.push({ref:'1.jpg',type:'image/jpeg',alt:'Synthetic blue swatch',limitation:'Test image, not a screenshot'});
 r.items.push(i);
 if(!validate(r))throw Error(JSON.stringify(validate.errors));
 fs.writeFileSync('sample/sources/'+stream+'.json',JSON.stringify(r));
}
