const test=require('node:test'),assert=require('node:assert/strict');
const {layout,rhythm}=require('../component/game-core.cjs');
test('negative monitor, nearest side, taskbar clearance',()=>{
  const a={x:-1920,y:-80,width:1920,height:1040};
  const p=layout(a,{x:-1810,y:-72,w:128,h:156});
  assert.equal(p.edge,-1920);assert.equal(p.bounds.y,-80);
  const q=layout(a,{x:-76,y:950,w:128,h:156});
  assert.equal(q.edge,-1);assert.equal(q.bounds.y+q.bounds.height,960);
});
test('passing through never captures, linger reveals, leaving retracts',()=>{
  const tick=rhythm(0,()=>0);
  assert.equal(tick(100,true,true),'hidden');
  assert.equal(tick(240,false,false),'hidden');
  assert.equal(tick(400,true,true),'hidden');
  assert.equal(tick(600,true,true),'open');
  assert.equal(tick(1600,false,false),'open');
  assert.equal(tick(2000,false,false),'hidden');
  assert.equal(tick(92000,false,false),'peek');
  assert.equal(tick(94100,false,false),'hidden');
});
test('hover times out once and dragging holds the pet',()=>{
  const tick=rhythm(0);
  tick(0,true,true);tick(210,true,true);
  assert.equal(tick(6000,false,false,true),'open');
  assert.equal(tick(6050,true,true,false),'hidden');
  assert.equal(tick(8000,true,true,false),'hidden');
  tick(8100,false,false);tick(8200,true,true);
  assert.equal(tick(8410,true,true),'open');
});

const {dragTarget}=require('../component/game-core.cjs');
test('drag keeps grab offset on both axes until release, including reversal',()=>{
  const area={x:-1600,y:-100,width:1600,height:900};
  const box={w:100,h:150,centerX:0,centerY:6};
  const start={x:-1300,y:250,offsetX:-16,offsetY:24};
  const target=(x,y)=>dragTarget(start,{x,y},box,area);
  assert.equal(target(-1299,252),null);
  assert.deepEqual(target(-1300,330),{x:-1316,y:360});
  assert.deepEqual(target(-780,225),{x:-796,y:255});
  assert.deepEqual(target(-1300,250),{x:-1316,y:280});
  assert.deepEqual(target(-4,790),{x:-50,y:725});
  assert.deepEqual(target(-1599,-99),{x:-1550,y:-25});
});

test('first peek after 1.5s, then normal random interval',()=>{
  for(const r of [0,0.5,1]){
    const tick=rhythm(1000,()=>r,2920);
    assert.equal(tick(2499,false,false),'hidden');
    assert.equal(tick(2500,false,false),'peek');
    assert.equal(tick(5419,false,false),'peek');
    assert.equal(tick(5420,false,false),'hidden');
    const next=5420+90000+r*90000;
    assert.equal(tick(next-1,false,false),'hidden');
    assert.equal(tick(next,false,false),'peek');
  }
});

test('caught at the face, holding reveals once, leaving dismisses',()=>{
  for(const stay of [false,true]){
    const tick=rhythm(0,()=>0,2920);
    assert.equal(tick(1500,false,false),'peek');
    assert.equal(tick(2000,false,true,false,true),'peek');
    assert.equal(tick(2080,false,true,false,true),'caught');
    assert.equal(tick(2600,stay,stay),'caught');
    assert.equal(tick(2640,stay,stay),stay?'open':'hidden');
    assert.equal(tick(3000,stay,stay),stay?'open':'hidden');
  }
});
test('brief pass during a peek does not interrupt it',()=>{
  const tick=rhythm(0,()=>0,2920);
  tick(1500,false,false);
  tick(1800,true,true);
  assert.equal(tick(1840,false,false),'peek');
  assert.equal(tick(4420,false,false),'hidden');
});

test('quick peek retracts early without changing the later interval',()=>{
  const {peekVariant}=require('../component/game-core.cjs');
  assert.deepEqual([0,.55,.75,.9].map(n=>peekVariant(n).name),['normal','shy','curious','quick']);
  const tick=rhythm(0,()=>0,2920,()=>peekVariant(.97));
  assert.equal(tick(1500,false,false),'peek');
  assert.equal(tick(2820,false,false),'hidden');
  assert.equal(tick(92819,false,false),'hidden');
  assert.equal(tick(92820,false,false),'peek');
});
