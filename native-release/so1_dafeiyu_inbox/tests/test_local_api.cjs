const test=require('node:test');
const assert=require('node:assert/strict');
const {listen,queue}=require('../component/local-api.cjs');
const tick=()=>new Promise(r=>setImmediate(r));
async function fixture(t){
  const calls=[];
  const driver={clips:()=>['歪头偷看','挥手'],ready:()=>true,run:async job=>{
    calls.push(job);
    return 'completed';
  }};
  const api=await listen(driver,'test-only',0);
  t.after(()=>api.close());
  const url='http://127.0.0.1:'+api.port+'/';
  const send=async(path,body,headers={})=>{
    const r=await fetch(url+path,{method:body===undefined?'GET':'POST',
      headers:{authorization:'Bearer test-only','content-type':'application/json',...headers},
      body:typeof body==='string'?body:JSON.stringify(body)});
    return {status:r.status,...await r.json()};
  };
  return {driver,calls,api,send};
}
test('本机 API 使用令牌和严格 JSON，拒绝网页、错误端口占用与过大请求',async t=>{
  const {send,api,driver}=await fixture(t);
  await assert.rejects(listen(driver,'other',api.port),{code:'EADDRINUSE'});
  assert.equal((await send('status',undefined,{authorization:''})).status,401);
  assert.equal((await send('actions',undefined,{origin:'https://example.org'})).status,403);
  assert.equal((await send('play','{')).status,400);
  assert.equal((await send('say','a'.repeat(5000))).status,413);
  assert.equal((await send('move',{}, {'content-type':'text/plain'})).status,415);
  assert.equal((await send('other')).status,404);
});
test('只接受清单中的 WebM 与限定参数，状态不含气泡正文',async t=>{
  const {send,calls,driver}=await fixture(t);
  assert.deepEqual((await send('actions')).actions,['歪头偷看.webm','挥手.webm']);
  for(const animation of ['../a.webm','http://example.org/a.webm','C:\\file.webm','%2fa'])assert.equal((await send('play',{animation})).status,400);
  assert.equal((await send('play',{animation:'未注册'})).status,404);
  for(const [route,body] of [['say',{text:' '}],['move',{x:0,y:2}],['play',{animation:'挥手',loop:1}],
    ['stop',{id:null}],['say',{text:'hi',priority:-1}],['move',{x:0,y:0,path:'x'}]]){
    assert.equal((await send(route,body)).status,400);
  }
  assert.equal(calls.length,0);
  assert.equal((await send('play',{animation:'挥手.webm'})).status,202);
  await send('move',{x:0,y:1});
  await send('say',{text:'保密台词'});
  assert.equal(calls[0].clip,'挥手');
  assert.equal(calls[1].durationMs,800);
  const status=await send('status');
  assert.equal(status.recent.length,3);
  assert.ok(!JSON.stringify(status).includes('保密台词'));
  driver.ready=()=>false;
  assert.equal((await send('play',{animation:'挥手'})).status,409);
});
test('任务按优先级抢占，同级先进先出，支持单个取消和队列上限',async()=>{
  const seen=[];
  let next;
  const q=queue({ready:()=>true,run:(job,signal)=>new Promise(resolve=>{
    seen.push(job.id);
    next=()=>resolve('completed');
    signal.addEventListener('abort',()=>resolve('interrupted'));
  })});
  const add=(id,priority=0)=>q.submit({id,priority,kind:'play'});
  add('a');await tick();add('b');add('c');add('d',2);await tick();
  assert.deepEqual(seen,['a','d']);
  assert.equal(q.status().recent[0].result,'interrupted');
  next();await tick();
  assert.equal(seen.at(-1),'b');
  assert.equal(q.stop('c').stopped,1);
  for(let i=0;i<16;i++)add('x'+i);
  assert.throws(()=>add('full'),/queue_full/);
  assert.equal(q.stop().stopped,17);await tick();
  assert.equal(q.status().active,null);
  assert.equal(q.status().queue.length,0);
});
test('宿主执行失败后仍能消费后续任务',async()=>{
  const q=queue({ready:()=>true,run:job=>{if(job.id==='bad')throw Error('failed');return 'completed';}});
  q.submit({id:'bad',priority:0});q.submit({id:'good',priority:0});
  await tick();
  assert.deepEqual(q.status().recent.map(j=>j.result),['completed','failed']);
});

test('新安装和旧版配置没有显式开启时不读取令牌、不写配置、不监听',async()=>{
  const setup=require('../component/api-settings.cjs');
  for(const config of [{},{lifeEnabled:true,desktopObserve:true},{apiEnabled:false},{apiEnabled:'true'}]){
    let accesses=0;
    const api=setup({config,app:new (require('node:events').EventEmitter)(),
      save(){accesses++;},safeStorage:{isEncryptionAvailable(){accesses++;return false;}}});
    assert.deepEqual(await api('status'),{enabled:false,message:''});
    assert.equal(accesses,0);
  }
});
