const { app, shell, dialog, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const readline = require('node:readline');

module.exports = function startInbox(pets,host,hostReady) {
  const data = path.join(app.getPath('userData'), 'file-inbox');
  fs.mkdirSync(data, { recursive: true });
  const settings = path.join(data, 'settings.json');
  let config = {};
  try { config = JSON.parse(fs.readFileSync(settings, 'utf8')); } catch {}
  const save = () => {fs.writeFileSync(settings+'.tmp',JSON.stringify(config));fs.renameSync(settings+'.tmp',settings);};
  const {create,actionsFor,allows}=require('./interactions.cjs');
  // Apply only missing defaults. Explicit opt-outs survive upgrades.
  config.lifeEnabled ??= true;
  config.desktopObserve ??= true;
  config.lifeAI ??= true;
  const clips=fs.readdirSync(path.resolve(require('./asset-base.cjs'),'.')).filter(n=>n.endsWith('.webm')).map(n=>n.slice(0,-5)).sort((a,b)=>a.localeCompare(b,'zh-CN'));
  const interactions=create(pets,config,save,clips);
  const life = require('./life.cjs')({pets,data,config,save,host,hostReady,warehouse:()=>runWorker({action:'warehouse_memory'},root())});
  const docs=app.getPath('documents');
  const oldDefault=path.join(docs,'桌宠收纳箱');
  const custom=config.root && path.resolve(config.root)!==path.resolve(oldDefault);
  const desired=custom?config.root:path.join(docs,'大肥鱼仓库');
  const python=JSON.parse(fs.readFileSync(path.join(__dirname,'runtime.json'),'utf8')).python;
  const initialized=require('node:child_process').spawnSync(python,['-X','utf8',path.join(__dirname,'warehouse.py'),desired,custom?desired:oldDefault,data],
    {encoding:'utf8',windowsHide:true});
  if(initialized.status!==0){dialog.showErrorBox('大肥鱼仓库初始化失败',initialized.stderr || String(initialized.error));return;}
  const warehousePath=JSON.parse(initialized.stdout);
  const root=()=>warehousePath;
  function say(message) {
    for (const pet of pets.values()) {
      if (!pet.isDestroyed()) pet.webContents.send('inbox:parcel',{message});
    }
  }
  // 所有移动和撤销按投放顺序执行，防止两个批次同时占用同一目标文件名。
  let tail = Promise.resolve();
  let pending = 0;
  let databaseTail=Promise.resolve(), animationTail=Promise.resolve();
  function worker(req,target){
    const result=databaseTail.then(()=>runWorker(req,target));
    databaseTail=result.catch(()=>{});
    return result;
  }
  function runWorker(req, target) {
    return new Promise((resolve,reject) => {
      const python = JSON.parse(fs.readFileSync(path.join(__dirname,'runtime.json'))).python;
      const child = spawn(python,['-X','utf8',path.join(__dirname,'worker.py'),target,path.join(data,'history.sqlite')],
        {windowsHide:true,stdio:['pipe','pipe','pipe']});
      const timer=['sample','desktop_excerpt','warehouse_memory'].includes(req.action)?setTimeout(()=>child.kill(),3500):null;
      let result, errorText = '';
      child.on('error',reject);
      child.stdin.on('error',reject);
      child.stderr.on('data', d => {errorText = (errorText + d).slice(-400);});
      readline.createInterface({input:child.stdout}).on('line', line => {
        try {const event=JSON.parse(line); if(event.progress) say(event.progress); else result=event;} catch {}
      });
      child.on('close',code => {
        clearTimeout(timer);
        if(code===0 && result)resolve(result);
        else reject(Error(errorText || 'Python 工作进程未完成'));
      });
      child.stdin.end(JSON.stringify(req));
    });
  }
  const dialogue=require('./analyze.cjs').desktopDialogue(req=>runWorker(req,root()),host);
  life.attachDesktop(require('./desktop-visit.cjs')({pets,life,config,save,dialogue}));
  const receipts=new WeakMap(), failures=new WeakMap(), walking=new WeakSet();
  const mouthHolds = new WeakMap(), presenting = new WeakMap();
  const poses = require('./feed-pose.cjs')({pets,host,actionsFor});
  const senderPet=e=>[...pets.values()].find(p=>!p.isDestroyed() && p.webContents===e.sender && e.senderFrame===e.sender.mainFrame);
  const showRecommendation=require('./feed.cjs')(pets,process.platform==='win32');
  ipcMain.on('inbox:feed-recommendation',e=>{if(senderPet(e))showRecommendation();});
  const occupied=pet=>pending>0 || walking.has(pet) || presenting.has(pet) || mouthHolds.has(pet);
  if(process.platform==='win32')require('./hand-main.cjs')({
    senderPet,python,busy:pet=>occupied(pet)||game.active(pet)||tidy.running(pet)
  });
  const game=require('./game-mode.cjs')({life,senderPet,busy:pet=>occupied(pet)||tidy.running(pet)});
  const tidy=require('./desktop-tidy.cjs')({data,life,pets,senderPet,host,
    busy:pet=>occupied(pet)||game.active(pet),reduced:()=>config.reduced===true});
  if(process.platform==='win32'){
    const {classifyMischiefChat}=require('./desktop-chat-mischief.cjs');
    ipcMain.on('inbox:chat-mischief',(event,text)=>{
      const pet=senderPet(event);
      if(!pet || pet!==pets.get('main'))return;
      if(!allows(pet,'prank') || !allows(pet,'chatPrank'))return;
      const reaction=classifyMischiefChat(text);
      if(reaction)tidy.fromChat(pet,reaction);
    });
    const stopQQDesktop=require('./qq-desktop-command.cjs')(data,report=>tidy.fromQQ(pets.get('main'),report));
    app.once('before-quit',stopQQDesktop);
  }
  life.memoryPanel=require('./memory-panel.cjs')({life,senderPet,warehouse:()=>runWorker({action:'warehouse_memory'},root())});
  const api=require('./api-settings.cjs')({app,config,save,pets,life,interactions,
    safeStorage:require('electron').safeStorage,clipboard:require('electron').clipboard,
    busy:p=>occupied(p)||game.active(p)||tidy.running(p)});
  require('./life-settings.cjs')({life,senderPet,pets,host,interactions,api,config,save,showRecommendation,
    busy:p=>occupied(p)||game.active(p)||tidy.running(p)});
  ipcMain.on('inbox:life-fact',(e,fact)=>{const pet=senderPet(e);if(pet)try{life.ingest(pet,fact);}catch(err){console.warn('[fish-life] 经历未能写盘',err.message);}});
  // 悬停只处理预览。真正的吞件由 inbox:auto 校验路径、进入 queue 后发起。
  ipcMain.on('inbox:mouth-pose',(e,stage)=>{
    const pet=senderPet(e);
    if(!pet || walking.has(pet) || presenting.has(pet) || !allows(pet,'drop'))return;
    if(stage!=='ready' && stage!=='leave')return;
    mouthHolds.get(pet)?.();
    if(stage==='ready'){
      tidy.interrupt(pet);
      const release=life.acquire(pet);
      const end=()=>{
        clearTimeout(timer);
        mouthHolds.delete(pet);
        release();
      };
      const timer=setTimeout(end,15000);
      mouthHolds.set(pet,end);
    }
    if(!config.reduced)void poses.preview(pet,stage);
  });
  function arrived(pet,group){
    const receipt={group,taken:false,expires:Date.now()+3200};
    receipts.set(pet,receipt);
    pet.webContents.send('inbox:arrived','已放进「'+path.basename(group.folder)+'」');
    return receipt;
  }
  ipcMain.on('inbox:receipt-action',async(e,action)=>{
    const pet=senderPet(e);if(!pet)return;
    try{
      if(action==='retry'){
        const paths=failures.get(pet);failures.delete(pet);
        if(paths?.length)queue({action:'drop',paths},pet);
        return;
      }
      const token=receipts.get(pet);
      if(!token || Date.now()>token.expires || !['open','adjust'].includes(action))return;
      token.taken=true;receipts.delete(pet);
      const group=token.group;
      if(action==='open'){
        if(group.count>1){await shell.openPath(group.folder);return;}
        const f=path.join(group.folder,group.name);
        if(/\.(pdf|docx?|xlsx?|pptx?|txt|md|csv|png|jpe?g|webp|heic|gif|bmp|mp[34]|m4a|mov|wav|flac)$/i.test(f)){
          const err=await shell.openPath(f);if(err)throw Error(err);
        }else shell.showItemInFolder(f);
      }else if(group.ids?.length){
        const choice=await dialog.showOpenDialog(pet,{title:'改放到仓库中的文件夹',defaultPath:root(),properties:['openDirectory','createDirectory']});
        if(!choice.canceled)for(const id of group.ids)await queue({action:'adjust',id,folder:choice.filePaths[0]},pet);
      }else library.show();
    }catch(err){say(err.message);}
  });
  async function performArchive(pet,groups,allFiled,journey={}) {
    let done=false;
    try{done=await require('./archive.cjs')(pet,groups,arrived,allFiled,journey);}
    finally{life.record(pet,done===true?'task.delivery_completed':'task.delivery_interrupted',{batch:journey.batch});}
  }
  function animate(pet,groups,allFiled=true,batch){
    pet=pet || pets.values().next().value;
    const releaseLife=life.acquire(pet);
    animationTail=animationTail.then(async()=>{
      if(!pet || pet.isDestroyed())return;
      walking.add(pet);
      try{await performArchive(pet,groups,allFiled,{batch});}finally{walking.delete(pet);}
    })
      .catch(e=>console.warn('[inbox] 动画中断',e.message)).finally(releaseLife);
    return animationTail;
  }
  function queue(req,pet) {
    tidy.interrupt(pet);
    const batchId=req.action==='drop'?require('node:crypto').randomUUID():null;
    if(req.action==='drop'){life.record(pet,'user.fed',{count:new Set(req.paths).size,batch:batchId});life.record(pet,'task.queued',{batch:batchId});}
    if(req.action==='undo')life.record(pet,'user.undo');
    const releaseLife=life.acquire(pet);
    if(pet)mouthHolds.get(pet)?.();
    const target = root();
    let finishJourney, job;
    if(req.action==='drop' && !config.reduced && pet && !pet.isDestroyed() && pet.isVisible()){
      const ticket=poses.begin(pet);
      const destination=new Promise(resolve=>{finishJourney=resolve;});
      const archive=require('./archive.cjs');
      // 文件处理队列独立推进。每批从吞件到送达只占用一次演出队列，
      // 后一批不会在前一批起床、吞件或跑动时抢先换掉视频。
      animationTail=animationTail.then(async()=>{
        if(pet.isDestroyed() || !pet.isVisible())return;
        const opened=new Set();
        const locator=archive.prepareLocator(pet,target);
        try{
          if(!await ticket.bite())return;
          const batch=await destination;
          if(!batch.groups.length || !await ticket.canDeliver())return;
          walking.add(pet);
          await performArchive(pet,batch.groups,batch.complete,{locator,opened,batch:batchId});
        }finally{
          walking.delete(pet);
          locator.cancel();
          if(opened.size){
            const batch=await destination;
            if(batch.groups.length)await archive.closeOpened(batch.groups[0].folder,opened);
          }
        }
      }).catch(e=>console.warn('[inbox] 动画中断',e.message));
      job=animationTail;
      presenting.set(pet,job);
      void job.then(()=>{if(presenting.get(pet)===job)presenting.delete(pet);});
    }
    pending++;
    if(pending > 1) say('已排队 · ' + pending + ' 项任务');
    tail = tail.then(async () => {
      let result;
      if(req.action==='drop'){
        const batch=batchId,groups=new Map();life.record(pet,'task.started',{batch});
        const paths=[...new Set(req.paths)];
        let done=0,success=0;
        const failed=[];
        const notice=setTimeout(()=>say('正在辨认 · '+paths.length+' 份文件'),1000);
        try{
          for await(const {file,sample,plan} of require('./analyze.cjs')(paths,target,worker,host)){
            const one={action:'drop',paths:[file],batch,sample,plans:plan?{[file]:plan}:{}};
            try{result=await worker(one,target);}
            catch(error){
              console.warn('[inbox] 单文件处理失败',error.message);
              result={message:'有文件未能收纳，请核对原位置'};
            }
            if(result.deliveries?.length)life.record(pet,'task.file_filed',{batch,count:result.deliveries.reduce((n,g)=>n+g.count,0),
              folders:result.deliveries.map(g=>path.basename(g.folder))});
            if(!result.deliveries?.length && fs.existsSync(file))failed.push(file);
            for(const group of result.deliveries || []){
              success+=group.count;
              if(groups.has(group.folder)){const prior=groups.get(group.folder);prior.count+=group.count;prior.ids.push(...group.ids);}
              else groups.set(group.folder,group);
            }
            say('已处理 '+(++done)+'/'+paths.length+' · 已归档 '+success);
            library.refresh();
          }
        }finally{clearTimeout(notice);}
        if(success>0)life.complete(pet,{count:success,batch,folders:[...groups.keys()].map(p=>path.basename(p))});
        if(success<paths.length)life.record(pet,'task.failed',{count:paths.length-success,batch});
        if(paths.length>1)result={message:'已归档 '+success+'/'+paths.length+' 项'};
        if(groups.size && !config.reduced){
          const first=[...groups.values()][0];
          if(paths.length===1)result.message=result.message+'，放进「'+path.basename(first.folder)+'」';
          else result.message='收好 '+success+' 份，分送 '+groups.size+' 个文件夹';
          if(paths.length===1)first.description=result.message;
          finishJourney?.({groups:[...groups.values()],complete:success===paths.length});
        }
        if(failed.length && pet && !pet.isDestroyed()){
          failures.set(pet,failed);result.message=failed.length+' 份未能收纳，请核对原位置';
          pet.webContents.send('inbox:returned',{label:path.basename(failed[0]),message:result.message});
        }
      }else {
        result=await worker(req,target);
        if(req.action==='adjust' && result?.message==='分类已调整')life.record(pet,'user.corrected',{count:1,folders:[path.basename(req.folder)]});
      }
      if (result.rows) {
        const content = result.rows.map(([src,dst,status,reason]) => [status,src,dst,reason].filter(Boolean).join('\n')).join('\n\n');
        const file = path.join(data,'最近收纳记录.txt');
        fs.writeFileSync(file,'\ufeff'+(content || '还没有投放记录。'));
        const err = await shell.openPath(file); if(err) throw Error(err);
      } else say(result.message);
      library.refresh();
      return result;
    }).catch(e => {say('操作失败 · 请查看提示'); dialog.showErrorBox('桌宠收纳箱',e.message);})
      .finally(() => {
        pending--;
        // 无论归档失败还是精简动画，都要释放等待。唤醒失败不会触发备用送件。
        finishJourney?.({groups:[],complete:false});
        // 只等本批，不延长到另一只宠物后来排入的任务。
        if(job)void job.then(releaseLife,releaseLife);
        else releaseLife();
      });
    return tail;
  }
  async function openRoot() {
    try { fs.mkdirSync(root(),{recursive:true}); const err=await shell.openPath(root()); if(err) throw Error(err); }
    catch(e) { dialog.showErrorBox('打开收纳目录失败',e.message); }
  }
  const library=require('./library.cjs')({pets,worker,root,queue,life});
  const settingsMenu = win => [
    {label:'自主生活',type:'checkbox',checked:config.lifeEnabled!==false,click:item=>life.settings({enabled:item.checked})},
    {label:'安静陪伴',type:'checkbox',checked:!!config.lifeQuiet,click:item=>life.settings({quiet:item.checked})},
    {label:'问大肥鱼找文件',click:()=>library.show()},
    {label:'打开收纳目录',click:openRoot},
    {label:'精简搬运动画',type:'checkbox',checked:!!config.reduced,click:item=>{config.reduced=item.checked;save();}},
    {label:'最近收纳记录',click:()=>queue({action:'history'})},
    {label:'撤销最近一批',enabled:pending===0,click:()=>queue({action:'undo'})},
    {type:'separator'},
  ];
  require('./courier.cjs')({pets,config,save,queue,settingsMenu,root,animate});
};
