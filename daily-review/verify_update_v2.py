from update_v2 import *
from package_v2 import build,tree,base
import sys
with tempfile.TemporaryDirectory() as tmp:
 d=Path(tmp).resolve();root=d/'.daily-review-0103/sample';app=root.parent;plugin=app/'plugin'
 shutil.copytree('sample',root)
 for k,v in tree(base).items():
  f=plugin/k;f.parent.mkdir(exist_ok=True,parents=True);f.write_bytes(v)
 (app/'private.enabled').write_bytes(b'verified')
 (d/'.openclaw').mkdir()
 (d/'.openclaw/openclaw.json').write_text(json.dumps(dict(plugins=dict(allow=['daily-review'],load=dict(paths=[str(plugin)]),entries={'daily-review':dict(enabled=True,config=dict(directory=str(root)))}))))
 sources=d/'.daily-review-private/sources';sources.mkdir(parents=True)
 for n in ['linkedin.json','industry.json','newsletters.json','sample-config.json','media']:
  src=Path(sys.argv[1])/n
  (shutil.copytree if src.is_dir() else shutil.copy2)(src,sources/n)
 with contextlib.closing(sqlite3.connect(root/'feedback.sqlite')) as c:
  c.executescript("create table feedback(item_id,verdict);insert into feedback values('demo','maybe');create view current_feedback as select * from feedback;")
 prior=inspect_tree(root)
 release=build(True)
 assert not update(d,release)
 os.environ.update(RAILWAY_ENVIRONMENT_ID='8fdba460-45c5-46f4-a103-57bcd981289a',RAILWAY_PROJECT_ID='d388fe51-c78d-4cf4-a171-2a0289ade94c',RAILWAY_SERVICE_ID='b07ee013-f0ce-4327-9338-a5238c6fa003')
 unexpected=plugin/'conflict';unexpected.touch()
 assert not update(d,release) and not list(d.glob('.dr2-backup-*'));unexpected.unlink()
 assert update(d,release) and update(d,release)
 assert len(list(d.glob('.dr2-backup-*')))==1 and inspect_tree(root)==prior
 print('PASS target, conflict, backup, update, idempotence and existing feedback')
