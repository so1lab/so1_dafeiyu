'use strict';
// Runs in the same coordinate space as dsh-pet. Never synthesize mouse input.
module.exports=function installHands(create,guard,area,id){
  const s=sprites[0],brain=create(),z=CONFIG.scale||1;
  if(!s?.hitRect)return false;
  s.fishHands?.dispose();
  const box={x:area.x/z-VIEW.x,y:area.y/z-VIEW.y,width:area.width/z,height:area.height/z};
  const clip='弹飞又爬起',liftClip='被提起来';
  let roll=null;
  let held=null,flight=0,frame=null,last=performance.now(),lastValid=last;
  const own=()=>s.fishTaskGuard?.tokens.has(id);
  const other=()=>s.fishTaskGuard?.tokens.size>(own()?1:0);
  // The native position picker owns pointer input until the selection is resolved.
  const blocked=()=>s.positionPickPending||other()||s.frozen||s.sleeping||s.dragState.active||s.menuOpen||s.chatOpen||
    s.todoOpen||s.playback||s.pet.fixedEnabled||s.fishGameToken||s.fishDesktopVisitToken||
    s.fishTidyToken||s.fishQQReply||s.fishManualPreview||s.posFollow!=null||s.workOn;
  function finish(interrupted=false){
    if(!own())return;
    if(frame!=null)cancelAnimationFrame(frame);
    frame=null;
    if(flight&&s.throwRef!=null&&!s.dragState.active)s.stopThrow();
    if(held&&!interrupted){
      s.customPos={rx:(s.pos.x+s.halfW)/VIEW.w,ry:(s.pos.y+s.halfH)/VIEW.h};
      if(s.fishLife){s.fishLife.homePending=false;s.fishLife.brain.rememberHome(s.customPos,Date.now());}
    }
    // dsh-pet reuses both video elements, including after interruption.
    if(roll)Object.assign(roll.video.style,roll.original);
    roll=null;held=null;flight=0;
    if(!other()&&s.fishLife)s.fishLife.held=false;
    if(!other()&&!s.dragState.active&&!s.sleeping&&!s.frozen&&!s.playback&&s.animations.idle.length)
      s.playOnce(s.animations.idle[0]);
    guard('release',id);
  }
  function cancel(){brain.reset();finish(true);}
  // The clip runs at 24 fps. Read media time so loading or dropped frames
  // cannot separate the landing, seated pause and return steps from the pet.
  function moveRoll(now){
    const v=roll.video;
    if(s.anim!==clip){finish(true);return false;}
    if(v.error||now-flight>11000){finish();return false;}
    if(s.pending||v.readyState<2)return true;
    const n=v.currentTime*24;
    const unit=x=>Math.min(1,Math.max(0,x));
    const air=unit((n-2)/29),run=unit((n-87)/55);
    // Perspective projection along the viewing axis. Leave the desktop
    // window and native facing transform alone, even near a screen edge.
    const depth=unit(air*(1+.65*(1-air))-run*run*(3-2*run));
    const scale=1/(1+.80*depth);
    const lift=4*air*(1-air)*roll.height*scale;
    v.style.scale=String(scale);
    v.style.translate='0px '+(-lift)+'px';
    if(v.ended||n>=186){
      finish();return false;
    }
    return true;
  }
  // One 24 fps video. Keep its surprised intro and landing out of the hold loop.
  // Frame 82 starts a full suspended sway. Frame 122 starts the release.
  function updateLift(now){
    const v=held.video;
    if(!v)return true;
    if(held.landing!=null){
      if(v.error||v.ended||v.currentTime*24>=167||now-held.landing>2300){
        finish();return false;
      }
      return true;
    }
    if(v.error){
      held.video=null;s.switchTo(held.fallback,false);
    }else if(!s.pending&&!v.seeking&&v.readyState>=2&&v.currentTime*24>=122){
      v.currentTime=82/24;
      if(v.paused)v.play().catch(()=>{});
    }
    return true;
  }
  function putDown(now){
    const v=held?.video;
    if(!v||s.pending||v.error||v.readyState<1||v.currentTime*24<10){
      finish();return;
    }
    // Freeze the drop location immediately, even if the hand keeps moving.
    held.landing=now;
    v.currentTime=122/24;
    if(v.paused)v.play().catch(()=>{});
  }
  function drive(now){
    if(!own()||blocked()){cancel();return;}
    if(flight){
      if(roll){if(!moveRoll(now))return;}
      else if(s.throwRef==null||now-flight>6500){finish();return;}
    }else if(held){
      if(!updateLift(now))return;
      if(held.landing!=null){frame=requestAnimationFrame(drive);return;}
      if(now-lastValid>430){cancel();return;}
      const k=1-Math.exp(-Math.min(60,now-held.at)/45);
      held.at=now;
      s.sendBounds(s.pos.x+(held.x-s.pos.x)*k,s.pos.y+(held.y-s.pos.y)*k);
    }
    frame=requestAnimationFrame(drive);
  }
  function accept(f,busy){
    const now=performance.now();last=now;
    if(busy||blocked()||(!flight&&s.throwRef!=null)){cancel();return {state:s.pet.fixedEnabled?'fixed':'busy'};}
    if(f?.state==='hand')lastValid=now;
    const r=s.hitRect;
    const locked=!!flight||held?.landing!=null;
    // Keep the sample clock monotonic across missing frames and IPC jitter.
    const t=Number.isFinite(f?.sampleMs)?f.sampleMs:now;
    const out=brain.sample(f,t/1000,box,{x:s.pos.x+r.x,y:s.pos.y+r.y,w:r.w,h:r.h},false,locked);
    if(locked)return {state:flight?'flight':'landing'};
    if(out.action==='grab'||out.action==='flick'){
      guard('acquire',id);
      s.fishLife?.hold('隔空互动');
      s.stopMove();s.stopThrow();
      // A role can switch roots before the next settings sync. Never play the previous root's clips.
      const features=window.fishFeatures;
      const mapped=features && features.assetRoot===s.assetRoot?features.gestures:null;
      const drag=s.animations.drag?.[0]||s.animations.idle[0];
      const ownLift=mapped?.lifted?.source!=='idle' && mapped?.lifted?.clip;
      const ownFlick=mapped?.flick?.source!=='idle' && mapped?.flick?.clip;
      if(out.action==='grab'){
        held={dx:s.pos.x-out.x,dy:s.pos.y-out.y,x:s.pos.x,y:s.pos.y,at:now};
        if(s.assetRoot==='main'&&(!mapped || ownLift===liftClip)&&s.videoA&&s.videoB){
          held.video=s.front===0?s.videoB:s.videoA;
          held.fallback=drag;
          s.switchTo(liftClip,true);
        }else s.switchTo(mapped?.lifted?.portable && ownLift || drag,false);
      }else{
        flight=now||1;
        if(s.assetRoot==='main'&&(!mapped || ownFlick===clip)&&s.videoA&&s.videoB){
          const video=s.front===0?s.videoB:s.videoA;
          const {scale,translate}=video.style;
          const height=Math.max(0,Math.min(r.h*.43,s.pos.y+r.y-box.y-6));
          roll={video,height,original:{scale,translate}};
          s.switchTo(clip,true);
        }else{
          s.playOnce(mapped?.flick?.portable && ownFlick || drag);
          s.throwWith(90,1.15);
        }
      }
      frame=requestAnimationFrame(drive);
    }else if(out.action==='move'&&held){
      held.x=Math.max(box.x,Math.min(box.x+box.width-s.size,out.x+held.dx));
      held.y=Math.max(box.y,Math.min(box.y+box.height-s.winH,out.y+held.dy));
    }else if(out.action==='drop')putDown(now);
    if(Number.isFinite(out.x)){out.x=(out.x+VIEW.x)*z;out.y=(out.y+VIEW.y)*z;}
    return out;
  }
  const timer=setInterval(()=>{if(performance.now()-last>500&&!flight&&held?.landing==null)cancel();},120);
  window.addEventListener('pointerdown',cancel,true);
  s.fishHands={id,accept,cancel,dispose(){
    clearInterval(timer);window.removeEventListener('pointerdown',cancel,true);
    cancel();delete s.fishHands;
  }};
  return true;
};
