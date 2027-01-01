"""Staging-only boot hook. No API credentials, data or exception text in logs."""
import os, stat, hashlib, json, tempfile, base64, contextlib
from pathlib import Path

def run_import(data):
    phase = 'environment'
    def require(ok):
        if not ok:
            raise ValueError()
    def safe_regular(s):
        return stat.S_ISREG(s.st_mode) and s.st_uid == os.geteuid() and s.st_nlink == 1
    def digest(raw):
        return hashlib.sha256(raw).hexdigest()
    def directory(path):
        require(path.resolve(strict=True) == path and path.is_dir())
    def no_git():
        for path in (data.parent, data, state, upload):
            require(not os.path.lexists(path / '.git'))
        ignore = state / '.gitignore'
        require(not ignore.is_symlink() and ignore.read_text().splitlines().count('/.daily-review-private/') == 1)
    def feedback():
        out = {}
        directory(app / 'sample')
        for suffix in ('', '-wal', '-shm'):
            path = app / 'sample' / ('feedback.sqlite' + suffix)
            if os.path.lexists(path):
                require(safe_regular(path.lstat()))
                out[suffix] = digest(path.read_bytes())
        require('' in out)
        return out
    @contextlib.contextmanager
    def opened(path, flags, parent=None):
        fd = os.open(path, flags | os.O_NOFOLLOW | os.O_RDONLY, dir_fd=parent)
        try:
            yield fd
        finally:
            os.close(fd)
    try:
        require(os.environ.get('RAILWAY_ENVIRONMENT_ID') == '8fdba460-45c5-46f4-a103-57bcd981289a')
        state = data / '.openclaw'
        upload = state / '.daily-review-private'
        dest = data / '.daily-review-private'
        app = data / '.daily-review-0103'
        marker = app / 'private.enabled'
        phase = 'git'
        directory(data); directory(state); no_git()
        directory(app)
        if os.path.lexists(marker):
            phase = 'repeat'
            require(safe_regular(marker.lstat()) and marker.read_bytes() == b'verified')
            directory(dest)
            require(not os.path.lexists(upload / 'bundle.json'))
            print('R103 import repeat pass', flush=True)
            return True
        phase = 'permissions'
        with opened(state, os.O_DIRECTORY) as sfd, opened(upload.name, os.O_DIRECTORY, sfd) as dfd, opened('bundle.json', os.O_NONBLOCK, dfd) as fd:
            ds, fs = os.fstat(dfd), os.fstat(fd)
            require(stat.S_ISDIR(ds.st_mode) and ds.st_uid == os.geteuid() and safe_regular(fs))
            os.fchmod(dfd, 0o700)
            os.fchmod(fd, 0o600)
            require(stat.S_IMODE(os.fstat(dfd).st_mode) == 0o700 and stat.S_IMODE(os.fstat(fd).st_mode) == 0o600)
            print('R103 upload permissions pass 0700 0600', flush=True)
            phase = 'bundle'
            require(fs.st_size == 1574898)
            with os.fdopen(os.dup(fd), 'rb') as handle:
                raw = handle.read(1574899)
            require(digest(raw) == 'f7ec3307ec79d2d8e42d99175a6869612e0cbdc6642d619b452affee038f73f4')
            obj = json.loads(raw)
            names = {'industry.json','linkedin.json','newsletters.json','sample-config.json'} | {'media/%s.jpg'%n for n in range(4,13)}
            require(set(obj) == {'files','manifest'} and set(obj['files']) == names and len(obj['manifest']) == 13)
            files = {}
            for rec in obj['manifest']:
                name = rec['name']
                require(name in names and name not in files)
                buf = base64.b64decode(obj['files'][name], validate=True)
                require(len(buf) == rec['size'] and digest(buf) == rec['sha256'])
                if name.endswith('.json'):
                    json.loads(buf)
                else:
                    require(buf.startswith(b'\xff\xd8'))
                files[name] = buf
            require(set(files) == names)
            streams = ('linkedin.json','newsletters.json','industry.json')
            ids = {i['id'] for name in streams for i in json.loads((app/'sample/sources'/name).read_bytes())['items']}
            for name, count in zip(streams, (15,15,12)):
                items = json.loads(files[name])['items']
                require(len(items) == count)
                for item in items:
                    require(item['id'] not in ids)
                    ids.add(item['id'])
            phase = 'feedback-before'
            before = feedback()
            phase = 'destination'
            no_git()
            require(not os.path.lexists(dest))
            temp = Path(tempfile.mkdtemp(dir=data, prefix='.review-import-'))
            root = temp / 'sources'
            root.mkdir(mode=0o700)
            (root/'media').mkdir(mode=0o700)
            for name, buf in files.items():
                with os.fdopen(os.open(root/name, os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW, 0o600),'wb') as f:
                    f.write(buf)
                require((root/name).read_bytes() == buf)
            require(not os.path.lexists(dest))
            temp.rename(dest)
            for entry in [dest,*dest.rglob('*')]:
                require(entry.resolve() == entry and entry.stat().st_uid == os.geteuid())
                require(stat.S_IMODE(entry.stat().st_mode) == (0o700 if entry.is_dir() else 0o600))
            require(all((dest/'sources'/n).read_bytes() == b for n,b in files.items()))
            phase = 'feedback-after'
            require(before == feedback())
            print('R103 feedback pass files',len(before),flush=True)
            phase = 'cleanup'
            no_git()
            require(os.path.samestat(ds,upload.lstat()) and os.path.samestat(fs,(upload/'bundle.json').lstat()))
            require(safe_regular(os.fstat(fd)))
            os.lseek(fd,0,os.SEEK_SET)
            with os.fdopen(os.dup(fd),'rb') as handle:
                require(handle.read(1574899) == raw)
            with marker.open('xb') as active:
                active.write(b'verified')
            try:
                os.unlink('bundle.json',dir_fd=dfd)
            except Exception:
                marker.unlink()
                raise
            print('R103 import pass 13 items 15 15 12 images 9 permissions 0700 0600 upload removed pass',flush=True)
            return True
    except Exception:
        print('R103 import failed',phase,flush=True)
        return False
