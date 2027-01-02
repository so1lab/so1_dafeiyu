const action=require('./actions.json').qqReply;
const fs=require('node:fs');
const path=require('node:path');

function readyForReply(priority=false,settling=false){
  const s=typeof sprites==='undefined'?null:sprites[0];
  const reaction=s?.fishLife?.reactions;
  if(!s || (s.assetRoot!=='main' && !window.fishFeatures?.compatible) || s.sleeping || s.frozen || s.dragState?.active ||
    s.menuOpen || s.chatOpen || s.todoOpen || (s.whisperOn && !reaction?.speaking) || s.playback ||
    s.throwRef!=null || s.posFollow!=null || s.fishLife?.env?.suspended || s.fishLife?.env?.fullscreen)return false;
  if(reaction?.active)return true;
  if(priority && (s.fishLife?.owns || s.fishDesktopVisitToken))return true;
  if(settling && s.pending && s.moveRef==null)return true;
  return !s.pending && s.moveRef==null && !!s.animations?.idle?.includes(s.anim);
}

async function playReply(ready,clip,timeoutMs,startBy,sendAt,id){
  const s=typeof sprites==='undefined'?null:sprites[0];
  // Give the underlying idle video a moment to settle after an autonomous action is stopped.
  const readyBy=Math.min(startBy,Date.now()+550);
  while(sendAt>0 && !ready() && ready(false,true) && Date.now()<readyBy &&
    (s.fishTaskGuard?.tokens.size || 0)<=1)await new Promise(resolve=>setTimeout(resolve,35));
  if((startBy && startBy<Date.now()) || !ready() || (s.fishTaskGuard?.tokens.size || 0)>1)return 'defer';
  const video=s.front===0?s.videoB:s.videoA;
  if(!video)return 'defer';
  return new Promise(resolve=>{
    let frame=null,started=false,done=false;
    const finish=result=>{
      if(done)return;
      done=true;clearTimeout(timer);
      if(frame!==null)cancelAnimationFrame(frame);
      video.removeEventListener('playing',playing);
      video.removeEventListener('ended',ended);
      video.removeEventListener('error',failed);
      if(s.fishQQReply===cue)s.fishQQReply=null;
      resolve(result);
    };
    const playing=()=>{if(s.anim===clip && !s.pending){started=true;cue.started=true;}};
    const ended=()=>finish(started && s.anim===clip && video.ended?'done':'cancelled');
    const failed=()=>finish('cancelled');
    const cue={id,started:false,sendReady:false,cancel:()=>finish('cancelled')};
    const guard=()=>{
      if(s.dragState?.active || s.frozen || s.sleeping || s.menuOpen || s.chatOpen || s.todoOpen ||
        s.fishLife?.env?.suspended || s.fishLife?.env?.fullscreen || (s.fishTaskGuard?.tokens.size || 0)>1 ||
        started && s.anim!==clip){finish('cancelled');return;}
      if(started && sendAt>0 && video.currentTime>=sendAt)cue.sendReady=true;
      frame=requestAnimationFrame(guard);
    };
    const timer=setTimeout(failed,timeoutMs);
    s.fishQQReply=cue;
    video.addEventListener('playing',playing);
    video.addEventListener('ended',ended);
    video.addEventListener('error',failed);
    try{s.playOnce(clip);if(!done)frame=requestAnimationFrame(guard);}
    catch{finish('cancelled');}
  });
}

