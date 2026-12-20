'use strict';
// Coordinates here are screen DIPs, including negative origins on secondary monitors.
function layout(area,g){
  const left=g.x<area.x+area.width/2;
  const width=Math.min(area.width,Math.max(156,Math.ceil(g.w*1.55)));
  const height=Math.min(area.height,Math.ceil(g.h)+88);
  const x=left?area.x:area.x+area.width-width;
  const y=Math.max(area.y,Math.min(area.y+area.height-height,Math.round(g.y-height/2)));
  return {left,bounds:{x,y,width,height},edge:left?x:x+width-1,cy:y+height/2,
    target:left?x+g.w/2:x+width-g.w/2,half:Math.min(g.h/2,height/2-32)};
}
function rhythm(now,random=Math.random,peekMs=2100,choose=()=>({})){
  let phase='hidden',nearAt=null,until=0,away=0;
  const next=()=>now+90000+Math.round(random()*90000);
  let peekAt=now+1500; // First peek only. Subsequent peeks use next().
  let noticed=null;
  const tick=(time,near,inside,dragging,overFace=near)=>{
    now=time;
    if(near && nearAt===null)nearAt=now;
    if(!near)nearAt=null;
    // Give a brief startle reaction, but never make the user chase the pet twice.
    if(phase==='caught'){
      if(now>=until){
        if(near || overFace){phase='open';until=now+5500;away=now+1350;}
        else {phase='hidden';peekAt=next();}
      }
    }else if(phase==='peek' && (overFace || near)){
      noticed ??= now;
      if(now-noticed>=80){phase='caught';until=now+560;noticed=null;}
    }else if(phase==='open'){
      if(dragging || inside)away=now+1350;
      if(!dragging && (now>=away || now>=until)){
        phase='hidden';peekAt=next();nearAt=near?Infinity:null;
      }
    }else if(nearAt!==null && now-nearAt>=200){
      phase='open';until=now+5500;away=now+1350;
    }else if(phase==='peek' && now<until){
      noticed=null;
    }else if(phase==='peek' && now>=until){
      noticed=null;
      phase='hidden';peekAt=next();
    }else if(phase==='hidden' && now>=peekAt && !near){
      const variation=choose();
      tick.variant=variation.name;
      phase='peek';noticed=null;until=now+(variation.ms || peekMs);
    }
    return phase;
  };
  return tick;
}
function peekVariant(roll){
  if(roll<.55)return {name:'normal'};
  if(roll<.75)return {name:'shy'};
  if(roll<.90)return {name:'curious'};
  return {name:'quick',ms:1320};
}
// The pointer holds a point on the video, not the center of the native hit box.
function dragTarget(start,point,box,area){
  if(!start.moved && Math.hypot(point.x-start.x,point.y-start.y)<5)return null;
  start.moved=true;
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const x=point.x+start.offsetX+box.centerX;
  const y=point.y+start.offsetY+box.centerY;
  return {
    x:clamp(x,area.x+box.w/2,area.x+area.width-box.w/2),
    y:clamp(y,area.y+box.h/2,area.y+area.height-box.h/2)
  };
}
module.exports={layout,rhythm,dragTarget,peekVariant};
