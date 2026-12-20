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
const catalog=require('./action-catalog.json').actions;
const {warehouseSearch,warehouseOverview}=require('./memory-search.cjs');

module.exports = function startLife({pets, data, config, save, host, hostReady, warehouse}) {
  const file=path.join(data,'life-state.json');
  let saved={};
  let availableClips=[];
  try { availableClips=fs.readdirSync(path.resolve(require('./asset-base.cjs'),'.')).filter(n=>n.endsWith('.webm')).map(n=>n.slice(0,-5)); } catch {}
  try { const parsed=JSON.parse(fs.readFileSync(file,'utf8')); if(parsed.version===1) saved=parsed.pets || {}; } catch {}
  const holds=new Map(),running=new Set(),latest=new Map(),background=new Map();
  let desktop=null;
  const memory=require('./experience.cjs')(data),acks=new Map(),published=new Map();
  let notebook=null;
  try{notebook=require('./pet-memory.cjs')(data);}
  catch(e){console.warn('[fish-memory] 本地记忆库不可用',e.message);}
  const knowledge=require('./knowledge.cjs')(data);
  const qqReply=availableClips.includes(require('./actions.json').qqReply.clip)?require('./qq-reply.cjs')(acquireReply):null;
  const memoryAcks=new Map(),suggestions=new Map();
  let publishing=false,publishAgain=false;
  const petId=pet=>latest.get(pet)?.id || [...pets.entries()].find(([,p])=>p===pet)?.[0] || (pets.size===1?'main':null);
  function record(pet,type,details={}) {
    const id=petId(pet);if(typeof id!=='string')return;
    memory.record(id,type,details);void publish();
  }
  function ingest(pet,fact) {
    if(!fact || typeof fact.petId!=='string' || !Number.isSafeInteger(fact.seq) || typeof fact.session!=='string')return;
    const known=latest.get(pet)?.id;if(known && known!==fact.petId)return;
    if(memory.append(fact))void publish();
  }
  async function publish() {
    // Before the callback listener binds, the host cannot return the first reply.
    // Leave the cursor intact. The next publish tick will include pending events.
    if(disposed || typeof host!=='function' || (hostReady && !hostReady()))return;
    if(publishing){publishAgain=true;return;}
    publishing=true;
    try {
      for(const pet of pets.values()) {
        if(pet.isDestroyed())continue;
        const id=petId(pet);if(typeof id!=='string')continue;
        const {current,previous}=memory.view(id);
        const events=memory.since(id,published.get(id)),since=published.get(id);
        // 完整路径只留在本机日志/面板，发送给聊天的事实移除 path 字段。
        const shared=value=>Array.isArray(value)?value.map(shared):value&&typeof value==='object'?
          Object.fromEntries(Object.entries(value).filter(([key])=>key!=='path' && key!=='line').map(([key,v])=>[key,shared(v)])):value;
        const reply=await host('POST','/dsh-pet-7340/life-awareness',JSON.stringify(shared({petId:id,current,previous,events,since,
          actions:!since && id==='main'?catalog.filter(row=>availableClips.includes(row.name))
            .map(({name,dialogue,scene})=>({name,dialogue,scene})):undefined,
          knowledge:id==='main'?knowledge.libraries().map(({label,version,documents,passages})=>({label,version,documents:documents.length,passages})):undefined,
          notebook:notebook?{key:notebook.bridgeKey,entries:[],suggest:config.memorySuggestions===true,
            hasMemories:notebook.hasMemories(id),acks:[...(memoryAcks.get(id)||new Map())].filter(([,value])=>value!==undefined)}:null})));
        const result=JSON.parse(reply.body);
        for(const fact of result.observed || [])memory.append(fact);
        for(const request of (result.memoryRequests || []).slice(0,8))handleMemoryRequest(id,request);
        if(result.needFull){published.delete(id);publishAgain=true;}
        else if(result.ok && events.length)published.set(id,events.at(-1).id);
      }
    } catch(e) { log(e); }
    finally {publishing=false;if(publishAgain){publishAgain=false;void publish();}}
  }
  function handleMemoryRequest(id,request){
    if(!notebook || !request || typeof request.id!=='string' || request.id.length>80 ||
      !Number.isFinite(request.expires) || request.expires<Date.now())return;
    if(!memoryAcks.has(id))memoryAcks.set(id,new Map());
    const receipts=memoryAcks.get(id);
    if(receipts.has(request.id))return;
    const ack=value=>{
      receipts.set(request.id,value);
      if(receipts.size>32)receipts.delete(receipts.keys().next().value);
    };
    if(request.kind==='recall' && typeof request.text==='string'){
      try{ack({entries:notebook.chatContext(id,request.text)});}
      catch{ack(null);}
      publishAgain=true;
    } else if(request.kind==='knowledge' && id==='main' && typeof request.text==='string'){
      ack({sections:knowledge.search(request.text)});publishAgain=true;
    } else if(['warehouse','warehouse_overview'].includes(request.kind) && typeof request.text==='string' && typeof warehouse==='function'){
      // Reserve the request while the worker runs. Pending reservations are never sent as receipts.
      ack(undefined);
      void warehouse().then(result=>{
        if(disposed)return;
        if(!Array.isArray(result?.files)){ack(null);return;}
        if(request.kind==='warehouse_overview'){ack(warehouseOverview(result.files));return;}
        // 保留台账里的仓库相对位置，经历同步仍会过滤绝对路径字段。
        const files=warehouseSearch(result.files,request.text).map(({name,path:location})=>({name,location}));
        ack({files});
      }).catch(()=>{if(!disposed)ack(null);}).finally(()=>{if(!disposed)void publish();});
    } else if(request.kind==='write'){
      try{
        notebook.insert(id,request.key,request.value,{source:'chat',evidence:request.text,requestId:request.id});
        ack(true);publishAgain=true;refresh();
      }catch{ack(false);publishAgain=true;}
    } else if(request.kind==='suggest'){
      ack(true);
      const last=suggestions.get(id)||0;
      if(config.memorySuggestions!==true || Date.now()-last<60000 || typeof request.text!=='string')return;
      suggestions.set(id,Date.now());
      void Promise.resolve().then(()=>host('POST','/dsh-pet-7340/life-memory-suggest',JSON.stringify({
        petId:id,key:notebook.bridgeKey,text:request.text.slice(0,420)
      }))).then(response=>{
        const reply=JSON.parse(response.body);
        if(!disposed && config.memorySuggestions===true && reply.ok && typeof reply.text==='string'){
          const text=reply.text.trim();
          if(text && text!=='无' && text.length<=80 && !/[\r\n]/.test(text))
            notebook.insert(id,'note',text,{source:'model',suggestion:true,evidence:'来自 '+new Date(request.at || Date.now()).toLocaleString('zh-CN')+' 的对话',requestId:request.id});
        }
      }).catch(()=>{});
    }
  }
  const planner=require('./life-planner.cjs')({host});
  let suspended=false, disposed=false, foreground=null, sensor=null, lastSave=0, timer;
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
  function persist() {
    try {
      // 诊断快照仅供查看；重启只恢复 pets，不恢复计划、请求或占用令牌。
      const planning=Object.fromEntries([...latest.entries()].filter(([p])=>!p.isDestroyed()).map(([p,s])=>
        [s.id,{...planner.status(p),source:s.source,goal:s.planning?.goal || '',remaining:s.planning?.remaining || 0}]));
      fs.writeFileSync(file+'.tmp',JSON.stringify({version:1,pets:saved,planning,desktop:desktop?.status()},null,2));
      fs.renameSync(file+'.tmp',file); lastSave=Date.now();
    } catch(e) { log(e); }
  }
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
  function suspend() { suspended=true;for(const pet of pets.values())record(pet,'environment.locked');refresh();persist(); }
  function resume() { suspended=false;foreground=null;for(const pet of pets.values()){encounters.delete(pet);record(pet,'environment.resumed');}refresh(); }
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
        defaultAssets:true,availableClips,persona:notebook?.policy(petId(pet)).persona,ack:acks.get(pet)};
      const result=await pet.webContents.executeJavaScript(
        '('+pulse.toString()+')('+core.toString()+','+JSON.stringify(env)+','+JSON.stringify(saved)+','+JSON.stringify(walk)+','+desktopReactions.toString()+')');
      if(result && !disposed) {
        latest.set(pet,result); saved[result.id]=result.state;
        for(const fact of result.events || [])ingest(pet,fact);
        acks.set(pet,{session:result.session,seq:result.seq});
        const awareness=memory.view(result.id);
        planner.consider(pet,{...result,awareness},env,async plan=>{
          if(disposed || pet.isDestroyed() || !pet.isVisible() || suspended || config.lifeEnabled===false ||
            config.lifeAI===false || config.lifeQuiet || holds.get(pet)?.size)return false;
          return pet.webContents.executeJavaScript("typeof sprites!=='undefined' && !!sprites[0]?.fishLife?.acceptPlan("+JSON.stringify(plan)+")");
        });
      }
      if(Date.now()-lastSave>30000) persist();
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
    record(pet,'task.filed',details);
    if(pet && !pet.isDestroyed())pet.webContents.executeJavaScript(
      "if(typeof sprites!=='undefined') sprites[0]?.fishLife?.brain.complete(Date.now()); undefined;"
    ).catch(()=>{});
  }
  function status() {
    return {enabled:config.lifeEnabled!==false,quiet:!!config.lifeQuiet,ai:config.lifeAI!==false,desktop:desktop?.status(),
      pets:[...latest.entries()].filter(([p])=>!p.isDestroyed()).map(([p,s])=>({
        id:s.id, activity:holds.get(p)?.size?'task':s.activity,reason:holds.get(p)?.size?'先把你的事情做好':s.reason,
        energy:Math.round(s.state.energy),sleepiness:Math.round(s.state.sleepiness),
        mood:Math.round(s.state.mood),home:s.home,history:memory.view(s.id).recent.slice(-18),awareness:memory.view(s.id),
        canResume:!!s.previous && Date.now()-s.previous.at<600000 && ['observe','stretch','play','rest'].includes(s.previous.activity),
        source:s.source,planning:s.planning,planner:planner.status(p)}))};
  }
  function dispose() {
    if(disposed)return; disposed=true;clearInterval(timer);clearInterval(bridgeTimer);stopQQWatch?.();desktop?.dispose();persist();sensor?.kill();planner.dispose();
    powerMonitor.removeListener('suspend',suspend); powerMonitor.removeListener('lock-screen',suspend);
    powerMonitor.removeListener('resume',resume); powerMonitor.removeListener('unlock-screen',resume);
    app.removeListener('before-quit',dispose); holds.clear(); latest.clear();
    notebook?.close();
  }
  timer=setInterval(()=>{
    for(const p of latest.keys())if(p.isDestroyed()){latest.delete(p);holds.delete(p);planner.forget(p);}
    refresh();
  },2000);
  timer.unref(); app.once('before-quit',dispose); refresh();
  const bridgeTimer=setInterval(()=>void publish(),1250);
  bridgeTimer.unref();
  const stopQQWatch=qqReply?.watch(data,()=>[...pets.values()].find(pet=>!pet.isDestroyed() && petId(pet)==='main'));
  void publish();
  const canBackground=(pet,stationary=false)=>!disposed && !holds.get(pet)?.size &&
    !!latest.get(pet)?.[stationary?'stationaryReady':'backgroundReady'];
  function memoryPolicy(pet){
    return notebook?.policy(petId(pet),{working:latest.get(pet)?.working===true}) || {};
  }
  function rememberDecision(pet,episode,action,ids){
    const id=petId(pet);
    if(!notebook || !id)return;
    setImmediate(()=>{if(!disposed)try{notebook.decide(id,episode,action,ids);}catch(e){log(e);}});
  }
  function memoryView(id){
    const ids=[...pets.values()].filter(p=>!p.isDestroyed()).map(petId).filter(Boolean);
    id=ids.includes(id)?id:ids[0];
    if(!id || !notebook)return {ids,available:false};
    const timeline=memory.timeline(id);
    const milestones=['user.dragged','user.position_settled','user.fed','user.corrected','user.undo',
      'user.requested_resume','task.filed','task.failed','task.delivery_interrupted','task.delivery_completed'];
    const recent=timeline.filter(e=>e.details.episodeId || e.details.batch || milestones.includes(e.type) ||
      (['activity.started','activity.completed','activity.interrupted','activity.failed'].includes(e.type) &&
        e.details.activity && !['quiet','external'].includes(e.details.activity))).slice(-360);
    const byClip=new Map();
    if(id==='main')for(const row of catalog){
      if(availableClips.includes(row.name))byClip.set(row.name,{...row,preview:true,runs:0});
    }
    const started=new Set(),lastRun=new Map();
    for(const event of timeline){
      const {clip,runId}=event.details;
      if(!clip || !runId)continue;
      const key=JSON.stringify([runId,clip]);
      if(event.type==='activity.started' && !started.has(key)){
        started.add(key);
        lastRun.set(clip,key);
        if(!byClip.has(clip))byClip.set(clip,{name:clip,runs:0});
        const action=byClip.get(clip);
        action.runs++;
        action.lastAt=event.at;
        action.lastStatus='播放开始';
        delete action.lastReason;
      }
      const action=byClip.get(clip);
      const outcome={'activity.completed':'完成','activity.interrupted':'中断','activity.failed':'失败'}[event.type];
      if(outcome && action && lastRun.get(clip)===key){
        action.lastStatus=outcome;
        action.lastReason=event.details.reason;
      }
    }
    return {ids,id,available:true,now:Date.now(),suggest:config.memorySuggestions===true,
      actions:[...byClip.values()],
      timeline:recent.map(({id,at,type,text,details})=>({id,at,type,text,details:{
        episodeId:details.episodeId,runId:details.runId,batch:details.batch,clip:details.clip,name:details.name,line:details.line}})),
      knowledge:id==='main'?knowledge.outline():[],
      ...notebook.snapshot(id,[...new Set(recent.map(e=>e.details.episodeId).filter(Boolean))])};
  }
  function memoryChange(id,request){
    if(!notebook || ![...pets.values()].some(p=>!p.isDestroyed() && petId(p)===id))throw Error('记忆库暂不可用');
    if(request.op==='save')notebook.insert(id,request.key,request.value,{evidence:'记忆舱手动设置'});
    else if(request.op==='confirm')notebook.confirm(id,request.id);
    else if(request.op==='forget')notebook.forget(id,request.id);
    else if(request.op==='suggestions' && typeof request.value==='boolean'){config.memorySuggestions=request.value;save();}
    else throw Error('无法识别记忆操作');
    refresh();void publish();return memoryView(id);
  }
  return {acquire,status,settings,dispose,refresh,complete,record,ingest,canBackground,memoryView,memoryChange,memoryPolicy,rememberDecision,
    recentDisdain:pet=>memory.timeline(petId(pet)).some(e=>e.type==='activity.started' && e.details.episodeId &&
      e.details.activity==='disdain_file' && Date.now()-e.at<30*60000),
    attachDesktop:value=>desktop=value,
    acquireBackground(pet,cancel,stationary=false){
      if(!canBackground(pet,stationary))return null;
      return holdBackground(pet,cancel);
    }};
};
