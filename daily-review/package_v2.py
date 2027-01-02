from pathlib import Path
import sys,json,subprocess as sp,hashlib,base64,zlib
base='d442f12f56a8ea62161345261aa985acd1a5cc5b'
def git(*args):return sp.check_output(['git',*args])
def tree(sha):
 return {p[7:]:git('show',sha+':daily-review/'+p) for p in git('ls-tree','-r','--name-only',sha,'--','plugin').decode().splitlines()}
def digest(d):return {p:hashlib.sha256(b).hexdigest() for p,b in d.items()}
def build(test):
 before=tree(base)
 commit=git('rev-parse','HEAD').decode().strip()
 after={str(p.relative_to('plugin')):p.read_bytes() for p in Path('plugin').rglob('*') if p.is_file()} if test else tree(commit)
 require=set(before)<=set(after)
 if not require:raise RuntimeError()
 delta={p:base64.b64encode(b).decode() for p,b in after.items() if b!=before.get(p)}
 return dict(before=digest(before),after=digest(after),delta=delta,commit=commit)
if __name__=='__main__':
 assert not git('status','--porcelain')
 pack={'code':git('show','HEAD:daily-review/update_v2.py').decode(),'release':build(False)}
 print(base64.b64encode(zlib.compress(json.dumps(pack).encode(),9)).decode())
