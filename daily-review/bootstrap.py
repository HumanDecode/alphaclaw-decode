import os,hashlib,json,sys,base64,shutil,subprocess,tempfile,stat,zlib
from pathlib import Path
def verify(cond):
 if not cond:raise RuntimeError('Review package rejected')
verify(os.geteuid()==0 and os.environ.get('RAILWAY_ENVIRONMENT_ID')=='8fdba460-45c5-46f4-a103-57bcd981289a')
verify(hashlib.sha256(payload).hexdigest()==package_hash)
print('R103 review package verified',commit,package_hash,flush=True)
target=Path('/data/.daily-review-0103')
verify(not target.is_symlink())
files=json.loads(zlib.decompress(payload))
fresh=not target.exists()
folder=Path(tempfile.mkdtemp(prefix='.dr-',dir='/data')) if fresh else target
verify(folder.stat().st_uid==0 and folder.stat().st_mode&0o077==0)
previous={'plugin/store.mjs': '9a4251af1219e7e5631fb9b4f9d6ceac652dddc1910c2ab483bea3a93240056d', 'bootstrap.py': '471d0f3c5a66327e595dd660a11c576e089855e913a1589a9f1e6e44dbcc3ea9'}
changes={}
for name,encoded in files.items():
 f=folder/name
 verify(f.resolve()==f and folder in f.parents)
 content=base64.b64decode(encoded,validate=True)
 if not fresh:
  if f.exists():
   verify(f.is_file() and f.stat().st_uid==0 and f.stat().st_mode&0o022==0)
   if f.read_bytes()!=content:
    verify(hashlib.sha256(f.read_bytes()).hexdigest()==previous.get(name))
    changes[name]=content
  else:
   verify(name in ('import.py','verify-import.py'))
   changes[name]=content
  continue
 if fresh:
  f.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
  with f.open('xb') as out:out.write(content)
  f.chmod(0o600)
 verify(f.is_file() and f.stat().st_uid==0 and f.stat().st_mode&0o022==0 and f.read_bytes()==content)
if fresh:folder.rename(target)
if changes:
 with tempfile.TemporaryDirectory(dir=target) as tmp:
  for name,content in changes.items():
   f=Path(tmp)/name
   f.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
   with f.open('xb') as out:out.write(content)
   f.chmod(0o600)
   verify(f.read_bytes()==content)
  for name in changes:os.replace(Path(tmp)/name,target/name)
for name,encoded in files.items():
 verify((target/name).read_bytes()==base64.b64decode(encoded,validate=True))
subprocess.run(['python3','-B',str(target/'install.py')],check=True)
