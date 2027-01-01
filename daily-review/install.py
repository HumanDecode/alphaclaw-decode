import json,hashlib,os,subprocess,tempfile,shutil,stat
from pathlib import Path
def require(x):
 if not x:raise RuntimeError("review install guard")
def install(data,base,validate):
 require(os.getenv('RAILWAY_ENVIRONMENT_ID')=='8fdba460-45c5-46f4-a103-57bcd981289a')
 cfg=data/'.openclaw/openclaw.json'
 require(cfg.resolve()==cfg and base.resolve()==base and base.stat().st_uid==os.geteuid() and not base.stat().st_mode&0o022)
 ignore=cfg.parent/'.gitignore'
 require(not ignore.is_symlink())
 if not ignore.exists() or '/.daily-review-private/' not in ignore.read_text().splitlines():
  with ignore.open('a') as f:f.write('\n/.daily-review-private/\n')
 backup=data/'.release-0103/before-review.json'
 original=cfg.read_bytes()
 c=json.loads(original)
 p=c.setdefault('plugins',{})
 require(isinstance(p.get('allow'),list) and len(p['allow'])>0)
 key='daily-review'
 path=str(base/'plugin')
 entry=dict(enabled=True,config=dict(directory=str(base/'sample')))
 entries=p.setdefault('entries',{})
 require(key not in entries or entries[key]==entry)
 entries[key]=entry
 if key not in p['allow']:p['allow'].append(key)
 paths=p.setdefault('load',{}).setdefault('paths',[])
 require(isinstance(paths,list))
 if path not in paths:paths.append(path)
 def write(raw):
  with tempfile.NamedTemporaryFile(dir=cfg.parent,delete=False) as f:f.write(raw)
  shutil.copystat(cfg,f.name)
  os.replace(f.name,cfg)
 if c!=json.loads(original):
  with backup.open('xb') as f:f.write(original)
  backup.chmod(0o600)
  write(json.dumps(c,indent=2).encode())
  try:require(validate())
  except BaseException:
   write(original)
   raise
  print('R103 changed plugins.entries.daily-review plugins.load.paths plugins.allow',flush=True)
 else:require(validate())
 print('R103 review validated',flush=True)
if __name__=='__main__':
 require(os.geteuid()==0)
 def validate():
  env=dict(os.environ,HOME='/data',OPENCLAW_HOME='/data',OPENCLAW_STATE_DIR='/data/.openclaw',OPENCLAW_CONFIG_PATH='/data/.openclaw/openclaw.json',XDG_CONFIG_HOME='/data/.openclaw')
  return subprocess.run(['openclaw','config','validate','--json'],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=90).returncode==0
 install(Path('/data'),Path(__file__).resolve().parent,validate)
