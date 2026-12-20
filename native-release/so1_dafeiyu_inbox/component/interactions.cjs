'use strict';
const defaults=require('./actions.json');
const reactionRoles={
  mouseGreeting:['停留招手','点击回应-元气挥手'],
  headPat:['摸摸头','点击回应-挠痒咯咯笑'],
  windowPeek:['窗口探头','歪头偷看']
};
const reactionKeys=Object.keys(reactionRoles);
const shortLine=value=>typeof value==='string'
  ?Array.from(value.replace(/\s+/gu,' ').trim()).slice(0,40).join(''):'';
const roles={
  ...reactionRoles,
  ready:['等待投喂','啊呜等投喂'],bite:['吞下文件','啊呜吞件'],walk:['送件行走'],place:['放入文件'],celebrate:['完成邀功'],
  desktopDiscover:['发现目标'],desktopWalk:['靠近目标'],desktopPeek:['查看文件'],desktopReaction:['看完反应'],
  desktopPush:['推图标'],desktopSweep:['扫尾巴'],desktopScan:['扫描桌面'],magic:['施法'],qqReply:['回复 QQ'],
  idle:['回到待机'],think:['思考','工作状态-思考冒泡'],sleeves:['准备','点击回应-元气挥手'],rest:['休息','工作状态-垂头叹气冒汗']
};
const kinds={bite:'receive',walk:'walk',place:'place',celebrate:'celebrate',desktopDiscover:'discover_file',
  desktopWalk:'approach_file',desktopPeek:'peek_file',desktopReaction:'disdain_file',desktopPush:'push_icon',
  desktopSweep:'sweep_icon',desktopScan:'scan_icons',magic:'magic',qqReply:'qq_reply'};
const features={mouseGreeting:true,headPat:true,windowPeek:true,reactionSpeech:true,
  drop:true,tidy:true,prank:true,chatPrank:false,qq:true,doubleClick:true};
const sessions=new WeakMap();
const actionsFor=pet=>sessions.get(pet)?.actions || defaults;
const allows=(pet,key)=>sessions.get(pet)?.flags?.[key] ?? features[key];
function resolve(profile,clips,classic,idle){
  const choices=new Set(clips);
  const actions={...defaults};
  const fallback=choices.has(idle)?idle:clips[0];
  for(const [key,[,alias]] of Object.entries(roles)){
    const original=defaults[key]?.clip || alias;
    const mapped=profile.mapping?.[key];
    // 缺少轻互动素材时留空，避免每次碰到鼠标就重启自定义角色的待机动作。
    const missing=Object.hasOwn(reactionRoles,key)?'':fallback;
    const clip=choices.has(mapped)?mapped:classic && choices.has(original)?original:missing;
    actions[key]={...defaults[key],clip};
  }
  return actions;
}
// A role changes only the plugin's action arguments. Native playback stays untouched.
function create(pets,config,save,installed){
  const profiles=config.interactionProfiles ||= {};
  const profile=id=>Object.hasOwn(profiles,id)?profiles[id]:{};
  function sync(id){
    const pet=pets.get(id),state=sessions.get(pet);
    if(!state || pet.isDestroyed())return;
    const current=profile(id);
    state.actions=resolve(current,state.clips,state.classic,state.idle);
    // An idle fallback can represent several roles. Do not invent an event in that case.
    const events=Object.create(null);
    for(const [k,type] of Object.entries(kinds)){
      const clip=state.actions[k].clip;
      if(clip && clip!==state.actions.idle.clip)events[clip]=Object.hasOwn(events,clip)?null:type;
    }
    state.flags={...features,...current.flags};
    if(!state.clips.length)state.flags.drop=false;
    const reactions={classic:state.classic};
    for(const key of reactionKeys){
      reactions[key]={clip:state.actions[key].clip,line:shortLine(current.lines?.[key])};
    }
    pet.webContents.send('inbox:features',state.flags);
    const options={...state.flags,events,reactions,compatible:!!state.clips.length};
    void pet.webContents.executeJavaScript('window.fishFeatures='+JSON.stringify(options)+';void 0').catch(()=>{});
  }
  for(const [id,pet] of pets){
    let generation=0;
    const load=async()=>{
      const current=++generation;
      try{
        const info=await pet.webContents.executeJavaScript('('+async function(){
          // did-finish-load 只表示页面已加载。宿主还要异步读取配置，失败会在 5 秒后重试。
          const sprite=()=>typeof sprites==='undefined'?null:sprites[0];
          for(let i=0;i<120 && !sprite()?.animations;i++){
            await new Promise(resolve=>setTimeout(resolve,100));
          }
          const s=sprite(),names=new Set();
          if(!s?.animations)return null;
          function collect(v){
            if(typeof v==='string' && v && !/[\\/:]/.test(v))names.add(v);
            else if(Array.isArray(v))v.forEach(collect);
            else if(v && typeof v==='object')for(const [k,x] of Object.entries(v))if(k!=='id')collect(x);
          }
          collect(s.animations);
          return {classic:s.assetRoot==='main',idle:s.animations.idle?.[0],clips:[...names]};
        }.toString()+')()');
        if(current!==generation || pet.isDestroyed())return;
        if(!info)throw Error('等待桌宠角色加载超时');
        sessions.set(pet,{...info,clips:info.classic?installed:info.clips});
        sync(id);
      }catch(error){
        if(current===generation && !pet.isDestroyed())console.warn('[fun] 动作列表暂不可用',error.message);
      }
    };
    pet.webContents.on('did-finish-load',load);
    if(!pet.webContents.isLoadingMainFrame())void load();
  }
  function update(id,patch){
    const pet=pets.get(id),state=sessions.get(pet);
    if(!state)return null;
    const current=profile(id);
    if(patch){
      const next={...current};
      if(patch.flags){
        next.flags={...current.flags};
        for(const key of Object.keys(features))if(typeof patch.flags[key]==='boolean')next.flags[key]=patch.flags[key];
      }
      if(patch.mapping){
        next.mapping={...current.mapping};
        for(const key of Object.keys(roles)){
          if(!Object.hasOwn(patch.mapping,key))continue;
          const clip=patch.mapping[key];
          if(clip && !state.clips.includes(clip))throw Error('动作不存在');
          if(clip)next.mapping[key]=clip;else delete next.mapping[key];
        }
      }
      if(patch.lines){
        next.lines={...current.lines};
        for(const key of reactionKeys){
          if(typeof patch.lines[key]!=='string')continue;
          const line=shortLine(patch.lines[key]);
          if(line)next.lines[key]=line;else delete next.lines[key];
        }
      }
      if(typeof patch.prompt==='string')next.prompt=patch.prompt.trim().slice(0,1200);
      Object.defineProperty(profiles,id,{value:next,enumerable:true,configurable:true});
      try{save();}catch(error){Object.defineProperty(profiles,id,{value:current});throw error;}
      sync(id);
    }
    const automatic=resolve({},state.clips,state.classic,state.idle);
    return {automatic:Object.fromEntries(Object.keys(roles).map(k=>[k,automatic[k].clip])),...profile(id),flags:state.flags,roles,reactionKeys,clips:state.clips,classic:state.classic,
      resolved:Object.fromEntries(Object.keys(roles).map(k=>[k,state.actions[k].clip]))};
  }
  return {update,style:id=>profile(id).prompt || ''};
}
module.exports={create,actionsFor,resolve,allows,roles};
