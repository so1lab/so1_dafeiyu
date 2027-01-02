'use strict';

const {geometry,evaluate,travel,strideFor}=require('./archive.cjs').motion;
const actions=require('./actions.json');

function ready(id,idle){
  const s=typeof sprites!=='undefined' && sprites[0];
  if(!s)return false;
  if(!id || s.fishTidyToken===id){
    s.fishTidyThinking?.();
    delete s.fishTidyToken;
    if(!s.dragState.active && !s.frozen && !s.sleeping && !s.chatOpen && !s.menuOpen && !s.todoOpen &&
        (s.assetRoot==='main' || window.fishFeatures?.compatible)){
      s.stopMove();s.stopThrow();s.switchTo(idle,false);
    }
  }
  return true;
}
function begin(id){
  const s=typeof sprites!=='undefined' && sprites[0];
  if(!s || (s.assetRoot!=='main' && !window.fishFeatures?.compatible) || s.dragState.active || s.pet?.fixedEnabled || s.frozen ||
    s.sleeping || s.chatOpen || s.todoOpen || s.fishLife?.env.fullscreen || s.fishLife?.env.suspended)
    throw Error('大肥鱼现在不能整理桌面');
  s.fishTidyToken=id;
}
function line(text,ms=2600){sprites[0]?.showWhisper(text,undefined,undefined,ms,false);}
function faceTarget(id,direction){
  const s=sprites[0];
  if(s.fishTidyToken!==id || s.dragState.active)throw Error('动作已中断');
  s.facing=direction;
}

function sweepOffset(point,direction){
  const s=sprites[0];
  const hit=s.hit.getBoundingClientRect(),stage=s.videoA.getBoundingClientRect();
  const pixelX=direction==='right'?640-point[0]:point[0];
  return {x:stage.x+stage.width*pixelX/640-hit.x-hit.width/2,
    y:stage.y+stage.height*point[1]/360-hit.y-hit.height/2};
}

function keepThinking(id,playing,think){
  const s=sprites[0];
  if(s.fishTidyToken!==id || s.anim!==think)return;
  const video=s.front===0?s.videoA:s.videoB;
  s.fishTidyThinking?.();
  if(playing){
    const loop=()=>{
      if(s.fishTidyToken!==id || s.anim!==think)clear();
      else if(video.currentTime>3.2 && !video.seeking)video.currentTime=1.62;
    };
    const clear=()=>{
      video.removeEventListener('timeupdate',loop);
      if(s.fishTidyThinking===clear)delete s.fishTidyThinking;
    };
    s.fishTidyThinking=clear;
    video.addEventListener('timeupdate',loop);
    return video.play();
  }
  video.pause();
}

async function follow(id,dx,dy,settle){
  const s=sprites[0],from={...s.pos},token=s.moveToken,gen=s.gen;
  const video=s.front===0?s.videoA:s.videoB;
  const began=performance.now();
  const check=()=>{
    if(s.fishTidyToken!==id || s.moveToken!==token || s.gen!==gen || s.dragState.active ||
      s.menuOpen || s.chatOpen || s.frozen)throw Error('动作已中断');
  };
  check();
  if(settle)video.playbackRate=1.55;
  void video.play().catch(()=>{});
  for(;;){
    check();
    const t=Math.min(1,(performance.now()-began)/215);
    const progress=1-(1-t)**2;
    const stepRise=Math.sin(Math.PI*t)*(Math.abs(dy)>4?3:2);
    s.sendBounds(from.x+dx*progress,from.y+dy*progress-stepRise);
    if(t===1)break;
    await new Promise(resolve=>setTimeout(resolve,16));
  }
  s.customPos={rx:(s.pos.x+s.halfW)/VIEW.w,ry:(s.pos.y+s.halfH)/VIEW.h};
  if(settle){
    const deadline=performance.now()+3400;
    try{
      while(!video.ended){
        check();
        if(video.error || performance.now()>deadline)throw Error('推箱子收势没有播完');
        await new Promise(resolve=>setTimeout(resolve,16));
      }
    }finally{video.playbackRate=1;}
  }
}

async function continuePose(id,clip,until,rate,seek=0){
  const s=sprites[0],gen=s.gen,token=s.moveToken;
  const video=s.front===0?s.videoA:s.videoB;
  const deadline=performance.now()+3600;
  const check=()=>{
    if(s.fishTidyToken!==id || s.anim!==clip || s.gen!==gen || s.moveToken!==token || s.dragState.active ||
      s.menuOpen || s.chatOpen || s.frozen || s.fishLife?.env.suspended || s.fishLife?.env.fullscreen)throw Error('动作已中断');
  };
  let frame=null,painted=null;
  const watchFrame=(_,meta)=>{
    painted=meta.mediaTime;
    frame=video.requestVideoFrameCallback(watchFrame);
  };
  try{
    check();
    if(Number.isFinite(video.duration) && video.duration>0){
      until=Math.min(until,video.duration*.85);
      seek=Math.min(seek,video.duration*.6);
    }
    if(seek>video.currentTime)video.currentTime=seek;
    if(until && typeof video.requestVideoFrameCallback==='function')frame=video.requestVideoFrameCallback(watchFrame);
    video.playbackRate=rate;
    await video.play();
    while(!video.ended){
      check();
      const visibleTime=frame===null?video.currentTime:painted;
      if(until && !video.seeking && visibleTime!==null && visibleTime>=until)break;
      if(video.error || performance.now()>deadline)throw Error('动作素材没有播完');
      await new Promise(resolve=>setTimeout(resolve,16));
    }
    check();
    if(until && !video.ended && (frame===null?video.currentTime:painted ?? -1)<until)throw Error('动作没播到目标帧');
    video.pause();
  }finally{
    if(frame!==null)video.cancelVideoFrameCallback(frame);
    video.playbackRate=1;
  }
}