module.exports=function qqReplyPlayer(acquire){
  let pending=null,pendingOwner=null,seen='',seenOwner='',busy=false,activeOwner=null;
  function accept(cue){
    if(!cue || typeof cue.id!=='string' || cue.id.length>80 || !Number.isFinite(cue.expires) || cue.expires<Date.now() || cue.id===seen)return;
    seen=cue.id;pending=cue;
  }
  function acceptOwner(cue,ack){
    if(!cue || typeof cue.id!=='string' || !/^[a-f0-9-]{36}$/u.test(cue.id) || cue.id===seenOwner ||
      !Number.isFinite(cue.startBy) || !Number.isFinite(cue.expires) || cue.expires<Date.now())return;
    seenOwner=cue.id;
    if(pendingOwner && pendingOwner!==activeOwner)pendingOwner.ack('skipped');
    pendingOwner={...cue,ack};
  }
  async function tick(pet){
    if(pendingOwner && pendingOwner!==activeOwner && pendingOwner.startBy<Date.now()){
      pendingOwner.ack('skipped');pendingOwner=null;
    }
    if(pending && pending.expires<Date.now())pending=null;
    const item=pendingOwner || pending;
    if(busy || !item || !pet || pet.isDestroyed() || !pet.isVisible())return;
    if(!require('./interactions.cjs').allows(pet,'qq')){
      if(item.ack){pendingOwner=null;item.ack('skipped');}else pending=null;
      return;
    }
    const web=pet.webContents;
    if(web.isLoadingMainFrame())return;
    busy=true;
    let release,markerTimer,result='defer',checkingMarker=false,acknowledged=false,reportedStart=false;
    const acknowledge=status=>{
      if(acknowledged)return;
      acknowledged=true;
      clearInterval(markerTimer);
      item.ack(status);
    };
    try{
      const priority=!!(item.ack || item.priority);
      if(!await web.executeJavaScript('('+readyForReply.toString()+')('+priority+')'))return;
      if(item.ack && (item!==pendingOwner || item.startBy<Date.now()))return;
      release=acquire(pet,()=>web.executeJavaScript("if(typeof sprites!=='undefined')sprites[0]?.fishQQReply?.cancel(); undefined;").catch(()=>{}),priority);
      if(!release)return;
      if(item.ack){
        activeOwner=item;
        const marker="(typeof sprites!=='undefined' && sprites[0]?.fishQQReply?.id==="+JSON.stringify(item.id)+
          ") ? (sprites[0].fishQQReply.sendReady ? 'send' : sprites[0].fishQQReply.started ? 'playing' : '') : ''";
        markerTimer=setInterval(async()=>{
          if(checkingMarker)return;
          checkingMarker=true;
          try{
            const state=await web.executeJavaScript(marker);
            if(state==='send')acknowledge('send');
            if(state==='playing' && !reportedStart && !acknowledged){
              reportedStart=true;item.ack('playing');
            }
          }
          catch{} // A renderer closing mid-action is handled by the playback promise.
          finally{checkingMarker=false;}
        },50);
      }
      const reply=require('./interactions.cjs').actionsFor(pet).qqReply;
      const args=[reply.clip,action.timeoutMs,item.startBy || 0,item.ack?(reply.portable ? 0.1 : action.sendAtSeconds):0,item.id];
      result=await web.executeJavaScript('('+playReply.toString()+')('+readyForReply.toString()+','+
        args.map(value=>JSON.stringify(value)).join(',')+')');
    }catch{
      result='cancelled';
    }finally{
      clearInterval(markerTimer);
      release?.();busy=false;activeOwner=null;
      if(result!=='defer'){
        if(item.ack){
          if(pendingOwner===item)pendingOwner=null;
          if(item.settle && acknowledged)item.ack('finished');
          else acknowledge(result==='done'?'done':'cancelled');
        }else if(pending===item)pending=null;
      }
    }
  }
  function watch(directory,findPet){
    const legacy='qq-group-reply.json',owner='qq-owner-reply.json',started=Date.now();
    const revisions=new Map();
    let watcher;
    const readCue=(name,consume)=>{
      try{
        const file=path.join(directory,name);
        const stat=fs.statSync(file,{throwIfNoEntry:false});
        if(stat && stat.size<=400){
          const next=stat.mtimeMs+':'+stat.size;
          if(revisions.get(name)!==next){
            const cue=JSON.parse(fs.readFileSync(file,'utf8'));
            revisions.set(name,next);
            if(cue.at>=started)consume(cue);
          }
        }
      }catch{} // A replacement may race the read. The next scan retries it.
    };
    const scan=()=>{
      readCue(legacy,accept);
      readCue(owner,cue=>acceptOwner(cue,result=>{
        const suffix=result==='playing'?'.playing':result==='finished'?'.finished':'.ack';
        if(Date.now()<cue.expires)void fs.promises.writeFile(path.join(directory,'qq-owner-'+cue.id+suffix),result).catch(()=>{});
      }));
      if(pending || pendingOwner)void tick(findPet());
    };
    try{
      watcher=fs.watch(directory,{persistent:false},(_event,changed)=>{if(!changed || changed===legacy || changed===owner)scan();});
      watcher.on('error',()=>watcher.close());
    }catch{}
    const timer=setInterval(scan,400);
    timer.unref();
    return ()=>{watcher?.close();clearInterval(timer);pending=null;pendingOwner=null;};
  }
  return {accept,tick,watch,seen:()=>seen};
};
