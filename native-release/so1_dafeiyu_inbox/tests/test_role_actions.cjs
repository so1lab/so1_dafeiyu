const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {resolve,create,roles,actionsFor}=require('../component/interactions.cjs');
const defaults=require('../component/actions.json');

test('原版保留全部专属动作和逐帧参数，手动换片只改变指定角色',()=>{
  const originals=Object.keys(roles).map(k=>defaults[k]?.clip||roles[k][1]).filter(Boolean);
  const result=resolve({},originals,true,defaults.idle.clip);
  assert.equal(Object.keys(roles).length,24);
  for(const k of Object.keys(roles)){
    assert.equal(result[k].clip,defaults[k]?.clip||roles[k][1],k);
    assert.equal(result[k].portable,false,k);
  }
  assert.deepEqual(result.walk.phase,defaults.walk.phase);
  const custom=resolve({mapping:{desktopSweep:'任意短片'}},[...originals,'任意短片'],true,defaults.idle.clip);
  assert.equal(custom.desktopSweep.source,'manual');
  assert.equal(custom.desktopSweep.portable,true);
  assert.equal(custom.desktopPush.portable,false);
});

async function load(animations){
  const context=vm.createContext({sprites:[{assetRoot:'cat',animations}],window:{}});
  const pet={isDestroyed:()=>false,webContents:{on(){},send(){},isLoadingMainFrame:()=>false,
    executeJavaScript:async code=>vm.runInContext(code,context)}};
  const api=create(new Map([['cat',pet]]),{},()=>{},['大肥鱼专属']);
  await new Promise(setImmediate);
  return {options:patch=>api.update('cat',patch),pet,context};
}
test('第三方角色按原生池和中英文动作名匹配，支持相近动作与手动覆盖',async()=>{
  const {options,context}=await load({idle:['sleepy_idle'],clicks:['petting'],drag:['C02'],
    moves:{actions:[{name:'M01',params:{label:'额外数据'}}]},impacts:['hit01'],
    categories:[{id:'非动作',description:'不是素材',actions:['招手','开心','peek','phone','接住','push','think','/bad']}]});
  const d=options();
  assert.equal(d.resolved.walk,'M01');
  assert.equal(d.resolved.desktopWalk,'M01');
  assert.equal(d.resolved.gamePeek,'peek');
  assert.equal(d.resolved.desktopSweep,'push');
  assert.equal(d.resolved.bite,'接住');
  assert.equal(d.resolved.qqReply,'phone');
  assert.equal(d.resolved.celebrate,'开心');
  assert.equal(d.resolved.lifted,'C02');
  assert.equal(d.sources.desktopSweep,'similar');
  assert.equal(context.window.fishFeatures.gestures.flick.clip,'hit01');
  assert.equal(d.clips.length,12);
  assert.equal(options({mapping:{walk:'接住'}}).resolved.walk,'接住');
  assert.equal(options({mapping:{walk:''}}).resolved.walk,'M01');
  assert.throws(()=>options({mapping:{gamePeek:'大肥鱼专属'}}));
});
test('精简角色使用自己的待机、行走和点击，缺少鼠标动作时不强制重播',async()=>{
  const {pet,options}=await load({idle:['breathing'],moves:{actions:[{name:'02'}]},clicks:['03']});
  const d=options();
  assert.equal(d.resolved.bite,'breathing');
  assert.equal(d.sources.bite,'idle');
  assert.equal(d.resolved.walk,'02');
  assert.equal(d.resolved.headPat,'03');
  assert.equal(d.resolved.windowPeek,'');
  for(const k of Object.keys(roles))assert.ok(!d.resolved[k]||d.clips.includes(d.resolved[k]));
  assert.equal(actionsFor(pet).desktopScan.portable,true);
  assert.equal(options({mapping:{idle:'03'}}).resolved.bite,'03');
});
test('未知及已删除的动作不会跨素材根借用',()=>{
  const empty=resolve({mapping:{gamePeek:'歪头偷看'}},[],false);
  for(const k of Object.keys(roles))assert.equal(empty[k].clip,'');
  const minimal=resolve({mapping:{gamePeek:'removed'}},['a'],false,'a');
  assert.equal(minimal.gamePeek.source,'idle');
  assert.equal(minimal.gamePeek.clip,'a');
});
