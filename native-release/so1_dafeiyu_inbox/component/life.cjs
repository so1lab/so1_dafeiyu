const {app, screen, powerMonitor} = require('electron');
const fs = require('node:fs'), path = require('node:path');
const {spawn} = require('node:child_process');
const readline = require('node:readline');
const core = require('./life-core.cjs'), pulse = require('./life-renderer.cjs');
const desktopReactions = require('./desktop-reactions.cjs');
const createEncounter = require('./window-encounter.cjs');
const {allows} = require('./interactions.cjs');
const walk = require('./actions.json').walk;
const taskGuard=require('./task-guard.cjs');

module.exports = function startLife({pets, data, config, save, host,hostReady,warehouse}) {
  let saved={};
  let availableClips=[];
  try { availableClips=fs.readdirSync(path.resolve(require('./asset-base.cjs'),'.')).filter(n=>n.endsWith('.webm')).map(n=>n.slice(0,-5)); } catch {}
  const holds=new Map(),running=new Set(),latest=new Map(),background=new Map();
  let desktop=null;
  const petId=pet=>latest.get(pet)?.id || [...pets.entries()].find(([,p])=>p===pet)?.[0] || 'main';
  const runtime=require('./runtime.json');
  function syncGraph(pet,on){
    if(!pet.isDestroyed())void pet.webContents.executeJavaScript('window.so1MemoryGraph='+!!on+';void 0').catch(()=>{});
  }
  const notebook=require('./memory-service.cjs').create({data,pets,host,hostReady,warehouse,petId,availableClips,
    python:runtime.python,version:runtime.version,notify:on=>{for(const pet of pets.values())syncGraph(pet,on);}});
  for(const pet of pets.values())pet.webContents.on('did-finish-load',()=>syncGraph(pet,notebook.graph()));
  const acks=new WeakMap();
  const qqReply=availableClips.includes(require('./actions.json').qqReply.clip)?require('./qq-reply.cjs')(acquireReply):null;
  // Activity and cooldown state live only for this helper session.
  const planner=require('./life-planner.cjs')({host});
  let suspended=false, disposed=false, foreground=null, sensor=null, timer;
  const encounters=new WeakMap(), screenModes=new WeakMap();
  const covers=(a,b)=>a.x<=b.x+2 && a.y<=b.y+2 && a.x+a.width>=b.x+b.width-2 && a.y+a.height>=b.y+b.height-2;
  function observeWindow(value) {
    if(disposed || suspended)return;
    const window={...value,...screen.screenToDipRect(null,value)};
    for(const pet of pets.values()) {
      const hit=latest.get(pet)?.body;
      if(!hit || pet.isDestroyed()){
        encounters.delete(pet);continue;
      }
      // 外窗还含气泡、菜单和透明留白，实际碰面以身体命中区为准。
      const b=pet.getContentBounds(), z=pet.webContents.getZoomFactor();
      const body={x:b.x+hit.x*z,y:b.y+hit.y*z,width:hit.width*z,height:hit.height*z};
      const display=screen.getDisplayNearestPoint({x:Math.round(body.x+body.width/2),y:Math.round(body.y+body.height/2)});
      const fullscreen=!value.desktop && value.pid!==process.pid && covers(window,display.bounds);
      const blocked=!allows(pet,'windowPeek') || config.lifeQuiet || holds.get(pet)?.size ||
        !pet.isVisible() || value.pid===process.pid || fullscreen;
      if(!encounters.has(pet))encounters.set(pet,createEncounter());
      const peek=encounters.get(pet)({now:value.at,window,body,blocked});
      // 全屏切换比生活采样更快。先同步最新状态，避免刚退出全屏时漏掉这一次靠近。
      // 只传两个布尔量，不传窗口位置、进程号或标题。
      if(peek || screenModes.get(pet)!==fullscreen) {
        screenModes.set(pet,fullscreen);
        void pet.webContents.executeJavaScript(
          '('+function(fullscreen,peek){
            const life=typeof sprites!=='undefined' && sprites[0]?.fishLife;
            if(!life)return;
            life.env.fullscreen=fullscreen;
            if(peek)life.reactions?.peek();
          }.toString()+')('+fullscreen+','+peek+')'
        ).catch(()=>{});
      }
    }
  }
  const log=e=>console.warn('[fish-life]',e.message);
  if(process.platform==='win32') {
    sensor=spawn('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'life-environment.ps1')],
      {windowsHide:true,stdio:['ignore','pipe','ignore']});
    sensor.on('error',log);
    readline.createInterface({input:sensor.stdout}).on('line',line=>{
      try {
        const value=JSON.parse(line);
        if(![value.x,value.y,value.width,value.height].every(Number.isFinite))return;
        foreground={...value,at:Date.now()};
        observeWindow(foreground);
      } catch(error) {log(error);}
    });
  }
  function suspend() { suspended=true;refresh(); }
  function resume() { suspended=false;foreground=null;for(const pet of pets.values()){encounters.delete(pet);}refresh(); }
  powerMonitor.on('suspend',suspend); powerMonitor.on('lock-screen',suspend);
  powerMonitor.on('resume',resume); powerMonitor.on('unlock-screen',resume);
  async function tick(pet) {
    if(disposed || pet.isDestroyed() || pet.webContents.isLoadingMainFrame() || running.has(pet)) return;
    running.add(pet);
    try {
      const bounds=pet.getBounds(), center={x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2};
      const display=screen.getDisplayNearestPoint(center), work=display.workArea;
      // 当前上游的 sendBounds 使用虚拟桌面相对坐标；按 renderer 的 VIEW 转换在下一层完成。
      const fresh=foreground && Date.now()-foreground.at<15000;
      const fg=fresh?screen.screenToDipRect(null,foreground):null;
      const fullscreen=!!fg && !foreground.desktop && foreground.pid!==process.pid && covers(fg,display.bounds);
      const env={now:Date.now(),hour:new Date().getHours(),idle:powerMonitor.getSystemIdleTime(),
        busy:(holds.get(pet)?.size || 0)>0, suspended, fullscreen, quietMode:!!config.lifeQuiet,
        enabled:config.lifeEnabled!==false, aiEnabled:config.lifeAI!==false,visible:pet.isVisible(), area:work,
        foregroundOverlap:!fresh || (!!fg && !foreground.desktop && foreground.pid!==process.pid &&
          center.x>fg.x && center.x<fg.x+fg.width && center.y>fg.y && center.y<fg.y+fg.height),
        defaultAssets:true,availableClips,recording:notebook.recording(),ack:acks.get(pet),
        persona:notebook.memoryPolicy(pet).persona};
      const result=await pet.webContents.executeJavaScript(
        '('+pulse.toString()+')('+core.toString()+','+JSON.stringify(env)+','+JSON.stringify(saved)+','+JSON.stringify(walk)+','+desktopReactions.toString()+')');
      if(result && !disposed) {
        latest.set(pet,result); saved[result.id]=result.state;
        for(const fact of result.events||[])notebook.ingest(pet,fact);
        acks.set(pet,{session:result.session,seq:result.seq});
        planner.consider(pet,result,env,async plan=>{
          if(disposed || pet.isDestroyed() || !pet.isVisible() || suspended || config.lifeEnabled===false ||
            config.lifeAI===false || config.lifeQuiet || holds.get(pet)?.size)return false;
          return pet.webContents.executeJavaScript("typeof sprites!=='undefined' && !!sprites[0]?.fishLife?.acceptPlan("+JSON.stringify(plan)+")");
        });
      }
    } catch(e) { if(!pet.isDestroyed()) log(e); }
    finally { running.delete(pet); }
  }
  function refresh() { for(const pet of pets.values()) void tick(pet); }
  function acquire(pet,asBackground=false,reason,keepIdle=false) {
    const targets=pet?[pet]:[...pets.values()], token=require('node:crypto').randomUUID();
    for(const p of targets) {
      if(p.isDestroyed())continue;
      if(!asBackground)background.get(p)?.cancel();
      planner.invalidate(p);
      if(!holds.has(p)) holds.set(p,new Set());
      holds.get(p).add(token);
      // 必须与接件指令在同一 webContents 顺序提交，不能等下一次两秒采样。
      p.webContents.executeJavaScript('('+taskGuard.toString()+')('+JSON.stringify('acquire')+','+JSON.stringify(token)+');'+
        "if(typeof sprites!=='undefined') sprites[0]?.fishLife?.hold("+
        JSON.stringify(reason || (asBackground?'观察桌面新增文件':'用户任务接管身体'))+','+JSON.stringify(keepIdle)+"); undefined;").catch(()=>{});
    }
    let released=false;
    return () => {
      if(released)return; released=true;
      for(const p of targets) {
        const set=holds.get(p);set?.delete(token);if(!set?.size)holds.delete(p);
        const clearHeld=keepIdle && !set?.size?
          "if(typeof sprites!=='undefined' && sprites[0]?.fishLife)sprites[0].fishLife.held=false;":'';
        if(!p.isDestroyed())p.webContents.executeJavaScript(clearHeld+'('+taskGuard.toString()+')('+JSON.stringify('release')+','+JSON.stringify(token)+')').catch(()=>{});
      }
      refresh();
    };
  }
  function holdBackground(pet,cancel,reason,keepIdle=false){
    const release=acquire(pet,true,reason,keepIdle),entry={cancel,visit:!keepIdle};background.set(pet,entry);
    return ()=>{if(background.get(pet)===entry)background.delete(pet);release();};
  }
  function acquireReply(pet,cancel,priority=false){
    if(disposed || suspended || config.lifeQuiet || pet.isDestroyed() || !pet.isVisible())return null;
    const count=holds.get(pet)?.size || 0;
    if(count){
      const current=background.get(pet);
      if(priority && count===1 && current?.visit)current.cancel();
      return null;
    }
    return holdBackground(pet,cancel,'收到 QQ 回复回执',true);
  }
  function settings(patch) {
    if(typeof patch?.desktop==='boolean')desktop?.setEnabled(patch.desktop);
    if(typeof patch?.dialogueAI==='boolean')config.desktopPeekAI=patch.dialogueAI;
    if(patch?.quiet===true || patch?.enabled===false)desktop?.cancel('已切换安静模式或关闭自主生活');
    if(typeof patch?.ai==='boolean')config.lifeAI=patch.ai;
    if(typeof patch?.enabled==='boolean')config.lifeEnabled=patch.enabled;
    if(typeof patch?.quiet==='boolean')config.lifeQuiet=patch.quiet;
    for(const p of pets.values()) {
      planner.invalidate(p);
      if(patch?.replan===true)planner.request(p);
      if(patch?.resume===true && !p.isDestroyed())p.webContents.executeJavaScript(
        "typeof sprites!=='undefined' && sprites[0]?.fishLife?.resumePrevious()"
      ).catch(()=>{});
      if(!p.isDestroyed() && (patch?.replan===true || patch?.ai===false || patch?.enabled===false || patch?.quiet===true))
        p.webContents.executeJavaScript("if(typeof sprites!=='undefined') sprites[0]?.fishLife?.brain.cancelPlan(); undefined;").catch(()=>{});
    }
    save(); refresh(); return status();
  }
  function complete(pet,details={}) {
    notebook.record(pet,'task.filed',details);

    if(pet && !pet.isDestroyed())pet.webContents.executeJavaScript(
      "if(typeof sprites!=='undefined') sprites[0]?.fishLife?.brain.complete(Date.now()); undefined;"
    ).catch(()=>{});
  }
  function status() {
    return {enabled:config.lifeEnabled!==false,quiet:!!config.lifeQuiet,ai:config.lifeAI!==false,desktop:desktop?.status(),
      pets:[...latest.entries()].filter(([p])=>!p.isDestroyed()).map(([p,s])=>({
        id:s.id, activity:holds.get(p)?.size?'task':s.activity,reason:holds.get(p)?.size?'先把你的事情做好':s.reason,
        energy:Math.round(s.state.energy),sleepiness:Math.round(s.state.sleepiness),
        mood:Math.round(s.state.mood),home:s.home,previous:s.previous,
        canResume:!!s.previous && Date.now()-s.previous.at<600000 && ['observe','stretch','play','rest'].includes(s.previous.activity),
        source:s.source,planning:s.planning,planner:planner.status(p)}))};
  }
  function dispose() {
    if(disposed)return; disposed=true;notebook.dispose();clearInterval(timer);stopQQWatch?.();desktop?.dispose();sensor?.kill();planner.dispose();
    powerMonitor.removeListener('suspend',suspend); powerMonitor.removeListener('lock-screen',suspend);
    powerMonitor.removeListener('resume',resume); powerMonitor.removeListener('unlock-screen',resume);
    app.removeListener('before-quit',dispose); holds.clear(); latest.clear();
  }
  timer=setInterval(()=>{
    for(const p of latest.keys())if(p.isDestroyed()){latest.delete(p);holds.delete(p);planner.forget(p);}
    refresh();
  },2000);
  timer.unref(); app.once('before-quit',dispose); refresh();
  const stopQQWatch=qqReply?.watch(data,()=>{const pet=pets.get('main');return pet && !pet.isDestroyed()?pet:null;});
  const canBackground=(pet,stationary=false)=>!disposed && !holds.get(pet)?.size &&
    !!latest.get(pet)?.[stationary?'stationaryReady':'backgroundReady'];
  return {acquire,status,settings,dispose,refresh,complete,canBackground,notebook,
    apiReady:pet=>!disposed && !suspended && !holds.get(pet)?.size && pet.isVisible(),
    acquireApi:(pet,cancel)=>holdBackground(pet,cancel,'本机交互接口',false),
    memoryView:notebook.memoryView,memoryChange:notebook.memoryChange,record:notebook.record,ingest:notebook.ingest,
    memoryPolicy:pet=>notebook.memoryPolicy(pet,latest.get(pet)?.working===true),
    rememberDecision:notebook.rememberDecision,recentDisdain:notebook.recentDisdain,
    attachDesktop:value=>desktop=value,
    acquireBackground(pet,cancel,stationary=false){
      if(!canBackground(pet,stationary))return null;
      return holdBackground(pet,cancel);
    }};
};
