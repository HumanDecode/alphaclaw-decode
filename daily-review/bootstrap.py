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
for name,encoded in files.items():
 f=folder/name
 verify(f.resolve()==f and folder in f.parents)
 content=base64.b64decode(encoded,validate=True)
 if fresh:
  f.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
  with f.open('xb') as out:out.write(content)
  f.chmod(0o600)
 verify(f.is_file() and f.stat().st_uid==0 and f.stat().st_mode&0o022==0 and f.read_bytes()==content)
if fresh:folder.rename(target)
subprocess.run(['python3','-B',str(target/'install.py')],check=True)
