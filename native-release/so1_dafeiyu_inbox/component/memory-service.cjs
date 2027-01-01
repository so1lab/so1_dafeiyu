'use strict';
const fs=require('node:fs'),path=require('node:path');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {warehouseSearch,warehouseOverview}=require('./memory-search.cjs');
const catalog=require('./action-catalog.json').actions;
const fields=['events','preferences','chat','warehouse','knowledge','graph'];
const artifacts=['memory.sqlite','knowledge.sqlite','experiences.jsonl','life-state.json'];
const snapshotPattern=/^\d{8}T\d{6}Z-[a-f0-9]{8}$/;
const exists=(data,name)=>fs.existsSync(path.join(data,name));

// Persist a decision separately from the normal interaction settings. A false
// value must survive uninstall, restart and a later rediscovery of the database.
function options(data){
  const file=path.join(data,'memory-options.json');
  const old=exists(data,'memory.sqlite')||exists(data,'knowledge.sqlite')||
    (exists(data,'experiences.jsonl') && fs.statSync(path.join(data,'experiences.jsonl')).size>0);
  let saved={};
  if(fs.existsSync(file)){
    saved=JSON.parse(fs.readFileSync(file,'utf8'));
    if(typeof saved?.enabled!=='boolean')throw Error('invalid options');
  }
  return {enabled:saved.enabled??old,legacy:old&&saved.enabled===undefined,
    version:saved.version, ...Object.fromEntries(fields.map(k=>[k,saved[k]!==false]))};
}

