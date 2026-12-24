"""Windows release helper. All profile edits are delegated to dsh plugin."""
from pathlib import Path
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import tarfile


def install(check=False, yes=False):
    if sys.version_info < (3,10):
        raise ValueError('需要 Python 3.10 或更高版本')
    base=Path(__file__).resolve().parent
    meta=json.loads((base/'release.json').read_text('utf8'))
    if not re.fullmatch(r'\d+\.\d+\.\d+(?:-beta\.\d+)?',meta['version']) or not re.fullmatch('[a-f0-9]{64}',meta['sha256']):
        raise ValueError('发行清单格式不正确')
    name='dsh-pet-so1-interactions'
    package=base/f"{name}-{meta['version']}.tgz"
    if package.parent!=base or hashlib.sha256(package.read_bytes()).hexdigest()!=meta['sha256']:
        raise ValueError('安装包校验失败，请重新下载完整的 Windows ZIP')
    home=Path(os.environ.get('DSH_HOME') or Path.home()/'.dsh').resolve()
    profile=home/'profiles/desktop'
    pet=profile/'node_modules/dsh-pet'
    if not (pet/'package.json').is_file():
        raise ValueError('请先在 DSH 桌面端安装并启用 dsh-pet@0.4.14')
    info=json.loads((pet/'package.json').read_text('utf-8-sig'))
    if info['name']!='dsh-pet' or info['version']!='0.4.14':
        raise ValueError('此版本要求 dsh-pet 0.4.14。未修改桌宠。')
    bundles=json.loads((profile/'package.json').read_text('utf8'))['dsh']['profile']['bundles']
    if 'dsh-pet' not in bundles or (name in bundles and bundles.index(name)<bundles.index('dsh-pet')):
        raise ValueError('请先启用 dsh-pet，再启用 SO1。')
    cli=Path(os.environ['LOCALAPPDATA'])/'Programs/DeepSeek Harness/resources/runtime/cli/bin/dsh.cmd'
    if not cli.is_file():
        located=shutil.which('dsh')
        if not located:raise ValueError('找不到 DSH 命令行。请在 DSH 的应用菜单中管理 dsh 命令。')
        cli=Path(located)
    runtime=subprocess.check_output([str(cli),'--version'],text=True,timeout=25).strip()
    # 使用已校验的插件清单作为唯一版本列表，避免安装器与宿主检查不一致。
    with tarfile.open(package, 'r:gz') as archive:
        manifest=json.load(archive.extractfile('package/package.json'))
    versions=[v.strip() for v in manifest['engines']['dsh'].split('||')]
    if manifest['name']!=name or manifest['version']!=meta['version'] or not all(
        re.fullmatch(r'\d+\.\d+\.\d+(?:-rc\.\d+)?',v) for v in versions):
        raise ValueError('插件名称、版本或 DSH 兼容列表不匹配，请重新下载完整安装包。')
    if runtime not in versions:
        raise ValueError('检测到 DSH '+runtime+'。该测试包支持 '+'、'.join(versions)+'。')
    print('SO1 桌面趣味交互扩展',meta['version'],'· DSH',runtime,'· dsh-pet',info['version'])
    print('目标',profile)
    if check:return
    print('请保存工作，安装后需重启 DSH。将通过 DSH 管理本地组合包，不改写 dsh-pet。')
    print('新装默认启用桌面观察与阶段规划，文件名可能发给模型。可在交互设置关闭。')
    if not yes and input('输入 Y 继续，其他输入取消 > ').strip().lower()!='y':
        print('已取消');return
    # pnpm records a file: dependency. Keep that file available after the user removes the ZIP.
    folder=profile/'so1_dafeiyu/packages'/meta['sha256'][:16]
    if folder.resolve()!=folder:raise ValueError('安装缓存路径不能是重定向目录')
    folder.mkdir(parents=True,exist_ok=True)
    dest=folder/package.name
    if not dest.exists():
        with tempfile.TemporaryDirectory(dir=folder) as tmp:
            temp=Path(tmp)/package.name
            shutil.copyfile(package,temp)
            if hashlib.sha256(temp.read_bytes()).hexdigest()!=meta['sha256']:raise ValueError('缓存校验失败')
            temp.rename(dest)
    if hashlib.sha256(dest.read_bytes()).hexdigest()!=meta['sha256']:raise ValueError('缓存内容异常')
    # Avoid passing a user-controlled path through the Windows batch interpreter.
    rel='./so1_dafeiyu/packages/'+meta['sha256'][:16]+'/'+package.name
    subprocess.run([str(cli),'plugin','--profile','desktop','add',rel,'--ignore-scripts'],cwd=profile,check=True)
    current=profile/'node_modules'/name/'package.json'
    if not current.is_file() or json.loads(current.read_text('utf-8-sig')).get('version')!=meta['version']:
        raise ValueError('DSH 未加载指定版本，请完全退出 DSH 后重试。')
    active=json.loads((profile/'package.json').read_text('utf8'))['dsh']['profile']['bundles']
    if active.count(name)!=1 or 'dsh-pet' not in active or active.index(name)<active.index('dsh-pet'):raise ValueError('组合包已安装但未激活，请在 DSH 插件页启用 SO1。')
    print('已安装。重新打开 DSH，右键桌宠 → 趣味交互 → 交互设置，检查 DSH 组合包版本。')


if __name__=='__main__':
    try:
        parser=argparse.ArgumentParser()
        mode=parser.add_mutually_exclusive_group()
        mode.add_argument('--check',action='store_true')
        mode.add_argument('--yes',action='store_true')
        args=parser.parse_args()
        install(args.check,args.yes)
    except (OSError,KeyError,ValueError,subprocess.SubprocessError) as exc:
        print('安装未完成。',exc)
        sys.exit(1)
