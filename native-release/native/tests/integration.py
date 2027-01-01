"""Windows integration test. Requires installed DSH, a local dsh-pet tarball and the SO1 tarball."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
SO1 = 'dsh-pet-so1-interactions'
DSH = Path(os.environ.get('SO1_TEST_DSH') or Path(os.environ['LOCALAPPDATA']) / 'Programs/DeepSeek Harness')
CLI = DSH / 'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js'
ELECTRON = Path.home() / '.dsh/electron/electron.exe'


def tree(base):
    return {p.relative_to(base):hashlib.sha256(p.read_bytes()).digest()
            for p in base.rglob('*') if p.is_file()}


def inspect_package(tar):
    with tarfile.open(tar) as package:
        names = package.getnames()
        assert all(n.startswith('package/') and '..' not in Path(n).parts for n in names)
        assert not any(re.search(r'\.(sqlite|db|log|jsonl|pyc|env|key)$|runtime.json|file-inbox|__pycache__|node_modules', n) for n in names)
        assert not any(Path(n).name in ('memory.json','memory-options.json','settings.json','life-state.json','main-config.jsonc') for n in names)
        assert sum(n.endswith('.webm') for n in names) == 19
        for n in ['native/index.mjs','native/runtime.py','native/dist/dsh-pet.LICENSE','cordis.patch.yml']:
            assert 'package/'+n in names
        client = package.extractfile('package/native/dist/client.js').read()
        assert b'id: "dsh-pet-so1-interactions"' in client
        for src in (ROOT / 'so1_dafeiyu_inbox/component').iterdir():
            if not src.is_file() or src.name=='runtime.json':continue
            key = 'package/'+src.relative_to(ROOT).as_posix()
            assert package.extractfile(key).read() == src.read_bytes(), key
        print('package verified:', len(names), 'files')


def check(pet, bundle, lab, upgrade=None):
    home = lab / 'home'
    profile = home / 'profiles/so1-test'
    host = profile / 'node_modules/dsh-pet'
    ext = profile / 'node_modules' / SO1
    cli = [str(DSH/'DeepSeek Harness.exe'),'--expose-internals',str(CLI)]
    env = dict(os.environ, DSH_HOME=str(home), DSH_TELEMETRY_DISABLED='1',
               DSH_PET_IN_PROCESS='1', DSH_PET_DATA_DIR=str(home/'dsh-pet'), ELECTRON_RUN_AS_NODE='1')
    user=lab/'test-user'
    for folder in ('AppData/Local','AppData/Roaming','Desktop','Documents'):
        (user/folder).mkdir(parents=True)
    private = dict(env, USERPROFILE=str(user), APPDATA=str(user/'AppData/Roaming'),
                   LOCALAPPDATA=str(user/'AppData/Local'))
    for key in list(private):
        if key.endswith(('_TOKEN','_SECRET','_API_KEY')):del private[key]
    def execute(args, environment=env):
        r = subprocess.run(args, cwd=lab, env=environment, timeout=130, capture_output=True,
                           creationflags=subprocess.CREATE_NO_WINDOW)
        if r.returncode:
            detail = r.stderr.decode('utf8','replace')[-900:]+r.stdout.decode('utf8','replace')[-900:]
            if 'electron.cjs' in str(args[1]) and Path(args[3]).exists():
                detail += Path(args[3]).read_text('utf8')[-900:]
            raise RuntimeError(detail)
        return r.stdout.decode('utf8','replace')
    def plugin(*args):
        flags=['--ignore-scripts','--prefer-offline'] if args[0]=='add' else []
        execute([*cli,'plugin','--profile','so1-test',*args,*flags])
    def boot(enabled):
        dump = execute([*cli,'--profile','so1-test','--dump-config'])
        assert ('- id: '+SO1 in dump)==enabled
        assert bool(re.search(r'- id: dsh-pet\s+name: dsh-pet\s+disabled: true',dump))==enabled
        with socket.socket() as s:
            s.bind(('127.0.0.1',0))
            port=s.getsockname()[1]
        base=f'http://127.0.0.1:{port}'
        log=lab/'run.log'
        with log.open('wb') as out:
            proc=subprocess.Popen([*cli,'--profile','so1-test','--no-open','--host','127.0.0.1','--port',str(port)],
                stdout=out,stderr=out,cwd=lab,env=private,creationflags=subprocess.CREATE_NO_WINDOW)
            try:
                browser=urllib.request.build_opener(urllib.request.ProxyHandler({}),urllib.request.HTTPCookieProcessor())
                def fetch(suffix):
                    with browser.open(base+suffix,timeout=4) as response:
                        return response.headers.get_content_type(),response.read()
                browser_page=None
                for _ in range(90):
                    time.sleep(.25)
                    if proc.poll() is not None:raise RuntimeError('DSH quit during startup')
                    lines=log.read_text('utf8',errors='ignore').splitlines()
                    start=next((l.removeprefix('dsh web: '+base) for l in lines if l.startswith('dsh web: '+base+'/?')),None)
                    if not start:continue
                    try:
                        # Establish the DSH web session before requesting protected plugin routes.
                        if not browser_page:
                            browser_page=fetch(start)[1].decode()
                        mime,config=fetch('/dsh-pet-7340/config')
                        if mime=='application/json' and json.loads(config):break
                    except OSError:pass
                else:raise RuntimeError('No dsh-pet endpoint')
                page=browser_page
                client=SO1 if enabled else 'dsh-pet'
                assert client+'/client.js' in page
                assert (('dsh-pet' if enabled else SO1)+'/client.js') not in page
                assert fetch('/dsh-pet-7340/logo')[0]=='image/png'
                if enabled:
                    from urllib.parse import quote
                    mime,video=fetch('/dsh-pet-7340/thumb/main/'+quote('歪头偷看.webm'))
                    assert mime=='video/webm' and video==(ext/'so1_dafeiyu_inbox/assets/歪头偷看.webm').read_bytes()
                    missing = None
                    for route in ('so1-unknown-probe','life-persona','life-awareness','life-memory-suggest'):
                        req=urllib.request.Request(base+'/dsh-pet-7340/'+route,data=b'{}',headers={'Content-Type':'application/json'})
                        try:
                            with browser.open(req, timeout=4):raise AssertionError(route)
                        except urllib.error.HTTPError as e:
                            if missing is None:missing=e.code
                            assert e.code==missing and e.code in (400,404,405), e
                print('real DSH boot:',client,'OK')
            finally:
                if proc.poll() is None:proc.terminate()
                proc.wait(timeout=10)
    execute([*cli,'--profile','so1-test','--from-default-profile','web','--dump-config'])
    plugin('add',str(pet))
    if upgrade:
        old,intermediate=upgrade
        plugin('add',str(old))
        assert json.loads((ext/'package.json').read_text())['version']=='2.1.0-beta.17'
        dbdir=user/'AppData/Roaming/dsh-pet-electron-helper/file-inbox'
        dbdir.mkdir(parents=True)
        engine=ext/'so1_dafeiyu_inbox/component/pet-memory.cjs'
        js="""const open=require(process.argv[1]);const db=open(process.argv[2]);if(process.argv[3]==='seed'){db.insert('main','note','SO1-upgrade-test');db.insert('other','note','other-test');db.insert('main','persona','calm');}console.log(db.snapshot('main').memories.length,db.snapshot('other').memories.length,db.chatContext('main').some(v=>v.text==='SO1-upgrade-test'));db.close();"""
        def probe(action):return execute(['node','-e',js,str(engine),str(dbdir),action],private).strip()
        assert probe('seed')=='2 1 true'
        import sqlite3
        with sqlite3.connect(dbdir/'knowledge.sqlite') as db:
            db.execute('CREATE TABLE libraries(id,label,version,documents,passages)')
            db.execute('INSERT INTO libraries VALUES (?,?,?,?,?)',('demo','示例库','v1','["demo.md"]',1))
            db.execute('CREATE TABLE passages(domain,document,title)')
            db.execute("INSERT INTO passages VALUES ('demo','demo.md','示例章节')")
        db.close()
        (dbdir/'life-state.json').write_text('{"version":1,"pets":{}}')
        (dbdir/'experiences.jsonl').write_text(json.dumps(dict(petId='main',type='user.fed',id='sample',at=1700000000000,details={'count':1},text='模拟投喂'))+'\n')
        def hashes():return {x:y for x,y in tree(dbdir).items() if x.name in ['memory.sqlite','knowledge.sqlite','experiences.jsonl','life-state.json']}
        before=hashes()
        assert len(before)==4
        print('Old version seeded',probe('check'),flush=True)
        before=hashes()

        result=lab/'electron.json'
        electron_env=private.copy()
        del electron_env['ELECTRON_RUN_AS_NODE']
        for step in ('direct','via-independent'):
            if step=='via-independent':
                plugin('add',str(intermediate))
                assert not engine.exists()
                assert before==hashes()
            plugin('add',str(bundle))
            assert json.loads((ext/'package.json').read_text())['version']==json.loads((ROOT/'package.json').read_text())['version']
            assert before==hashes()
            if step=='direct':
                boot(True)
                runtime,=(profile/'so1_dafeiyu/native').iterdir()
            try:
                execute([str(ELECTRON),str(ROOT/'native/tests/electron.cjs'),str(runtime),str(result),str(dbdir)],electron_env)
            except Exception:
                if result.exists():print(result.read_text('utf8')[:600])
                raise
            print(step,result.read_text('utf8')[:120],flush=True)
            assert before==hashes()
        return
    original=tree(host)
    plugin('add',str(bundle))
    boot(True)
    cache=profile/'so1_dafeiyu/native'
    runtime,=cache.iterdir()
    # Only the interaction routes and relocated profile name may differ.
    body=(runtime/'lib/index.js').read_bytes()
    # The only chat change may be an optional, read-only system suffix.
    assert body.count(b'await so1Recall(petId,text)')==1
    body=body.replace(b' + (await so1Recall(petId,text))',b'')
    body=re.sub(rb'/\* BEGIN optional SO1 recall \*/.*?/\* END optional SO1 recall \*/',b'',body,flags=re.S)
    left, tail=body.split(b'/* BEGIN inbox analysis */')
    _,right=tail.split(b'/* END inbox analysis */')
    upstream=(host/'lib/index.js').read_bytes()
    assert left+right==upstream.replace(b'profile: profileNameFrom(PACKAGE_ROOT) ?? ""',b'profile: "so1-test"')
    print('Upstream unchanged except optional recall and interaction routes')
    # Simulate the manager removing/re-adding a bundle in this temporary profile.
    manifest=profile/'package.json'
    both=manifest.read_bytes()
    conf=json.loads(both)
    conf['dsh']['profile']['bundles'].remove(SO1)
    manifest.write_text(json.dumps(conf),'utf8')
    boot(False)
    manifest.write_bytes(both)
    boot(True)
    assert list(cache.iterdir())==[runtime]
    assert tree(host)==original
    assert ELECTRON.is_file()
    result=lab/'electron.json'
    electron_env=private.copy()
    del electron_env['ELECTRON_RUN_AS_NODE']
    execute([str(ELECTRON),str(ROOT/'native/tests/electron.cjs'),str(runtime),str(result)],electron_env)
    outcome=json.loads(result.read_text('utf8'))
    assert outcome['code']==0,outcome
    print('hidden Electron:',outcome['msg'])
    plugin('remove',SO1)
    boot(False)
    assert tree(host)==original and not ext.exists()
    print('uninstall OK, original dsh-pet contents unchanged')
    # Verify transition from a legacy installation without touching user files.
    installer=ROOT/'so1_dafeiyu_inbox/install.py'
    execute([sys.executable,'-B','-X','utf8',str(installer),'--install',str(host)],private)
    old=tree(host)
    plugin('add',str(bundle))
    boot(True)
    assert old==tree(host)
    variants=list(cache.iterdir())
    assert len(variants)==2
    legacy=next(p for p in variants if p!=runtime)
    assert json.loads((legacy/'runtime/electron-helper/dsh-pet-inbox-v2/runtime.json').read_text())['legacy']
    assert (legacy/'lib/index.js').read_bytes().count(b'/* BEGIN fish QQ group */')==0
    assert (legacy/'runtime/electron-helper/main.js').read_bytes().count(b'// dsh-pet-inbox v2')==1
    print('legacy migration OK, no QQ hook, one desktop loader')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('pet',type=Path)
    parser.add_argument('bundle',type=Path)
    parser.add_argument('--upgrade',nargs=2,type=Path,metavar=('LEGACY_TGZ','STANDALONE_TGZ'))
    args=parser.parse_args()
    inspect_package(args.bundle)
    with tempfile.TemporaryDirectory(prefix='SO1 DSH 集成 ') as temp:
        check(args.pet.resolve(),args.bundle.resolve(),Path(temp),[x.resolve() for x in args.upgrade] if args.upgrade else None)
