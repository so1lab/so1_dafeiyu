'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const vm=require('node:vm');
const pulse=require('../component/life-renderer.cjs');
const core=require('../component/life-core.cjs');
const reactions=require('../component/desktop-reactions.cjs');
const guard=require('../component/task-guard.cjs');
const walk=require('../component/actions.json').walk;

// 用真实的生活调度器运行，只有视频、鼠标和时钟来自测试夹具。
function harness(){
  let now=1e6,seq=0;
  const timers=new Map(), listeners=new Map(), words=[];
  const flags={mouseGreeting:true,headPat:true,windowPeek:true,reactionSpeech:true,reactions:{
    classic:true,mouseGreeting:{clip:'挥手'},headPat:{clip:'笑'},windowPeek:{clip:'歪头'}}};
  const win={
    fishFeatures:flags,
    addEventListener(name,f){if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(f);},
    removeEventListener(name,f){listeners.get(name)?.delete(f);}
  };
  const send=(type,data={})=>{for(const f of listeners.get(type)||[])f({type,isTrusted:true,target:{closest:()=>true},...data});};
  const video=()=>({listeners:{},addEventListener(t,f){this.listeners[t]=f;},removeEventListener(t){delete this.listeners[t];},
    emit(type){this.ended=type==='ended';this.listeners[type]?.({target:this,type});}});
  const s={
    pet:{id:'main',workStatusEnabled:false},assetRoot:'main',animations:{idle:['待机']},
    hitRect:{x:50,y:20,w:100,h:140},winOffset:{x:45,y:15},hoverBody:true,dragState:{active:false},
    pos:{x:400,y:400},halfW:80,halfH:70,size:160,winH:140,moveRef:null,throwRef:null,posFollow:null,
    videoA:video(),videoB:video(),front:0,stopMove(){},stopThrow(){},sendBounds(){},
    switchTo(name){this.anim=name;this.videoA.src='file:///'+encodeURIComponent(name)+'.webm';},
    playIdle(){this.switchTo('待机');},handleEnded(){this.playIdle();},
    showWhisper(text,image,url,duration,anim){
      assert.equal(anim,false);words.push(text);this.whisperOn=true;this.whisperView={text};
    },
    clearWhisper(){this.whisperOn=false;this.whisperView=null;}
  };
  const ctx=vm.createContext({sprites:[s],VIEW:{x:0,y:0,w:1280,h:720},CONFIG:{scale:1},window:win,
    Date:class extends Date{static now(){return now;}},walk,core:saved=>core(saved,()=>.1),
    setTimeout(fn,ms){timers.set(++seq,{at:now+ms,fn});return seq;},clearTimeout(n){timers.delete(n);}
  });
  function tick(data={}){
    ctx.env={now,hour:10,idle:1,enabled:true,visible:true,area:{x:0,y:0,width:1280,height:720},...data};
    return vm.runInContext('('+pulse.toString()+')(core,env,{},walk,'+reactions.toString()+')',ctx);
  }
  function advance(ms){
    now+=ms;
    for(const [id,t] of timers)if(t.at<=now){timers.delete(id);t.fn();}
  }
  const move=(x=50,y=30,extra={})=>send('mousemove',{clientX:x+95,clientY:y+35,buttons:0,...extra});
  const rub=(y=30)=>{for(const x of [20,55,21,60]){move(x,y);advance(95);}};
  tick();
  const lock=(action,key)=>vm.runInContext('('+guard.toString()+')('+JSON.stringify(action)+','+JSON.stringify(key)+')',ctx);
  return {win,s,flags,send,advance,tick,move,rub,words,listeners,lock,life:s.fishLife};
}

test('任务打断摸头后，没有后续送件也应在最后一次解锁时立即退出吞件末帧',()=>{
  const {s,life,lock,rub}=harness();
  rub();s.videoA.emit('playing');
  lock('acquire','file');lock('acquire','second');
  life.hold('收到文件');
  s.switchTo('啊呜吞件',true);
  s.videoA.emit('playing');s.videoA.emit('ended');s.handleEnded();
  lock('release','second');
  assert.equal(s.anim,'啊呜吞件');assert.equal(life.held,true);
  lock('release','file');
  assert.equal(s.anim,'待机');assert.equal(life.held,false);
});

test('悬停满 1.2 秒才挥手，出画才说话，生活采样不打断，停着不重播',()=>{
  const {s,life,move,advance,tick,words}=harness();
  move();advance(1199);assert.equal(s.anim,'待机');
  advance(1);assert.equal(s.anim,'挥手');assert.equal(words.length,0);
  s.videoA.emit('playing');assert.equal(words.length,1);
  assert.equal(life.run.activity,'mouse_greeting');
  assert.ok(!life.externalUntil);
  for(let i=0;i<6;i++){advance(2000);tick();assert.equal(s.anim,'挥手');}
  s.videoA.emit('ended');s.handleEnded();
  assert.equal(s.anim,'待机');assert.equal(s.whisperOn,false);
  advance(50000);move();advance(1200);
  assert.equal(s.anim,'待机');
  assert.equal(life.events.length,0);
});

