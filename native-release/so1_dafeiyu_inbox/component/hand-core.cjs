'use strict';
// Port of So1Mate 0e87150 So1MateApp.Hands.cs, So1MateApp.Flick.cs and FlickLatch.cs.
// Distances are palm spans. Times are monotonic seconds, not frame counts.
module.exports=function createHand(){
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  let awake=false,wake=null,last=-10,palm,grip=false,release=0,cool=-10;
  let aim=0,pinch=0,limit,open,lastContact=-10,anchor,load,latch;
  function clearGrab(){aim=pinch=0;open=null;lastContact=-10;}
  function reset(){clearGrab();load=latch=wake=null;awake=grip=false;last=-10;release=0;}
  function arm(t,m,i,quick=false){
    latch={start:t,at:t,near:t,m,i,prev:m,quick};
  }
  function step(t,m,i,ambiguous,snapped){
    const a=latch,q=a.quick,dt=t-a.at;
    if(dt>(q?.16:.43)||t-a.start>(q?.23:6)||t-a.near>.58||
       (a.uncertain!=null&&t-a.uncertain>.13))return 'cancel';
    a.at=t;
    if(ambiguous||i<=.35){a.uncertain??=t;a.peak=null;return;}
    if(dt>.16||a.uncertain!=null){
      if(m>.54||i<m+.07)return 'cancel';
      Object.assign(a,{uncertain:null,peak:null,near:t,m,i,prev:m});return;
    }
    const delta=m-a.prev,travel=m-a.m,age=t-a.near;
    a.prev=m;
    if(a.peak&&t-a.peak.t<=.15&&m>=Math.max(.59,a.peak.m*.69)&&travel>.30&&i>.40)return 'fire';
    a.peak=null;
    // A visibly straightened middle finger supports a smaller impulse.
    // Distance alone never bypasses velocity or the confirming second sample.
    const compact=!q&&snapped&&i>.46&&age<=.135;
    const threshold=q?.72:compact?.60:.66;
    if(age<=.18&&m>=threshold&&travel>(q?.46:compact?.305:.32)&&i>.40&&delta>.065&&
       (delta/Math.max(.012,dt)>2.6||travel/Math.max(.02,age)>3.4)&&travel>(q?1.25:.60)*(i-a.i)){
      a.peak={t,m};
    }else if(!q&&m<=.53&&i>m+.07&&(m<=.37||delta<.085))Object.assign(a,{near:t,m,i});
  }
  function sample(f,t,area,r,blocked=false,trackOnly=false){
    const i=f?.gap,m=f?.middleGap;
    const valid=f?.state==='hand'&&[i,m,f.px,f.py].every(Number.isFinite)&&i>=0&&i<5&&m>=0&&m<4&&
      f.px>=0&&f.px<=1&&f.py>=0&&f.py<=1;
    if(blocked||t-last>.72||grip&&t-last>.43){
      const held=grip;reset();
      if(held||blocked)return {state:blocked?'busy':'lost',action:held?'drop':null};
    }
    if(!valid){
      wake=null;
      // Hold only the visual anchor through a brief occlusion. Never fabricate samples.
      if(latch&&t-last<=.115)return {state:'armed',...load.point};
      return {state:'waiting'};
    }
    if(!awake){
      if(!f.openPalm||f.px<.04||f.px>.96||f.py<.05||f.py>.95){wake=null;return {state:'waiting'};}
      const p={x:f.px,y:f.py};
      if(!wake||t-last>.18||dist(p,wake)>.08)wake={...p,t,n:0};
      last=t;
      if(++wake.n<4||t-wake.t<.35)return {state:'waking'};
      awake=true;palm=null;
    }
    const raw={x:area.x+clamp((f.px-.10)/.8,0,1)*area.width,y:area.y+clamp((f.py-.08)/.84,0,1)*area.height};
    const fresh=!palm||t-last>.22,dt=clamp(t-last,.005,.09);
    const drift=palm?dist(palm,raw):0;
    if((!fresh||grip)&&drift>area.width*.32)return {state:'waiting'};
    if(fresh){palm=raw;clearGrab();release=0;}
    else if(drift>2.4){
      const gain=8+29*clamp((drift-3)/43,0,1),k=1-Math.exp(-dt*gain);
      palm={x:palm.x+(raw.x-palm.x)*k,y:palm.y+(raw.y-palm.y)*k};
    }
    last=t;
    // While the animation owns the pet, keep following the same palm.
    // Do not accumulate a grab or flick for delayed execution.
    if(trackOnly){clearGrab();load=latch=null;return {state:'tracking'};}
    const out=(state,action)=>({state,action,...palm});
    if(grip){
      release=i>.55?release+dt:0;
      if(release>.11){grip=false;clearGrab();cool=t+.25;return out('free','drop');}
      return out('held','move');
    }
    if(t<cool)return out('free');
    const hit=(p,pad)=>p.x>=r.x-pad&&p.x<=r.x+r.w+pad&&p.y>=r.y-pad&&p.y<=r.y+r.h+pad;
    const near=hit(palm,aim>=.06?15:7)||(pinch>0&&t-lastContact<=.14&&hit(anchor,15)&&hit(palm,24));
    const leading=open&&t-open.t<.85&&open.i-i>=.16&&open.i-i>open.m-m+.07;
    const radius=clamp(r.w*.34,16,85);
    const face={x:r.x+r.w*.5,y:r.y+r.h*.33};
    if(!latch&&load&&t-load.t>.14)load=null;
    // A bent middle finger with a clear index and depth check is enough for
    // a stable charge, even if the two remaining fingers are not curled.
    const folded=f.cocked||(f.middlePose&&m<.43)||
      (f.flickProbe&&f.flickBent&&m<.34&&i>.48&&!f.spread);
    const locked=state=>({state,...load.point});
    // A fast release can start just before the full charge. Still require a second confirming frame.
    if(!latch&&load&&!folded&&load.n>=2&&load.time>=.065&&t-load.t<=.125&&load.m<.32&&
       load.i>.46&&m-load.m>.17&&i>.42&&!f.spread&&!f.ambiguous)arm(load.t,load.m,load.i,true);
    if(latch){
      const signal=step(t,m,i,f.ambiguous,f.fired&&!f.spread);
      if(signal==='cancel'||dist(load.raw,raw)>clamp(radius*2.75,90,165)){
        load=latch=null;cool=t+.2;return out('free');
      }
      if(signal==='fire'){
        const dir=load.x<face.x?1:-1;
        load=latch=null;cool=t+1;return {...out('fire','flick'),dir};
      }
      return locked('armed');
    }
    if(load&&!folded)return locked('charge');
    if(f.ambiguous&&!(aim>=.06&&near&&leading&&!f.pinchBlocked&&!f.spread&&!f.victory&&i<.36)){
      clearGrab();load=null;return out('free');
    }
    if(folded&&i>.35&&!f.ambiguous){
      clearGrab();
      // So1Mate SnapPalm: use the body down to the feet, with hysteresis
      // during charge. Reject an old filtered point when the real hand has left.
      const half=radius*1.30;
      const point={x:clamp(palm.x,face.x-half,face.x+half),y:clamp(palm.y,face.y-half,r.y+r.h+4)};
      if(load&&t-load.t>.125)load=null;
      const margin=clamp(half*.46,14,29)*(load?1.38:1);
      if(dist(palm,point)>margin||dist(raw,palm)>margin+18){load=null;return out('aim');}
      if(!load)load={n:0,time:0};
      Object.assign(load,{t,i,m,raw,point,x:point.x});load.n++;load.time+=Math.min(dt,.055);
      if(load.n>=2&&load.time>=(f.cocked?.11:.135))arm(t,m,i);
      return locked(latch?'armed':'charge');
    }
    if(!near||f.victory||f.pinchBlocked||(m<.52&&i>Math.max(.44,m+.10)&&!leading)){
      clearGrab();return out('free');
    }
    if(t-lastContact>.14)pinch=0;
    aim=Math.min(.12,aim+Math.min(dt,.045));
    if(i>=.46&&(!open||t-open.t>.85||i>=open.i-.025))open={i,m,t};
    if(f.spread||i>=(pinch>0?.36:.31)){if(i>.42)pinch=0;return out(aim>=.06?'near':'free');}
    if(!leading&&m<Math.max(.41,i+.14)){pinch=0;return out('near');}
    if(!pinch){anchor=palm;limit=leading?.105:.22;}
    pinch+=Math.min(dt,.045);lastContact=t;
    if(aim>=.06&&pinch>=limit){grip=true;release=0;return out('held','grab');}
    return out('near');
  }
  return {sample,reset};
};
