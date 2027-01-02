'use strict';
// Runs inside the native pet renderer under ONE task guard for the entire timeline.
module.exports=async function perform(job){
  const s=typeof sprites!=='undefined' && sprites[0];
  if(!s)return 'unavailable';
  if(job.cancel){
    if(s.so1Api?.id===job.cancel)s.so1Api.end('interrupted');
    return;
  }
  const blocked=()=>s.dragState.active || s.frozen || s.sleeping || s.playback || s.menuOpen ||
    s.chatOpen || s.todoOpen || s.positionPickPending || s.fishTaskGuard?.tokens.size!==1 ||
    s.fishLife?.env?.suspended || s.fishLife?.env?.fullscreen ||
    (job.automatic && (s.fishLife?.env?.quietMode || s.workOn || s.noteOpen));
  const steps=job.steps || [job.kind==='say'?{speech:{...job,delayMs:0}}:{body:job}];
  const moves=steps.some(x=>x.body?.kind==='move');
  if(blocked() || s.so1Api || (moves && s.pet.fixedEnabled) ||
    (steps.some(x=>x.speech) && (s.whisperOn||s.bubbleOn)))return 'busy';
  const home={...s.pos};
  return new Promise(resolve=>{
    let timer,gen,whisper,video,frame,wake,done=false,ownedClip,overlay;
    let index=-1,step,started,loading,from,target,said,lit,bodyDone;
    const input=()=>end('interrupted');
    const front=()=>s.front===0?s.videoA:s.videoB;
    function clearSpeech(){
      if(whisper!=null && whisper===s.whisperTimer)s.clearWhisper();
      whisper=null;
    }
    function clearEffect(){overlay?.remove();overlay=null;}
    function effect(spec){
      const r=s.hit?.getBoundingClientRect?.() || front().getBoundingClientRect();
      const scale=Math.max(50,Math.min(230,Math.max(r.width,r.height)));
      const layer=overlay=document.createElement('div');
      layer.dataset.so1Effect=spec.name;
      Object.assign(layer.style,{position:'fixed',left:r.left+r.width/2+'px',top:r.top+r.height*.45+'px',
        width:'0',height:'0',pointerEvents:'none',zIndex:'2147483646'});
      document.body.append(layer);
      const pulse=spec.name==='pulse',heart=spec.name==='heart';
      const count=pulse?2:heart?5:9;
      for(let i=0;i<count;i++){
        const el=document.createElement('span');
        layer.append(el);
        const a=(i/count)*2*Math.PI-.4;
        const color=heart?'#ff739e':pulse?'#60deff':i%2?'#ffe68b':'#b0f3ff';
        const size=scale*(pulse ? .82 : .11+(i%3)*.024);
        Object.assign(el.style,{position:'absolute',width:size+'px',height:size+'px',left:-size/2+'px',top:-size/2+'px',
          color,fontSize:size+'px',lineHeight:1,textAlign:'center',borderRadius:'50%',
          border:pulse?'2px solid '+color:'none',filter:'drop-shadow(0 0 3px '+color+')'});
        if(!pulse)el.textContent=heart?'♥':'✦';
        const x=scale*(heart?(i-2)*.2:Math.cos(a)*.54);
        const y=scale*(heart?-.6-(i%2)*.11:Math.sin(a)*.48);
        const transform=(t,k)=>'translate('+(pulse?0:x*t)+'px,'+(pulse?0:y*t)+'px) scale('+k+')';
        const delay=spec.durationMs*(i%3)*.075;
        el.animate([{opacity:0,transform:transform(.45,.3)},{opacity:1,offset:.32,transform:transform(.73,1)},
          {opacity:0,transform:transform(1,pulse?1.65:.25)}],
          {duration:spec.durationMs-delay,delay,easing:'ease-out',fill:'both'});
      }
    }
    function rest(){
      if(gen===undefined || gen!==s.gen || s.anim!==ownedClip || s.playback || s.sleeping ||
        s.dragState.active || s.frozen || s.fishTaskGuard?.tokens.size!==1)return;
      const idle=s.animations.idle?.[0];
      gen=undefined;
      if(idle)s.switchTo(idle,true);
    }
    function end(result){
      if(done)return;
      done=true;
      clearTimeout(timer);clearTimeout(wake);cancelAnimationFrame(frame);
      window.removeEventListener('pointerdown',input,true);
      window.removeEventListener('dragenter',input,true);
      delete s.so1Api;
      try{clearEffect();clearSpeech();rest();}finally{resolve(result);}
    }
    function next(now){
      if(++index===steps.length)return end('completed');
      step=steps[index];
      const b=step.body;
      loading=now;started=b?null:now;said=lit=false;bodyDone=!b;
      s.so1Api.step=index+1;
      if(!b){rest();return;}
      s.stopMove();s.stopThrow();
      from={...s.pos};
      if(b.kind==='move'){
        target=b.home?home:{x:b.x*VIEW.w-s.halfW,y:b.y*VIEW.h-s.halfH};
        s.facing=target.x>=from.x?'right':'left';
      }
      video=s.front===0?s.videoB:s.videoA;
      ownedClip=s.fishManualPreview=b.clip;
      try{s.switchTo(b.clip,!(b.kind==='move'||b.loop));}finally{delete s.fishManualPreview;}
      gen=s.gen;
    }
    function advance(now){
      const {body:b,speech,effect:fx,wait}=step;
      if(blocked() || (moves && s.pet.fixedEnabled))return end('interrupted');
      if(gen!==undefined && (s.gen!==gen || s.anim!==ownedClip))return end('interrupted');
      // Secondary tracks share the first visible video frame, not the HTTP arrival time.
      if(started==null){
        if(now-loading>10000 || video.error)return end('failed');
        if(s.pending)return;
        // The native player may reuse an already loading clip. Trust the foreground after the swap.
        video=front();
        if(!video.src.endsWith(encodeURIComponent(b.clip)+'.webm') || video.readyState<2 ||
           (video.paused&&!video.ended))return;
        started=now;
      }
      const elapsed=now-started;
      if(wait){if(elapsed>=wait)next(now);return;}
      if(!bodyDone){
        if(video.error)return end('failed');
        if(b.kind==='move'){
          const t=Math.min(1,elapsed/b.durationMs);
          s.sendBounds(from.x+(target.x-from.x)*t,from.y+(target.y-from.y)*t);
          s.customPos={rx:(s.pos.x+s.halfW)/VIEW.w,ry:(s.pos.y+s.halfH)/VIEW.h};
          bodyDone=t===1;
          if(bodyDone && s.fishLife && !job.steps){
            s.fishLife.homePending=false;
            s.fishLife.brain.rememberHome(s.customPos,Date.now());
          }
        }else bodyDone=video.ended || (b.durationMs!=null && elapsed>=b.durationMs);
        if(bodyDone && !video.ended)video.pause();
      }
      if(speech && !said && elapsed>=speech.delayMs){
        if(s.whisperOn || s.bubbleOn)return end('busy');
        s.showWhisper(speech.text,undefined,undefined,speech.durationMs,false);
        whisper=s.whisperTimer;said=true;
      }
      if(fx && !lit && elapsed>=fx.delayMs){effect(fx);lit=true;}
      const silent=!speech || (said && (elapsed>=speech.delayMs+speech.durationMs || whisper!==s.whisperTimer));
      const dark=!fx || (lit && elapsed>=fx.delayMs+fx.durationMs);
      if(silent && said)clearSpeech();
      if(dark && overlay)clearEffect();
      if(bodyDone && silent && dark)next(now);
    }
    function tick(){
      if(done)return;
      clearTimeout(wake);cancelAnimationFrame(frame);
      try{
        advance(performance.now());
        if(!done){
          frame=requestAnimationFrame(tick);
          // Hidden or partly occluded Electron windows can throttle frame callbacks.
          wake=setTimeout(tick,80);
        }
      }
      catch{end('failed');}
    }
    s.so1Api={id:job.id,end};
    window.addEventListener('pointerdown',input,true);
    window.addEventListener('dragenter',input,true);
    timer=setTimeout(()=>end('timeout'),job.loop?300000:60000);
    try{next(performance.now());tick();}catch{end('failed');}
  });
};
