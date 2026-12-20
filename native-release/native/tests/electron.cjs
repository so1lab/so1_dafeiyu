// Exercise the packaged helper in hidden Electron windows, using a test role and temporary storage.
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const root=path.resolve(process.argv[2]);
const helper=path.join(root,'runtime/electron-helper');
const entry=path.join(helper,'dsh-pet-inbox-v2');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'SO1 isolated '));
for(const key of ['appData','userData','sessionData','documents','desktop']){
  const dir=path.join(tmp,key);fs.mkdirSync(dir);app.setPath(key,dir);
}
app.commandLine.appendSwitch('mute-audio');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.disableHardwareAcceleration();
const data=path.join(app.getPath('userData'),'file-inbox');
fs.mkdirSync(data);
fs.writeFileSync(path.join(data,'settings.json'),JSON.stringify({
  lifeEnabled:false,lifeAI:false,desktopObserve:false,root:path.join(tmp,'warehouse'),
  interactionProfiles:{main:{flags:{chatPrank:false},lines:{headPat:'测试台词'}}}
}));
const report=process.argv[3];
const finish=(code,msg)=>{fs.writeFileSync(report,JSON.stringify({code,msg}));app.exit(code)};
setTimeout(()=>finish(1,'timeout'),25000);
app.whenReady().then(async()=>{
  app.on('browser-window-created',(_,win)=>{
    win.webContents.on('console-message',e=>{if(e.level==='error')console.error(e.message.slice(0,250))});
    win.webContents.on('preload-error',(_e,_file,error)=>console.error(error.message));
    for(const method of ['show','showInactive','moveTop','focus'])win[method]=()=>{};
  });
  const pet=new BrowserWindow({show:false,webPreferences:{preload:path.join(helper,'preload.js'),backgroundThrottling:false}});
  const page=path.join(tmp,'test.html');
  fs.writeFileSync(page,'<meta charset=utf-8><script>const sprites=[],VIEW={x:0,y:0,w:1920,h:1080};window.lastClip="";</script>');
  const loaded=pet.loadFile(page);
  const host=async()=>({body:JSON.stringify({ok:true,name:'测试角色'})});
  require(path.join(entry,'main.cjs'))(new Map([['main',pet]]),host);
  await loaded;
  const js=code=>pet.webContents.executeJavaScript(code).catch(e=>{throw Error(code+' '+e.message)});
  await js('window.postMessage({type:"fish-life-settings"},"*")');
  await delay(700);
  await js('sprites.push({pet:{id:"main"},dragState:{active:false},pos:{x:300,y:200},assetRoot:"main",animations:{idle:["待机呼吸休闲"]},playOnce(clip){window.lastClip=clip}});void 0');
  for(let i=0;i<45 && !await js('!!window.fishFeatures?.compatible');i++)await delay(100);
  assert.ok(await js('window.fishFeatures.compatible && window.petBridge && window.fishFeatures.drop'));
  assert.ok(ipcMain.listenerCount('inbox:game-mode')>0);
  assert.ok(ipcMain.listenerCount('inbox:memory-open')>0);
  assert.ok(ipcMain.listenerCount('inbox:library')>0);
  let panel;
  for(let i=0;i<40;i++){
    await delay(100);
    panel=BrowserWindow.getAllWindows().find(w=>w!==pet && w.webContents.getURL().endsWith('life-settings.html'));
    if(panel && !panel.webContents.isLoading())break;
  }
  assert.ok(panel);
  const opts=await panel.webContents.executeJavaScript('window.fishSettings?.options()');
  assert.ok(opts,'settings API must return the active role');
  assert.match(opts.edition,/DSH 组合包 2\.1/);
  await delay(450);
  assert.match(await panel.webContents.executeJavaScript('document.getElementById("scope").textContent'),/DSH 组合包/);
  assert.ok(opts.clips.length>100);assert.equal(opts.lines.headPat,'测试台词');
  for(const key of ['bite','celebrate','qqReply','desktopSweep','desktopPush','desktopScan','windowPeek','magic']){
    assert.ok(opts.clips.includes(opts.resolved[key]),key);
  }
  assert.equal(await panel.webContents.executeJavaScript('fishSettings.options({preview:"歪头偷看"})'),true);
  assert.equal(await js('window.lastClip'),'歪头偷看');
  assert.ok(BrowserWindow.getAllWindows().every(w=>!w.isVisible()));
  assert.ok(fs.existsSync(path.join(data,'memory.sqlite')));
  assert.ok(fs.existsSync(path.join(tmp,'warehouse','照片图片')));
  assert.ok(fs.existsSync(path.join(tmp,'warehouse','视频')));
  return {clips:opts.clips.length,roles:Object.keys(opts.roles).length};
}).then(stats=>finish(0,stats),e=>finish(1,e.stack));
