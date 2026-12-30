"""Install the pinned Windows release of SO1 Interactions, or just check compatibility."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import urllib.request
import zipfile

VERSION = '2.1.0-beta.17'
SHA256 = 'cd30f1e961d00da885b78b067cc6aa502f561e9ff5d9abc93a1c8e4c5921d6a8'
BASE = 'dsh-pet-so1-interactions-' + VERSION
URL = f'https://github.com/so1lab/dsh-pet-so1-interactions/releases/download/v{VERSION}/{BASE}-windows.zip'


def install(args):
    if os.name != 'nt' or sys.version_info < (3, 10):
        raise ValueError('需要 Windows 和 Python 3.10+，可用 DSH 自带的 Python。')
    with tempfile.TemporaryDirectory(prefix='so1-install-') as temp:
        folder = Path(temp)
        archive = folder / 'release.zip'
        if args.archive:
            shutil.copyfile(args.archive, archive)
        else:
            print('正在下载', URL, flush=True)
            with urllib.request.urlopen(URL, timeout=120) as response, archive.open('wb') as out:
                shutil.copyfileobj(response, out)
        if hashlib.sha256(archive.read_bytes()).hexdigest() != SHA256:
            raise ValueError('ZIP 校验失败，未运行安装器。请重新获取守一的安装脚本与对应发行包。')
        # Only materialize the three verified inputs. Never run code from a source checkout.
        with zipfile.ZipFile(archive) as z:
            for filename in ('install-native.py', 'release.json', BASE + '.tgz'):
                (folder / filename).write_bytes(z.read(BASE + '/' + filename))
        flags = ['--check'] if args.check else ['--yes'] if args.yes else []
        return subprocess.call([sys.executable, '-I', '-B', '-X', 'utf8',
                                str(folder / 'install-native.py'), *flags])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--check', action='store_true', help='只校验，不写入 DSH')
    mode.add_argument('--yes', action='store_true', help='已获用户安装授权，自动安装')
    parser.add_argument('--archive', type=Path, help='使用已下载的对应版本 ZIP')
    try:
        sys.exit(install(parser.parse_args()))
    except (OSError, ValueError, KeyError, zipfile.BadZipFile) as error:
        print('安装未完成。', error, file=sys.stderr)
        sys.exit(1)
