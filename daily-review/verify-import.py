import os,sys,json,shutil,hashlib,runpy,subprocess,tempfile
from pathlib import Path
stage='8fdba460-45c5-46f4-a103-57bcd981289a'
os.environ['RAILWAY_ENVIRONMENT_ID']=stage
ingest=runpy.run_path('import.py')['ingest']
expected='f7ec3307ec79d2d8e42d99175a6869612e0cbdc6642d619b452affee038f73f4'
def hash_bytes(b):return hashlib.sha256(b).hexdigest()
bundle=Path(sys.argv[1]).read_bytes()
assert hash_bytes(bundle)==expected
with tempfile.TemporaryDirectory() as tmp:
 data=Path(tmp).resolve()/'data'
 base=data/'.daily-review-0103'
 dest=data/'.daily-review-private'
 src=data/'.openclaw/.daily-review-private/bundle.json'
 src.parent.mkdir(parents=True)
 (data/'.openclaw/.gitignore').write_text('/.daily-review-private/\n')
 shutil.copytree('sample',base/'sample')
 db=base/'sample/feedback.sqlite'
 def probe(mode):
  code="""import {openStore} from './plugin/store.mjs';
  const s=openStore(process.argv[1]),mode=process.argv[2];
  try{
   const a=s.list().sections;
   const all=a.flatMap(x=>x.items);
   if(mode==='seed'){
    if(!s.save({id:'linkedin:demo',verdict:'maybe',reason:'test',revision:null},'test').current)throw Error()
   }else if(mode==='fallback'){
    if(all.length!==3||all[0].reason!=='test')throw Error()
   }else{
    if(a.map(x=>x.items.length).join()!=='15,15,12'||all.some(x=>x.verdict||x.reason))throw Error()
    if(all.filter(i=>i.media.length&&s.preview({id:i.id}).src.startsWith('data:image/jpeg')).length!==9)throw Error()
    if(!s.save({id:'linkedin:demo',verdict:'yes',revision:null},'test').error)throw Error()
   }
  }finally{s.close()}"""
  res=subprocess.run(['node','--input-type=module','-e',code,str(base/'sample'),mode],capture_output=True)
  assert res.returncode==0,mode
 probe('seed')
 initial=hash_bytes(db.read_bytes())
 def reject(pin=expected):
  try:ingest(data,pin)
  except Exception:pass
  else:raise AssertionError('accepted')
  assert not dest.exists() and src.exists() and not (base/'private.enabled').exists()
  probe('fallback')
 src.write_bytes(bundle+b' ')
 reject()
 src.unlink();src.symlink_to(Path(sys.argv[1]).resolve());reject();src.unlink()
 for change in ['size','sha256','name']:
  obj=json.loads(bundle);rec=obj['manifest'][0];rec[change]=0 if change=='size' else '../unknown'
  src.write_text(json.dumps(obj));reject(hash_bytes(src.read_bytes()))
 src.write_bytes(bundle)
 for root in (data.parent,data,data/'.openclaw',src.parent):
  f=root/'.git';f.touch();reject();f.unlink()
 os.environ['RAILWAY_ENVIRONMENT_ID']='other';reject();os.environ['RAILWAY_ENVIRONMENT_ID']=stage
 ingest(data,expected)
 assert not src.exists()
 probe('private');ingest(data,expected);probe('private')
 assert hash_bytes(db.read_bytes())==initial
 print('PASS 10 rejection cases, fallback, private view 15/15/12, 9 images, repeat boot, unchanged feedback')
