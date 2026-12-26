'use strict';
const presentWindow=require('./present-window.cjs');
const {app,BrowserWindow,ipcMain,screen,dialog}=require('electron');
const {spawn}=require('node:child_process'),fs=require('node:fs'),path=require('node:path');
const readline=require('node:readline');
const {geometry}=require('./archive.cjs').motion;
const core=require('./hand-core.cjs'),install=require('./hand-renderer.cjs'),guard=require('./task-guard.cjs');

module.exports=function hands({senderPet,busy,python}){
  const root=path.join(process.env.LOCALAPPDATA||app.getPath('userData'),'SO1','Hand-v1');
  const exe=path.join(root,'env','Scripts','python.exe');
  const ready=()=>fs.existsSync(exe)&&fs.existsSync(path.join(root,'hand_landmarker.task'));
  let panel,pet,ring,child,epoch=0,session,devices=[],lastState,watch;
  // The session belongs to the pet. A panel only observes and controls it.
  // Device 0 is valid. Keep the selection even during asynchronous startup.
  let activeIndex=null;
  function detach(){
    if(!pet)return;
    pet.removeListener('closed',onPetGone);
    if(!pet.isDestroyed()){
      pet.webContents.removeListener('did-start-loading',onPetGone);
      pet.webContents.removeListener('render-process-gone',onPetGone);
    }
    pet=null;
  }
  function onPetGone(){
    stop();detach();
    if(panel&&!panel.isDestroyed())panel.close();
  }
  const send=(state,extra={})=>{
    const changed=state!==lastState;
    lastState=state;
    if(panel&&!panel.isDestroyed()&&(changed||Object.keys(extra).length)){
      panel.webContents.send('hands:status',{state,active:activeIndex!==null,index:activeIndex,...extra});
    }
  };
  function stop(state='off',index=null){
    activeIndex=index;
    epoch++;clearTimeout(watch);
    if(child){child.kill();child=null;}
    if(ring&&!ring.isDestroyed())ring.destroy();
    ring=null;
    if(session&&pet&&!pet.isDestroyed()){
      const id=JSON.stringify(session);
      pet.webContents.executeJavaScript('if(sprites[0]?.fishHands?.id==='+id+')sprites[0].fishHands.dispose()').catch(()=>{});
    }
    session=null;send(state);
    if(!panel&&activeIndex===null)detach();
  }
  function run(arg,onData,onClose){
    const proc=child=spawn(arg==='install'?python:exe,['-I','-X','utf8','-u',path.join(__dirname,'hand.py'),String(arg)],
      {windowsHide:true,stdio:['pipe','pipe','ignore']});
    proc.stdin.on('error',()=>{});
    proc.once('error',()=>{if(child===proc)stop('error');});
    proc.once('close',code=>{if(child===proc){child=null;onClose(code);}});
    readline.createInterface({input:proc.stdout}).on('line',line=>{
      if(child!==proc||arg==='install')return;
      try{onData(JSON.parse(line));}catch{stop('error');}
    });
  }
  function list(){
    stop('loading');devices=[];
    if(!ready())return send('missing');
    run('list',f=>{devices=f.devices||[];},code=>send(code?'error':devices.length?'ready':'empty',{devices}));
  }
  async function start(index){
    if(!devices.some(d=>d.index===index)||!Number.isInteger(index))return;
    stop('loading',index);
    const seq=epoch,target=pet;
    watch=setTimeout(()=>stop('error'),12000);
    const g=await geometry(target);
    if(seq!==epoch)return;
    const area=screen.getDisplayNearestPoint({x:Math.round(g.x),y:Math.round(g.y)}).workArea;
    const id=session=require('node:crypto').randomUUID();
    const prefix='sprites[0]?.fishHands?.id==='+JSON.stringify(id)+'&&sprites[0].fishHands.accept(';
    const ok=await target.webContents.executeJavaScript('('+install+')('+core+','+guard+','+JSON.stringify(area)+','+JSON.stringify(id)+')');
    if(seq!==epoch)return;
    if(!ok)return stop('error');
    const cursor=ring=new BrowserWindow({parent:target,width:86,height:86,transparent:true,frame:false,show:false,
      focusable:false,skipTaskbar:true,hasShadow:false,resizable:false,webPreferences:{sandbox:true,contextIsolation:true}});
    cursor.setIgnoreMouseEvents(true);cursor.setAlwaysOnTop(true,'screen-saver');
    await cursor.loadFile(path.join(__dirname,'hand-ring.html'));
    if(seq!==epoch)return;
    const samples=[];
    let pending=false,color='',raisedAt=0;
    // Keep a short peak + confirmation pair through IPC stalls; discard old motion.
    async function pump(){
      if(pending||!samples.length||seq!==epoch)return;
      pending=true;
      try{
        while(samples.length>1&&Date.now()-samples[0].at>100)samples.shift();
        const f=samples.shift();
        const stale=Math.abs(Date.now()-f.at)>250;
        const out=await target.webContents.executeJavaScript(prefix+JSON.stringify(stale?{state:'none',sampleMs:f.sampleMs}:f)+','+!!(busy(target)||!target.isVisible())+')');
        if(seq!==epoch)return;
        if(!out)return stop('error');
        send(out.state);
        if(Number.isFinite(out.x)&&Number.isFinite(out.y)){
          cursor.setPosition(Math.round(out.x)-43,Math.round(out.y)-43,false);
          if(color!==out.state){color=out.state;await cursor.webContents.executeJavaScript('document.body.className='+JSON.stringify(color));}
          if(seq!==epoch||cursor.isDestroyed())return;
          // Keep this non-interactive owned overlay above the pet, even after
          // dsh-pet reasserts its own topmost flag. Never take keyboard focus.
          const reveal=!cursor.isVisible();
          if(reveal)cursor.showInactive();
          if(reveal||Date.now()-raisedAt>=300){
            cursor.moveTop();raisedAt=Date.now();
          }
        }else cursor.hide();
      }catch{if(seq===epoch)stop('error');}
      finally{pending=false;if(samples.length&&seq===epoch)void pump();}
    }
    clearTimeout(watch);watch=setTimeout(()=>stop('blocked'),22000);
    run(index,f=>{
      if(f.state==='blocked')return stop('blocked');
      clearTimeout(watch);watch=setTimeout(()=>stop('blocked'),4000);
      samples.push(f);if(samples.length>3)samples.shift();void pump();
    },()=>stop('blocked'));
  }
  ipcMain.on('hands:control',(e,op,value)=>{
    if(!panel||e.sender!==panel.webContents||e.senderFrame!==e.sender.mainFrame)return;
    if(op==='stop')return stop();
    // Reopening must not enumerate cameras: list() tears down the worker.
    if(activeIndex!==null)return send(lastState,{devices});
    if(op==='sync'||op==='list')return list();
    if(op==='install'&&!child){
      stop('installing');run('install',()=>{},code=>code?send('error'):list());
    }
    if(op==='start'&&!child){
      const expected=epoch+1;
      start(value).catch(()=>{if(expected===epoch)stop('error');});
    }
  });
  ipcMain.on('inbox:hands',e=>{
    const target=senderPet(e);if(!target)return;
    if(panel&&!panel.isDestroyed()){presentWindow(panel);return;}
    if(!pet){
      pet=target;lastState=null;
      pet.once('closed',onPetGone);
      pet.webContents.once('did-start-loading',onPetGone);
      pet.webContents.once('render-process-gone',onPetGone);
    }
    panel=new BrowserWindow({title:'隔空互动',show:false,width:386,height:488,resizable:false,autoHideMenuBar:true,
      backgroundColor:'#f6f9ff',webPreferences:{preload:path.join(__dirname,'hand-preload.js'),sandbox:true,contextIsolation:true}});
    const current=panel;
    const close=()=>{if(!current.isDestroyed())current.close();};
    current.once('closed',()=>{
      if(panel!==current)return;
      panel=null;
      if(activeIndex===null)stop();
    });
    // A hidden window may never paint. Show immediately, just like the settings panel.
    presentWindow(current);
    current.loadFile(path.join(__dirname,'hand-panel.html')).catch(error=>{
      if(current.isDestroyed()||current!==panel)return;
      console.warn('[SO1] 手势面板加载失败',error.message);
      close();
      dialog.showErrorBox('隔空互动','面板加载失败，请重试。'+error.message);
    });
  });
  require('electron').powerMonitor.on('suspend',()=>stop());
  require('electron').powerMonitor.on('lock-screen',()=>stop());
  app.once('before-quit',()=>stop());
  for(const event of ['display-added','display-removed','display-metrics-changed'])screen.on(event,()=>{if(activeIndex!==null)stop();});
};
