'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const feedPoses = require('../component/feed-pose.cjs');

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const accepted = {status:200, body:JSON.stringify({ok:true, sleeping:false, changed:true})};
const actionsFor = () => ({ready:{clip:'张嘴'}, bite:{clip:'吞件'}, idle:{clip:'待机'}});

// 运行真实 rendererStep，模拟上游的双视频换源和宿主回执。
// 控制何时清除 sleeping，从而区分“宿主已收到请求”和“起床动作已完成”。
function scene({asleep=true, id='猫 & 鱼', reply, autoEnd=true, ...options}={}) {
  const calls=[], clips=[];
  const s = {
    sleeping:asleep, sleepPhase:asleep ? 'loop' : null,
    dragState:{active:false}, gen:0, front:0, videoA:new EventTarget(), videoB:new EventTarget(),
    stopMove(){},stopThrow(){},
    switchTo(clip) {
      this.anim=clip;
      clips.push(clip);
      this.gen++;
      this.front=1-this.front;
      const video=this.front ? this.videoB : this.videoA;
      video.onended=onHostEnd;
      if (autoEnd && clip==='吞件') queueMicrotask(()=>video.dispatchEvent(new Event('ended')));
    }
  };
  function onHostEnd(){}
  const context=vm.createContext({sprites:[s],Date,setInterval,clearInterval});
  const pet={isVisible:()=>true,isDestroyed:()=>false,webContents:{
    executeJavaScript:async code=>vm.runInContext(code,context)
  }};
  const pets=new Map([[id,pet]]);
  const host=async (...args)=>{
    calls.push(args);
    if (reply) return reply();
    s.sleepPhase='end';
    return accepted;
  };
  const poses=feedPoses({pets,host,actionsFor,pollMs:2,...options});
  const wakeEnd=()=>{s.sleepPhase=null;s.sleeping=false;};
  return {pet,pets,s,poses,clips,calls,wakeEnd,onHostEnd};
}

test('sleeping hover, leave and untrusted pose-only bite do not request wake or change videos',async()=>{
  const {poses,pet,calls,clips}=scene();
  for (const op of ['ready','leave','bite']) assert.equal(await poses.preview(pet,op),false);
  assert.deepEqual(calls,[]);
  assert.deepEqual(clips,[]);
});

test('awake hover, leave and drop respect role mappings and preserve native ended handler',async()=>{
  const {poses,pet,calls,clips,s,onHostEnd}=scene({asleep:false});
  await poses.preview(pet,'ready');
  await poses.preview(pet,'leave');
  await poses.preview(pet,'ready');
  const ticket=poses.begin(pet);
  assert.equal(await ticket.bite(),true);
  assert.equal(await poses.preview(pet,'leave'),false);
  assert.equal(await ticket.canDeliver(),true);
  assert.deepEqual(clips,['张嘴','待机','张嘴','吞件']);
  assert.equal(s.videoA.onended,onHostEnd);
  assert.equal(calls.length,0);
  s.dragState={active:false};
  assert.equal(await ticket.canDeliver(),false);
});

test('two drops share one wake, even after six seconds, then each gets its own playback',async t=>{
  let now=1;
  t.mock.method(Date,'now',()=>now);
  const {poses,pet,calls,clips,wakeEnd}=scene();
  const one=poses.begin(pet),two=poses.begin(pet);
  const playing=one.bite();
  await delay(10);
  now+=6500;
  await delay(10);
  assert.deepEqual(calls,[['POST','/dsh-pet-7340/wake?pet='+encodeURIComponent('猫 & 鱼'),'{}']]);
  assert.deepEqual(clips,[]);
  now+=3542;
  wakeEnd();
  assert.equal(await playing,true);
  assert.equal(await one.canDeliver(),true);
  assert.equal(await two.bite(),true);
  assert.equal(await one.canDeliver(),false);
  assert.equal(await two.canDeliver(),true);
  assert.deepEqual(clips,['吞件','吞件']);
});

test('already waking uses host transition, no second request',async()=>{
  const {poses,pet,s,calls,wakeEnd}=scene();
  s.sleepPhase='end';
  const result=poses.begin(pet).bite();
  await delay(8);
  wakeEnd();
  assert.equal(await result,true);
  assert.equal(calls.length,0);
});

test('one sleeping pet does not hold up, or wake, a different pet',async()=>{
  const a=scene(), b=scene({asleep:false});
  a.pets.set('other',b.pet);
  const waiting=a.poses.begin(a.pet).bite();
  assert.equal(await a.poses.begin(b.pet).bite(),true);
  assert.deepEqual(b.clips,['吞件']);
  assert.deepEqual(a.clips,[]);
  a.wakeEnd();
  assert.equal(await waiting,true);
  assert.equal(a.calls.length,1);
});

test('wake failures, bad bodies, missing pet and stuck renderer yield no animation',async()=>{
  for (const reply of [
    ()=>({status:500,body:accepted.body}), ()=>({status:200,body:'not JSON'}),
    ()=>({status:200,body:'{"ok":false}'}), ()=>{throw Error('offline')},
    ()=>new Promise(()=>{}), ()=>accepted
  ]) {
    const {poses,pet,clips}=scene({reply,requestMs:15,wakeMs:20});
    const ticket=poses.begin(pet);
    assert.equal(await ticket.bite(),false);
    assert.equal(await ticket.canDeliver(),false);
    assert.deepEqual(clips,[]);
  }
  const {poses,pet,pets,calls}=scene({renderMs:20});
  pets.clear();
  assert.equal(await poses.begin(pet).bite(),false);
  pet.webContents.executeJavaScript=()=>new Promise(()=>{});
  assert.equal(await poses.begin(pet).bite(),false);
  assert.equal(calls.length,0);
});

test('closing, dragging, freezing, hiding or replacing the window cancels a pending wake',async()=>{
  for(const interrupt of [
    ({pet})=>pet.isDestroyed=()=>true, ({s})=>s.dragState={active:false},
    ({s})=>s.frozen=true, ({pet})=>pet.isVisible=()=>false, ({pets})=>pets.clear()
  ]){
    const h=scene();
    const ticket=h.poses.begin(h.pet), result=ticket.bite();
    await delay(8);
    interrupt(h);
    h.wakeEnd();
    assert.equal(await result,false);
    assert.equal(await ticket.canDeliver(),false);
    assert.deepEqual(h.clips,[]);
  }
});

test('media failure or renewed sleep cannot send the pet walking',async()=>{
  for (const mode of ['decode','sleep','timeout']) {
    const {poses,s,pet}=scene({asleep:false,autoEnd:false,biteMs:35});
    const ticket=poses.begin(pet),result=ticket.bite();
    await delay(8);
    if (mode==='sleep')s.sleeping=true;
    if (mode!=='timeout')s.videoB.dispatchEvent(new Event(mode==='decode'?'error':'ended'));
    assert.equal(await result,false);
    assert.equal(await ticket.canDeliver(),false);
  }
});
