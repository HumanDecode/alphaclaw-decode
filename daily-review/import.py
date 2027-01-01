import os,base64,hashlib,json,stat,tempfile
from pathlib import Path
def check(ok):
 if not ok:raise ValueError('Import rejected')
def ingest(data,expected):
 check(os.environ.get('RAILWAY_ENVIRONMENT_ID')=='8fdba460-45c5-46f4-a103-57bcd981289a')
 src=data/'.openclaw/.daily-review-private/bundle.json'
 dest=data/'.daily-review-private'
 base=data/'.daily-review-0103'
 marker=base/'private.enabled'
 def git_clear():
  for parent in [data.parent,data,data/'.openclaw',src.parent]:
   check(parent.resolve()==parent and not os.path.lexists(parent/'.git'))
  ignore=data/'.openclaw/.gitignore'
  check(ignore.resolve()==ignore and ignore.read_text().splitlines().count('/.daily-review-private/')==1)
 git_clear()
 check(src.resolve()==src and dest.resolve()==dest and base.resolve()==base and marker.resolve()==marker)
 if marker.exists():
  check(not src.exists() and marker.read_bytes()==b'verified' and dest.is_dir())
  print('R103 import already verified');return
 check(src.is_file() and src.stat().st_size<3000000)
 raw=src.read_bytes()
 digest=lambda b:hashlib.sha256(b).hexdigest()
 check(digest(raw)==expected)
 obj=json.loads(raw)
 names={'industry.json','linkedin.json','newsletters.json','sample-config.json'}|{'media/%s.jpg'%n for n in range(4,13)}
 check(set(obj)=={'files','manifest'} and set(obj['files'])==names and len(obj['manifest'])==len(names))
 files={}
 for rec in obj['manifest']:
  name=rec['name']
  check(name in names and name not in files)
  buf=base64.b64decode(obj['files'][name],validate=True)
  check(len(buf)==rec['size'] and digest(buf)==rec['sha256'])
  if name.endswith('.json'):json.loads(buf)
  else:check(buf.startswith(b'\xff\xd8'))
  files[name]=buf
 check(set(files)==names)
 old=set()
 for name in ('linkedin.json','newsletters.json','industry.json'):
  old.update(i['id'] for i in json.loads((base/'sample/sources'/name).read_bytes())['items'])
  check(not any(i['id'] in old for i in json.loads(files[name])['items']))
 check(not dest.exists())
 git_clear()
 stage=Path(tempfile.mkdtemp(dir=data,prefix='.review-import-'))
 root=stage/'sources'
 root.mkdir(mode=0o700);(root/'media').mkdir(mode=0o700)
 for name,buf in files.items():
  with os.fdopen(os.open(root/name,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),'wb') as f:f.write(buf)
  check((root/name).read_bytes()==buf)
 check(not dest.exists() and not dest.is_symlink())
 stage.rename(dest)
 for entry in [dest,*dest.rglob('*')]:
  check(entry.resolve()==entry and entry.stat().st_uid==os.geteuid())
  check(stat.S_IMODE(entry.stat().st_mode)==(0o700 if entry.is_dir() else 0o600))
 check(all((dest/'sources'/n).read_bytes()==b for n,b in files.items()))
 git_clear()
 check(src.resolve()==src and digest(src.read_bytes())==expected)
 src.unlink()
 with os.fdopen(os.open(marker,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),'wb') as out:out.write(b'verified')
 print('R103 import pass',len(files),flush=True)
if __name__=='__main__':
 try:ingest(Path('/data'),'f7ec3307ec79d2d8e42d99175a6869612e0cbdc6642d619b452affee038f73f4')
 except Exception:print('R103 import failed',flush=True);raise SystemExit(1)
