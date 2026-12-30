'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const create=require('../component/hand-core.cjs'),guard=require('../component/task-guard.cjs');
const install=require('../component/hand-renderer.cjs');
const area={x:0,y:0,width:1000,height:800},hit={x:440,y:350,w:120,h:150};
const open={openPalm:true,spread:true},close={gap:.22},load={gap:.88,middleGap:.19,cocked:true};
const hand=(f={})=>({state:'hand',px:.5,py:.5,gap:.94,middleGap:.91,...f});
function trace(){
  const b=create();let t=0;
  const next=(f={},n=1,dt=.033)=>Array.from({length:n},()=>b.sample(f===null?null:hand(f),t+=dt,area,hit));
  return next;
}
test('单手张掌唤醒、捏合、短暂遮挡、松手防抖',()=>{
  const next=trace();
  assert(next(close,16).every(x=>!x.action));next(open,15);
  assert.equal(next(close,4).at(-1).action,'grab');
  next(null,5);assert.equal(next(close)[0].action,'move');
  assert.equal(next({},4).at(-1).action,'drop');
});
test('侧手补抓和跟踪丢失自动放下',()=>{
  const next=trace();next(open,16);next({},1,1);
  next(open,15);next({gap:.4},30);
  assert.equal(next(close,7).at(-1).action,'grab');
  assert.equal(next(null,1,.44)[0].action,'drop');
  assert(next(close,12).every(x=>!x.action));
});
test('中指蓄力与快速弹开均要求第二帧确认',()=>{
  for(const n of [3,6]){
    const next=trace();next(open,15);next(load,n);
    assert.equal(next()[0].action,undefined);
    assert.equal(next()[0].action,'flick');
    assert(next({},15).every(x=>!x.action));
  }
});
test('遮挡、慢松、三指重叠、深度错位和未对准不会弹飞或抓取',()=>{
  for(const seq of [
    [[load,6],[null,7],[{},8]],
    [[load,6],...Array.from({length:16},(_,k)=>[{middleGap:.20+k*.04},1]),[{},5]],
    [[{gap:.2,middleGap:.21,ambiguous:true},16]],
    [[{...close,pinchBlocked:true},15]],[[{px:.28},9],[{...load,px:.28},8],[{px:.28},6]]
  ]){
    const next=trace();next(open,15);
    for(const args of seq)assert(next(...args).every(x=>!x.action),JSON.stringify(args));
  }
});
test('真实任务抢占、跟手位移、飞行结束和销毁不残留令牌',()=>{
  let now=0,frame,thrown=0;
  const s={pos:{x:440,y:350},hitRect:{...hit,x:0,y:0},halfW:60,halfH:75,size:120,winH:150,
    pet:{},dragState:{active:false},animations:{drag:['提起'],idle:['待机']},playOnce(n){this.anim=n},
    switchTo(n){this.anim=n},stopMove(){},stopThrow(){this.throwRef=null},sendBounds(x,y){this.pos={x,y}},
    throwWith(a,p){this.throwRef=1;thrown++;assert(p>0)}};
  const ctx=vm.createContext({sprites:[s],window:{addEventListener(){},removeEventListener(){}},VIEW:{...area,w:1000,h:800},
    CONFIG:{scale:1},performance:{now:()=>now},requestAnimationFrame:fn=>{frame=fn;return 1},cancelAnimationFrame(){frame=null},
    setInterval(){},clearInterval(){},area});
  vm.runInContext('('+install+')('+create+','+guard+',area,"token")',ctx);
  const next=(f,n)=>{while(n--){now+=33;s.fishHands.accept(hand(f),false);if(frame)frame(now);}};
  s.positionPickPending=true;
  next(open,16);next(close,5);assert.equal(s.anim,undefined);
  assert.equal(s.fishHands.accept(hand(open),false).state,'busy');
  s.positionPickPending=false;
  next(open,16);next(close,5);assert.equal(s.anim,'提起');next({...close,px:.62},10);
  assert(s.pos.x>530);
  vm.runInContext('('+guard+')("acquire","qq")',ctx);
  assert.deepEqual([...s.fishTaskGuard.tokens],['qq']);assert.equal(frame,null);
  vm.runInContext('('+guard+')("release","qq")',ctx);
  s.pos.x=440;next(open,15);next(load,6);next({},3);assert.equal(thrown,1);
  s.throwRef=null;frame(now);assert.equal(s.fishTaskGuard.tokens.size,0);
  s.fishHands.dispose();assert(!s.fishHands);
});
test('头部、躯干和侧边吸附均可蓄力，金圈锁定后不追随手指跳变',()=>{
  for(const [px,py] of [[.5,.46],[.5,.59],[.555,.59]]){
    const next=trace();next({...open,px,py},16);
    const lock=next({...load,px,py},7).at(-1);
    assert.equal(lock.state,'armed');
    assert(lock.x<=553.1);
    assert.deepEqual(next(null,2).at(-1),lock);
    const first=next({px:px+.015,py})[0];
    assert.deepEqual(first,lock);
    assert.equal(next({px,py})[0].action,'flick');
  }
});
test('掌心移出锁定范围时即使弹开也不发射',()=>{
  const next=trace();next(open,16);next(load,6);
  assert(next({px:.66},6).every(x=>!x.action));
});
test('大肥鱼沿纵深翻滚，全程不移动窗口，跑回来恢复大小',()=>{
  let now=100,frame;
  const video={readyState:4,currentTime:0,ended:false,style:{scale:'',translate:'',transform:'scaleX(-1)'}};
  const s={assetRoot:'main',pos:{x:440,y:350},hitRect:{x:0,y:0,w:120,h:150},
    pet:{},dragState:{},animations:{drag:['提起'],idle:['待机']},front:0,videoA:{},videoB:video,
    stopMove(){},stopThrow(){},playOnce(name){this.anim=name;},sendBounds(x,y){this.pos={x,y};},
    switchTo(name,once){assert.equal(once,true);this.anim=name;this.front=1;}};
  const ctx=vm.createContext({sprites:[s],window:{addEventListener(){},removeEventListener(){}},VIEW:area,
    CONFIG:{scale:1},performance:{now:()=>now},requestAnimationFrame:fn=>{frame=fn;return 1},
    cancelAnimationFrame(){frame=null;},setInterval(){},clearInterval(){},area});
  vm.runInContext('('+install+')('+create+','+guard+',area,"roll")',ctx);
  for(const [data,n] of [[open,16],[load,6],[{},3]]){
    for(let i=0;i<n;i++){now+=33;s.fishHands.accept(hand(data),false);}
  }
  const tick=n=>{video.currentTime=n/24;frame(now+video.currentTime*1000);};
  assert.equal(s.anim,'弹飞又爬起');
  s.sendBounds=()=>assert.fail('depth animation must not reposition the window');
  tick(16);assert(Number(video.style.scale)<1&&video.style.translate.startsWith('0px -'));
  tick(31);const far=Number(video.style.scale);assert(far>.5&&far<.6);
  tick(84);assert.equal(Number(video.style.scale),far);
  tick(116);assert(Number(video.style.scale)>far&&Number(video.style.scale)<1);
  tick(145);assert.equal(Number(video.style.scale),1);assert(s.fishTaskGuard.tokens.has('roll'));
  tick(186);assert.equal(s.anim,'待机');assert.equal(s.fishTaskGuard.tokens.size,0);
  assert.deepEqual(video.style,{scale:'',translate:'',transform:'scaleX(-1)'});
  s.front=0;video.currentTime=0;now+=9000;
  for(const [data,n] of [[open,16],[load,6],[{},3]]){
    for(let i=0;i<n;i++){now+=33;s.fishHands.accept(hand(data),false);}
  }
  tick(22);assert(Number(video.style.scale)<1);
  s.fishHands.dispose();
  assert.deepEqual(video.style,{scale:'',translate:'',transform:'scaleX(-1)'});
  assert.equal(s.fishTaskGuard.tokens.size,0);
});
test('提起只播一次，长捏循环悬空，松手立即停在原处并播放落地',()=>{
  let now=0,frame;
  const video={readyState:4,currentTime:0};
  const s={assetRoot:'main',pos:{x:440,y:350},hitRect:{x:0,y:0,w:120,h:150},halfW:60,halfH:75,size:120,winH:150,
    pet:{},dragState:{},animations:{drag:['提起'],idle:['待机']},front:0,videoA:{},videoB:video,
    stopMove(){},stopThrow(){},playOnce(name){this.anim=name;},sendBounds(x,y){this.pos={x,y};},
    switchTo(name,once){assert.equal(once,true);this.anim=name;this.front=1;}};
  const ctx=vm.createContext({sprites:[s],window:{addEventListener(){},removeEventListener(){}},VIEW:{w:1000,h:800,...area},
    CONFIG:{scale:1},performance:{now:()=>now},requestAnimationFrame:fn=>{frame=fn;return 1},
    cancelAnimationFrame(){frame=null;},setInterval(){},clearInterval(){},area});
  vm.runInContext('('+install+')('+create+','+guard+',area,"lift")',ctx);
  const next=(f,n)=>{while(n--){now+=33;s.fishHands.accept(hand(f),false);if(frame)frame(now);}};
  next(open,16);next(close,5);assert.equal(s.anim,'被提起来');
  for(let j=0;j<3;j++){
    video.currentTime=123/24;next({...close,px:.56},3);
    assert.equal(video.currentTime,82/24);
  }
  assert(s.pos.x>440);
  next({},5);const drop={...s.pos};
  assert.equal(video.currentTime,122/24);
  next({px:.62},10);assert.deepEqual(s.pos,drop);
  assert(s.fishTaskGuard.tokens.has('lift'));
  video.currentTime=167/24;next({},1);
  assert.equal(s.anim,'待机');assert.equal(s.fishTaskGuard.tokens.size,0);
  assert.equal(s.customPos.rx,(drop.x+60)/1000);
});
test('15–60 fps 容错：稍有间隙、未蜷小指、小幅快弹，仍需确认帧',()=>{
  for(const hz of [15,24,30,60]){
    for(const contact of [{middleGap:.395,middlePose:true},{middleGap:.23,flickProbe:true,flickBent:true},load]){
      const next=trace(),dt=1/hz;
      next(open,Math.ceil(hz*.55),dt);
      assert.equal(next(contact,Math.ceil(hz*.25),dt).at(-1).state,'armed');
      const edge={middleGap:contact.middlePose?.9:.635,fired:true};
      assert.equal(next(edge,1,dt)[0].action,undefined);
      assert.equal(next(edge,1,dt)[0].action,'flick');
      assert(next(edge,5,dt).every(s=>!s.action));
    }
  }
});
test('落地和飞行动画只跟踪手掌，不积压动作；离开镜头后需重新唤醒',()=>{
  for(const visible of [true,false]){
    const brain=create();let t=0;
    const sample=(f,b=false)=>brain.sample(f&&hand(f),t+=.033,area,hit,false,b);
    for(let j=0;j<18;j++)sample(open);
    for(let j=0;j<240;j++)assert(!sample(visible?(j%12<7?load:{}):null,true).action);
    assert(!sample({}).action);
    for(let j=0;j<7;j++)sample(load);
    sample({});
    assert.equal(sample({}).action,visible?'flick':undefined);
  }
});
test('深度不匹配、缓慢松手、单帧峰值不能误弹',()=>{
  const next=trace();next(open,18);
  next({flickBent:false,flickProbe:true,middleGap:.2},9);
  assert(next({fired:true},4).every(o=>!o.action));
  next(load,7);
  for(let j=0;j<21;j++)assert(!next({middleGap:.2+j*.031,fired:j>13})[0].action);
  next({},18);next(load,7);next({middleGap:.64,fired:true});
  assert(next(load,5).every(o=>!o.action));
});
