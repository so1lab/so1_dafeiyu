const {BrowserWindow,ipcMain}=require('electron');
const path=require('node:path');
const presentWindow=require('./present-window.cjs');

module.exports=function lifeSettings({life,senderPet,pets,host,interactions,api}){
  const panels=new Map();
  ipcMain.on('inbox:life-settings-open',event=>{
    const pet=senderPet(event);
    const id=pet && [...pets].find(([,window])=>window===pet)?.[0];
    if(!id)return;
    const older=panels.get(id);
    if(older && !older.isDestroyed()){presentWindow(older);return;}
    const win=new BrowserWindow({
      title:'趣味交互 · 交互设置',width:620,height:675,minWidth:420,minHeight:440,
      show:false,autoHideMenuBar:true,backgroundColor:'#f5f7fb',
      webPreferences:{preload:path.join(__dirname,'life-settings-preload.js'),sandbox:true,contextIsolation:true,nodeIntegration:false}
    });
    panels.set(id,win);win.setMenu(null);
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.webContents.on('will-navigate',e=>e.preventDefault());
    win.on('closed',()=>{if(panels.get(id)===win)panels.delete(id);});
    presentWindow(win);
    void win.loadFile(path.join(__dirname,'life-settings.html')).catch(error=>{
      console.warn('[inbox] 交互设置加载失败',error.message);
      if(!win.isDestroyed())win.close();
    });
  });
  const panelId=e=>e.senderFrame===e.sender.mainFrame &&
    [...panels].find(([,win])=>!win.isDestroyed() && win.webContents===e.sender)?.[0];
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
