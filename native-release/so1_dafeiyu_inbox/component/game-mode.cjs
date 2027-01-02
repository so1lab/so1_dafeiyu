'use strict';
const {app,BrowserWindow,ipcMain,screen}=require('electron');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {layout,rhythm,dragTarget,peekVariant}=require('./game-core.cjs');
const {actionsFor}=require('./interactions.cjs');
const {geometry,evaluate,travel,strideFor}=require('./archive.cjs').motion;

function prepare(id,idle,peek,mappedLift){
  const s=sprites[0];
  if(s.positionPickPending || s.dragState.active || s.frozen || s.sleeping || s.playback || s.pet.fixedEnabled ||
     s.fishTaskGuard?.tokens.size || !idle)return null;
  s.fishGameToken=id;
  const hit=s.hitRect;
  const centerX=hit?hit.x+hit.w/2-s.size/2:0;
  const centerY=hit?hit.y+hit.h/2-s.bottomPad-s.height/2:0;
  const clips=(s.animations?.drag || []).filter(name=>typeof name==='string' && name && !/[\\/:]/.test(name));
  const lift=mappedLift || (clips.length?clips[Math.floor(Math.random()*clips.length)]:
    (s.assetRoot==='main'?'被鼠标拖拽悬空反馈':null));
  return {peekUrl:peek?s.assetBase+encodeURIComponent(peek)+'.webm':null,lift,liftUrl:lift?s.assetBase+encodeURIComponent(lift)+'.webm':null,centerX,centerY,pos:{...s.pos},custom:s.customPos,size:s.size,classic:s.assetRoot==='main',
    src:s.assetBase+encodeURIComponent(idle)+'.webm'};
}
function reset(id,home,idle,dx,dy){
  const s=sprites[0];
  if(s.fishGameToken!==id)return;
  delete s.fishGameToken;
  if(s.dragState.active)return;
  s.stopMove();s.stopThrow();
  if(dx===null){
    s.sendBounds(home.pos.x,home.pos.y);
    s.customPos=home.custom;
  }else{
    s.sendBounds(s.pos.x+dx,s.pos.y+dy);
    s.customPos={rx:(s.pos.x+s.halfW)/VIEW.w,ry:(s.pos.y+s.halfH)/VIEW.h};
    if(s.fishLife){
      s.fishLife.homePending=false;
      s.fishLife.lastInput=Date.now();
      s.fishLife.brain.rememberHome(s.customPos,Date.now());
    }
  }
  if(!s.frozen && !s.sleeping && !s.playback){
    if(s.playOnce)s.playOnce(idle);
    else s.switchTo(idle,true);
  }
}
module.exports=function installGame({life,senderPet,busy}){
  const active=new Map();
  const toggle=async event=>{
    const pet=senderPet(event);
    if(!pet)return;
    if(active.has(pet))return active.get(pet).finish();
    if(busy(pet)){
      pet.webContents.send('inbox:parcel',{message:'等我忙完这趟，再来藏猫猫！'});return;
    }
    const id=require('node:crypto').randomUUID();
    const actions=actionsFor(pet),idle=actions.idle.clip,walk=actions.desktopWalk;
    let home,dock,release,interval,deadline,hidden=false,done=false,ready=false,arrived=false;
    let phase='hidden',drag=null,ignore=true,g,plan;
    const ended=()=>void finish();
    const finish=async pull=>{
      if(done)return;
      done=true;
      clearTimeout(deadline);clearTimeout(interval);
      ipcMain.off('inbox:game-dock',onDock);
      for(const name of ['display-added','display-removed','display-metrics-changed'])screen.off(name,ended);
      if(!pet.isDestroyed())pet.webContents.off('did-start-loading',ended);
      pet.off('closed',ended);
      if(dock && !dock.isDestroyed())dock.setIgnoreMouseEvents(true);
      try{
        if(home && !pet.isDestroyed()){
          let dx=null,dy=null;
          if(pull && g){
            dx=(pull.x-g.x)/g.z;
            dy=(pull.y-g.y)/g.z;
          }
          if(pull && dock && !dock.isDestroyed()){
            // Settle the suspended pose at the released position, independent of the cursor.
            await Promise.race([evaluate(dock,function(){
              if(!document.body.classList.contains('lifted'))return;
              const video=document.querySelector('#lift');
              video.pause();
              const dy=video.getBoundingClientRect().height*.075;
              return video.animate([{transform:'translateY(0)'},{transform:'translateY('+(dy+2)+'px) scale(1.025,.975)',offset:.74},{transform:'translateY('+dy+'px)'}],
                {duration:125,easing:'ease-in',fill:'forwards'}).finished.then(()=>true);
            }).catch(()=>{}),new Promise(r=>setTimeout(r,180))]);
          }
          await Promise.race([evaluate(pet,reset,id,home,idle,dx,dy),new Promise(r=>setTimeout(r,650))]);
        }
      }catch{}finally{
        if(hidden && !pet.isDestroyed())pet.showInactive();
        if(dock && !dock.isDestroyed())dock.destroy();
        release?.();active.delete(pet);
        // Work animations are suppressed by the task guard until release.
        if(hidden && !pet.isDestroyed())void evaluate(pet,function(){
          const s=sprites[0];
          if(!s.dragState.active && !s.sleeping && !s.frozen && !s.playback && !s.fishGameToken)
            s.resumeWorkStatusAnim?.();
        }).catch(()=>{});
      }
    };
    const enter=()=>{
      if(done || hidden || !ready || !arrived)return;
      clearTimeout(deadline);
      let first=true;
      const tick=rhythm(Date.now(),Math.random,home.classic?2920:2100,()=>{
        const variant=peekVariant(first || !home.classic?0:Math.random());
        first=false;
        return variant;
      });
      dock.webContents.send('game:phase','arrival');
      hidden=true;pet.hide();
      setTimeout(()=>{if(!done) dock.webContents.send('game:phase','hidden');},100);
      let openedAt=0;
      const poll=()=>{
        if(done || dock.isDestroyed() || pet.isDestroyed())return ended();
        const p=screen.getCursorScreenPoint(),now=Date.now();
        const distance=(p.x-plan.edge)*(plan.left?1:-1),offset=Math.abs(p.y-plan.cy);
        const near=distance>=0 && distance<=16 && offset<=plan.half;
        const inside=distance>=0 && distance<plan.bounds.width && offset<plan.bounds.height/2;
        const dragging=!!drag;
        const face=inside && distance<plan.bounds.width*.38 && offset<plan.half*.85;
        const next=tick(now,near,inside,dragging,face);
        if(next==='open' && phase!=='open')openedAt=now;
        if(next!==phase){phase=next;dock.webContents.send('game:phase',phase,tick.variant);}
        // The rail and spontaneous peeks never consume game clicks.
        const hit=inside && distance>=plan.bounds.width*.12 && distance<=plan.bounds.width*.88;
        const pass=phase!=='open' || (!dragging && (!hit || now-openedAt<230));
        if(pass!==ignore){ignore=pass;dock.setIgnoreMouseEvents(pass);}
        // Pointer events drive dragging. Poll slowly when far from the resting edge.
        interval=setTimeout(poll,phase==='hidden' && !inside && !near?110:32);
      };
      poll();
    };
    function onDock(e,action,point){
      if(done || !dock || dock.isDestroyed() || e.sender!==dock.webContents || e.senderFrame!==e.sender.mainFrame)return;
      if(action==='ready'){ready=true;enter();return;}
      if(action==='error'){
        pet.webContents.send('inbox:parcel',{message:'待机动作加载失败，已退出游戏模式。'});
        return ended();
      }
      if(!hidden || phase!=='open')return;
      if(action==='restore' && !drag)return void finish();
      if(action==='cancel')return cancelDrag();
      if(!Number.isFinite(point?.x) || !Number.isFinite(point?.y))return;
      if(action==='drag' && !drag){
        if(!Number.isFinite(point.offsetX) || !Number.isFinite(point.offsetY))return;
        drag={...point,moved:false};
        return;
      }
      if(!drag || !['drop','move'].includes(action))return;
      const area=screen.getDisplayNearestPoint({x:Math.round(point.x),y:Math.round(point.y)}).workArea;
      const first=!drag.moved;
      const target=dragTarget(drag,point,g,area);
      if(target){
        if(first)dock.webContents.send('game:drag',true);
        const x=Math.round(target.x-g.centerX-plan.bounds.width/2);
        const y=Math.round(target.y-g.centerY-plan.bounds.height/2);
        if(x!==drag.lastX || y!==drag.lastY){
          dock.setPosition(x,y,false);
          drag.lastX=x;drag.lastY=y;
        }
      }
      if(action==='drop'){
        if(target)void finish(target);
        else cancelDrag();
      }
    }
    function cancelDrag(){
      if(drag?.moved){
        dock.setBounds(plan.bounds,false);
        dock.webContents.send('game:drag',false);
      }
      drag=null;
    }
    active.set(pet,{finish});
    try{
      const peek=actions.gamePeek?.source==='idle'?null:actions.gamePeek?.clip;
      const lift=actions.lifted;
      home=await evaluate(pet,prepare,id,idle,peek||null,
        lift && (lift.source==='manual'||(lift.portable && lift.source!=='idle'))?lift.clip:null);
      if(done && home && !pet.isDestroyed()){
        await evaluate(pet,reset,id,home,idle,null,null);return;
      }
      if(!home || done){
        if(!done)pet.webContents.send('inbox:parcel',{message:'请先解除位置固定、睡眠或动作占用，再试一次。'});
        return ended();
      }
      release=life.acquire(pet,false,'游戏模式');
      pet.once('closed',ended);pet.webContents.once('did-start-loading',ended);
      for(const name of ['display-added','display-removed','display-metrics-changed'])screen.on(name,ended);
      deadline=setTimeout(ended,20000);
      g=await geometry(pet);
      if(done)return;
      const area=screen.getDisplayNearestPoint({x:Math.round(g.x),y:Math.round(g.y)}).workArea;
      plan=layout(area,g);
      const src=home.classic?pathToFileURL(path.join(require('./asset-base.cjs'),idle+'.webm')).href:home.src;
      if(!home.classic && !/^http:\/\/127\.0\.0\.1:\d+\/.*thumb\//.test(src))return ended();
      dock=new BrowserWindow({...plan.bounds,frame:false,transparent:true,show:false,focusable:false,
        skipTaskbar:true,resizable:false,hasShadow:false,alwaysOnTop:true,
        webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false,
          preload:path.join(__dirname,'game-preload.js')}});
      dock.setAlwaysOnTop(true,'screen-saver');dock.setIgnoreMouseEvents(true);
      dock.on('closed',ended);dock.webContents.once('render-process-gone',ended);
      dock.webContents.setWindowOpenHandler(()=>({action:'deny'}));
      ipcMain.on('inbox:game-dock',onDock);
      await dock.loadFile(path.join(__dirname,'game-dock.html'));
      if(done)return;
      const liftSrc=home.lift && home.classic
        ?pathToFileURL(path.join(require('./asset-base.cjs'),home.lift+'.webm')).href:home.liftUrl;
      const peekSrc=home.classic && peek?pathToFileURL(path.join(require('./asset-base.cjs'),peek+'.webm')).href:home.peekUrl;
      dock.webContents.send('game:init',{src,liftSrc,peekSrc,classicPeek:home.classic && peek==='歪头偷看',classicLift:home.classic && home.lift==='被鼠标拖拽悬空反馈',classic:home.classic && idle==='待机呼吸休闲',left:plan.left,height:plan.half*2,width:home.size*g.z});
      // Illuminate the destination before the pet arrives. The dock is still click-through.
      dock.showInactive();
      const dx=plan.target-g.x;
      if(home.classic && Math.abs(dx)>140){
        const lines=['行吧，不挡你五杀。','打完记得来接我。','我去旁边偷偷看。'];
        void evaluate(pet,function(line){
          sprites[0]?.showWhisper?.(line,undefined,undefined,1450,false);
        },lines[Math.floor(Math.random()*lines.length)]).catch(()=>{});
      }
      await evaluate(pet,travel,dx/g.z,0,dx<0?'left':'right',walk,strideFor(g,walk)/g.z);
      if(done)return;
      g=await geometry(pet);
      g.centerX=home.centerX*g.z;
      g.centerY=home.centerY*g.z;
      // Warm up the real sprite while hidden so the handoff doesn't flash a running pose.
      await evaluate(pet,function(clip){sprites[0].switchTo(clip,false);},idle);
      arrived=true;enter();
    }catch(error){console.warn('[game-mode]',error.message);ended();}
  };
  ipcMain.on('inbox:game-mode',toggle);
  app.once('before-quit',()=>{for(const entry of active.values())void entry.finish();});
  return {active:pet=>active.has(pet)};
};
module.exports.prepare=prepare;
