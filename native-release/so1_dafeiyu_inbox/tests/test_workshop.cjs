'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {create,triggers,activeAt}=require('../component/workshop.cjs');
const rule={name:'招手',enabled:true,event:'mouseGreeting',period:'any',cooldown:5,idleSeconds:30,
  sequence:[{parallel:[{action:'mouseGreeting'},{say:'你好'}]}]};
function fixture(config={}){
  let now=1e6;
  const jobs=[];
  const runner={ready:()=>true,roles:()=>({idle:'idle',mouseGreeting:'wave'}),clips:()=>['idle','wave'],
    run:async job=>{jobs.push(job);return 'completed';}};
  const opts={config,driver:()=>runner,save(){},sync(){},clock:()=>now};
  return {...create(opts),opts,runner,config,jobs,advance:ms=>now+=ms};
}
test('按角色保存，重启后读取，同一事件只有一个接管者',()=>{
  const w=fixture(),a=w.write('a','save',rule).selected;
  assert.throws(()=>w.write('a','save',rule),/conflict/);
  w.write('a','save',{...rule,enabled:false});
  w.write('b','save',rule);
  const copy=fixture(JSON.parse(JSON.stringify(w.config)));
  assert.equal(copy.list('a').length,2);
  assert.equal(copy.list('a')[0].id,a);
  assert.throws(()=>copy.write('b','remove',{id:a}),/not_found/);
  copy.write('a','remove',{id:a});
  assert.deepEqual(triggers(copy.config,'a'),{});
  assert.ok(triggers(copy.config,'b').mouseGreeting);
  assert.equal(copy.write('c','save',{...rule,event:'manual'}).rows[0].enabled,false);
});
test('非法步骤、超长序列及写盘失败不改变配置',()=>{
  const w=fixture();
  for(const delta of [{cooldown:1},{event:'other'},{sequence:[{action:'other'}]},
    {sequence:Array(21).fill({wait:1})},{sequence:Array(6).fill({wait:10000})}]){
    assert.throws(()=>w.write('a','save',{...rule,...delta}));
  }
  assert.throws(()=>create({...w.opts,save(){throw Error();}}).write('a','save',rule),/save_failed/);
  assert.deepEqual(w.list('a'),[]);
});
test('忙碌不排队，遵守安静和气泡设置，冷却按规则判断',async()=>{
  const w=fixture(),fire=()=>w.fire('a',rule.event);
  w.write('a','save',rule);
  w.config.lifeQuiet=true;assert.equal(await fire(),false);w.config.lifeQuiet=false;
  w.runner.ready=()=>false;assert.equal(await fire(),false);w.runner.ready=()=>true;
  w.config.interactionProfiles={a:{flags:{reactionSpeech:false}}};
  assert.equal(await fire(),true);
  assert.equal(w.jobs[0].steps[0].speech,undefined);
  w.advance(4999);assert.equal(await fire(),false);
  w.advance(1);assert.equal(await fire(),true);
  assert.equal(w.jobs.length,2);
});
test('运行中不重复触发，停用时中断',async()=>{
  const w=fixture();
  const id=w.write('a','save',rule).selected;
  w.runner.run=(_,signal)=>new Promise(resolve=>signal.addEventListener('abort',()=>resolve('stopped')));
  const pending=w.fire('a',rule.event);
  w.advance(6000);
  assert.equal(await w.fire('a',rule.event),false);
  w.write('a','save',{...rule,id,enabled:false});
  assert.equal(await pending,false);
});
test('空闲依赖自主互动，昼夜边界互斥',async()=>{
  for(const hour of [6,7,21,22]){
    assert.equal(activeAt('day',hour),[7,21].includes(hour));
    assert.notEqual(activeAt('day',hour),activeAt('night',hour));
  }
  const w=fixture({lifeEnabled:false});
  w.write('a','save',{...rule,event:'idle'});
  assert.equal(await w.fire('a','idle'),false);
  w.config.lifeEnabled=true;
  assert.equal(await w.fire('a','idle'),true);
});
