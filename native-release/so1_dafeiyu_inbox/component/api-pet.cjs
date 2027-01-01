'use strict';
// Runs in the pet renderer. The only arguments are normalized JSON, never executable expressions.
async function perform(job){
  const s=typeof sprites!=='undefined' && sprites[0];
  if(!s)return 'unavailable';
  if(job.cancel){
    if(s.so1Api?.id===job.cancel)s.so1Api.end('interrupted');
    return;
  }
  const blocked=()=>s.dragState.active || s.frozen || s.sleeping || s.playback || s.menuOpen ||
    s.chatOpen || s.todoOpen || s.positionPickPending || s.fishTaskGuard?.tokens.size!==1 ||
    s.fishLife?.env?.suspended || s.fishLife?.env?.fullscreen;
  const moving=job.kind==='move',speaking=job.kind==='say';
  if(blocked() || s.so1Api || (moving && s.pet.fixedEnabled) ||
     (speaking && (s.whisperOn||s.bubbleOn)))return 'busy';
  return new Promise(resolve=>{
    let timer,gen,whisper,video,began,frame,done=false;
    const from={...s.pos},start=performance.now();
    const target=moving?{x:job.x*VIEW.w-s.halfW,y:job.y*VIEW.h-s.halfH}:null;
    const input=()=>end('interrupted');
    function end(result){
      if(done)return;
      done=true;
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      window.removeEventListener('pointerdown',input,true);
      window.removeEventListener('dragenter',input,true);
      delete s.so1Api;
      try{
        if(speaking){
          if(whisper!=null && whisper===s.whisperTimer)s.clearWhisper();
        }else if(gen!==undefined && gen===s.gen && s.anim===job.clip && !s.playback && !s.sleeping && !s.dragState.active && !s.frozen && s.fishTaskGuard?.tokens.size===1){
          const idle=s.animations.idle?.[0];
          if(idle)s.switchTo(idle,true);
        }
      }finally{resolve(result);}
    }
    s.so1Api={id:job.id,end};
    window.addEventListener('pointerdown',input,true);
    window.addEventListener('dragenter',input,true);
    function update(){
      try{
        if(blocked())return end('interrupted');
        const now=performance.now();
        if(speaking){
          if(now-start>=job.durationMs || whisper!==s.whisperTimer)return end('completed');
        }else{
          if(s.gen!==gen || s.anim!==job.clip)return end('interrupted');
          if(video.error)return end('failed');
          if(began==null){
            if((s.front===0?s.videoA:s.videoB)===video && video.readyState>=2 && (!video.paused||video.ended))began=now;
            else if(now-start>10000)return end('failed');
          }
          if(began!=null){
            if(moving){
              const t=Math.min(1,(now-began)/job.durationMs);
              s.sendBounds(from.x+(target.x-from.x)*t,from.y+(target.y-from.y)*t);
              s.customPos={rx:(s.pos.x+s.halfW)/VIEW.w,ry:(s.pos.y+s.halfH)/VIEW.h};
              if(t===1){
                if(s.fishLife){
                  s.fishLife.homePending=false;
                  s.fishLife.brain.rememberHome(s.customPos,Date.now());
                }
                return end('completed');
              }
            }else if(video.ended)return end('completed');
          }
        }
        frame=requestAnimationFrame(update);
      }catch{end('failed');}
    }
    try{
      timer=setTimeout(()=>end('timeout'),job.loop?300000:60000);
      if(speaking){
        s.showWhisper(job.text,undefined,undefined,job.durationMs,false);
        whisper=s.whisperTimer;
      }else{
        s.stopMove();s.stopThrow();
        if(moving)s.facing=target.x>=from.x?'right':'left';
        video=s.front===0?s.videoB:s.videoA;
        s.fishManualPreview=job.clip;
        try{s.switchTo(job.clip,!(moving||job.loop));}finally{delete s.fishManualPreview;}
        gen=s.gen;
      }
      update();
    }catch{end('failed');}
  });
}

module.exports=function driver({pets,life,interactions,busy}){
  const options=()=>interactions.update('main');
  const available=p=>p && !p.isDestroyed() && !busy(p) && life.apiReady(p);
  const clips=()=>options()?.clips.filter(n=>n && !/[\\/:%\x00-\x1f]/.test(n))||[];
  return {clips,ready:()=>!!(available(pets.get('main')) && clips().length),
    async run(job,signal){
      const p=pets.get('main');
      if(!available(p))return 'busy';
      const clip=job.kind==='move'?options()?.resolved.walk:job.clip;
      if(job.kind!=='say' && !clips().includes(clip))return 'unavailable';
      const invoke=value=>p.webContents.executeJavaScript('('+perform.toString()+')('+JSON.stringify(value)+')');
      let finish;
      const cancelled=new Promise(resolve=>{finish=resolve;});
      function cancel(){
        try{if(!p.isDestroyed())void invoke({cancel:job.id}).catch(()=>{});}
        finally{finish('interrupted');}
      }
      // Check before taking the task guard. An active hand grab must not be cancelled by an API call.
      let timeout,free;
      signal.addEventListener('abort',finish,{once:true});
      try{
        free=await Promise.race([cancelled,new Promise(resolve=>{timeout=setTimeout(()=>resolve(false),2000);}),
          p.webContents.executeJavaScript(`typeof sprites!=='undefined' && !!sprites[0] &&
        !sprites[0].fishTaskGuard?.tokens.size && !sprites[0].dragState.active && !sprites[0].frozen &&
        !sprites[0].sleeping && !sprites[0].playback && !sprites[0].positionPickPending`)]);
      }finally{
        clearTimeout(timeout);
        signal.removeEventListener('abort',finish);
      }
      if(!free || signal.aborted || p!==pets.get('main') || !available(p))return 'busy';
      const release=life.acquireApi(p,cancel);
      signal.addEventListener('abort',cancel,{once:true});
      p.once('closed',cancel);
      try{return await Promise.race([invoke({...job,clip}),cancelled]);}
      finally{
        p.removeListener('closed',cancel);
        signal.removeEventListener('abort',cancel);
        release();
      }
    }};
};
module.exports.perform=perform;
