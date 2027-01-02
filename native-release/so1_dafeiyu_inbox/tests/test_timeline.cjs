const test=require('node:test');
const assert=require('node:assert/strict');
const {parse,listen}=require('../component/local-api.cjs');
const {compile}=require('../component/timeline.cjs');
const clips=['idle','run','nice'],roles={idle:'idle',walk:'run',celebrate:'nice',gamePeek:''};
const plan=sequence=>compile(sequence,clips,roles);
test('演出先按当前角色解析，归位使用开始位置，缺失的可选动作使用待机',()=>{
  const flow=plan([{action:'walk',target:'screen_center'}, {parallel:[
    {action:'proud'},{say:'搞定！',delayMs:300},{effect:'heart',durationMs:600}
  ]},{wait:400},{action:'return_home'}]);
  assert.deepEqual(flow[0].body,{kind:'move',clip:'run',durationMs:1000,x:.5,y:.5,home:false});
  assert.equal(flow[1].body.clip,'nice');
  assert.equal(flow[1].speech.delayMs,300);
  assert.equal(flow[1].effect.durationMs,600);
  assert.equal(flow[2].wait,400);
  assert.equal(flow[3].body.home,true);
  assert.equal(plan([{action:'peek'}])[0].body.clip,'idle');
  assert.equal(plan([{animation:'nice.webm'}])[0].body.clip,'nice');
});
test('同一拍只能有一条身体轨道、一条气泡和一条特效',()=>{
  for(const parallel of [[{action:'walk'},{action:'proud'}],[{say:'a'},{say:'b'}],
    [{animation:'nice'},{action:'return_home'}],[{effect:'sparkle'},{effect:'heart'}]]){
    assert.throws(()=>plan([{parallel}]),/track_conflict/);
  }
});
test('拒绝任意路径、未知动作、嵌套和越界参数',()=>{
  for(const value of [[],Array(21).fill({wait:1}),[{}],[null],[{wait:0}],[{wait:12,action:'walk'}],
    [{parallel:[]}],[{parallel:[{parallel:[{say:'a'}]}]}],[{action:'__proto__'}],[{action:'constructor'}],
    [{animation:'../nice.webm'}],[{action:'return_home',target:'other'}],[{effect:'custom'}],
    [{action:'walk',target:{x:1,y:1.1}}],[{action:'walk',target:null}],[{say:'x',delayMs:-1}],
    [{action:'idle',loop:true}],[{say:'x'.repeat(161)}],[{effect:'pulse',durationMs:9999}]]){
    assert.throws(()=>plan(value));
  }
  assert.throws(()=>parse('sequence',{sequence:[{wait:1}],priority:10},clips,roles));
});
test('HTTP 接口在开始前拒绝后半段的无效指令，状态中不泄露台词',async t=>{
  const calls=[];
  const a=await listen({roles:()=>roles,clips:()=>clips,ready:()=>true,run:async job=>{
    calls.push(job);return 'completed';
  }},'fixture',0);
  t.after(()=>a.close());
  const req=(path,body)=>fetch('http://127.0.0.1:'+a.port+'/'+path,{method:body?'POST':'GET',
    headers:{authorization:'Bearer fixture','content-type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await req('capabilities')).status,200);
  assert.equal((await req('sequence',{sequence:[{say:'ok'},{animation:'unknown'}]})).status,404);
  assert.equal(calls.length,0);
  assert.equal((await req('sequence',{priority:5,sequence:[{say:'这句话不回传'}]})).status,202);
  assert.equal(calls[0].priority,5);
  assert.equal((await (await req('status')).text()).includes('这句话不回传'),false);
});
