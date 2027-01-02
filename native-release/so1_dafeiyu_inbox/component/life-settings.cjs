const {BrowserWindow,ipcMain}=require('electron');
const path=require('node:path');
const presentWindow=require('./present-window.cjs');

module.exports=function lifeSettings({life,senderPet,pets,host,interactions,api,busy,config,save,showRecommendation}){
  const panels=new Map(),previews=new Map();
  ipcMain.on('inbox:life-settings-open',event=>{
    const pet=senderPet(event);
    const id=pet && [...pets].find(([,window])=>window===pet)?.[0];
    if(!id)return;
    const older=panels.get(id);
    if(older && !older.isDestroyed()){presentWindow(older);return;}
    const win=new BrowserWindow({
      title:'SO1 · 交互设置',icon:path.join(__dirname,'so1-logo.png'),width:852,height:770,minWidth:420,minHeight:440,
      show:false,autoHideMenuBar:true,backgroundColor:'#ffffff',
      webPreferences:{preload:path.join(__dirname,'life-settings-preload.js'),sandbox:true,contextIsolation:true,nodeIntegration:false}
    });
    panels.set(id,win);win.setMenu(null);
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.webContents.on('will-navigate',e=>e.preventDefault());
    win.on('closed',()=>{if(panels.get(id)===win){panels.delete(id);previews.get(id)?.abort();}});
    presentWindow(win);
    void win.loadFile(path.join(__dirname,'life-settings.html')).catch(error=>{
      console.warn('[inbox] 交互设置加载失败',error.message);
      if(!win.isDestroyed())win.close();
    });
  });
  const panelId=e=>e.senderFrame===e.sender.mainFrame &&
    [...panels].find(([,win])=>!win.isDestroyed() && win.webContents===e.sender)?.[0];
  ipcMain.on('inbox:settings-recommendation',e=>{
    if(panelId(e))showRecommendation();
  });
  const workshop=require('./workshop.cjs').create({
    config,save,sync:interactions.sync,
    driver:id=>require('./api-pet.cjs')({pets,life,interactions,busy},id)
  });
  ipcMain.handle('inbox:workshop', async(e,op,input)=>{
    const id=panelId(e);
    if(!id)return {error:'unavailable'};
    try{
      if(['inspect','import','export'].includes(op)){
        const driver=require('./api-pet.cjs')({pets,life,interactions,busy},id);
        return await require('./workshop-pack.cjs').handle(op,input,driver,panels.get(id),require('electron').dialog);
      }
      if(op==='list')return {rows:workshop.list(id)};
      if(op==='stop'){workshop.stop(id);return {ok:true};}
      return workshop.write(id,op,input);
    }catch(error){return {error:error.message};}
  });
  ipcMain.on('inbox:workshop-trigger',(e,event)=>{
    const pet=senderPet(e);
    if(!pet)return;
    const id=[...pets].find(([,p])=>p===pet)?.[0];
    if(id && !previews.has(id))void workshop.fire(id,event).catch(()=>{});
  });
  // A local preview never starts a listener and cannot cancel another client's jobs.
  ipcMain.handle('inbox:scene-preview',async(e,operation,sequence)=>{
    const id=panelId(e);
    if(!id)return 'unavailable';
    if(operation==='stop'){previews.get(id)?.abort();return 'stopped';}
    if(previews.has(id))return 'busy';
    const controller=new AbortController();
    try{
      const driver=require('./api-pet.cjs')({pets,life,interactions,busy},id);
      const job=require('./local-api.cjs').parse('sequence',{sequence},driver.clips(),driver.roles());
      if(operation==='copy'){
        const payload=JSON.stringify({sequence});
        if(Buffer.byteLength(payload)>4096)return 'api_limit';
        require('electron').clipboard.writeText(payload);
        return 'copied';
      }
      if(operation!=='play' || !driver.ready())return 'busy';
      previews.set(id,controller);
      const result=await driver.run(job,controller.signal);
      return controller.signal.aborted?'stopped':result;
    }catch{return 'failed';}
    finally{if(previews.get(id)===controller)previews.delete(id);}
  });
  ipcMain.handle('inbox:api-settings',(e,action)=>panelId(e)?api(action):null);
  ipcMain.handle('inbox:memory-settings',async(e,action,arg)=>{
    const id=panelId(e);
    if(!id)return null;
    const win=panels.get(id),db=life.notebook;
    const {dialog}=require('electron');
    await db.ready;
    if(db.state().busy)return db.state();
    if(action==='graph'){life.memoryPanel.open();return db.state();}
    if(action==='export'){
      const selected=await dialog.showOpenDialog(win,{title:'导出本机记忆',properties:['openDirectory','createDirectory']});
      if(selected.canceled)return db.state();
      arg=selected.filePaths[0];
    }else if(action==='restore'){
      if(!db.state().backups.includes(arg))return db.state();
      const choice=await dialog.showMessageBox(win,{type:'question',message:'恢复这份本机记忆？',
        detail:arg+'\n会先保存当前数据，再替换快照包含的记忆文件。',buttons:['取消','备份并恢复'],defaultId:0,cancelId:0});
      if(choice.response!==1)return db.state();
    }else if(!['set','status','backup'].includes(action))return null;
    else if(action!=='set')arg=undefined;
    if(['restore','set'].includes(action))life.memoryPanel.close();
    try{
      const s=await db.change(action,arg);
      if(action==='set')life.refresh();
      return {...s,message:{backup:'本机备份已保存',restore:'已恢复选中的快照',export:'已导出独立副本'}[action]};
    }catch{return {...db.state(),message:'操作未完成，请检查数据库和目录权限。'};}
  });
  ipcMain.handle('inbox:life',(e,patch)=>{
    const id=panelId(e);
    if(!id)return null;
    const status=patch?life.settings(patch):life.status();
    return {...status,pets:status.pets.filter(pet=>pet.id===id)};
  });
  ipcMain.handle('inbox:fun-options',(e,patch)=>{
    const id=panelId(e);
    if(!id || patch?.prompt!==undefined)return null;
    if(patch?.preview){
      const current=interactions.update(id);
      if(!current?.clips.includes(patch.preview))return false;
      return pets.get(id).webContents.executeJavaScript('('+function(clip){
        const s=sprites[0];
        if(!s || s.fishTaskGuard?.tokens.size || s.sleeping || s.playback)return false;
        s.fishManualPreview=clip;
        try{s.playOnce(clip);return true;}finally{delete s.fishManualPreview;}
      }.toString()+')('+JSON.stringify(patch.preview)+')');
    }
    const options=interactions.update(id,patch);
    if(!options)return null;
    const {bundle,legacy,version}=require('./runtime.json');
    return {...options,edition:bundle?'DSH 组合包 '+version+(legacy?' · 保留旧版':''):''};
  });
};