// Run on the visible video clock. A replacement clip or delayed frame cannot trigger a shove.
async function pose(id,clip,startAt,endAt,rate,shove,mirror){
  const s=sprites[0],video=s.front===0?s.videoB:s.videoA;
  const blocked=()=>s.fishTidyToken!==id || s.dragState.active || s.frozen || s.sleeping ||
    s.menuOpen || s.chatOpen || s.todoOpen || s.pet?.fixedEnabled || s.fishLife?.env.suspended || s.fishLife?.env.fullscreen;
  if(blocked())throw Error('动作已中断');
  s.fishTidyThinking?.();
  if(shove)s.facing=shove;
  s.stopMove();s.stopThrow();s.playOnce(clip);
  const token=s.moveToken;
  const generation=s.gen;
  const deadline=performance.now()+(endAt>0?4500:6500);
  let initialized=false,ended=false,painted=null,frame=null;
  const watchFrame=(_,meta)=>{
    painted=meta.mediaTime;
    frame=video.requestVideoFrameCallback(watchFrame);
  };
  video.onended=()=>{ended=true;};
  video.playbackRate=rate;
  try{
    for(;;){
      if(blocked() || s.moveToken!==token || s.gen!==generation || s.anim!==clip)throw Error('动作已中断');
      if(video.error || performance.now()>deadline)throw Error('动作素材未能播放');
      if(video.classList.contains('is-front') && video.readyState>=2){
        if(!initialized){
          initialized=true;
          if(Number.isFinite(video.duration) && video.duration>0 && endAt>=video.duration){
            startAt=Math.min(startAt,video.duration*.25);
            endAt=video.duration*.75;
          }
          if(mirror)video.style.transform='scaleX(-1)';
          if(startAt>0)video.currentTime=startAt;
          if(shove && typeof video.requestVideoFrameCallback==='function')frame=video.requestVideoFrameCallback(watchFrame);
        }
        const visibleTime=frame===null?video.currentTime:painted;
        if(ended && endAt>0 && video.currentTime<endAt)throw Error('动作素材不足，未到达发力帧');
        if(!video.seeking && (endAt===0?ended:ended || (visibleTime!==null && visibleTime>=endAt))){
          // Hold actual contact until the shell confirms the new cell.
          video.pause();
          return;
        }
      }
      await new Promise(resolve=>setTimeout(resolve,15));
    }
  }finally{
    if(frame!==null)video.cancelVideoFrameCallback(frame);
    video.playbackRate=1;
  }
}

