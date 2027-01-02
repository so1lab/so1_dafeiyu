'use strict';

// 序列化到宿主的桌宠窗口执行。只旁听窗口已经收到的鼠标事件，不捕获输入。
module.exports = function desktopReactions(s, life, play) {
  const scenes = {
    mouseGreeting: {activity:'mouse_greeting', phase:'鼠标在身边停留', cooldown:45000,
      lines:['盯着我干嘛，想我啦？','哎，找我呀？','嗨！这边这边。']},
    headPat: {activity:'head_pat', phase:'被摸摸头', cooldown:8000,
      lines:['嘿嘿，再往左一点。','呆毛！我的呆毛！','说好只给摸一下的……再来一下。']},
    windowPeek: {activity:'window_peek', phase:'窗口挪到了身旁', cooldown:35000,
      lines:['谁把窗户挪到我鼻尖啦？','借个窗沿，探个头。','给我留个小角落呗。']}
  };
  const next = {}, previous = {};
  let active=null, lastEnd=0, hover=null, timer, rub=null;
  const features=()=>window.fishFeatures || {};
  const ownBubble=()=>!!active?.view && s.whisperView===active.view;
  function reset() {
    clearTimeout(timer);
    hover=null;
    rub=null;
  }
  function release() {
    if (!active) return;
    const clear=ownBubble();
    lastEnd=Date.now();
    active=null;
    // 新消息或聊天可能已经替换了原气泡，只清掉本次互动自己的那一条。
    if(clear) s.clearWhisper?.();
  }
  function available(kind) {
    const env=life.env;
    if (!env?.visible || env.busy || env.quietMode || env.fullscreen || env.suspended ||
        life.held || life.pointer || s.fishTaskGuard?.tokens.size || s.fishGameToken ||
        s.fishTidyToken || s.fishDesktopVisitToken || s.fishQQReply || s.fishManualPreview ||
        s.positionPickPending || s.sleeping || s.frozen || s.dragState?.active || s.menuOpen || s.chatOpen || s.noteOpen ||
        s.todoOpen || s.playback || s.pending || s.pendingMove || s.moveRef!=null || s.throwRef!=null || s.posFollow!=null ||
        s.workOn || (s.pet?.workStatusEnabled!==false && s.workState && !['success','error'].includes(s.workState)) ||
        ((s.whisperOn || s.bubbleOn) && !ownBubble())) return false;
    // 主动揉头可以接在招手后，其它时候只在空闲或轻微观察时回应。
    if(active) return kind==='headPat' && active.kind==='mouseGreeting';
    if(Date.now()-lastEnd < 1200 || Date.now()-(life.lastInput||0) < 1200) return false;
    if(life.owns) return ['quiet','rest','observe'].includes(life.activity);
    return !!s.animations?.idle?.includes(s.anim) && life.run?.phase!=='手动预览';
  }
  let idleFired=false;
  function custom(kind,now){
    const rule=features().workshop?.[kind];
    if(!rule)return false;
    const hour=new Date(now).getHours(),day=hour>=7 && hour<22;
    if((rule.period==='night' && day)||(rule.period==='day' && !day))return false;
    // Custom cooldowns belong to the saved rule in the main process.
    release();
    window.postMessage({type:'so1-workshop-trigger',kind},'*');
    return true;
  }
  function trigger(kind) {
    const flags=features(), spec=flags.reactions?.[kind], scene=scenes[kind], now=Date.now();
    if (!flags[kind] || !scene || !available(kind)) return false;
    if(custom(kind,now))return true;
    if(!spec || now<(next[kind]||0))return false;
    const line=flags.reactionSpeech && (spec.line || flags.reactions.classic);
    if (!spec.clip && !line) return false;
    release();
    next[kind]=now+scene.cooldown;
    const event={kind,clip:spec.clip,at:now};
    active=event;
    // 先等解码真正出画，再说话。没有可用动作的自定义角色可只显示自选台词。
    if(spec.clip) {
      try { play(scene.activity,scene.phase,spec.clip); }
      catch { release();return false; }
    } else {
      speak();
      setTimeout(()=>{if(active===event)release();},2200);
    }
    return true;
  }
  function speak() {
    if(!active || active.spoken || (active.clip && active.clip!==s.anim))return;
    active.spoken=true;
    const {kind}=active, flags=features(), spec=flags.reactions?.[kind];
    if(!spec || !flags[kind] || !flags.reactionSpeech || s.whisperOn || s.bubbleOn || !s.showWhisper)return;
    let line=spec.line;
    if(!line && flags.reactions.classic) {
      const options=scenes[kind].lines.filter(x=>x!==previous[kind]);
      line=options[Math.floor(Math.random()*options.length)];
      previous[kind]=line;
    }
    if(!line)return;
    s.showWhisper(line,undefined,undefined,2100,false);
    active.view=s.whisperView;
  }
  function move(e) {
    if(!e.isTrusted || e.buttons || e.ctrlKey || e.shiftKey || e.altKey || e.metaKey ||
       !s.hitRect || !s.winOffset || (!features().mouseGreeting && !features().headPat)) {
      reset();return;
    }
    const r=s.hitRect;
    const x=e.clientX-s.winOffset.x-r.x, y=e.clientY-s.winOffset.y-r.y;
    if(!(x>=0 && x<=r.w && y>=0 && y<=r.h && r.w>0 && r.h>0)) { reset(); return; }
    if(!hover || Math.hypot(x-hover.x,y-hover.y)>Math.max(5,r.w*.045)) {
      clearTimeout(timer);
      hover={x,y};
      if(features().mouseGreeting)timer=setTimeout(()=>{
        if(s.hoverBody && hover && !rub?.turns)trigger('mouseGreeting');
      },1200);
    }
    if(!features().headPat || y>r.h*.55) {rub=null;return;}
    const now=Date.now();
    if(!rub || now-rub.start>1500 || now-rub.last>450) {
      rub={start:now,last:now,edge:x,dir:0,turns:0};
      return;
    }
    rub.last=now;
    // 记录局部极值。通过阈值后才算换向，手抖、单向扫过或停留都不算揉头。
    const dx=x-rub.edge, dir=Math.sign(dx);
    if(dir===rub.dir){rub.edge=x;return;}
    if(Math.abs(dx)<Math.max(6,r.w*.14))return;
    if(rub.dir)rub.turns++;
    rub.edge=x;
    rub.dir=dir;
    if(rub.turns>=2 && now-rub.start>=110) {
      clearTimeout(timer);
      trigger('headPat');
      rub=null;
    }
  }
  const cancel=['pointerdown','dragenter','keydown','blur','mouseleave','pointercancel'];
  window.addEventListener('mousemove',move,{passive:true});
  for(const name of cancel)window.addEventListener(name,reset,true);
  return {
    get active(){return !!active;},
    get speaking(){return ownBubble();},
    peek:()=>trigger('windowPeek'), speak, release, reset,
    update(){
      const idle=features().workshop?.idle,env=life.env;
      if(!idle || env.idle<idle.idleSeconds)idleFired=false;
      else if(!idleFired && env.idle>=idle.idleSeconds && env.enabled && available('idle')){
        idleFired=custom('idle',Date.now());
      }
      if(!active)return;
      if(!features()[active.kind] || life.env.quietMode || life.env.suspended || life.env.fullscreen ||
         !life.env.visible || s.sleeping || s.frozen || Date.now()-active.at>30000)release();
    },
    dispose(){
      release();reset();
      window.removeEventListener('mousemove',move);
      for(const name of cancel)window.removeEventListener(name,reset,true);
    }
  };
};
