'use strict';

const {app,BrowserWindow,screen,ipcMain,shell}=require('electron');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
const openShell=require('./desktop-tidy-shell.cjs');
const motion=require('./desktop-tidy-motion.cjs');
const {grid,plan,same,find,signature}=require('./desktop-tidy-plan.cjs');
const arrangeByType=require('./desktop-group-plan.cjs');
const {recyclePreview,arrangedWhaleIcons,whaleSlots,compactSpacing}=require('./desktop-whale-plan.cjs');
const {temporaryIcons,targetCount,isTemporary}=require('./desktop-whale-icons.cjs');
const undoLog=require('./desktop-tidy-journal.cjs');
const {desktopSweep}=require('./actions.json');
const {labels:iconTypes,refine:refineTypes,classifyApps,appOrder}=require('./desktop-icon-types.cjs');

const areaKey=area=>[area.x,area.y,area.width,area.height].join(',');
const coords=layout=>[layout.Hwnd,layout.X,layout.Y,layout.StepX,layout.StepY];
const dimensions=layout=>coords(layout).slice(1).join(',');
const nativeId=win=>win?.isDestroyed()===false?win.getNativeWindowHandle().readUInt32LE(0):0;
const buttons={cancel:['取消','stop'],stop:['停止','stop'],undo:['撤销','undo'],close:['关闭','stop'],
  grouped:['下一步 · 自动按类型整理','grouped']};
const noticeLabels={active:'正在使用',unavailable:'暂不可移动',outside:'受保护',blocked:'左侧被占',limited:'留待下轮'};
const activeApp=icon=>icon.type==='app' && icon.reason==='active';
const asPhysical=display=>{
  const area=display.workArea;
  const from=screen.dipToScreenPoint({x:area.x,y:area.y});
  // Use the selected monitor's scale so the far edge does not round into its neighbor.
  return {...from,width:Math.round(area.width*display.scaleFactor),height:Math.round(area.height*display.scaleFactor)};
};
function makeWindow(file,bounds,preload){
  const window=new BrowserWindow({...bounds,show:false,frame:false,transparent:true,focusable:false,
    skipTaskbar:true,resizable:false,alwaysOnTop:true,hasShadow:false,
    webPreferences:{preload,sandbox:true,nodeIntegration:false,contextIsolation:true,
      autoplayPolicy:'no-user-gesture-required',backgroundThrottling:false}});
  window.setMenu(null);
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  window.webContents.on('will-navigate',event=>event.preventDefault());
  // Keep the load rejection available to the caller even if the window closes immediately.
  const loaded=window.loadFile(path.join(__dirname,file));loaded.catch(()=>{});
  return {window,loaded};
}

// A missed video frame or stalled overlay should never hold up a batch.
async function visual(work,timeout=450){
  let timer;
  try{
    return await Promise.race([
      Promise.resolve().then(work).then(()=>true,()=>false),
      new Promise(resolve=>{timer=setTimeout(()=>resolve(false),timeout);}),
    ]);
  }finally{clearTimeout(timer);}
}

