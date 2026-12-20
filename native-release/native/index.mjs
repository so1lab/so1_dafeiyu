import { execFile } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, delimiter, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

export const name = 'dsh-pet-so1-interactions';
export const inject = ['webServer','agentDefaultModel','credentials','llm','commands','connection'];
const run = promisify(execFile);
const builder = fileURLToPath(new URL('./runtime.py', import.meta.url));
const manifest = path => JSON.parse(readFileSync(join(path,'package.json'),'utf8').replace(/^\uFEFF/,''));

// Keep resolution in the current DSH profile; never fall through to a global desktop installation.
export function locate(entry) {
  const root = dirname(realpathSync(entry));
  const profile = dirname(dirname(root));
  if (basename(root)!=='dsh-pet' || basename(dirname(root))!=='node_modules' ||
      manifest(root).name!=='dsh-pet') throw Error('需要同一 profile 下的 dsh-pet');
  const bundles = manifest(profile).dsh?.profile?.bundles;
  if (!Array.isArray(bundles) || !bundles.includes('dsh-pet') || !bundles.includes(name))
    throw Error('请先启用 dsh-pet，然后启用 SO1 组合包');
  if (bundles.indexOf('dsh-pet') > bundles.indexOf(name))
    throw Error('dsh-pet 安装顺序靠后，请停用再启用 SO1 组合包');
  return {root,profile,version:manifest(root).version};
}

export function interpreters(env=process.env,exe=process.execPath) {
  const bundled = join(dirname(exe),'resources','runtime','primary-runtime','dependencies','python','python.exe');
  const dirs = (env.PATH || env.Path || '').split(delimiter).filter(d=>isAbsolute(d) && !/[\\/]WindowsApps[\\/]?$/i.test(d));
  const paths = [...dirs.map(d=>join(d,'python.exe')),bundled,...dirs.map(d=>join(d,'py.exe'))];
  return [...new Set(paths)].filter(p=>existsSync(p));
}

export async function prepare({root,profile},signal,python=interpreters()) {
  let reason = '未找到 Python 3.10+';
  for(const command of python){
    const args = basename(command).toLowerCase()==='py.exe' ? ['-3'] : [];
    try {
      const {stdout} = await run(command,[...args,'-I','-B','-X','utf8',builder,root],
        {windowsHide:true,timeout:45000,signal,encoding:'utf8'});
      const report = JSON.parse(stdout);
      if (!/^[a-f0-9]{24}$/.test(report.key)) throw Error('运行副本标识无效');
      const path=join(profile,'so1_dafeiyu','native',report.key,'lib','index.js');
      return {...report,path};
    }catch(e){
      if(signal.aborted) throw e;
      reason = (e.stderr?.trim() || e.message).slice(-450);
      if (e.code!=='ENOENT' && !/Python 3\.10|SyntaxError|No module named/.test(reason)) break;
    }
  }
  throw Error(reason);
}

// The original host registers its own commands, HTTP routes, desktop helper and cleanup
// on this Cordis scope. Do not call apply twice, even if the first call failed mid-way.
export async function mount(ctx,location,build=prepare,load=url=>import(url)) {
  const control=new AbortController();
  ctx.effect(()=>()=>control.abort(),'SO1 runtime preparation');
  let host,mode;
  try {
    if (location.version!=='0.4.14') throw Error('暂未适配 dsh-pet '+location.version);
    const prepared=await build(location,control.signal);
    if(control.signal.aborted)return;
    host=await load(pathToFileURL(prepared.path).href);
    if(typeof host.apply!=='function') throw Error('运行副本缺少 Cordis 入口');
    mode=prepared.legacy?'native-over-legacy':'native';
  }catch(error){
    if(control.signal.aborted)return;
    ctx.logger.warn('[SO1] 扩展未加载，回退到已安装的 dsh-pet。'+error.message);
    host=await load(pathToFileURL(join(location.root,'lib','index.js')).href);
    mode='fallback';
  }
  if(control.signal.aborted)return;
  if(ctx.get?.('petApi7340'))throw Error('检测到正在运行的 dsh-pet，已阻止重复启动。请重启 DSH。');
  await host.apply(ctx);
  if(control.signal.aborted)return;
  ctx.logger.info('[SO1] '+mode+' · dsh-pet '+location.version);
}

export async function apply(ctx) {
  let location;
  try {
    location=locate(fileURLToPath(import.meta.resolve('dsh-pet/package.json')));
  }catch(e){
    throw Error('SO1 需要先安装并启用 dsh-pet@0.4.14。'+e.message);
  }
  return mount(ctx,location);
}
