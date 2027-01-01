// Exercise the packaged helper in hidden Electron windows, using a test role and temporary storage.
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const root=path.resolve(process.argv[2]);
const helper=path.join(root,'runtime/electron-helper');
const entry=path.join(helper,'dsh-pet-inbox-v2');
const inherited=process.argv[4];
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
if(inherited)fs.cpSync(inherited,data,{recursive:true});
fs.writeFileSync(path.join(data,'settings.json'),JSON.stringify({
  lifeEnabled:false,lifeAI:false,desktopObserve:false,root:path.join(tmp,'warehouse'),
  interactionProfiles:{main:{flags:{chatPrank:false},lines:{headPat:'测试台词'}}}
}));
const report=process.argv[3];
const finish=(code,msg)=>{fs.writeFileSync(report,JSON.stringify({code,msg}));app.exit(code)};
setTimeout(()=>finish(1,'timeout'),40000);
app.whenReady().then(async()=>{
  app.on('browser-window-created',(_,win)=>{
    win.webContents.on('console-message',e=>{if(e.level==='error')console.error(e.message.slice(0,250))});
    win.webContents.on('preload-error',(_e,_file,error)=>console.error(error.message));
    win.showRequests=0;
    for(const method of ['show','showInactive','moveTop','focus'])win[method]=()=>{if(method==='show')win.showRequests++;};
  });
  const pet=new BrowserWindow({show:false,webPreferences:{preload:path.join(helper,'preload.js'),backgroundThrottling:false}});
  const page=path.join(tmp,'test.html');
  fs.writeFileSync(page,'<meta charset=utf-8><script>const CONFIG={scale:1},sprites=[],VIEW={x:0,y:0,w:1920,h:1080};window.lastClip="";</script>');
  const loaded=pet.loadFile(page);
  const host=async()=>({body:JSON.stringify({ok:true,name:'测试角色'})});
  // Fake only the camera process. Exercise real renderer IPC without opening any device.
  const cp=require('node:child_process'),spawn=cp.spawn;
  const {PassThrough}=require('node:stream');
  const {EventEmitter}=require('node:events');
  const rootHand=path.join(tmp,'SO1','Hand-v1');
  process.env.LOCALAPPDATA=tmp;
  fs.mkdirSync(path.join(rootHand,'env','Scripts'),{recursive:true});
  fs.writeFileSync(path.join(rootHand,'env','Scripts','python.exe'),'');
  fs.writeFileSync(path.join(rootHand,'hand_landmarker.task'),'');
  let source;
  cp.spawn=(file,args,opts)=>{
    if(!args?.some(a=>String(a).endsWith('hand.py')))return spawn(file,args,opts);
    const child=Object.assign(new EventEmitter(),{stdout:new PassThrough(),stdin:new PassThrough(),
      kill(){this.stopped=true;this.stdout.end();}});
    if(args.at(-1)==='list')setTimeout(()=>{
      child.stdout.end(JSON.stringify({devices:[{index:0,name:'test'}]})+'\n');
      child.emit('close',0);
    },30);
    else source=child;
    return child;
  };
  require(path.join(entry,'main.cjs'))(new Map([['main',pet]]),host);
  await loaded;
  const js=code=>pet.webContents.executeJavaScript(code).catch(e=>{throw Error(code+' '+e.message)});
  await js('window.postMessage({type:"fish-life-settings"},"*")');
  await delay(700);
  await js('sprites.push({pet:{id:"main"},dragState:{active:false},pos:{x:300,y:200},assetRoot:"main",animations:{drag:["lift"],idle:["待机呼吸休闲"]},switchTo(){},playIdle(){},handleEnded(){},playOnce(clip){window.lastClip=clip}});void 0');
  for(let i=0;i<45 && !await js('!!window.fishFeatures?.compatible');i++)await delay(100);
  assert.ok(await js('window.fishFeatures.compatible && window.petBridge && window.fishFeatures.drop'));
  assert.ok(ipcMain.listenerCount('inbox:game-mode')>0);
  assert.ok(ipcMain.listenerCount('inbox:memory-open')===1);
  assert.ok(ipcMain.listenerCount('inbox:library')>0);
  let panel;
  for(let i=0;i<40;i++){
    await delay(100);
    panel=BrowserWindow.getAllWindows().find(w=>w!==pet && w.webContents.getURL().endsWith('life-settings.html'));
    if(panel && !panel.webContents.isLoading())break;
  }
  assert.ok(panel);
  const settings=code=>panel.webContents.executeJavaScript(code);
  const mem=()=>settings("fishSettings.memory('status')");
  await settings("document.querySelector('[data-page=memory]').click()");
  await delay(250);
  const initial=await mem();
  assert.equal(initial.active,!!inherited,JSON.stringify(initial));
  assert.equal(await settings("document.getElementById('memory').hidden"),false);
  if(!inherited){
    assert(!fs.existsSync(path.join(data,'memory.sqlite')));
    await settings("document.querySelector('[data-mem=enabled]').click()");
    await delay(350);
  }else assert.equal(initial.backups.length,1);
  assert.equal((await mem()).active,true);
  assert.equal(await js('window.so1MemoryGraph'),true);
  assert.equal(await settings("document.querySelector('[data-mem=enabled]').checked"),true);
  assert.equal(await settings("document.getElementById('openGraph').disabled"),false);
  assert.equal(await settings("document.getElementById('memory').scrollWidth<=document.getElementById('memory').clientWidth+1"),true);
  await settings("document.getElementById('openGraph').click()");
  let graph;
  for(let i=0;i<40;i++){
    await delay(80);
    graph=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('memory.html'));
    if(graph&&!graph.webContents.isLoading())break;
  }
  assert.ok(graph);
  const view=await graph.webContents.executeJavaScript("fishNotebook.view('main')");
  assert.equal(view.available,true);
  await delay(200);
  assert.ok(await graph.webContents.executeJavaScript("document.getElementById('graphCount').textContent.length>0"),'star map must render');
  if(process.env.SO1_TEST_SHOTS){
    for(const [name,win] of [['graph',graph],['settings',panel]]){
      win.webContents.invalidate();await delay(180);
      fs.writeFileSync(path.join(process.env.SO1_TEST_SHOTS,name+'.png'),(await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})).toPNG());
    }
  }
  if(inherited)assert.ok(view.memories.some(r=>r.value==='SO1-upgrade-test'));
  if(inherited){
    assert.equal(view.knowledge[0].sections['demo.md'][0].title,'示例章节');
    assert.ok(view.timeline.some(x=>x.id==='sample'));
    const other=await graph.webContents.executeJavaScript("fishNotebook.view('main')");
    assert.ok(other.memories.every(r=>r.value!=='other-test'));
  }
  assert.ok(view.actions.length>0);
  await graph.webContents.executeJavaScript("fishNotebook.change('main',{op:'save',key:'note',value:'offline test'})");
  const disabled=await settings("fishSettings.memory('set',{key:'enabled',value:false})");
  assert.equal(disabled.active,false);
  assert.equal(await js('window.so1MemoryGraph'),false);
  assert.equal(require(path.join(entry,'memory-service.cjs')).options(data).enabled,false);
  assert.ok(fs.existsSync(path.join(data,'memory.sqlite')));
  await settings("document.querySelector('[data-page=games]').click()");
  const opts=await panel.webContents.executeJavaScript('window.fishSettings?.options()');
  assert.ok(opts,'settings API must return the active role');
  assert.equal(await panel.webContents.executeJavaScript('typeof window.fishSettings.persona'), 'undefined');
  assert.equal(await panel.webContents.executeJavaScript('document.getElementById("persona")===null'), true);
  assert.match(opts.edition,/DSH 组合包 2\.2/);
  await delay(450);
  assert.match(await panel.webContents.executeJavaScript('document.getElementById("scope").textContent'),/DSH 组合包/);
  assert.ok(opts.clips.length>100);assert.equal(opts.lines.headPat,'测试台词');
  for(const key of ['bite','celebrate','qqReply','desktopSweep','desktopPush','desktopScan','windowPeek','magic']){
    assert.ok(opts.clips.includes(opts.resolved[key]),key);
  }
  assert.equal(await panel.webContents.executeJavaScript('fishSettings.options({preview:"歪头偷看"})'),true);
  assert.equal(await js('window.lastClip'),'歪头偷看');
  assert.ok(ipcMain.listenerCount('inbox:hands')>0);
  await js('window.postMessage({type:"fish-hands"},"*")');
  let hands;
  for(let i=0;i<40;i++){
    await delay(100);
    hands=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('hand-panel.html'));
    if(hands && !hands.webContents.isLoading())break;
  }
  assert.ok(hands);
  assert.ok(hands.showRequests>0,'first click must request display');
  const shows=hands.showRequests;
  await js('window.postMessage({type:"fish-hands"},"*")');
  for(let n=0;n<20&&hands.showRequests===shows;n++)await delay(50);
  assert.ok(hands.showRequests>shows,'second click must raise hidden panel');
  assert.ok(await hands.webContents.executeJavaScript("typeof hand.send==='function'&&!!document.querySelector('#toggle')"));
  const {screen}=require('electron');
  const a=screen.getDisplayMatching(pet.getBounds()).workArea;
  await js('Object.assign(sprites[0],{hit:{getBoundingClientRect:()=>({x:20,y:20,width:100,height:120})},hitRect:{x:0,y:0,w:120,h:150},pos:{x:'+ (a.x+a.width/2-60) +',y:'+ (a.y+a.height/2-50) +'},stopMove(){},stopThrow(){},switchTo(n){window.lastClip=n},throwWith(){window.thrown=true},sendBounds(){},size:120,winH:150,halfW:60,halfH:75});void 0');
  const visible=pet.isVisible;pet.isVisible=()=>true;
  const ui=code=>hands.webContents.executeJavaScript(code);
  for(let i=0;i<30&&!await ui('document.querySelector("select").options.length');i++)await delay(60);
  assert.equal(await ui('document.querySelector("select").options.length'),1);
  await ui('document.querySelector("#toggle").click()');
  for(let i=0;i<40&&!source;i++)await delay(60);
  assert.ok(source,'camera subprocess did not start');
  async function frames(n,patch){
    for(let i=0;i<n;i++){
      source.stdout.write(JSON.stringify({state:'hand',px:.5,py:.5,gap:.96,middleGap:.92,at:Date.now(),...patch})+'\n');
      await delay(40);
    }
  }
  const firstWorker=source;
  hands.close();await delay(130);
  assert.ok(hands.isDestroyed()&&!firstWorker.stopped);
  // Gesture recognition and the ring must keep working with no control window.
  await frames(16,{spread:true,openPalm:true});
  const ring=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('hand-ring.html'));
  assert.ok(ring&&ring.getParentWindow()===pet&&ring.isAlwaysOnTop());
  assert.equal(ring.isFocusable(),false);
  await frames(7,{gap:.22});
  assert.equal(await js('window.lastClip'),'lift');
  assert.equal(await js('sprites[0].fishTaskGuard.tokens.size'),1);
  await frames(13,{});
  await frames(6,{middleGap:.19,cocked:true});
  await frames(4,{});
  assert.equal(await js('window.thrown'),true);
  await js('window.postMessage({type:"fish-hands"},"*")');
  for(let i=0;i<40;i++){
    await delay(60);
    hands=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('hand-panel.html'));
    if(hands&&!hands.webContents.isLoading()&&await ui('document.querySelector("#toggle")?.textContent==="停止识别"'))break;
  }
  assert.equal(await ui('document.querySelector("#toggle").textContent'),'停止识别');
  assert.equal(await ui('document.querySelector("select").value'),'0');
  assert.equal(source,firstWorker);
  assert.ok(!source.stopped);
  await ui('document.querySelector("#toggle").click()');
  await delay(150);
  assert.ok(source.stopped&&ring.isDestroyed());
  assert.equal(await ui('document.querySelector("#toggle").textContent'),'开启摄像头');
  await ui('document.querySelector("#toggle").click()');
  for(let i=0;i<40&&source===firstWorker;i++)await delay(60);
  assert.notEqual(source,firstWorker);
  hands.close();await delay(120);
  assert.ok(!source.stopped);
  // Use a real packaged VP9 video with the simulated camera, including a loop seek.
  const liftUrl=require('node:url').pathToFileURL(path.join(root,'assets/webm/被提起来.webm')).href;
  await js(`Object.assign(sprites[0],{front:0,videoA:document.createElement("video"),videoB:document.createElement("video"),
    switchTo(name){this.anim=name;const v=this.videoB;v.muted=true;v.src=${JSON.stringify(liftUrl)};v.play();this.front=1;}});void 0`);
  await frames(16,{spread:true,openPalm:true});
  await frames(15,{gap:.22});
  assert.equal(await js('sprites[0].anim'),'被提起来');
  assert.equal(await js('sprites[0].videoB.duration'),7);
  await js('sprites[0].videoB.currentTime=5.2');
  await frames(8,{gap:.22});
  assert.ok(await js('sprites[0].videoB.currentTime<4.5'));
  await frames(7,{});
  assert.ok(await js('sprites[0].videoB.currentTime>=5'));
  // Landing uses the video clock, with a 2.3 s wall-clock fallback under load.
  for(let i=0;i<65&&await js('sprites[0].fishTaskGuard.tokens.size');i++)await frames(1,{});
  assert.equal(await js('sprites[0].fishTaskGuard.tokens.size'),0);
  // The hand remained visible during landing. A new open-palm wake must not be needed.
  await js('window.thrown=false; sprites[0].assetRoot="fallback";void 0');
  await frames(7,{middleGap:.20,cocked:true});
  await frames(4,{middleGap:.63,fired:true});
  assert.equal(await js('window.thrown'),true);
  require('electron').powerMonitor.emit('lock-screen');
  await delay(120);
  assert.ok(source.stopped);
  assert.equal(await js('sprites[0].fishTaskGuard.tokens.size'),0);
  // Use the real 0.4.15 player and actual WebM decoding, without moving the user's desktop.
  require('electron').powerMonitor.emit('unlock-screen');
  const assetBase=require('node:url').pathToFileURL(path.join(root,'assets/webm')+path.sep).href;
  await js(`(()=>{
    class PetSprite {}
    const S={petTransform:()=>''};
    `+fs.readFileSync(path.join(helper,'sprite/playback.js'),'utf8')+`
    const s=sprites[0]=Object.assign(new PetSprite(),{
      assetBase:`+JSON.stringify(assetBase)+`,assetRoot:'main',pet:{id:'main'},dragState:{active:false},
      animations:{idle:['歪头偷看']},pos:{x:100,y:200},halfW:60,halfH:75,front:0,gen:0,
      videoA:document.createElement('video'),videoB:document.createElement('video'),
      sendBounds(x,y){this.pos={x,y}},stopMove(){},stopThrow(){},
      showWhisper(text){this.line=text;this.whisperTimer=1},clearWhisper(){this.line=null}
    });
  })()`);
  await settings("document.querySelector('[data-page=api]').click()");
  assert.equal((await settings("fishSettings.api('status')")).enabled,false);
  assert.equal((await settings("fishSettings.api('enable')")).enabled,true);
  const {safeStorage}=require('electron');
  const readKey=()=>safeStorage.decryptString(Buffer.from(JSON.parse(fs.readFileSync(path.join(data,'settings.json'))).apiKeyEncrypted,'base64'));
  const key=readKey();
  async function request(route,body,code=body?202:200){
    const r=await fetch('http://127.0.0.1:18990/'+route,{method:body?'POST':'GET',
      headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
    assert.equal(r.status,code,route+' HTTP '+r.status);
    return r.json();
  }
  assert.ok((await request('actions')).actions.includes('歪头偷看.webm'));
  await request('play',{animation:'歪头偷看.webm',loop:true});
  for(let i=0;i<60&&!await js('sprites[0].videoB.currentTime>0');i++)await delay(50);
  assert.ok(await js('sprites[0].videoB.currentTime>0 && sprites[0].videoB.loop'));
  await request('move',{x:0.5,y:0.5,durationMs:150,priority:1});
  for(let i=0;i<60&&(await request('status')).active;i++)await delay(50);
  assert.equal((await request('status')).recent[0].result,'completed');
  assert.equal(await js('sprites[0].pos.x'),900);
  assert.equal((await request('status')).recent[1].result,'interrupted');
  await request('play',{animation:'歪头偷看'});
  for(let i=0;i<60 && !await js('sprites[0].so1Api && !sprites[0].pending && ![sprites[0].videoA,sprites[0].videoB][sprites[0].front].loop');i++)await delay(50);
  await js('(()=>{const s=sprites[0],el=s.front===0?s.videoA:s.videoB;el.currentTime=el.duration-0.12})()');
  for(let i=0;i<40&&(await request('status')).active;i++)await delay(50);
  assert.equal((await request('status')).recent[0].result,'completed');
  assert.equal((await request('status')).active,null,await js('(()=>{const s=sprites[0],v=s.front===0?s.videoA:s.videoB;return JSON.stringify([s.front,s.anim,v.duration,v.currentTime,v.ended,v.loop,s.pending,s.gen])})()'));
  await request('say',{text:'测试气泡'});
  await delay(100);
  assert.equal(await js('sprites[0].line'),'测试气泡');
  await request('stop',{},200);
  await delay(100);
  assert.equal(await js('sprites[0].fishTaskGuard.tokens.size'),0);
  assert.equal(await js('sprites[0].line'),null);
  await settings("fishSettings.api('rotate')");
  assert.ok(readKey()!==key);
  await request('status',null,401);
  assert.equal((await settings("fishSettings.api('disable')")).enabled,false);
  cp.spawn=spawn;pet.isVisible=visible;
  assert.ok(BrowserWindow.getAllWindows().every(w=>!w.isVisible()));
  assert.ok(fs.existsSync(path.join(data,'memory.sqlite')));
  assert.ok(fs.existsSync(path.join(tmp,'warehouse','照片图片')));
  assert.ok(fs.existsSync(path.join(tmp,'warehouse','视频')));
  return {clips:opts.clips.length,roles:Object.keys(opts.roles).length};
}).then(stats=>finish(0,stats),e=>finish(1,e.stack));
