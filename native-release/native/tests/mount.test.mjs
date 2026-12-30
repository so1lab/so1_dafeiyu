import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mount,locate,name} from '../index.mjs';

const location={root:process.cwd(),version:'0.4.15'};
const ready=async()=>({path:join(process.cwd(),'native','test.js')});
function mock(){
  const calls=[];
  const ctx={logger:{info:s=>calls.push(s),warn:s=>calls.push(s)},
    effect:fn=>{ctx.dispose=fn()},get:()=>undefined};
  return {calls,ctx,load:async url=>({apply(scope){assert.equal(scope,ctx);calls.push(url)}})};
}
test('仅接管同一 profile 中已启用且顺序正确的 dsh-pet',t=>{
  const profile=mkdtempSync(join(tmpdir(),'SO1 native '));
  t.after(()=>rmSync(profile,{recursive:true,force:true}));
  const pet=join(profile,'node_modules','dsh-pet');
  mkdirSync(pet,{recursive:true});
  const entry=join(pet,'package.json');
  writeFileSync(entry,JSON.stringify({name:'dsh-pet',version:'0.4.15'}));
  const select=bundles=>writeFileSync(join(profile,'package.json'),JSON.stringify({dsh:{profile:{bundles}}}));
  for(const list of [[name],['dsh-pet'],[name,'dsh-pet']]){
    select(list);assert.throws(()=>locate(entry));
  }
  select(['dsh-pet',name]);
  assert.equal(locate(entry).version,'0.4.15');
});
test('成功启动时只注册一次，使用同一个 Cordis 生命周期',async()=>{
  const {ctx,calls,load}=mock();
  await mount(ctx,location,ready,load);
  assert.equal(calls.length,2);assert.match(calls[0],/native\/test.js$/);assert.match(calls[1],/native/);
});
test('旧客户端不能接管新版宿主，未验证版本只启动原版',async()=>{
  for(const version of ['0.4.14','0.4.16']){
    const {ctx,calls,load}=mock();
    await mount(ctx,{...location,version},ready,load);
    assert.match(calls[1],/lib\/index.js$/);
    assert.match(calls[2],/fallback/);
  }
});
test('缺 Python、构建失败或版本不符时回退原宿主',async()=>{
  for(const version of ['0.4.15','0.4.16']){
    const {ctx,calls,load}=mock();
    await mount(ctx,{...location,version},async()=>{throw Error('Python')},load);
    assert.match(calls[0],/回退/);assert.match(calls[1],/lib\/index.js$/);assert.match(calls[2],/fallback/);
  }
});
test('停用时中止准备，已卸载的组合包不会迟到启动',async()=>{
  const {ctx,calls,load}=mock();
  await mount(ctx,location,async(_,signal)=>{ctx.dispose();assert.ok(signal.aborted);return ready()},load);
  assert.deepEqual(calls,[]);
});
test('已有宿主、或宿主启动到一半失败时不会重复注册',async()=>{
  const {ctx,calls,load}=mock();
  ctx.get=()=>({});
  await assert.rejects(mount(ctx,location,ready,load),/阻止重复/);
  assert.equal(calls.length,0);
  ctx.get=()=>undefined;
  let starts=0;
  await assert.rejects(mount(ctx,location,ready,async()=>({apply(){starts++;throw Error('failed')}})),/failed/);
  assert.equal(starts,1);
});
