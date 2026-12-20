"""Build a content-addressed private runtime. Never run the legacy installer on the real pet."""
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'so1_dafeiyu_inbox'))
import install

HELPER = Path('runtime/electron-helper')
EXT = HELPER / 'dsh-pet-inbox-v2'


def checked(path, base):
    if path.resolve() != path or not path.is_relative_to(base):
        raise ValueError(f'不支持重定向的运行文件 {path.name}')
    return path


def source_files(root, rel):
    """Skip old loaders entirely. In particular do not copy their runtime.json or caches."""
    folder = checked(root / rel, root)
    if not folder.is_dir():
        raise ValueError(f'未找到 {rel}')
    for path in sorted(folder.rglob('*')):
        key = path.relative_to(root)
        if key.is_relative_to(EXT) or '__pycache__' in key.parts:
            continue
        if checked(path, root).is_file():
            yield key, path.read_bytes()


def plan(root, profile):
    if sys.version_info < (3, 10):
        raise ValueError('需要 Python 3.10+')
    manifest = json.loads((root / 'package.json').read_text('utf-8-sig'))
    if manifest.get('name') != 'dsh-pet' or manifest.get('version') != install.TESTED_HOST:
        raise ValueError('仅支持 dsh-pet ' + install.TESTED_HOST)
    if root != profile / 'node_modules' / 'dsh-pet':
        raise ValueError('请在同一 DSH profile 中安装原版 dsh-pet')
    version = json.loads((ROOT / 'package.json').read_text('utf8'))['version']
    files = dict(source_files(root, HELPER))
    files.update(source_files(root, Path('assets')))
    for required in ('config.jsonc', 'webm/待机呼吸休闲.webm'):
        if not files.get(Path('assets') / required):
            raise ValueError('dsh-pet 缺少 ' + required)
    entries = [HELPER / name for name in ('main.js', 'preload.js', 'sprite/input.js')]
    main, preload, drag, legacy = install.prepare_helper(
        *(files[p].decode('utf8').replace('\r\n', '\n') for p in entries), False)
    for path, text in zip(entries, (main, preload, drag)):
        files[path] = text.encode('utf8')
    host = checked(root / 'lib/index.js', root).read_bytes()
    host = install.prepare_host(host, False)
    # The private directory no longer sits directly under node_modules.
    marker = b'profile: profileNameFrom(PACKAGE_ROOT) ?? ""'
    if host.count(marker) != 1:
        raise ValueError('dsh-pet 配置路径入口不匹配')
    files[Path('lib/index.js')] = host.replace(marker, b'profile: ' + json.dumps(profile.name).encode())
    files[Path('package.json')] = (root / 'package.json').read_bytes()
    for path, body in install.prepare_clips(root).items():
        files[path.relative_to(root)] = body
    components = install.component_files()
    for name, body in components.items():
        files[EXT / name] = body
    # Bind the interpreter, profile and source bytes, so different upgrades cannot share stale loaders.
    # A clean and a ZIP-patched upstream can produce identical code but different rollback states.
    digest = hashlib.sha256(json.dumps([version, sys.executable, str(profile), legacy]).encode())
    for path, body in sorted(files.items()):
        digest.update(path.as_posix().encode() + b'\0' + hashlib.sha256(body).digest())
    dest = profile / 'so1_dafeiyu/native' / digest.hexdigest()[:24]
    files[EXT / 'runtime.json'] = json.dumps({
        'python': sys.executable, 'version': version, 'assets': str(dest / 'assets/webm'),
        'bundle': True, 'legacy': legacy
    }).encode()
    return dest, files, legacy


def verify(dest, files):
    for rel, body in files.items():
        if checked(dest / rel, dest).read_bytes() != body:
            raise ValueError('独立运行副本不完整或被更改，请退出 DSH 并移走该副本后重试：' + str(dest))


def prepare(root):
    root = Path(root).resolve(strict=True)
    profile = root.parent.parent
    dest, files, legacy = plan(root, profile)
    checked(dest, profile)
    created = False
    if not dest.exists():
        dest.parent.mkdir(parents=True, exist_ok=True)
        # Publish only complete trees. Keep the last version alive while a previous helper exits.
        with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
            stage = Path(tmp) / 'package'
            for rel, body in files.items():
                target = stage / rel
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(body)
            try:
                stage.rename(dest)
                created = True
            except OSError:
                if not dest.is_dir():
                    raise
    verify(dest, files)
    return {'key': dest.name, 'legacy': legacy, 'created': created}


if __name__ == '__main__':
    try:
        print(json.dumps(prepare(sys.argv[1])))
    except (OSError, KeyError, ValueError) as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
