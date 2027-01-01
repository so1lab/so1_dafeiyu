"""Local SO1 snapshots. Never copy a live SQLite file without its WAL."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
import sys
import tempfile
import uuid
from datetime import datetime, timezone
from contextlib import closing

FILES = ('memory.sqlite', 'knowledge.sqlite', 'experiences.jsonl', 'life-state.json')
def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def check(path):
    if path.is_symlink() or not path.is_file():
        raise ValueError('Invalid source')
    if path.suffix == '.sqlite':
        with closing(sqlite3.connect(path.as_uri()+'?mode=ro', uri=True)) as db:
            if db.execute('PRAGMA quick_check').fetchone() != ('ok',):
                raise ValueError('Database check failed')
            if path.name == 'memory.sqlite':
                if db.execute('PRAGMA user_version').fetchone()[0] > 1:
                    raise ValueError('Newer database')
                for row in db.execute('SELECT value FROM memories'):
                    json.loads(row[0])
                db.execute('SELECT pet,key,value,status FROM memories LIMIT 0')
    elif path.suffix == '.json':
        if json.loads(path.read_text('utf-8-sig')).get('version') != 1:
            raise ValueError('Unsupported activity state')
    else:
        with path.open(encoding='utf-8-sig') as src:
            for line in src:
                if line.strip() and not isinstance(json.loads(line),dict):
                    raise ValueError('Invalid event')

def snapshot(data, target, reason):
    target.mkdir(parents=True,exist_ok=True)
    if target.is_symlink():
        raise ValueError('Redirected backup folder')
    folder=target/(datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')+'-'+uuid.uuid4().hex[:8])
    with tempfile.TemporaryDirectory(dir=target) as tmp:
        stage=Path(tmp)/'copy'
        stage.mkdir()
        hashes={}
        for name in FILES:
            src,dest=data/name,stage/name
            if not src.exists():
                continue
            if src.is_symlink():
                raise ValueError('Invalid source')
            if src.suffix=='.sqlite':
                with closing(sqlite3.connect(src.as_uri()+'?mode=ro',uri=True)) as a, closing(sqlite3.connect(dest)) as b:
                    a.backup(b)
                    b.execute('PRAGMA journal_mode=DELETE')
            else:
                shutil.copyfile(src,dest)
            check(dest)
            hashes[name]=digest(dest)
        if not hashes:
            raise ValueError('No records')
        (stage/'snapshot.json').write_text(json.dumps(dict(format=1,reason=reason,files=hashes)),encoding='utf8')
        stage.rename(folder)
    return folder

def restore(data, folder):
    # Only snapshots made by this installation can be restored from the UI.
    if folder.parent!=data/'memory-backups' or folder.is_symlink() or folder.resolve().parent!=(data/'memory-backups').resolve():
        raise ValueError('Unknown snapshot')
    manifest=json.loads((folder/'snapshot.json').read_text('utf8'))
    entries=manifest['files']
    if manifest['format']!=1 or not entries or not set(entries)<=set(FILES):
        raise ValueError('Invalid manifest')
    for name,expected in entries.items():
        check(folder/name)
        if digest(folder/name)!=expected:
            raise ValueError('Changed snapshot')
    # Never replace a live DB. The Electron side closes its handles before restore.
    for name in entries:
        if any((data/(name+s)).exists() for s in ('-wal','-shm','-journal')):
            raise ValueError('Database still open')
    if any((data/name).exists() for name in FILES):
        try:
            snapshot(data,data/'memory-backups','before-restore')
        except (sqlite3.DatabaseError, ValueError, UnicodeError):
            # Preserve damaged originals separately. Never list them as good snapshots.
            quarantine=data/'memory-recovery'/uuid.uuid4().hex
            quarantine.mkdir(parents=True)
            for name in FILES:
                src=data/name
                if not src.exists():
                    continue
                if src.is_symlink() or any((data/(name+s)).exists() for s in ('-wal','-shm','-journal')):
                    raise ValueError('Unsafe or active source')
                # Do not roll a newer schema back using this version.
                if name=='memory.sqlite':
                    with src.open('rb') as f:
                        header=f.read(64)
                    if header.startswith(b'SQLite format 3') and int.from_bytes(header[60:64],'big')>1:
                        raise ValueError('Newer database')
                shutil.copyfile(src,quarantine/name)
                if digest(src)!=digest(quarantine/name):
                    raise ValueError('Unable to preserve original')
    with tempfile.TemporaryDirectory(dir=data) as tmp:
        moved=[]
        try:
            for name,expected in entries.items():
                src,dest=folder/name,data/name
                candidate=Path(tmp)/name
                shutil.copyfile(src,candidate)
                if digest(candidate)!=expected:
                    raise ValueError('Copy mismatch')
                prev=Path(tmp)/(name+'.prev')
                if dest.exists():
                    shutil.copyfile(dest,prev)
                os.replace(candidate,dest)
                moved.append((prev,dest))
        except BaseException:
            for prev,dest in reversed(moved):
                if prev.exists():
                    os.replace(prev,dest)
                else:
                    dest.unlink(missing_ok=True)
            raise
    return folder

if __name__=='__main__':
    data=Path(sys.argv[1]).resolve()
    op=sys.argv[2]
    if op=='restore':
        result=restore(data,Path(sys.argv[3]))
    else:
        target=Path(sys.argv[3]).resolve() if op=='export' else data/'memory-backups'
        result=snapshot(data,target,op)
    print(result)
