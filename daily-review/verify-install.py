from install import *
os.environ['RAILWAY_ENVIRONMENT_ID']='8fdba460-45c5-46f4-a103-57bcd981289a'
for valid in (True,False):
 with tempfile.TemporaryDirectory() as tmp:
  d=Path(tmp).resolve();(d/'.openclaw').mkdir();(d/'.release-0103').mkdir()
  cfg=d/'.openclaw/openclaw.json'
  src=b'{"plugins":{"allow":["other"],"load":{"paths":["keep"]}},"cron":{"enabled":false}}'
  cfg.write_bytes(src)
  try:install(d,d,lambda:valid)
  except RuntimeError:
   assert not valid and cfg.read_bytes()==src
   continue
  assert valid
  b=cfg.read_bytes()
  (d/'sample').mkdir();f=d/'sample/feedback.sqlite';f.write_bytes(b'keep')
  install(d,d,lambda:valid)
  assert cfg.read_bytes()==b and f.read_bytes()==b'keep'
  assert json.loads(b)['plugins']['allow']==['other','daily-review']