// Foreign clips have no SO1 frame markers. Keep the real icon transaction unchanged,
// but wait only for a short visible beat, never seek to another character's frame.
async function beat(id,clip,ms,face,start){
  const s=sprites[0];
  const check=()=>{
    if(s.fishTidyToken!==id || s.dragState.active || s.menuOpen || s.chatOpen || s.frozen ||
      s.sleeping || s.fishLife?.env?.suspended || s.fishLife?.env?.fullscreen)throw Error('动作已中断');
  };
  check();
  if(start){
    s.fishTidyThinking?.();
    s.stopMove();s.stopThrow();
    if(face)s.facing=face;
    s.switchTo(clip,false);
  }
  const gen=s.gen;
  let shown=0;
  const end=performance.now()+ms+1250;
  for(;;){
    check();
    if(s.gen!==gen || s.anim!==clip)throw Error('动作已切换');
    const v=s.front===0?s.videoA:s.videoB;
    const now=performance.now();
    if(!s.pending && v.readyState>=2){
      if(!shown)shown=now;
      if(now-shown>=ms)return;
    }
    if(now>=end || (!s.pending && v.error))throw Error('动作未就绪');
    await new Promise(resolve=>setTimeout(resolve,16));
  }
}
module.exports=function motion(pet,id){
  const actions=require('./interactions.cjs').actionsFor(pet);
  const run=(fn,...args)=>evaluate(pet,fn,...args);
  const gesture=(clip,start=0,end=0,rate=1,shove=0,mirror=false)=>run(pose,id,clip,start,end,rate,shove,mirror);
  const walk=actions.desktopWalk;
  const push=actions.desktopPush;
  const sweep=actions.desktopSweep;
  const scan=actions.desktopScan;
  const magic=actions.magic;
  const actor={
    begin:()=>run(begin,id),
    line:(text,ms)=>run(line,text,ms),
    scanStart:()=>gesture(scan.clip,0,scan.lightMs/1000,1.42,'left'),
    scanObserve:()=>run(continuePose,id,scan.clip,scan.observeMs/1000,1.8),
    scanNod:()=>run(continuePose,id,scan.clip,scan.revealMs/1000,1.5,scan.nodStartMs/1000),
    scanFinish:()=>run(continuePose,id,scan.clip,0,1.55),
    batchThink:()=>gesture(actions.think?.clip || '工作状态-思考冒泡',0,.875,1.45,'left'),
    showThought:()=>run(continuePose,id,actions.think?.clip || '工作状态-思考冒泡',1.84,1.35),
    keepThinking:playing=>run(keepThinking,id,playing,actions.think?.clip || "工作状态-思考冒泡"),
    batchCast:()=>gesture(magic.clip,0,magic.releaseMs/1000,1.65,'left',true),
    finishBatchCast:()=>run(continuePose,id,magic.clip,0,1.6),
    sleeves:()=>gesture(actions.sleeves?.clip || '点击回应-元气挥手',0,.64,1.25),
    rest:()=>gesture(actions.rest?.clip || '工作状态-垂头叹气冒汗',0,1.2),
    push:(continuing,direction='left')=>gesture(push.clip,(continuing?push.repeatMs:push.approachMs)/1000,push.contactMs/1000,push.rate,direction),
    sweep:(direction='left')=>gesture(sweep.clip,sweep.approachMs/1000,sweep.contactMs/1000,sweep.rate,direction),
    trackSweep:(rising,duration)=>{
      const from=rising?sweep.contactMs:sweep.lookUpMs;
      const to=rising?sweep.lookUpMs:sweep.lookDownMs;
      return run(continuePose,id,sweep.clip,to/1000,(to-from)/duration);
    },
    recoverSweep:last=>run(continuePose,id,sweep.clip,last?0:sweep.recoveryMs/1000,last?1.55:1.28),
    follow:(from,to,settle)=>{
      const z=pet.webContents.getZoomFactor();
      return run(follow,id,(to.x-from.x)/z,(to.y-from.y)/z,settle);
    },
    praise:()=>gesture(actions.celebrate.clip),
    async stand(point,next,area,sweeping=false){
      const g=await geometry(pet);
      const dy=Math.sign(next.y-point.y);
      const minX=area.x+g.w/2,maxX=area.x+area.width-g.w/2;
      const minY=area.y+g.h/2,maxY=area.y+area.height-g.h/2;
      const facing=next.x>point.x?'right':'left';
      const side=facing==='left'?1:-1;
      const contact=sweeping && !sweep.portable?await run(sweepOffset,sweep.contactPoint,facing):null;
      // Aim at the edge of the real 32px flight icon using the new clip's tail position.
      const offsetX=contact?side*13-contact.x*g.z:g.w*.43*side;
      const offsetY=contact?5-contact.y*g.z:-g.w*.08-dy*g.h*.18;
      const x=Math.max(minX,Math.min(maxX,point.x+offsetX));
      const y=Math.max(minY,Math.min(maxY,point.y+offsetY));
      await run(travel,(x-g.x)/g.z,(y-g.y)/g.z,x>g.x?'right':'left',
        walk,strideFor(g,walk)/g.z,{token:id,tokenKey:'fishTidyToken',idle:actions.idle.clip});
      await run(faceTarget,id,facing);
    },
    end:()=>pet.isDestroyed()?Promise.resolve():run(ready,id,actions.idle.clip).catch(()=>{})
  };
  const start=(a,ms,dir=null)=>run(beat,id,a.clip,ms,dir,true);
  const hold=(a,ms=0)=>run(beat,id,a.clip,ms,null,false);
  if(scan.portable)Object.assign(actor,{
    scanStart:()=>start(scan,220,'left'),scanObserve:()=>hold(scan,380),
    scanNod:()=>hold(scan,210),scanFinish:()=>hold(scan,120)
  });
  if(actions.think?.portable)Object.assign(actor,{
    batchThink:()=>start(actions.think,330,'left'),showThought:()=>hold(actions.think,220),
    keepThinking:()=>hold(actions.think)
  });
  if(magic.portable)Object.assign(actor,{
    batchCast:()=>start(magic,390,'left'),finishBatchCast:()=>hold(magic,240)
  });
  if(push.portable){
    actor.push=(continuing,dir='left')=>start(push,continuing?110:290,dir);
    actor.follow=(from,to)=>run(follow,id,(to.x-from.x)/pet.webContents.getZoomFactor(),
      (to.y-from.y)/pet.webContents.getZoomFactor(),false);
  }
  if(sweep.portable)Object.assign(actor,{
    sweep:(dir='left')=>start(sweep,340,dir),trackSweep:(_,ms)=>hold(sweep,ms),
    recoverSweep:()=>hold(sweep,130)
  });
  for(const [method,key,ms] of [['praise','celebrate',1050],['sleeves','sleeves',360],['rest','rest',540]]){
    if(actions[key]?.portable)actor[method]=()=>start(actions[key],ms);
  }
  return actor;
};
