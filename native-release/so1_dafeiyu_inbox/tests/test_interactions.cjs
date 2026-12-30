const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {create,actionsFor,allows}=require('../component/interactions.cjs');
const pet=classic=>({isDestroyed:()=>false,webContents:{
  on(){},send(){},isLoadingMainFrame:()=>false,
  executeJavaScript:async()=>({classic,clips:['猫待机','眨眼'],idle:'猫待机'})
}});
test('页面加载后等待角色异步就绪，首次配置重试后仍能读到动作和偏好',async()=>{
  const p=pet(true),window={};
  let attempts=0;
  const context=vm.createContext({window,sprites:[],setTimeout(fn){
    if(++attempts===53)context.sprites.push({assetRoot:'main',animations:{idle:['待机']}});
    fn();
  }});
  p.webContents.executeJavaScript=async code=>vm.runInContext(code,context);
  const api=create(new Map([['main',p]]),{interactionProfiles:{main:{flags:{qq:false}}}},()=>{},['待机','歪头偷看']);
  await new Promise(setImmediate);
  assert.equal(attempts,53);
  assert.equal(api.update('main').resolved.windowPeek,'歪头偷看');
  assert.equal(window.fishFeatures.qq,false);
});
test('窗口重载时忽略旧页面迟到的动作列表',async()=>{
  const p=pet(false);
  let load,finish;
  const first=new Promise(resolve=>{finish=resolve});
  p.webContents.on=(_,handler)=>{load=handler};
  p.webContents.executeJavaScript=()=>first;
  const api=create(new Map([['cat',p]]),{},()=>{},['旧版待机']);
  p.webContents.executeJavaScript=pet(false).webContents.executeJavaScript;
  await load();
  finish({classic:true,idle:'旧版待机'});
  await new Promise(setImmediate);
  assert.deepEqual(api.update('cat').clips,['猫待机','眨眼']);
});
test('角色隔离、回退和重新加载',async()=>{
  const a=pet(true),b=pet(false),config={};
  const pets=new Map([['main',a],['cat',b]]);
  const api=create(pets,config,()=>{},['啊呜吞件','待机呼吸休闲']);
  await new Promise(setImmediate);
  assert.equal(allows(a,'prank'),true);assert.equal(allows(a,'chatPrank'),false);
  assert.equal(actionsFor(a).bite.clip,'啊呜吞件');
  assert.equal(actionsFor(b).bite.clip,'猫待机');
  api.update('cat',{flags:{drop:false},prompt:'温柔',mapping:{bite:'眨眼'}});
  assert.equal(actionsFor(b).bite.clip,'眨眼');
  assert.equal(allows(b,'drop'),false);assert.equal(allows(a,'drop'),true);
  assert.equal(api.style,undefined);assert.equal(api.update('cat').prompt,undefined);
  assert.throws(()=>api.update('cat',{mapping:{bite:'../evil'}}));
  create(pets,JSON.parse(JSON.stringify(config)),()=>{},[]);
  await new Promise(setImmediate);
  assert.equal(actionsFor(b).bite.clip,'眨眼');
});
test('写盘失败保留原角色设置',async()=>{
  const p=pet(false);
  const api=create(new Map([['cat',p]]),{},()=>{throw Error('disk')},[]);
  await new Promise(setImmediate);
  assert.throws(()=>api.update('cat',{flags:{qq:false},prompt:'new'}));
  assert.equal(allows(p,'qq'),true);assert.equal(api.style,undefined);
});

test('鼠标与窗口默认启用，缺少素材的角色不会重启待机或借用其他角色的动作',async()=>{
  const a=pet(true),b=pet(false);
  const api=create(new Map([['main',a],['cat',b]]),{},()=>{},
    ['待机呼吸休闲','点击回应-元气挥手','点击回应-挠痒咯咯笑','歪头偷看']);
  await new Promise(setImmediate);
  for(const key of ['mouseGreeting','headPat','windowPeek','reactionSpeech']){
    assert.equal(allows(a,key),true);
    assert.equal(allows(b,key),true);
  }
  const original=actionsFor(a);
  assert.equal(original.mouseGreeting.clip,'点击回应-元气挥手');
  assert.equal(original.headPat.clip,'点击回应-挠痒咯咯笑');
  assert.equal(original.windowPeek.clip,'歪头偷看');
  for(const key of api.update('cat').reactionKeys)assert.equal(actionsFor(b)[key].clip,'');
  assert.throws(()=>api.update('cat',{mapping:{windowPeek:'歪头偷看'}}));
  assert.equal(api.update('cat',{mapping:{windowPeek:'眨眼'}}).resolved.windowPeek,'眨眼');
  assert.equal(api.update('cat',{mapping:{windowPeek:''}}).resolved.windowPeek,'');
  assert.equal(actionsFor(a).windowPeek.clip,'歪头偷看');
});

test('新玩法与原有设置独立保存，渲染端只收到本角色的动作和本地台词',async()=>{
  const p=pet(false),window={};
  const detect=p.webContents.executeJavaScript;
  p.webContents.executeJavaScript=async code=>{
    if(!code.startsWith('window.fishFeatures='))return detect();
    return vm.runInNewContext(code,{window});
  };
  const config={interactionProfiles:{cat:{prompt:'既有人设',mapping:{bite:'眨眼'},flags:{qq:false}}}};
  const pets=new Map([['cat',p]]);
  const api=create(pets,config,()=>{},[]);
  await new Promise(setImmediate);
  const text='";window.outside=true;//';
  api.update('cat',{flags:{mouseGreeting:false},mapping:{headPat:'眨眼'},lines:{headPat:'  摸摸\n   我  ',windowPeek:text}});
  api.update('cat',{flags:{reactionSpeech:false},lines:{mouseGreeting:'🐟'.repeat(46),other:'忽略'}});
  const opts=window.fishFeatures;
  assert.equal(window.outside,undefined);
  assert.equal(opts.mouseGreeting,false);
  assert.equal(opts.headPat,true);
  assert.equal(opts.reactionSpeech,false);
  assert.equal(opts.qq,false);
  assert.equal(opts.reactions.classic,false);
  assert.equal(opts.reactions.mouseGreeting.line,'🐟'.repeat(40));
  assert.equal(opts.reactions.headPat.line,'摸摸 我');
  assert.equal(opts.reactions.headPat.clip,'眨眼');
  assert.equal(opts.reactions.windowPeek.line,text);
  assert.equal(opts.reactions.windowPeek.clip,'');
  assert.equal(opts.events['眨眼'],'receive');
  assert.equal(opts.prompt,undefined);
  assert.equal(api.update('cat').lines.other,undefined);
  const again=create(pets,JSON.parse(JSON.stringify(config)),()=>{},[]);
  await new Promise(setImmediate);
  const result=again.update('cat',{lines:{headPat:'   '}});
  assert.equal(result.mapping.bite,'眨眼');
  assert.equal(result.mapping.headPat,'眨眼');
  assert.equal(result.prompt,undefined);assert.equal(config.interactionProfiles.cat.prompt,'既有人设');
  assert.equal(result.lines.windowPeek,text);
  assert.equal(window.fishFeatures.reactions.headPat.line,'');
  assert.equal(window.fishFeatures.mouseGreeting,false);
});
