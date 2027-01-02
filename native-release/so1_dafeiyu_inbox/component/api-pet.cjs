'use strict';
const perform=require('./timeline-player.cjs');

module.exports=function driver({pets,life,interactions,busy},petId='main'){
  const options=()=>interactions.update(petId);
  const available=p=>p && !p.isDestroyed() && !busy(p) && life.apiReady(p);
  const clips=()=>options()?.clips.filter(n=>n && !/[\\/:%\x00-\x1f]/.test(n))||[];
  return {clips,sources:()=>options()?.actualSources||{},roles:()=>options()?.resolved||{},ready:()=>!!(available(pets.get(petId)) && clips().length),
    async run(job,signal){
      const p=pets.get(petId);
      if(!available(p))return 'busy';
      const clip=job.kind==='move'?options()?.resolved.walk:job.clip;
      const availableClips=new Set(clips());
      if(job.steps?job.steps.some(step=>step.body && !availableClips.has(step.body.clip)):
        job.kind!=='say' && !availableClips.has(clip))return 'unavailable';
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
      if(!free || signal.aborted || p!==pets.get(petId) || !available(p))return 'busy';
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
