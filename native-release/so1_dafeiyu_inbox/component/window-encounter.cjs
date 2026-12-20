'use strict';

// 所有矩形使用同一虚拟桌面的 DIP 坐标。负坐标也是有效屏幕位置。
const rectOK = r => r && [r.x,r.y,r.width,r.height].every(Number.isFinite) && r.width>0 && r.height>0;
const changed = (a,b,tolerance=0) =>
  Math.abs(a.x-b.x)>tolerance || Math.abs(a.y-b.y)>tolerance ||
  Math.abs(a.width-b.width)>tolerance || Math.abs(a.height-b.height)>tolerance;

// 窗口角落从旁边擦过不算碰面，至少一条边应正对一段身体。
function nearEdge(w,b,extra=0) {
  const gap=Math.min(48, Math.max(16, Math.min(b.width,b.height)*.28))+extra;
  const overlapX=Math.min(w.x+w.width,b.x+b.width)-Math.max(w.x,b.x);
  const overlapY=Math.min(w.y+w.height,b.y+b.height)-Math.max(w.y,b.y);
  const beside=x=>x>=b.x-gap && x<=b.x+b.width+gap;
  const above=y=>y>=b.y-gap && y<=b.y+b.height+gap;
  return (overlapY>=.25*Math.min(w.height,b.height) && (beside(w.x) || beside(w.x+w.width))) ||
    (overlapX>=.25*Math.min(w.width,b.width) && (above(w.y) || above(w.y+w.height)));
}

module.exports=function createEncounter() {
  let last=null, pending=null, latched=false;
  return function sample({now,window,body:bounds,blocked}) {
    if (!Number.isFinite(now) || !rectOK(window) || !rectOK(bounds)) {
      last=pending=null;
      latched=false;
      return false;
    }
    const previous=last, w={...window}, body={...bounds};
    const regular=!w.desktop && !w.ignore && !w.maximized && w.width>=120 && w.height>=80;
    last={now,w,body,regular};
    const near=regular && nearEdge(w,body);
    // 启动、传感器断流、锁屏、用户任务和桌宠自身移动都只建立基线，不补播。
    if (!previous || now<previous.now || now-previous.now>4500 || blocked ||
        !regular || changed(body,previous.body,3)) {
      pending=null;
      latched=near;
      return false;
    }
    const switched=!previous.regular || previous.w.pid!==w.pid || previous.w.serial!==w.serial;
    // 离开时多留 18 DIP，防止窗口边缘在触发线附近抖动时反复探头。
    if (switched || !nearEdge(w,body,18)) {
      latched=false;
      pending=null;
    }
    if (!near || latched) {
      pending=null;
      return false;
    }
    if (!pending && !switched && !changed(w,previous.w)) return false;
    if (!pending || changed(pending.w,w,2) || changed(pending.body,body,3)) {
      pending={now,w,body};
      return false;
    }
    if (now-pending.now<500) return false;
    pending=null;
    latched=true;
    return true;
  };
};
