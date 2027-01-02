"""Staging only. No source import or database modification."""
from pathlib import Path
import os,hashlib,base64,json,tempfile,shutil,sqlite3,contextlib,stat
def sha(data):return hashlib.sha256(data).hexdigest()
def require(ok):
 if not ok:raise ValueError('guard')
def inspect_tree(folder):
 require(folder.resolve(strict=True)==folder and folder.is_dir())
 result={}
 for f in [folder,*folder.rglob('*')]:
  st=f.lstat()
  require(not f.is_symlink() and st.st_uid==os.geteuid() and not st.st_mode&0o022)
  if f.is_dir():continue
  require(f.is_file() and st.st_nlink==1)
  result[str(f.relative_to(folder))]=sha(f.read_bytes())
 return result
def update(data,release):
 phase='target'
 try:
  require(os.environ.get('RAILWAY_ENVIRONMENT_ID')=='8fdba460-45c5-46f4-a103-57bcd981289a')
  require(os.environ.get('RAILWAY_SERVICE_ID')=='b07ee013-f0ce-4327-9338-a5238c6fa003')
  require(os.environ.get('RAILWAY_PROJECT_ID')=='d388fe51-c78d-4cf4-a171-2a0289ade94c')
  require(data.resolve(strict=True)==data)
  phase='active-config'
  cfg=data/'.openclaw/openclaw.json'
  require(cfg.resolve(strict=True)==cfg)
  p=json.loads(cfg.read_bytes())['plugins']
  e=p['entries']['daily-review']
  require(e['enabled'] is True and 'daily-review' in p['allow'])
  root=Path(e['config']['directory']);app=root.parent;plugin=app/'plugin'
  require(root==data/'.daily-review-0103/sample' and app.resolve(strict=True)==app)
  require(p['load']['paths'].count(str(plugin))==1)
  marker=app/'private.enabled'
  require(marker.resolve(strict=True)==marker and marker.read_bytes()==b'verified')
  private=data/'.daily-review-private'
  require(private.resolve(strict=True)==private)
  phase='active-plugin'
  was=inspect_tree(plugin)
  live=was==release['after']
  require(live or was==release['before'])
  phase='review-data'
  db=root/'feedback.sqlite'
  require(db.resolve(strict=True)==db and db.is_file() and not (root/'feedback.sqlite-journal').exists())
  sources=private/'sources'
  def hashes():return [inspect_tree(root),inspect_tree(private),sha(marker.read_bytes()),sha(cfg.read_bytes())]
  original=hashes()
  def items(src):
   return [json.loads((src/(name+'.json')).read_bytes())['items'] for name in ('linkedin','newsletters','industry')]
  grouped=items(sources)
  ids={i['id'] for g in grouped for i in g}
  require(list(map(len,grouped))==[15,15,12] and len(ids)==42 and not ids.intersection(i['id'] for g in items(root/'sources') for i in g))
  images=sum(len(i['media']) for g in grouped for i in g)
  require(images==9 and len(original[1])==13)
  print('DR2 verified active plugin /data/.daily-review-0103/plugin sources /data/.daily-review-private/sources DB /data/.daily-review-0103/sample/feedback.sqlite items 15 15 12 images 9',flush=True)
  if live:
   print('DR2 already installed',release['commit'],flush=True);return True
  phase='backup'
  require(shutil.disk_usage(data).free>100000000+2*sum(f.stat().st_size for folder in [root,plugin,private] for f in folder.rglob('*') if f.is_file()))
  backup=Path(tempfile.mkdtemp(prefix='.dr2-backup-',dir=data))
  for name,src in [('plugin',plugin),('sample',root),('private',private)]:shutil.copytree(src,backup/name)
  shutil.copy2(marker,backup/'private.enabled')
  require([inspect_tree(backup/'sample'),inspect_tree(backup/'private'),sha((backup/'private.enabled').read_bytes())]==original[:3])
  require(inspect_tree(backup/'plugin')==was)
  # Read a second copy, never open the original database or the sealed copy.
  with tempfile.TemporaryDirectory(dir=backup) as tmp:
   for f in (backup/'sample').glob('feedback.sqlite*'):shutil.copy2(f,tmp)
   with contextlib.closing(sqlite3.connect((Path(tmp)/db.name).as_uri()+'?mode=ro',uri=True)) as conn:
    require(conn.execute('pragma quick_check').fetchall()==[('ok',)])
    total=conn.execute('SELECT count(*) FROM feedback').fetchone()[0]
    current=sum(i in ids for i, in conn.execute('select item_id from current_feedback'))
  print('DR2 verified backup',backup.name,'history',total,'real answers',current,flush=True)
  phase='prepare'
  new=backup/'candidate';shutil.copytree(plugin,new)
  for name,b64 in release['delta'].items():
   require(name in release['after'] and (new/name).resolve()==new/name and new in (new/name).parents)
   f=new/name;f.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
   f.write_bytes(base64.b64decode(b64,validate=True));f.chmod(0o600)
  require(inspect_tree(new)==release['after'] and inspect_tree(plugin)==was and hashes()==original)
  phase='switch'
  old=backup/'previous'
  # Linux renameat2 exchanges both directories atomically on the mounted filesystem.
  if data==Path('/data'):
   import ctypes
   rename=ctypes.CDLL(None).renameat2
   def exchange():require(rename(-100,os.fsencode(new),-100,os.fsencode(plugin),2)==0)
  else:
   def exchange():
    plugin.rename(old);new.rename(plugin);old.rename(new)
  exchange()
  try:require(inspect_tree(plugin)==release['after'] and hashes()==original)
  except Exception:
   exchange();raise
  print('DR2 installed',release['commit'],'data and feedback byte-identical',flush=True)
  return True
 except Exception:
  print('DR2 stopped',phase,flush=True);return False