function create({data,pets,host,hostReady,warehouse,petId,availableClips,python,version,notify=()=>{}}){
  const folder=path.join(data,'memory-backups'),file=path.join(data,'memory-options.json');
  let prefs={enabled:false},notebook,memory,knowledge,disposed=false,busy=false,error='',generation=0;
  let polling=false,timer;
  const active=()=>!!notebook&&!disposed;
  function list(){
    try{return fs.readdirSync(folder).filter(n=>snapshotPattern.test(n)&&exists(folder,n+'/snapshot.json'))
      .sort((a,b)=>fs.statSync(path.join(folder,b)).mtimeMs-fs.statSync(path.join(folder,a)).mtimeMs);}
    catch{return [];}
  }
  const state=()=>({...prefs,active:active(),busy,error,backups:list(),hasData:artifacts.some(n=>exists(data,n))});
  function write(next){
    const {legacy,...value}=next;
    fs.writeFileSync(file+'.tmp',JSON.stringify(value,null,2));
    fs.renameSync(file+'.tmp',file);prefs=value;
  }
  function stop(){
    generation++;clearInterval(timer);timer=null;
    if(notebook)try{notebook.close();}catch{}
    memory?.close();notebook=memory=knowledge=null;
    notify(false);
  }
  async function archive(action,target=''){
    const {stdout}=await promisify(execFile)(python,['-I','-B','-X','utf8',path.join(__dirname,'memory-backup.py'),data,action,target],
      {windowsHide:true,timeout:60000});
    return stdout.trim();
  }
  async function start(){
    if(!prefs.enabled||disposed)return;
    if(artifacts.some(n=>exists(data,n))&&prefs.version!==version)await archive('upgrade');
    if(disposed)return;
    const database=path.join(data,'memory.sqlite');
    if(fs.existsSync(database) && (fs.lstatSync(database).isSymbolicLink()||fs.statSync(database).size<100))
      throw Error('Incomplete database');
    notebook=require('./pet-memory.cjs')(data);
    for(const p of pets.values())notebook.snapshot(petId(p));
    if(prefs.events)memory=require('./experience.cjs')(data);
    if(prefs.knowledge)knowledge=require('./knowledge.cjs')(data);
    write({...prefs,version});
    notify(prefs.graph);
    if(prefs.chat&&host){
      timer=setInterval(poll,650);timer.unref();void poll();
    }
  }
  function failed(){
    stop();error='记忆未加载。请检查备份、数据库或目录权限。没有清空原始数据。';
  }
  async function change(action='status',patch){
    if(busy||disposed||action==='status')return state();
    busy=true;
    try{
      if(action==='init'){
        prefs=options(data);
        await start();
      }else if(action==='set'){
        if(!patch||!['enabled',...fields].includes(patch.key)||typeof patch.value!=='boolean')throw Error('invalid');
        const next={...prefs,[patch.key]:patch.value};
        if(next.enabled&&active()&&['preferences','warehouse','graph','knowledge','events','chat'].includes(patch.key)){
          generation++;
          if(!next.chat&&timer){void revoke();clearInterval(timer);timer=null;}
          if(!next.events){memory?.close();memory=null;}
          else memory??=require('./experience.cjs')(data);
          if(!next.knowledge)knowledge=null;
          else knowledge??=require('./knowledge.cjs')(data);
          write(next);notify(next.graph);
          if(next.chat&&host&&!timer){timer=setInterval(poll,650);timer.unref();void poll();}
          return {...state(),busy:false};
        }
        void revoke();
        stop();write(next);error='';await start();
      }else if(action==='restore'){
        if(!list().includes(patch))throw Error('invalid');
        void revoke();stop();
        await archive('restore',path.join(folder,patch));
        error='';await start();
      }else if(action==='backup'||action==='export'){
        await archive(action,patch);
      }
    }catch(e){
      if(action==='backup'||action==='export')throw Error('备份失败。请检查数据完整性、磁盘空间和目录权限。');
      failed();
    }finally{busy=false;}
    return state();
  }
  function record(pet,type,details={}){
    try{memory?.record(petId(pet),type,details);}catch{failed();}
  }
  function ingest(pet,fact){
    if(!memory||typeof fact?.petId!=='string'||fact.petId!==petId(pet))return;
    try{memory.append(fact);}catch{failed();}
  }
  const ids=()=>[...pets.values()].filter(p=>!p.isDestroyed()).map(petId).filter(Boolean);
  function memoryPolicy(pet,working=false){
    return prefs.preferences&&notebook?notebook.policy(petId(pet),{working}):{};
  }
  function rememberDecision(pet,episode,action,refs){
    if(memory&&notebook)try{notebook.decide(petId(pet),episode,action,refs);}catch{failed();}
  }
  async function context(id,text){
    if(!active()||!prefs.chat||!ids().includes(id))return '';
    const pieces=[];
    if(prefs.preferences)pieces.push(...notebook.chatContext(id,text).map(x=>x.text));
    if(memory){
      const view=memory.view(id,text);
      const recent=/刚才|刚刚|上次|在做什么|做了什么/.test(text)?view.recent:view.relevant;
      pieces.push(...recent.slice(-4).map(x=>x.text));
    }
    if(id==='main'&&/动作|动画/.test(text)){
      const names=catalog.filter(row=>availableClips.includes(row.name));
      const named=names.filter(row=>text.includes(row.name));
      pieces.push('可用动作 '+(named.length?named:names).map(row=>row.name).join('、'));
    }
    if(knowledge&&id==='main')pieces.push(...knowledge.search(text).map(x=>x.title+' '+x.text));
    if(prefs.warehouse&&id==='main'&&/仓库|收纳|归档|文件放|帮我找/.test(text)){
      const rows=(await warehouse()).files;
      if(Array.isArray(rows))pieces.push(JSON.stringify(/概览|多少|几份/.test(text)?warehouseOverview(rows):
        warehouseSearch(rows,text).slice(0,6).map(x=>[x.name,x.path])));
    }
    return pieces.filter(Boolean).join('\n').slice(0,3500);
  }
  const send=async payload=>JSON.parse((await host('POST','/dsh-pet-7340/so1-recall',JSON.stringify(payload))).body);
  async function revoke(){
    if(!host||!timer)return;
    try{await send({off:true});}catch{}
  }
  async function poll(){
    if(polling||!active()||!prefs.chat||(hostReady&&!hostReady()))return;
    const epoch=generation;polling=true;
    try{
      const {queries=[]}=await send({pets:ids()});
      for(const q of queries){
        if(epoch!==generation)return;
        const text=await context(q.pet,q.text);
        if(epoch===generation)await send({answer:q.id,text});
      }
    }catch{}finally{polling=false;}
  }
  function memoryView(id){
    const ids=[...pets.values()].filter(p=>!p.isDestroyed()).map(petId).filter(Boolean);
    id=ids.includes(id)?id:ids[0];
    if(!id || !notebook)return {ids,available:false};
    const timeline=memory?.timeline(id) || [];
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
    return {ids,id,available:true,now:Date.now(),preferences:prefs.preferences,
      actions:[...byClip.values()],
      timeline:recent.map(({id,at,type,text,details})=>({id,at,type,text,details:{
        episodeId:details.episodeId,runId:details.runId,batch:details.batch,clip:details.clip,name:details.name,line:details.line}})),
      knowledge:id==='main'?knowledge?.outline() || []:[],
      ...notebook.snapshot(id,[...new Set(recent.map(e=>e.details.episodeId).filter(Boolean))])};
  }

  function memoryChange(id,request){
    if(!active()||!prefs.graph||!prefs.preferences||!ids().includes(id))throw Error('偏好记录已关闭');
    if(request.op==='save')notebook.insert(id,request.key,request.value,{evidence:'记忆星图手动设置'});
    else if(request.op==='confirm')notebook.confirm(id,request.id);
    else if(request.op==='forget')notebook.forget(id,request.id);
    else throw Error('不支持的操作');
    return memoryView(id);
  }
  const ready=change('init');
  return {ready,active,change,state,context,record,ingest,memoryPolicy,rememberDecision,memoryChange,
    graph:()=>active()&&prefs.graph,recording:()=>!!memory,
    memoryView(id){
      if(!active()||!prefs.graph)return null;
      const view=memoryView(id);
      if(!prefs.preferences)view.memories=[];
      return view;
    },
    recentDisdain:pet=>!!memory?.timeline(petId(pet)).some(e=>e.type==='activity.started'&&e.details.activity==='disdain_file'&&Date.now()-e.at<1800000),
    dispose(){disposed=true;void revoke();stop();}
  };
}
module.exports={create,options};