module.exports=function setupTidy({data,life,pets,senderPet,host,busy,reduced}){
  const file=path.join(data,'desktop-layout-undo.json');
  const recycleFile=path.join(data,'desktop-whale-recycle.json');
  const alignmentFile=path.join(data,'desktop-whale-alignment.json');
  const recycleRecords=()=>undoLog.read(recycleFile) || [];
  const saveRecycled=rows=>rows.length?undoLog.save(recycleFile,rows):undoLog.clear(recycleFile);
  const whaleIcons=temporaryIcons(path.join(data,'desktop-whale-icons.json'),app.getPath('desktop'));
  const recyclingNow=new Set();
  let active=null;
  const canUndo=()=>{try{return !!undoLog.read(file) || whaleIcons.pending() || recycleRecords().length>0 || !!undoLog.read(alignmentFile);}catch{return false;}};
  function updateMenu(){
    const state=JSON.stringify({active:!!active && !['types','result'].includes(active.phase),canUndo:canUndo()});
    for(const pet of pets.values()){
      if(!pet.isDestroyed())pet.webContents.executeJavaScript('window.fishTidyState='+state).catch(()=>{});
    }
  }
  function show(session,title,detail,actions,legend){
    const panel=session.panel?.window;
    if(panel && !panel.isDestroyed())panel.webContents.send('inbox:tidy-panel',{title,detail,buttons:actions,legend});
  }
  function detach(session){
    if(session.ghost && !session.ghost.window.isDestroyed())session.ghost.window.destroy();
    session.ghost=null;
  }
  function destroy(session){
    if(!session)return;
    if(active===session)active=null;
    session.classification?.abort();
    session.thinkRelease?.();
    session.thinkRelease=null;
    void session.actor?.end();
    detach(session);
    const panel=session.panel?.window;
    if(panel && !panel.isDestroyed())panel.destroy();
    session.shell?.close();
    reportResult(session,'stopped');
    updateMenu();
  }
  function reportResult(session,status){
    const report=session.report;
    session.report=null;
    report?.(status);
  }
  function advanceToGrouping(session,earlier=null){
    const report=session.report;
    session.report=null;
    return build(session.pet,'grouped',earlier,report);
  }
  function errorStatus(message){
    if(/自动排列图标/.test(message))return 'auto';
    if(/桌面可见|桌面被遮挡/.test(message))return 'covered';
    return 'failed';
  }
  function stop(){
    const session=active;
    if(!session)return;
    if(session.batchCommitted && session.phase==='running')return;
    if(!['running','undoing','checking'].includes(session.phase)){destroy(session);return;}
    session.stopped=true;
    session.classification?.abort();
    // A submitted Shell call is allowed to settle so its actual position can be journaled.
    void session.actor?.end();
    void paint(session,'cancelFlight').catch(()=>{});
    if(session.batch)void paint(session,'batchEffect',false).catch(()=>{});
    if(session.phase==='checking')void paint(session,'scan',false).catch(()=>{});
    show(session,'正在停下…','当前一步结束后停止移动。',[]);
  }
  function request(session,op='snapshot',extra={}){
    return session.shell.request({op,pet:nativeId(session.pet),panel:nativeId(session.panel?.window),
      overlay:nativeId(session.ghost?.window),petWindows:[...pets.values()].map(nativeId).filter(Boolean),...extra});
  }
  function ready(session,layout){
    if(session.stopped || session.pet.isDestroyed() || !session.pet.isVisible())throw Error('整理已停止');
    if(busy(session.pet))throw Error('大肥鱼正在处理其他任务');
    if(layout?.auto && !['types','undo'].includes(session.mode))throw Error('请先关闭 Windows 桌面的「自动排列图标」');
    if(layout && (!layout.visible || !layout.foreground))throw Error('请先让桌面可见，再整理图标');
    const display=screen.getAllDisplays().find(display=>display.id===session.displayId);
    if(!display || areaKey(asPhysical(display))!==session.areaId)throw Error('屏幕布局已变化，请重新预览');
  }
  function toDip(layout,point){
    return screen.screenToDipPoint({x:layout.X+point.x+Math.round(layout.StepX*.40),
      y:layout.Y+point.y+Math.round(layout.StepY*.28)});
  }
  function paint(session,fn,...args){
    const overlay=session.ghost?.window;
    if(!overlay || overlay.isDestroyed())return Promise.resolve();
    return overlay.webContents.executeJavaScript('window.'+fn+'('+args.map(arg=>JSON.stringify(arg)).join(',')+')');
  }
  function local(session,layout,point){
    const dip=toDip(layout,point);
    return {x:dip.x-session.area.x,y:dip.y-session.area.y};
  }
  function frame(session,layout,point,measured){
    const bounds=measured || {x:point.x-layout.StepX*.16,y:point.y+2,width:layout.StepX,height:layout.StepY*.84};
    const {physical,area}=session;
    const left=Math.max(physical.x,layout.X+bounds.x);
    const top=Math.max(physical.y,layout.Y+bounds.y);
    const right=Math.min(physical.x+physical.width,layout.X+bounds.x+bounds.width);
    const bottom=Math.min(physical.y+physical.height,layout.Y+bounds.y+bounds.height);
    const scaleX=area.width/physical.width,scaleY=area.height/physical.height;
    return {x:(left-physical.x)*scaleX,y:(top-physical.y)*scaleY,
      w:Math.max(0,(right-left)*scaleX),h:Math.max(0,(bottom-top)*scaleY)};
  }
  function jobFrame(session,layout,job,point){
    const measured=find(layout,job.id)?.bounds;
    return frame(session,layout,point,measured && {
      ...measured,x:measured.x+point.x-job.from.x,y:measured.y+point.y-job.from.y
    });
  }
  function flightPoint(session,layout,job,point){
    const box=jobFrame(session,layout,job,point),scale=session.area.height/session.physical.height;
    return {x:box.x+box.w/2,y:box.y+Math.min(box.h/2,layout.StepY*scale*.28)};
  }
  function groupZones(session,proposal){
    return (proposal.zones || []).map(zone=>({...frame(session,session.layout,zone,zone),
      type:zone.type,label:zone.label?(zone.appPurpose || iconTypes[zone.type])+' '+zone.count:undefined}));
  }
  async function showClassification(session,layout,purposes){
    const order=['system',...appOrder,'folder','file'];
    const marks=layout.icons.filter(icon=>Object.hasOwn(iconTypes,icon.type)).map(icon=>{
      const box=frame(session,layout,icon,icon.bounds);
      const use=activeApp(icon);
      const purpose=purposes && icon.type==='app'?(purposes.get(icon.id) || '其他'):null;
      return {...box,group:purpose || icon.type,cell:icon.x+':'+icon.y,
        kind:'category type-'+icon.type+(use?' using':purpose?' purpose-'+appOrder.indexOf(purpose):''),
        label:use?(purpose || iconTypes.app)+' · 在用':purposes?(purpose || iconTypes[icon.type]):undefined};
    }).filter(mark=>mark.w>8 && mark.h>8);
    const present=new Set(marks.map(mark=>mark.group));
    const groups=order.filter(group=>present.has(group));
    // Small desktops leave breathing room between groups and busy desktops stay within two seconds.
    const interval=Math.min(260,Math.floor(1450/Math.max(1,groups.length-1)));
    const animated=!!purposes && !reduced();
    await paint(session,'preview',marks.map(mark=>({...mark,
      revealDelay:animated?groups.indexOf(mark.group)*interval:0})),[],[],animated);
    presentOverlay(session);
    if(animated && groups.length)session.classificationUntil=Date.now()+(groups.length-1)*interval+440;
  }
  async function waitForDesktopEffect(session,until){
    const ms=until-Date.now();
    if(ms<=0)return;
    const pacing=new AbortController();
    session.classification=pacing;
    try{await delay(ms,undefined,{signal:pacing.signal});}
    catch(error){if(!pacing.signal.aborted)throw error;}
    finally{session.classification=null;}
    ready(session);
  }
  async function openOverlay(session){
    session.ghost=makeWindow('desktop-tidy-overlay.html',session.area);
    session.ghost.window.setIgnoreMouseEvents(true);
    await session.ghost.loaded;
    ready(session,session.layout);
  }
  function presentOverlay(session){
    ready(session,session.layout);
    session.ghost.window.showInactive();
    session.panel.window.moveTop();
  }
  async function showTypes(session){
    const {rows,filter,tags,detail}=session.types;
    const counts=Object.fromEntries(Object.keys(iconTypes).map(type=>[type,0]));
    for(const {icon} of rows)counts[icon.type]++;
    const parts=Object.entries(iconTypes).map(([type,name])=>({
      label:name+' '+counts[type],action:'filter:'+type,tone:type,selected:filter===type
    }));
    const running=rows.filter(({icon})=>activeApp(icon)).length;
    const marks=rows.filter(({icon})=>filter==='all' || icon.type===filter || (filter==='active' && activeApp(icon)))
      .map(({icon,box})=>({...box,kind:'category type-'+icon.type+(activeApp(icon)?' using':''),
        label:activeApp(icon)?noticeLabels.active:tags.get(icon)}));
    await paint(session,'preview',marks,[]);
    if(active!==session)return;
    const actions=[['自动按类型整理','grouped'],buttons.close];
    show(session,'桌面图标类型',detail,actions,
      [{label:'全部 '+rows.length,action:'filter:all',selected:filter==='all'},...parts,
        {label:'正在使用 '+running,action:'filter:active',tone:'active',selected:filter==='active'}]);
  }
  async function runRefinement(session){
    const controller=new AbortController();
    session.classification=controller;
    try{
      const result=await refineTypes(host,session.types.rows.map(({icon})=>icon),32000,controller.signal);
      if(active!==session)return;
      session.types.tags=result.tags;
      session.types.detail=result.tags.size?'DeepSeek 已细分 '+result.tags.size+' / '+result.count+' 项 · 基础颜色由 Windows 判定'
        :'DeepSeek 没有给出可用的细分结果。';
    }catch{session.types.detail='DeepSeek 暂不可用，仍可按 Windows 类型查看。';}
    finally{
      session.classification=null;
      if(active===session)await showTypes(session);
    }
  }
  async function scanDesktop(session,options){
    await openOverlay(session);
    presentOverlay(session);
    let actor,release;
    const finish=async()=>{
      const current=actor;
      actor=null;
      if(!current)return;
      try{await visual(()=>current.end());}finally{release?.();}
    };
    try{
      const animation=async()=>{
        if(!reduced()){
          actor=motion(session.pet,randomUUID());
          session.actor=actor;
          release=life.acquire(session.pet,false,'扫描桌面图标');
          if(!await visual(async()=>{await actor.begin();await actor.scanStart();},1750))await finish();
        }
        ready(session);
        if(!await visual(()=>paint(session,'scan',true,!reduced())))throw Error('桌面预览层没有响应');
        if(actor && !await visual(()=>actor.scanObserve(),1600))await finish();
      };
      // Explorer can read the icons while the pet is already raising its head.
      const [snapshot,visuals]=await Promise.allSettled([request(session,'snapshot',options),animation()]);
      if(snapshot.status==='rejected')throw snapshot.reason;
      if(visuals.status==='rejected')throw visuals.reason;
      const layout=snapshot.value;
      ready(session,layout);
      if(actor){
        const current=actor;
        if(await visual(()=>current.scanNod(),1200))session.scanTail=visual(()=>current.scanFinish(),2200).finally(finish);
        else await finish();
      }
      ready(session,layout);
      return layout;
    }catch(error){
      await finish();
      throw error;
    }
  }
  async function build(pet,mode='preview',earlier=null,report=null,origin=null){
    if(active && ['checking','running','undoing'].includes(active.phase))return;
    if(active)destroy(active);
    const bounds=pet.getContentBounds();
    const display=screen.getDisplayNearestPoint({x:Math.round(bounds.x+bounds.width/2),y:Math.round(bounds.y+bounds.height/2)});
    const area=display.workArea,physical=asPhysical(display);
    const forUndo=mode==='undo',forTypes=mode==='types',forGrouped=mode==='grouped';
    const mischievous=mode==='mischievous';
    const width=forTypes?530:mischievous?500:forGrouped?422:350,height=forTypes || mischievous?144:96;
    const session={pet,area,physical,areaId:areaKey(physical),displayId:display.id,mode,phase:'checking',
      shell:openShell(),stopped:false,earlier,report,origin};
    active=session;
    updateMenu();
    session.panel=makeWindow('desktop-tidy-panel.html',{width,height,
      x:Math.round(area.x+(area.width-width)/2),y:area.y+area.height-height-12},
    path.join(__dirname,'desktop-tidy-panel.cjs'));
    session.panel.window.on('closed',()=>{
      if(active===session){
        stop();
        if(active===session && session.phase==='checking')session.shell.close();
      }
    });
    try{
      await session.panel.loaded;
      ready(session);
      session.panel.window.showInactive();
      show(session,forUndo?'正在查找整理记录…':'正在查看桌面…',
        forTypes || forGrouped?'正在读取 Windows 图标类型。':'正在找与左侧图标群分开的项目。',[buttons.stop]);
      const options={previewGeometry:true,iconTypes:forTypes,includeTypes:!forTypes};
      if(forGrouped)await openOverlay(session);
      if(mischievous){
        await prepareMischief(session,options);
        return;
      }
      const layout=forUndo?await request(session):forGrouped?await request(session,'snapshot',options)
        :await scanDesktop(session,options);
      ready(session,layout);
      if(forUndo){await undo(session,layout);return;}
      if(earlier && (earlier.areaId!==session.areaId || earlier.dimensions!==dimensions(layout) ||
        earlier.items.some(row=>row.uncertain || !same(find(layout,row.id),row.last))))
        throw Error('收拢后的桌面布局已变化，已保留这一步的撤销记录。');
      session.layout=layout;
      if(forTypes){
        const rows=layout.icons.filter(icon=>Object.hasOwn(iconTypes,icon.type))
          .map(icon=>({icon,box:frame(session,layout,icon,icon.bounds)}))
          .filter(({box})=>box.w>8 && box.h>8);
        const canRefine=typeof host==='function' && rows.some(({icon})=>icon.type!=='system' && icon.file);
        session.types={rows,filter:'all',tags:new Map(),detail:canRefine?'DeepSeek 正在根据名称细分应用、文件夹和文件…'
          :'按 Windows 类型显示 · 可点击颜色筛选'};
        session.phase='types';
        session.shell.close();
        updateMenu();
        await showTypes(session);
        if(active===session){
          presentOverlay(session);
          if(canRefine)void runRefinement(session).catch(error=>{if(active===session)failSession(error);});
        }
        return;
      }
      let proposal;
      let purposes;
      if(forGrouped){
        presentOverlay(session);
        show(session,'大肥鱼正在想怎么摆…','正在请 DeepSeek 核对应用用途',[buttons.stop]);
        session.classification=new AbortController();
        let thinkingNeeded=true;
        const classification=classifyApps(host,layout.icons,session.classification.signal,(method,count)=>{
          session.classificationNote=method==='deepseek'?'DeepSeek 已核对 '+count+' 个应用'
            :method==='local'?'DeepSeek 未返回可用结果，已使用本地分类':'';
        }).finally(()=>{thinkingNeeded=false;});
        const thinking=!reduced()?visual(async()=>{
          const actor=motion(pet,randomUUID());
          session.actor=actor;
          session.thinkRelease=life.acquire(pet,false,'思考桌面怎么分类');
          await actor.begin();
          await actor.batchThink();
          ready(session,layout);
          await showClassification(session,layout,null);
          await paint(session,'batchEffect',true,true,'thinking');
          await actor.showThought();
          if(thinkingNeeded && !session.stopped)await actor.keepThinking(true);
        },2300):Promise.resolve(false);
        [purposes,session.groupThought]=await Promise.all([classification,thinking]);
        session.classification=null;
        ready(session,layout);
        if(session.groupThought)await visual(()=>session.actor.keepThinking(true));
        proposal=arrangeByType(layout,physical,purposes);
      }else{
        const limits=mode==='combined'?{limit:layout.icons.length,maxSteps:layout.icons.length*2}:{};
        proposal=plan(layout,physical,{scatterOnly:true,...limits});
      }
      session.proposal=proposal;
      const running=layout.icons.filter(activeApp).map(icon=>({icon,box:frame(session,layout,icon,icon.bounds)}))
        .filter(({box})=>box.w>8 && box.h>8);
      const runningCount=running.length?' · '+running.length+' 个正在使用':'';
      if(forGrouped){
        await showClassification(session,layout,purposes);
        show(session,'分类已亮起',session.classificationNote,[buttons.stop]);
      }else if(proposal.jobs.length || proposal.notices.length || running.length){
        const marks=[],routes=[];
        const staged=new Map(proposal.jobs.filter(job=>job.temporary).map(job=>[job.id,job.from]));
        for(const [index,job] of proposal.jobs.entries()){
          if(job.temporary)continue;
          const target=job.path.at(-1);
          const at=point=>jobFrame(session,layout,job,point);
          const number=String(index+1).padStart(2,'0');
          const temporaryFrom=staged.get(job.id);
          const start=temporaryFrom?jobFrame(session,layout,{...job,from:temporaryFrom},temporaryFrom):at(job.from);
          marks.push({...start,kind:'source',label:number},
            {...at(target),kind:'goal'+(job.type?' category type-'+job.type:''),label:number+' 落点'});
          if(temporaryFrom)continue;
          if(job.kind==='sweep'){
            routes.push({kind:'sweep',points:[job.from,target].map(point=>flightPoint(session,layout,job,point))});
          }else if(proposal.jobs.length<=6)routes.push({kind:'push',points:[job.from,...job.path].map(point=>{
            const box=at(point);
            return {x:box.x+box.w/2,y:box.y+box.h/2};
          })});
        }
        for(const item of proposal.notices){
          if(running.some(({icon})=>same(icon,item)))continue;
          const measured=layout.icons.find(row=>same(row,item))?.bounds;
          marks.push({...frame(session,layout,item,measured),kind:'skipped',label:noticeLabels[item.reason] || '受保护'});
        }
        for(const {box} of running)marks.push({...box,kind:'category type-app using',label:noticeLabels.active});
        await paint(session,'preview',marks,routes);
        presentOverlay(session);
      }else detach(session);
      ready(session,layout);
      if(!proposal.jobs.length){
        if(mode==='combined'){session.phase='result';await advanceToGrouping(session);return;}
        if(forGrouped){
          await visual(()=>session.actor?.end());
          session.thinkRelease?.();
          session.thinkRelease=null;
        }
        session.phase='result';
        session.shell.close();
        updateMenu();
        const detail=forGrouped?(proposal.skipped?'当前空格不足，无法安全完成换位。'
          :proposal.pinned?'可移动图标已排好 · '+proposal.pinned+' 个受保护项目保留在分区外。'
          :'可移动图标已经按类型和应用用途排好。')
          :proposal.notices.length?'右侧有 '+proposal.notices.length+' 个散落项暂时保留，原因已标在图标旁。'
          :!proposal.eligible?'右侧没有分开的图标，可直接进入分类。'
          :proposal.blocked?'左侧没有空格可收拢散落图标，可继续分类。'
          :proposal.limited?'还有图标可整理，但路线超出了单次步数。'
          :'可移动的图标已经尽量靠左。';
        show(session,forGrouped?'第 2 步 · 按类型整理':'第 1 步 · 检查右侧散落图标',
          detail+runningCount+(session.classificationNote?' · '+session.classificationNote:''),
          [...(!forGrouped?[buttons.grouped]:[]),...(canUndo()?[buttons.undo]:[]),buttons.close]);
        reportResult(session,proposal.skipped?'partial':earlier?.moves.length?'done':'already');
        return;
      }
      session.phase='preview';
      if(forGrouped || mode==='combined'){
        await run(session,forGrouped);
        return;
      }
      const note=proposal.notices.length?' · 标出了 '+proposal.notices.length+' 个跳过项':'';
      const sweeps=proposal.jobs.filter(job=>job.kind==='sweep').length;
      const actions=(proposal.steps-sweeps)+' 次推格 · '+sweeps+' 次尾扫';
      show(session,'第 1 步 · 收拢右侧散落图标',
        (proposal.total ?? proposal.jobs.length)+' 个图标 · '+actions+note+runningCount,
        [['收拢散落项','confirm'],buttons.cancel]);
    }catch(error){
      if(active!==session)return;
      if(session.stopped){destroy(session);return;}
      await visual(()=>session.actor?.end());
      session.thinkRelease?.();
      session.thinkRelease=null;
      session.phase='result';detach(session);
      session.shell.close();
      updateMenu();
      const detail=readable(error);
      show(session,'现在不能整理桌面',detail,canUndo()?[buttons.undo,buttons.close]:[buttons.close]);
      reportResult(session,errorStatus(detail));
    }
  }

  async function prepareMischief(session,options){
    await openOverlay(session);
    const layout=await request(session,'snapshot',{...options,recycleCandidates:true});
    ready(session,layout);
    session.layout=layout;
    const previous=undoLog.read(file);
    const reflow=previous?.allowRunningShortcuts===true || previous?.compact===true;
    const arranged=reflow?arrangedWhaleIcons(layout,previous):undefined;
    if(reflow){
      undoLog.recover(previous,layout);
      // Keep the original desktop baseline when tweaking an already arranged
      // whale. Its new central location must not be treated as scattered files.
      const removed=new Set(previous.items.filter(row=>isTemporary(row.file) && !find(layout,row.id)).map(row=>row.id));
      previous.items=previous.items.filter(row=>!removed.has(row.id));
      if(previous.moves)previous.moves=previous.moves.filter(move=>!removed.has(move.id));
      if(previous.areaId!==session.areaId || previous.dimensions!==dimensions(layout))
        throw Error('屏幕布局已变化，请恢复原屏幕设置后继续');
      undoLog.syncPositions(previous,layout);
      session.earlier=previous;
    }
    session.recycle=recyclePreview(layout,session.physical,arranged);
    session.recycle.items=session.recycle.items.filter(item=>!isTemporary(item.file) && !recyclingNow.has(item.id));
    await showRecycleRoute(session,session.recycle.items[0]);
    const {items,bin}=session.recycle;
    presentOverlay(session);
    show(session,'坏心眼整理桌面',items.length
      ? '准备扫走 '+items.length+' 个高亮文件'
      : reflow?'正在重新摆放现有鲸鱼。'
        : (bin?'开始扫描桌面，准备摆鲸鱼。':'当前屏幕没有显示回收站，直接摆鲸鱼。'),
      [buttons.stop]);
    await runMischief(session);
  }

  function showRecycleRoute(session,item){
    const {layout,recycle:{bin}}=session;
    const marks=item?[{...frame(session,layout,item,item.bounds),kind:'source',label:'进回收站'}]:[];
    if(bin)marks.push({...frame(session,layout,bin,bin.bounds),kind:'goal',label:'回收站'});
    const routes=item?[{kind:'sweep',points:[flightPoint(session,layout,{id:item.id,from:item},item),local(session,layout,bin)]}]:[];
    return paint(session,'preview',marks,routes,[],!reduced());
  }

  async function fillWhale(session,layout,options){
    const desktop=grid(layout,session.physical);
    const movable=desktop.candidates.filter(({row})=>row.type!=='system').length;
    const desired=Math.max(0,targetCount-movable);
    if(!desired)return layout;
    // Explorer adds new desktop icons to the primary monitor's free cells.
    if(session.displayId!==screen.getPrimaryDisplay().id)return layout;
    const count=Math.max(0,Math.min(desired,desktop.cells.length-desktop.occupied.size-1));
    if(!count)return layout;
    show(session,'正在补齐鲸形','正在生成 '+count+' 个临时图标',[buttons.stop]);
    const ids=await whaleIcons.add(count,()=>ready(session));
    const deadline=Date.now()+3800;
    while(Date.now()<deadline){
      ready(session);
      const observed=await request(session,'snapshot',{positionsOnly:true});
      ready(session,observed);
      if(ids.every(id=>find(observed,id)))return request(session,'snapshot',options);
      await delay(175);
    }
    throw Error('Windows 尚未显示全部临时图标，可以撤销后重试');
  }

  async function compactWhale(session,layout){
    let original;
    try{original=await request(session,'alignment',{hwnd:layout.Hwnd});}
    catch{return false;}
    ready(session,layout);
    if(!original.snap)return true;
    // Keep the earliest setting if the mode is repeated before an undo.
    const prior=undoLog.read(alignmentFile);
    if(!prior)undoLog.save(alignmentFile,original);
    try{
      await request(session,'alignment',{...original,hwnd:layout.Hwnd,change:true,snap:false});
    }catch{
      const observed=await request(session,'alignment',{hwnd:layout.Hwnd});
      if(!observed.snap || observed.customPosition!==original.customPosition)throw Error('桌面对齐设置发生变化，可从撤销菜单恢复');
      if(!prior)undoLog.clear(alignmentFile);
      return false;
    }
    const after=await request(session,'snapshot',{positionsOnly:true});
    ready(session,after);
    if(signature(after,false)!==signature(layout,false))throw Error('切换对齐后桌面位置有变化，请撤销后重试');
    return true;
  }

  async function enableAlignmentAfterUndo(session,layout,whaleUndo){
    if(!whaleUndo || session.stopped)return false;
    try{
      ready(session,layout);
      const base=undoLog.read(alignmentFile) || await request(session,'alignment',{hwnd:layout.Hwnd});
      // Keep the desired setting retryable even if Windows temporarily refuses.
      if(!undoLog.read(alignmentFile))undoLog.save(alignmentFile,base);
      await request(session,'alignment',{...base,snap:true,hwnd:layout.Hwnd,change:true});
      undoLog.clear(alignmentFile);
      return true;
    }catch{return false;}
  }

  async function waitForRecycleView(session,confirmed){
    if(!confirmed.length)return;
    const deadline=Date.now()+1800;
    let refreshed=false;
    for(;;){
      const current=await request(session,'snapshot',{positionsOnly:true});
      ready(session,current);
      if(confirmed.every(id=>!find(current,id)))return;
      if(Date.now()>=deadline)throw Error('文件已回收，但 Windows 桌面还未刷新，可撤销或重试');
      if(!refreshed){await request(session,'desktopUpdated');refreshed=true;}
      await delay(100);
    }
  }

  async function runMischief(session){
    ready(session,session.layout);
    session.phase='running';
    const {pet,layout,recycle:{bin,items}}=session;
    const actor=motion(pet,randomUUID());
    const animated=!reduced() && items.length>0;
    let release;
    const confirmed=[];
    session.recycled=0;
    try{
      const current=await request(session,'snapshot',{positionsOnly:true});
      ready(session,current);
      if(signature(current,false)!==signature(layout,false))throw Error('桌面刚有变化，请重新预览');
      if(session.origin==='taunt' || session.origin==='nickname'){
        const reply=session.origin==='nickname'
          ? '叫谁小胖子呢？行，我给你摆条大鲸鱼。'
          : '你说我菜？行，你看我给桌面摆条鲸。';
        await visual(()=>actor.line(reply,3000));
        await waitForDesktopEffect(session,Date.now()+1300);
      }else if(animated)await waitForDesktopEffect(session,Date.now()+450);
      if(animated){
        session.actor=actor;
        release=life.acquire(pet,false,'尾扫回收桌面散落项');
        await actor.begin();
      }
      for(const [index,item] of items.entries()){
        ready(session);
        show(session,'扫尾进回收站','已回收 '+session.recycled+' / '+items.length,[buttons.stop]);
        if(index>0)await showRecycleRoute(session,item);
        const job={id:item.id,from:item};
        const from=flightPoint(session,layout,job,item),to=local(session,layout,bin);
        show(session,'扫尾进回收站','正在准备第 '+(index+1)+' / '+items.length+' 个图标',[buttons.stop]);
        const baseline=request(session,'recycleEntries',{file:item.file});
        // File lookup must finish before the swing, but the approach and icon
        // thumbnail load can use the same time.
        const prepareFlight=async()=>{
          if(!animated)return null;
          const direction=to.x>from.x?'right':'left';
          const absolute=point=>({x:point.x+session.area.x,y:point.y+session.area.y});
          const image=Promise.race([
            app.getFileIcon(item.file,{size:'normal'}).then(icon=>icon.isEmpty()?null:icon.toDataURL(),()=>null),
            delay(250,null,{ref:false})
          ]);
          const [,icon]=await Promise.all([actor.stand(absolute(from),absolute(to),session.area,true),image]);
          return {direction,icon};
        };
        const [before,flight]=await Promise.all([baseline,prepareFlight()]);
        ready(session);
        if(before.stamp!==item.recycleStamp)throw Error('待回收文件已变化，请重新整理');
        const commit=async()=>{
          show(session,'图标已飞到回收站','正在等待 Windows 确认回收。',[buttons.stop]);
          const [Hwnd,X,Y,StepX,StepY]=coords(layout);
          const checked=await request(session,'recycleCheck',{
            layout:{Hwnd,X,Y,StepX,StepY},file:item.file,from:{x:item.x,y:item.y},
            bin:{id:bin.id,x:bin.x,y:bin.y}
          });
          ready(session);
          if(checked.stamp!==item.recycleStamp)throw Error('待回收文件已变化，请重新整理');
          const records=recycleRecords();
          const prior=session.earlier?.items.find(row=>row.id===item.id);
          const original=prior?.original || item;
          const record={id:item.id,file:item.file,x:original.x,y:original.y,stamp:item.recycleStamp,
            areaId:session.areaId,dimensions:dimensions(layout),before:before.ids};
          records.push(record);
          saveRecycled(records);
          // Keep in-flight work distinct from the visual session. A timed-out
          // operation can still finish in Windows, so leave its undo baseline.
          recyclingNow.add(item.id);
          let timeout;
          try{
            const operation=Promise.resolve().then(()=>shell.trashItem(item.file))
              .finally(()=>recyclingNow.delete(item.id));
            await Promise.race([operation,new Promise((_,reject)=>{
              timeout=setTimeout(()=>reject(Error('Windows 回收响应较慢，已保留回收记录，请稍后撤销或重试')),4500);
            })]);
            session.recycled++;
            confirmed.push(item.id);
          }finally{clearTimeout(timeout);}
          if(prior){
            session.earlier.items=session.earlier.items.filter(row=>row.id!==item.id);
            if(session.earlier.moves)session.earlier.moves=session.earlier.moves.filter(move=>move.id!==item.id);
          }
          // Undo resolves the new recycle ID against the stored baseline.
          // The landing and next scan can proceed as soon as Windows commits.
        };
        if(flight){
          await actor.sweep(flight.direction);
          ready(session);
          const last=index===items.length-1;
          await sweepIcon(session,actor,from,to,flight.icon,last,async()=>{
            await commit();
            if(!session.stopped)void visual(()=>paint(session,'impact',to.x,to.y+8,Math.sign(to.x-from.x),true));
          },last?()=>waitForRecycleView(session,confirmed):null);
        }else await commit();
      }
      if(animated)await visual(()=>actor.end());
      release?.();
      release=null;
      session.actor=null;
      detach(session);
      if(!animated)await waitForRecycleView(session,confirmed);
      show(session,'大肥鱼正在扫描桌面','准备把剩下的图标摆成鲸鱼。',[buttons.stop]);
      const options={includeTypes:true,previewGeometry:true,allowRunningShortcuts:true};
      const scanned=await scanDesktop(session,options);
      ready(session,scanned);
      // Fill missing slots while the scanner finishes its nod and recovery.
      const [filled]=await Promise.all([fillWhale(session,scanned,options),session.scanTail]);
      session.layout=filled;
      ready(session,session.layout);
      session.compact=await compactWhale(session,session.layout);
      // Keep native Explorer spacing for hit testing, movement and undo. The
      // reduced pitch is used only to generate the whale's target positions.
      const template=session.compact?compactSpacing(session.layout):session.layout;
      session.proposal=arrangeByType(template,session.physical,null,whaleSlots,isTemporary);
      const {proposal}=session;
      const marks=session.layout.icons.filter(icon=>icon.movable).map(icon=>({
        ...frame(session,session.layout,icon,icon.bounds),kind:'source'
      })).filter(mark=>mark.w>8 && mark.h>8);
      const routes=proposal.jobs.filter(job=>!job.temporary).slice(0,6).map(job=>({
        kind:'sweep',points:[job.from,job.path.at(-1)].map(point=>flightPoint(session,session.layout,job,point))
      }));
      await paint(session,'preview',marks,routes,groupZones(session,proposal),!reduced());
      show(session,'鲸形路径已标出','鲸形落点 '+proposal.targets.length+' / '+Math.max(targetCount,proposal.eligible)+
        (session.compact?' · 紧凑排布':' · 使用 Windows 网格'),[buttons.stop]);
      if(!reduced())await waitForDesktopEffect(session,Date.now()+750);
      ready(session);
      session.phase='preview';
      await run(session,true);
    }catch(error){
      if(release)await visual(()=>actor.end());
      release?.();
      if(active!==session)return;
      finishMischiefError(session,error);
    }
  }

  function finishMischiefError(session,error){
    detach(session);
    session.phase='result';
    session.shell.close();
    updateMenu();
    const recycled=session.recycled?' · '+session.recycled+' 个文件可随撤销还原':'';
    if(!session.stopped)console.warn('[fish-tidy] 坏心眼整理中止：'+readable(error));
    show(session,session.stopped?'已停止整理':'坏心眼整理暂停',
      (session.stopped?'已停在当前位置':readable(error))+recycled,
      [...(canUndo()?[buttons.undo]:[]),buttons.close]);
  }

  async function step(session,layout,journal,row,to,undo=false){
    const from=row.last;
    journal.pending={id:row.id,from,to,undo};
    undoLog.save(file,journal);
    let after;
    try{
      ready(session);
      const [Hwnd,X,Y,StepX,StepY]=coords(layout);
      after=await request(session,'move',{layout:{Hwnd,X,Y,StepX,StepY},file:row.file,from,to,
        allowRunningShortcuts:journal.allowRunningShortcuts===true,requireFreePosition:journal.compact===true
      });
    }catch(error){
      try{
        const observed=await request(session);
        undoLog.recover(journal,observed);
        undoLog.save(file,journal);
      }catch{} // A later session will reconcile the durable pending step.
      throw error;
    }
    const actual=find(after,row.id);
    undoLog.commit(journal,row,actual);
    undoLog.save(file,journal);
    if(!actual || !same(actual,to))throw Error('Windows 吸附到了另一个位置，已保留撤销记录');
  }

  async function sweepIcon(session,actor,from,to,icon,last,move,afterLanding){
    try{
      const distance=Math.hypot(to.x-from.x,to.y-from.y);
      const flightMs=desktopSweep.flightMs+Math.round(Math.min(510,Math.max(0,distance-120)*.54));
      const ascent=Math.round(flightMs*.42),descent=flightMs-ascent;
      // Wait for both visible gaze frames and the matching icon movement.
      const [rose]=await Promise.all([
        paint(session,'fly',from,to,icon,ascent),actor.trackSweep(true,ascent)
      ]);
      if(!rose)throw Error('尾扫已取消');
      ready(session);
      const [arrived]=await Promise.all([
        paint(session,'landFlight',descent),actor.trackSweep(false,descent)
      ]);
      ready(session);
      if(!arrived)throw Error('尾扫已取消');
      await move();
    }finally{
      await paint(session,'cancelFlight').catch(()=>{});
    }
    if(!session.stopped)await Promise.all([actor.recoverSweep(last),afterLanding?.()]);
  }

  function canReplanWhale(error){
    return /occupied|icon is obscured|protected|in use|outside this task|no longer visible|Windows 吸附到了另一个位置/i.test(error?.message || '');
  }

  async function retryWhalePlan(session,previous,journal,excluded){
    const observed=await request(session,'snapshot',{includeTypes:true,allowRunningShortcuts:true});
    ready(session,observed);
    if(observed.Hwnd!==previous.Hwnd || dimensions(observed)!==dimensions(previous))
      throw Error('桌面网格已变化，已保留撤销记录');
    undoLog.syncPositions(journal,observed);
    const pins={...observed,icons:observed.icons.map(row=>{
      const id=row.id?.toLowerCase();
      return excluded.has(id) || !find(previous,id)?{...row,movable:false}:row;
    })};
    const next=arrangeByType(session.compact?compactSpacing(pins):pins,session.physical,null,whaleSlots,isTemporary);
    journal.whaleTargets=next.targets;
    undoLog.save(file,journal);
    return next;
  }

  async function run(session,quick=false){
    if(session.phase!=='preview')return;
    session.phase='running';
    const {pet,layout}=session;
    let proposal=session.proposal;
    const whale=session.mode==='mischievous',excluded=new Set();
    session.batch=quick;
    let done=0,pushed=0,sinceRest=0,error='';
    let celebration=null,verifiedDone,verifiedWhale;
    const actor=session.groupThought?session.actor:motion(pet,randomUUID());
    const animated=!reduced() && !quick,prior=undoLog.read(file);
    const priorStage=session.earlier?structuredClone(session.earlier):null;
    const items=new Map((priorStage?.items || []).map(row=>[row.id,row]));
    for(const job of proposal.jobs){
      if(!items.has(job.id))items.set(job.id,{id:job.id,file:job.file,original:job.from,last:job.from});
    }
    let finalJobs=proposal.jobs.filter(job=>!job.temporary);
    const journal={version:1,areaId:session.areaId,dimensions:dimensions(layout),items:[...items.values()],
      allowRunningShortcuts:whale,compact:session.compact===true,...(whale?{whaleTargets:proposal.targets}:{})};
    if(quick || session.mode==='combined' || session.mode==='preview')journal.moves=priorStage?.moves || [];
    const release=life.acquire(pet,false,'整理桌面图标');
    session.thinkRelease?.();
    session.thinkRelease=null;
    const progress=detail=>show(session,whale?'正在摆鲸鱼':quick?'第 2 步 · 蓝光归位':'第 1 步 · 收拢散落图标',
      '已归位 '+done+' / '+finalJobs.length+
      (quick?'':' · '+pushed+' / '+proposal.steps+' 步')+' · '+detail+
      (quick && session.classificationNote?' · '+session.classificationNote:''),[buttons.stop]);
    try{
      progress('核对预览布局');
      if(quick){
        if(!session.groupThought)await visual(()=>session.actor?.end(),1100);
      }
      else {await session.actor?.end();await session.scanTail;}
      session.actor=actor;
      const checkedAt=performance.now();
      const current=await request(session,'snapshot',{positionsOnly:true});
      const checkMs=performance.now()-checkedAt;
      ready(session,current);
      if(signature(current,false)!==signature(layout,false))throw Error('桌面刚有变化，请重新预览');
      if(animated && session.mode==='combined'){
        progress('已标出散落图标，准备收拢');
        await waitForDesktopEffect(session,Date.now()+500);
      }
      if(!quick)await paint(session,'preview',[],[]);
      ready(session);
      if(quick){
        const panel=session.panel.window,bounds=panel.getBounds(),area=session.area;
        panel.setPosition(area.x+Math.max(0,area.width-bounds.width-16),area.y+Math.max(0,area.height-bounds.height-16),false);
        if((session.classificationUntil || 0)>Date.now()){
          progress('分类已亮起，准备归位');
          await waitForDesktopEffect(session,session.classificationUntil);
        }
        let cast=false;
        const animatedBatch=!reduced();
        if(animatedBatch && (session.groupThought || await visual(()=>actor.begin()))){
          progress('大肥鱼正在施法');
          cast=await visual(()=>actor.batchCast(),1900);
          if(!cast)await visual(()=>actor.end());
        }
        ready(session);
        const perMove=Math.max(32,Math.min(120,checkMs*1.25));
        const sweepMs=Math.min(2400,Math.max(900,220+proposal.jobs.length*perMove+checkMs));
        const lit=await visual(()=>paint(session,'batchEffect',true,animatedBatch,'sweep',sweepMs));
        ready(session);
        const recovering=cast?visual(()=>actor.finishBatchCast(),3400):Promise.resolve(false);
        if(lit && animatedBatch){
          progress('蓝光扫过，图标正在归位');
          await waitForDesktopEffect(session,Date.now()+Math.max(120,Math.min(330,sweepMs*.19)));
        }
        progress('正在排组');
        const batchStarted=performance.now();
        let lastPaint=batchStarted,lastPanel=batchStarted;
        let landings=[];
        const flushLandings=(remaining)=>{
          if(!landings.length)return;
          const updates=landings;
          landings=[];
          lastPaint=performance.now();
          void visual(()=>paint(session,'batchProgress',updates,pushed/Math.max(1,pushed+remaining)));
        };
        for(let cursor=0;cursor<proposal.jobs.length;){
          ready(session);
          const job=proposal.jobs[cursor++];
          let row=items.get(job.id);
          if(!row){
            row={id:job.id,file:job.file,original:job.from,last:job.from};
            items.set(job.id,row);
            journal.items.push(row);
          }
          const destination=job.path.at(-1);
          try{
            if(!same(row.last,job.from))throw Error('Item was moved outside this task');
            await step(session,layout,journal,row,destination);
          }catch(error){
            if(!whale || session.stopped || !canReplanWhale(error))throw error;
            excluded.add(job.id);
            progress('有图标暂时无法移动，正在重排其余图标');
            proposal=await retryWhalePlan(session,layout,journal,excluded);
            session.proposal=proposal;
            finalJobs=proposal.jobs.filter(item=>!item.temporary);
            cursor=0;
            done=0;
            continue;
          }
          pushed++;
          if(!job.temporary)done++;
          if(!session.stopped){
            const now=performance.now();
            if(lit && animatedBatch){
              landings.push({cell:row.original.x+':'+row.original.y,
                point:whale && !job.temporary?local(session,layout,destination):null});
              if(now-lastPaint>=90)flushLandings(proposal.jobs.length-cursor);
            }
            if(now-lastPanel>=120){progress('正在排组');lastPanel=now;}
          }
        }
        ready(session);
        flushLandings(0);
        progress('核对最终位置');
        const finalLayout=await request(session,'snapshot',{positionsOnly:true});
        ready(session,finalLayout);
        verifiedDone=finalJobs.filter(job=>same(find(finalLayout,job.id),job.path.at(-1))).length;
        if(verifiedDone!==finalJobs.length)throw Error('部分图标位置已变化，可以重新预览或撤销');
        if(whale){
          const occupied=new Set(finalLayout.icons.filter(icon=>!excluded.has(icon.id?.toLowerCase()))
            .map(icon=>icon.x+':'+icon.y));
          verifiedWhale=proposal.targets.filter(point=>occupied.has(point.x+':'+point.y)).length;
          if(!proposal.skipped && verifiedWhale!==proposal.targets.length)
            throw Error('鲸鱼的落点有变化，可以重新预览或撤销');
        }
        session.batchCommitted=true;
        if(whale)console.info('[fish-tidy] 鲸形归位 '+verifiedWhale+' 个、移动 '+pushed+' 步、用时 '+
          Math.round(performance.now()-batchStarted)+' 毫秒');
        if(lit && animatedBatch){
          show(session,'蓝光归位','已归位 '+done+' / '+finalJobs.length,[]);
          await visual(()=>paint(session,'batchFinish'),sweepMs+550);
        }
        show(session,whale?'鲸鱼归位':'排组完成','已归位 '+done+' / '+finalJobs.length,[]);
        // A brief reveal follows verified completion and never waits on a CSS event.
        const reveal=visual(()=>paint(session,'revealZones',groupZones(session,proposal)))
          .then(shown=>shown?delay(reduced()?260:920):undefined);
        if((cast || (whale && animatedBatch)) && !session.stopped && !(whale && (proposal.skipped || excluded.size))){
          celebration=(async()=>{
            await recovering;
            if(active!==session || session.stopped)return;
            if(!cast && !await visual(()=>actor.begin()))return;
            await visual(()=>actor.line(whale?'嘿嘿，桌面现在归鲸鱼管！':'这下顺眼多啦！',4200));
            await visual(()=>actor.praise(),5600);
          })();
        }
        await reveal;
      }
      if(animated)await actor.begin();
      for(const job of quick?[]:proposal.jobs){
        const row=items.get(job.id);
        progress(animated?'走向下一个图标':'正在调整图标位置');
        let facing=null,continuous=false;
        const sweeping=animated && job.kind==='sweep';
        const icon=sweeping?Promise.race([
          app.getFileIcon(job.file,{size:'normal'}).then(image=>image.isEmpty()?null:image.toDataURL(),()=>null),
          delay(250,null,{ref:false})
        ]):null;
        const observed=animated?await request(session):null;
        ready(session,observed);
        if(!same(row.last,job.from) || (observed && (!find(observed,job.id)?.movable || !same(find(observed,job.id),row.last))))
          throw Error('图标的位置或使用状态有变化');
        for(const to of job.path){
          ready(session);
          const last=pushed===proposal.steps-1,from=row.last;
          const direction=[Math.sign(to.x-from.x),Math.sign(to.y-from.y)].join(',');
          const facingSide=to.x>from.x?'right':'left';
          const takeoff=sweeping?flightPoint(session,layout,job,from):null;
          const landing=sweeping?flightPoint(session,layout,job,to):null;
          const source=takeoff?{x:takeoff.x+session.area.x,y:takeoff.y+session.area.y}:toDip(layout,from);
          const target=landing?{x:landing.x+session.area.x,y:landing.y+session.area.y}:toDip(layout,to);
          if(animated){
            if(facing!==direction)await actor.stand(source,target,session.area,sweeping);
            if(pushed===0)await actor.sleeves();
            progress(sweeping?'甩尾蓄力':'双手推格');
            if(sweeping){
              await icon;
              ready(session);
              await actor.sweep(facingSide);
              facing=null;continuous=false;
            }else{
              if(pushed%4===0 && !last)await actor.line(pushed%8===0?'嘿咻！':'嘿！',1400);
              await actor.push(continuous && facing===direction,facingSide);
              facing=direction;continuous=true;
            }
          }
          ready(session);
          const move=()=>step(session,layout,journal,row,to);
          const hit=landing || local(session,layout,to);
          if(sweeping){
            progress(job.temporary?'先借一个空格换位':'图标正在飞向目标空格');
            await sweepIcon(session,actor,takeoff,hit,await icon,last,async()=>{
              await move();
              pushed++;sinceRest++;
              if(!session.stopped)await paint(session,'impact',hit.x,hit.y+12,Math.sign(to.x-from.x),true);
            });
          }else{
            await move();
            pushed++;sinceRest++;
            if(!session.stopped)await Promise.all([
              paint(session,'impact',hit.x,hit.y+12,Math.sign(to.x-from.x),animated),
              animated?actor.follow(source,target,last):null,
            ]);
          }
          if(session.stopped)break;
          if(animated && sinceRest>=4 && !last){progress('擦汗休息');await actor.rest();sinceRest=0;continuous=false;}
        }
        if(!job.temporary && same(row.last,job.path.at(-1)))done++;
        if(session.stopped)break;
        progress(job.temporary?'换位完成':'已确认目标位置');
      }
      if(animated && session.mode!=='combined' && !session.stopped && pushed===proposal.steps){
        await actor.line(proposal.skipped?'先推好了 '+done+' 个！':'整好啦！夸我！',4200);
        await actor.praise();
      }
    }catch(reason){
      error=readable(reason);
      if(whale && !session.stopped)console.warn('[fish-tidy] 鲸形归位暂停：'+error+'，已确认 '+pushed+' 步');
    }
    finally{
      done=verifiedDone ?? finalJobs.filter(job=>same(items.get(job.id).last,job.path.at(-1))).length;
      const changed=journal.pending || journal.items.some(row=>row.uncertain || !same(row.original,row.last));
      detach(session);
      if(celebration){
        void celebration.catch(()=>{}).finally(async()=>{await visual(()=>actor.end());release();});
      }else{
        if(quick)await visual(()=>actor.end());
        else await actor.end();
        release();
      }
      session.phase='result';
      session.shell.close();
      try{
        if(!changed && pushed===0 && undoLog.read(file)){
          if(prior)undoLog.save(file,prior);else undoLog.clear(file);
        }
      }catch(reason){error=readable(reason);}
      updateMenu();
      if(active!==session)return;
      if(session.mode==='combined' && !session.stopped && !error){
        await advanceToGrouping(session,changed?journal:null);
        return;
      }
      const next=!session.stopped && !error && session.mode==='preview';
      const partial=proposal.skipped+excluded.size;
      const ended=session.stopped?'已停止整理':error?'整理暂停':next?'第 1 步已完成':partial?'已完成可用图标的整理':whale?'鲸鱼摆好啦！':'整好啦！';
      const summary=(verifiedWhale??done)+' 个归位'+
        (quick?'':' · '+pushed+' 个动作')+(partial?' · '+partial+' 个未完成':'')+
        (proposal.pinned>excluded.size?' · '+(proposal.pinned-excluded.size)+' 个受保护':'');
      const recycleNote=whale && session.recycled?' · '+session.recycled+' 个文件可随撤销还原':'';
      const detail=(error?(quick?error+' · '+summary:error):summary)+recycleNote;
      show(session,ended,detail+(session.classificationNote?' · '+session.classificationNote:''),
        [...(next?[buttons.grouped]:[]),...(canUndo()?[buttons.undo]:[]),buttons.close]);
      life.record?.(pet,session.stopped || error?'task.desktop_tidy_interrupted':'task.desktop_tidy_completed',{count:done});
      reportResult(session,session.stopped?'stopped':error?errorStatus(error):partial?'partial':'done');
    }
  }

  function addedBinEntry(record,ids){
    const known=new Set(record.before.map(id=>id.toLowerCase()));
    const added=ids.filter(id=>!known.has(id.toLowerCase()));
    return added.length===1?added[0]:null;
  }

  async function restoreRecycled(session,layout){
    const records=recycleRecords();
    let restored=0,positioned=0,parked=0;
    for(const row of [...records].reverse()){
      if(session.stopped)break;
      if(recyclingNow.has(row.id))continue;
      ready(session,layout);
      const observed=await request(session,'recycleEntries',{file:row.file});
      const binId=row.binId || addedBinEntry(row,observed.ids);
      const inBin=binId && observed.ids.some(id=>id.toLowerCase()===binId.toLowerCase());
      if(inBin){
        ready(session);
        const result=await request(session,'recycleRestore',{file:row.file,binId});
        if(result.status!=='restored')continue;
        restored++;
      }else if(observed.stamp!==row.stamp)continue;
      // Consume the durable restore record before trying the optional grid move.
      records.splice(records.indexOf(row),1);
      saveRecycled(records);
      if(session.stopped || row.areaId!==session.areaId || row.dimensions!==dimensions(layout))continue;
      try{
        const current=await request(session,'snapshot',{includeTypes:true});
        ready(session,current);
        if(dimensions(current)!==row.dimensions)continue;
        const icon=find(current,row.id);
        if(!icon)continue;
        if(!same(icon,row)){
          const original={x:row.x,y:row.y};
          const [tail]=undoLog.planUndoTail(current,session.physical,[{...row,original}]);
          const target=tail?.to || original;
          const [Hwnd,X,Y,StepX,StepY]=coords(current);
          const moved=await request(session,'move',{
            layout:{Hwnd,X,Y,StepX,StepY},file:row.file,from:{x:icon.x,y:icon.y},to:target
          });
          if(!same(find(moved,row.id),target))continue;
          if(tail){parked++;continue;}
        }
        positioned++;
      }catch{} // The file itself is already safely back on the desktop.
    }
    return {restored,positioned,recycledParked:parked,parked,pending:records.length};
  }

  async function undo(session,layout){
    session.phase='undoing';
    show(session,'正在撤销…','正在核对桌面位置。',[buttons.stop]);
    const journal=undoLog.read(file);
    if(!journal && !canUndo())throw Error('没有可以撤销的整理记录');
    const recycled=new Set(recycleRecords().map(row=>row.id));
    const whaleUndo=!!(journal?.allowRunningShortcuts || journal?.compact || journal?.whaleTargets ||
      undoLog.read(alignmentFile) || whaleIcons.pending() || recycled.size);
    // The filler files are disposable. Clear them before reversing actual
    // icon moves, even when a real icon or the current grid blocks that undo.
    const removedFillers=new Set();
    const removed=await whaleIcons.clean(()=>ready(session),id=>removedFillers.add(id));
    if(removed)await request(session,'desktopUpdated').catch(()=>{});
    if(!layout.auto && journal?.compact && journal.areaId===session.areaId && journal.dimensions===dimensions(layout)){
      const current=await request(session,'snapshot',{positionsOnly:true});
      // An external change may have switched the setting back since the whale
      // was displayed. Keep free positioning only until the reverse moves finish.
      if(!await compactWhale(session,current))throw Error('无法关闭桌面网格对齐，已保留撤销记录');
    }
    if(layout.auto || journal?.version!==1 || journal.areaId!==session.areaId || journal.dimensions!==dimensions(layout)){
      const results=await restoreRecycled(session,layout);
      results.alignmentRestored=await enableAlignmentAfterUndo(session,layout,whaleUndo);
      const reason=layout.auto?'「自动排列图标」正在开启，位置记录已保留。':'屏幕或图标大小已变化，布局记录已保留。';
      describeUndo(session,0,removed,results,journal?reason:'');
      return;
    }
    // Skip filler moves after cleanup, including ones removed by the user.
    const removedIds=new Set(journal.items.filter(row=>
      (isTemporary(row.file) && (removedFillers.has(row.file.toLowerCase()) || !find(layout,row.id))) ||
      (recycled.has(row.id) && !find(layout,row.id))
    ).map(row=>row.id));
    if(journal.pending && removedIds.has(journal.pending.id))delete journal.pending;
    undoLog.recover(journal,layout);
    journal.items=journal.items.filter(row=>!removedIds.has(row.id));
    if(journal.moves)journal.moves=journal.moves.filter(move=>!removedIds.has(move.id));
    undoLog.save(file,journal);
    const unresolved=row=>row.uncertain || (!same(row.original,row.last) && !same(row.fallback,row.last));
    const initiallyUnresolved=new Set(journal.items.filter(unresolved).map(row=>row.id));
    const excluded=new Set();
    const snapshot=()=>request(session,'snapshot',{includeTypes:true,
      allowRunningShortcuts:journal.allowRunningShortcuts===true});
    // The old reverse sequence may depend on an icon that has since moved.
    // Recover towards the original coordinates using fresh Explorer positions.
    delete journal.moves;
    while(!session.stopped){
      const observed=await snapshot();
      ready(session,observed);
      if(dimensions(observed)!==journal.dimensions)break;
      undoLog.syncPositions(journal,observed);
      undoLog.save(file,journal);
      const plan=undoLog.planRestore(observed,session.physical,journal.items,excluded);
      if(!plan.length)break;
      for(const move of plan){
        if(session.stopped)break;
        const row=journal.items.find(item=>item.id===move.id);
        try{await step(session,observed,journal,row,move.to,true);}
        catch{
          // Re-read the actual layout and continue with other icons while
          // retaining the blocked icon's original destination for a retry.
          excluded.add(move.id);
          break;
        }
      }
    }
    let parked=0;
    if(!session.stopped){
      const observed=await snapshot();
      ready(session,observed);
      if(dimensions(observed)===journal.dimensions){
        undoLog.syncPositions(journal,observed);
        const tail=undoLog.planUndoTail(observed,session.physical,journal.items);
        for(const move of tail){
          if(session.stopped)break;
          const row=journal.items.find(item=>item.id===move.id);
          try{
            await step(session,observed,journal,row,move.to,true);
            row.fallback=move.to;
            undoLog.save(file,journal);
            parked++;
          }catch{} // A protected or newly blocked item keeps its undo record.
        }
      }
    }
    const remaining=journal.items.filter(unresolved).length;
    const restored=journal.items.filter(row=>initiallyUnresolved.has(row.id) && same(row.original,row.last)).length;
    if(!remaining && !journal.pending && !session.stopped)undoLog.clear(file);
    const results=await restoreRecycled(session,layout);
    results.parked+=parked;
    results.alignmentRestored=await enableAlignmentAfterUndo(session,layout,whaleUndo);
    describeUndo(session,restored,removed,results,remaining?remaining+' 个图标位置尚未恢复。':'');
  }

  function describeUndo(session,restored,removed,results,note){
    session.phase='result';
    session.shell.close();
    updateMenu();
    const parts=['已恢复 '+restored+' 个图标位置'];
    if(removed)parts.push('已清理 '+removed+' 个临时图标');
    if(whaleIcons.pending())parts.push('部分临时图标暂时无法清理，可再次撤销');
    if(results.alignmentRestored)parts.push('已开启将图标与网格对齐');
    else if(undoLog.read(alignmentFile))parts.push('桌面对齐设置待恢复');
    if(results.restored)parts.push('已从回收站还原 '+results.restored+' 个文件');
    if(results.parked)parts.push(results.parked+' 个图标已排到末尾');
    if(results.restored>results.positioned+results.recycledParked)parts.push('部分文件由 Windows 放回桌面的可用格');
    if(results.pending)parts.push(results.pending+' 个回收文件尚未还原，请检查是否有同名文件或回收项已被清空');
    if(note)parts.push(note);
    show(session,session.stopped?'已停止撤销':canUndo()?'撤销部分完成':'撤销完成',
      parts.join(' · '),canUndo()?[buttons.undo,buttons.close]:[buttons.close]);
  }

  function failSession(error){
    const session=active;
    if(!session)return;
    detach(session);session.phase='result';
    session.shell.close();
    updateMenu();
    show(session,'桌面整理暂停',readable(error),canUndo()?[buttons.undo,buttons.close]:[buttons.close]);
  }
  function panelAction(event,action){
    const session=active;
    const panel=session?.panel?.window;
    if(!panel || panel.isDestroyed() || panel.webContents!==event.sender || event.senderFrame!==event.sender.mainFrame)return;
    if(['confirm','grouped'].includes(action) && !require('./interactions.cjs').allows(session.pet,'tidy'))return;
    if(action==='stop')stop();
    if(action==='confirm' && session.mode!=='mischievous')void run(session).catch(failSession);
    if(action==='grouped' && (session.phase==='types' || (session.mode==='preview' && session.phase==='result')))
      void build(session.pet,session.phase==='types'?'combined':'grouped').catch(failSession);
    if(action==='undo' && session.phase==='result')void build(session.pet,'undo').catch(failSession);
    if(session.phase==='types'){
      if(typeof action==='string' && action.startsWith('filter:')){
        const filter=action.slice(7);
        if(filter==='all' || filter==='active' || Object.hasOwn(iconTypes,filter)){
          session.types.filter=filter;
          void showTypes(session).catch(failSession);
        }
      }
    }
  }
  ipcMain.on('inbox:tidy-panel',panelAction);
  ipcMain.on('inbox:tidy', (event,action)=>{
    const pet=senderPet(event);
    if(!pet || process.platform!=='win32')return;
    if(!['stop','undo'].includes(action) && !require('./interactions.cjs').allows(pet,action==='mischievous'?'prank':'tidy'))return;
    if(action==='stop')stop();
    if(busy(pet))return;
    if(['preview','undo','types','grouped','mischievous'].includes(action))
      void build(pet,action==='grouped'?'combined':action).catch(failSession);
  });
  for(const event of ['display-added','display-removed','display-metrics-changed'])screen.on(event,stop);
  for(const pet of pets.values())pet.webContents.on('did-finish-load',updateMenu);
  updateMenu();
  return {
    running:pet=>active?.pet===pet && !['result','types'].includes(active.phase),
    interrupt(pet){if(active && active.phase!=='result' && (!pet || active.pet===pet))stop();},
    fromChat(pet,reaction){
      if(!pet || pet.isDestroyed() || !pet.isVisible())return;
      if(busy(pet) || (active && !['result','types'].includes(active.phase))){
        void visual(()=>motion(pet,randomUUID()).line('手头这趟还没完，等我忙完再使唤我。',2800));
        return;
      }
      void build(pet,'mischievous',null,null,reaction).catch(failSession);
    },
    fromQQ(pet,report){
      if(!require('./interactions.cjs').allows(pet,'tidy'))return 'offline';
      if(!pet || pet.isDestroyed() || !pet.isVisible())return 'offline';
      if(busy(pet) || (active && !['result','types'].includes(active.phase)))return 'busy';
      let settled=false;
      const finish=status=>{if(!settled){settled=true;report(status);}};
      void build(pet,'combined',null,finish).catch(()=>finish('failed'));
      return 'accepted';
    },
  };
};

function readable(error){
  const text=error?.message || '';
  if(/[\u4e00-\u9fff]/.test(text))return text;
  if(/occupied/.test(text))return '目标格被占用了，已停在当前位置';
  if(/Mouse button/.test(text))return '检测到鼠标正在操作，已暂停整理';
  if(/obscured|foreground/.test(text))return '桌面被遮挡或已切换到其他窗口';
  if(/grid changed/.test(text))return '桌面网格已变化，请重新预览';
  if(/protected|in use/.test(text))return '目标可能正在使用，已保留原位';
  if(/outside|outside this task|visible/.test(text))return '目标图标已经变化，请重新预览';
  return 'Windows 桌面接口没有完成这一步，请重新预览';
}
