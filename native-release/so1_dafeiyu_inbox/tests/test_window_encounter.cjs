'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const createEncounter=require('../component/window-encounter.cjs');

const body={x:600,y:400,width:100,height:150};
const far={x:0,y:200,width:400,height:500,pid:10,serial:1};
const near={...far,x:180}; // 右边缘距离桌宠 20 DIP
function sensor() {
  const sample=createEncounter();
  return (now,window=near,rect=body,blocked=false)=>sample({now,window,body:rect,blocked});
}

test('首次启动不触发，离开后靠近停稳半秒只触发一次',()=>{
  const s=sensor();
  for(const t of [0,500,1000,4000])assert.equal(s(t),false);
  assert.equal(s(4200,far),false);
  assert.equal(s(4400),false);
  assert.equal(s(4899),false);
  assert.equal(s(4900),true);
  for(const t of [5000,5100,5300,6000,8000])
    assert.equal(s(t,{...near,x:t%300===0?169:180}),false);
  assert.equal(s(8500),false);
  assert.equal(s(8600,far),false);
  assert.equal(s(9000),false);
  assert.equal(s(9500),true);
});

test('仍在拖动或调整大小时计时重置，原地轻微抖动不影响确认',()=>{
  const s=sensor(), w={...near};
  s(0,far);
  for(const t of [100,400,700,1000]){
    w.width+=5;
    assert.equal(s(t,w),false);
  }
  w.width++;
  assert.equal(s(1499,w),false);
  assert.equal(s(1500,w),true);
});

test('同一进程切换窗口、从最大化还原都可触发',()=>{
  const s=sensor();
  s(0);
  const switched={...near,serial:2};
  assert.equal(s(100,switched),false);
  assert.equal(s(600,switched),true);
  assert.equal(s(800,{...switched,maximized:true}),false);
  assert.equal(s(900,switched),false);
  assert.equal(s(1400,switched),true);
});

test('从四边靠近有效，左上方副屏按负坐标计算',()=>{
  const b={...body,x:-1000,y:-420};
  for(const pos of [{x:-1410,y:-650},{x:-890,y:-650},{x:-1200,y:-930},{x:-1200,y:-260}]){
    const s=sensor(), w={...far,...pos};
    s(0,far,b);
    assert.equal(s(100,w,b),false);
    assert.equal(s(600,w,b),true);
  }
});

test('窗口在远处、只擦过角落、覆盖身体但边缘很远都不触发',()=>{
  for(const w of [far,{...near,y:540},{...far,x:200,width:1100,height:800}]){
    const s=sensor();
    s(0,far);
    assert.equal(s(500,w),false);
    assert.equal(s(1200,w),false);
  }
});

test('忽略系统窗口、小浮窗、全屏及操作期间的事件，恢复后不补播',()=>{
  for(const skip of [{desktop:true},{ignore:true},{maximized:true},{height:20},{width:30,x:560}]){
    const s=sensor(), w={...near,...skip};
    s(0,far);
    assert.equal(s(100,w),false);
    assert.equal(s(700,w),false);
  }
  const s=sensor();
  s(0,far);s(300);
  assert.equal(s(900,near,body,true),false);
  assert.equal(s(1550),false);
  assert.equal(s(2100),false);
});

test('桌宠自己接近窗口、移动中断或传感器断流时取消等待',()=>{
  const s=sensor();
  s(0,near,{...body,x:800});
  assert.equal(s(200),false);
  assert.equal(s(800),false);
  s(1000,far);s(1100);
  const moved={...body,y:430};
  assert.equal(s(1200,near,moved),false);
  assert.equal(s(1800,near,moved),false);
  s(2000,far);s(2100);
  assert.equal(s(12000),false);
  assert.equal(s(12500),false);
  assert.equal(s(13000,null),false);
  assert.equal(s(13500),false);
  assert.equal(s(14000),false);
});