test('鼠标移出、按下、穿透离开和拖入文件会取消计时',()=>{
  for(const stop of [h=>h.move(-5),h=>h.send('pointerdown'),h=>h.s.hoverBody=false,
    h=>h.send('dragenter'),h=>h.move(40,20,{buttons:1}),h=>h.send('blur')]){
    const h=harness();h.move();stop(h);h.advance(1300);
    assert.equal(h.s.anim,'待机');
  }
});

test('头部左右换向才算摸头，可接在招手后，不因轻微抖动或划过身体触发',()=>{
  const h=harness();
  h.rub(120);assert.equal(h.s.anim,'待机');
  for(const x of [20,21,20,22,20,24]){h.move(x);h.advance(60);}
  assert.equal(h.s.anim,'待机');
  h.advance(1250);assert.equal(h.s.anim,'挥手');
  h.s.videoA.emit('playing');h.rub();
  assert.equal(h.s.anim,'笑');assert.equal(h.life.run.activity,'head_pat');
  h.s.videoA.emit('playing');assert.equal(h.words.length,2);
  h.life.hold('投喂任务');
  assert.equal(h.s.anim,'待机');assert.equal(h.s.whisperOn,false);
  assert.equal(h.life.reactions.active,false);
});

test('睡眠、任务、安静模式、游戏、锁屏、菜单和全屏期间均不抢占',()=>{
  for(const patch of [{sleeping:true},{frozen:true},{fishGameToken:'a'},{chatOpen:true},{menuOpen:true},
    {workOn:true},{whisperOn:true},{fishTaskGuard:{tokens:new Set(['test'])}},{fishQQReply:{}},{playback:'native'}]){
    const h=harness();Object.assign(h.s,patch);
    h.rub();assert.equal(h.life.reactions.peek(),false);assert.equal(h.s.anim,'待机');
  }
  for(const flag of ['suspended','quietMode','fullscreen','busy']){
    const h=harness();h.tick({[flag]:true});h.move();h.advance(1400);
    assert.equal(h.life.reactions.peek(),false);assert.equal(h.s.anim,'待机');
  }
});

test('窗口限频、角色自定义台词和气泡所有权互不干扰',()=>{
  const h=harness();
  h.flags.reactions.windowPeek.line='猫猫来啦';
  assert.equal(h.life.reactions.peek(),true);h.s.videoA.emit('playing');
  assert.deepEqual(h.words,['猫猫来啦']);assert.equal(h.life.reactions.speaking,true);
  h.s.whisperView={text:'新来的消息'};
  h.s.switchTo('回复QQ消息');
  assert.equal(h.s.whisperView.text,'新来的消息');
  assert.equal(h.life.reactions.active,false);
  h.s.clearWhisper();h.s.playIdle();h.advance(2000);
  assert.equal(h.life.reactions.peek(),false);
  h.advance(35000);h.flags.reactionSpeech=false;
  assert.equal(h.life.reactions.peek(),true);
  h.s.videoA.emit('playing');assert.equal(h.words.length,1);
});

test('其他角色不串用默认台词，关闭开关和释放窗口后不响应',()=>{
  const h=harness();
  h.flags.mouseGreeting=false;h.flags.headPat=false;h.flags.reactions.classic=false;
  h.rub();h.advance(1400);assert.equal(h.s.anim,'待机');
  h.flags.reactions.windowPeek={clip:'',line:''};
  assert.equal(h.life.reactions.peek(),false);
  h.flags.reactions.windowPeek.line='偷看一下';
  assert.equal(h.life.reactions.peek(),true);assert.equal(h.s.anim,'待机');
  assert.deepEqual(h.words,['偷看一下']);
  h.flags.mouseGreeting=true;h.move();h.life.dispose();h.advance(1500);
  assert.equal(h.listeners.get('mousemove').size,0);assert.equal(h.s.anim,'待机');
});

test('工坊替代默认招手和摸头，每轮空闲只请求一次',()=>{
  const h=harness(),events=[];
  h.win.postMessage=v=>{if(v.type==='so1-workshop-trigger')events.push(v.kind);};
  const rule={period:'any',cooldown:5,idleSeconds:30};
  h.flags.workshop={mouseGreeting:rule,idle:rule,headPat:rule};
  h.move();h.advance(1300);
  assert.equal(h.s.anim,'待机');
  h.rub();
  h.tick({idle:32});h.tick({idle:33});
  h.tick({idle:0});h.tick({idle:31});
  assert.deepEqual(events,['mouseGreeting','headPat','idle','idle']);
});
