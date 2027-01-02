const {BrowserWindow,shell}=require('electron');
const fs=require('node:fs');
const path=require('node:path');
const installFeedMenu=require('./feed-menu.cjs');
const {installDesktopChatMischief,classifyMischiefChat}=require('./desktop-chat-mischief.cjs');
const presentWindow=require('./present-window.cjs');
const reportFeedOpen=require('./feed-count.cjs');
const {actions}=require('./action-catalog.json');
const {qqReply}=require('./actions.json');
const recommendationUrl='https://fangzhou.sder365.cn/computing/#/h5/package?promote_code=XBnapu5a';

module.exports=function setupFeed(pets,desktopTidy=false){
  let panel;
  let installed=[];
  try{
    installed=fs.readdirSync(path.resolve(require('./asset-base.cjs'),'.'),{withFileTypes:true})
      .filter(file=>file.isFile() && file.name.endsWith('.webm')).map(file=>file.name.slice(0,-5))
      .sort((a,b)=>a.localeCompare(b,'zh-CN'));
  }catch{} // The upstream menu still works when the default asset folder is unavailable.
  const extension=[qqReply.clip,...actions.filter(item=>item.source==='extension' && item.name!==qqReply.clip).map(item=>item.name)];
  const installCode='('+installFeedMenu.toString()+')('+JSON.stringify(installed)+','+JSON.stringify(extension)+','+desktopTidy+')';
  const chatCode=desktopTidy?'\n;('+installDesktopChatMischief.toString()+')('+classifyMischiefChat.toString()+');':'';
  for(const pet of pets.values()){
    if(pet.isDestroyed())continue;
    const install=()=>pet.webContents.executeJavaScript(installCode+chatCode).catch(error=>{
      if(!pet.isDestroyed())console.warn('[inbox] 大肥鱼菜单加载失败',error.message);
    });
    pet.webContents.on('did-finish-load',install);
    if(!pet.webContents.isLoadingMainFrame())void install();
  }

  return function showRecommendation(){
    if(panel && !panel.isDestroyed()){
      presentWindow(panel);
      return;
    }
    const window=new BrowserWindow({
      title:'算力推荐',icon:path.join(__dirname,'so1-logo.png'),width:540,height:706,minWidth:350,minHeight:435,show:false,
      autoHideMenuBar:true,backgroundColor:'#ffffff',
      webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}
    });
    panel=window;
    window.setMenu(null);
    window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    window.webContents.on('will-navigate',(event,url)=>{
      event.preventDefault();
      if(url===recommendationUrl)void shell.openExternal(url).catch(error=>{
        console.warn('[inbox] 智算方舟链接打开失败',error.message);
      });
    });
    window.on('closed',()=>{panel=null;});
    presentWindow(window);
    window.loadFile(path.join(__dirname,'feed.html')).then(()=>{
      if(!window.isDestroyed() && window.isVisible())void reportFeedOpen();
    }).catch(error=>{
      console.warn('[inbox] 算力推荐窗口加载失败',error.message);
      if(!window.isDestroyed())window.close();
    });
  };
};
