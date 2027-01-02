"""Build the Windows wrapper from a verified local npm pack artifact."""
from pathlib import Path
import argparse
import hashlib
import json
import tarfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]


def package(tgz):
    info=json.loads((ROOT/'package.json').read_text('utf8'))
    base=info['name']+'-'+info['version']
    if tgz.name!=base+'.tgz':
        raise ValueError('Expected '+base+'.tgz')
    with tarfile.open(tgz,'r:gz') as tar:
        for name in ('package.json','native/runtime.py','native/index.mjs','cordis.patch.yml'):
            if tar.extractfile('package/'+name).read()!=(ROOT/name).read_bytes():
                raise ValueError('Rebuild npm pack before wrapping '+name)
        for name in ('native/dist/client.js','native/dist/dsh-pet.LICENSE','NATIVE.md'):
            if not tar.getmember('package/'+name).isfile():
                raise ValueError('Missing '+name)
        for name in tar.getnames():
            if not name.startswith('package/') or '..' in Path(name).parts or name.endswith(
                    ('.sqlite','.db','.jsonl','.env','.pyc','.log','runtime.json','settings.json')):
                raise ValueError('Unexpected file '+name)
    dest=tgz.with_name(base+'-windows.zip')
    digest=hashlib.sha256(tgz.read_bytes()).hexdigest()
    with zipfile.ZipFile(dest,'w',compression=zipfile.ZIP_DEFLATED) as z:
        z.write(tgz,base+'/'+tgz.name)
        z.write(ROOT/'scripts/install-native.py',base+'/install-native.py')
        z.writestr(base+'/install-native.cmd',(ROOT/'scripts/install-native.cmd').read_text('utf8').replace('\n','\r\n'))
        for doc in ('LOCAL_API.md','DEVELOPER_GUIDE.md','workshop.schema.json','headpat.so1.json'):
            z.write(ROOT/'docs'/doc,base+'/docs/'+doc)
        z.write(ROOT/'NATIVE.md',base+'/NATIVE.md')
        z.writestr(base+'/release.json',json.dumps({'version':info['version'],'sha256':digest},indent=2))
    print(dest,hashlib.sha256(dest.read_bytes()).hexdigest())


if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('tgz',type=Path)
    package(cli.parse_args().tgz)
