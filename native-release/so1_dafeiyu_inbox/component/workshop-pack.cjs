'use strict';
const {compile,actionKey}=require('./timeline.cjs');
const {clean,stepTime}=require('./workshop.cjs');
const fs=require('node:fs/promises');
const format='so1-workshop',limit=65536;
function fail(code){throw Error(code);}
function keys(obj,allowed){
  if(!obj||Array.isArray(obj)||typeof obj!=='object'||Object.keys(obj).some(k=>!allowed.includes(k)))fail('invalid_pack');
}
// Use the same compiler as playback, but never reserve a task or start the renderer.
function inspect(sequence,driver){
  if(!Array.isArray(sequence)||!sequence.length||sequence.length>20)fail('invalid_sequence');
  const roles=driver.roles(),clips=driver.clips(),sources=driver.sources?.()||{};
  const bytes=Buffer.byteLength(JSON.stringify({sequence}));
  let budget=0,unbounded=false;
  const items=sequence.map((step,i)=>{
    const index=i+1;
    try{
      const [part]=compile([step],clips,roles);
      budget+=stepTime(part);
      if(!part.body)return {index,source:part.wait?'wait':'overlay'};
      if(part.body.durationMs===null)unbounded=true;
      const body=(step.parallel||[step]).find(t=>'action' in t||'animation' in t);
      const key=part.body.kind==='move'?'walk':actionKey(body.action);
      const clip=part.body.clip;
      if(!key)return {index,source:'file',clip};
      const source=!roles[key]?'idle':sources[key]||'matched';
      return {index,action:key,clip,source,warning:['idle','similar','missing'].includes(source)||
        (key!=='idle'&&clip===roles.idle&&source!=='manual')};
    }catch(e){return {index,error:e.status?e.message:'invalid_sequence'};}
  });
  const errors=items.filter(r=>r.error).length,warnings=items.filter(r=>r.warning).length;
  return {items,bytes,budget,unbounded,errors,warnings,compatible:!errors,apiFits:bytes<=4096,workshopFits:budget<=55000};
}
// A pack contains portable action keys and no authority to enable or replace a local rule.
function portable(rule,driver){
  keys(rule,['name','event','period','cooldown','idleSeconds','sequence']);
  if(typeof rule.name!=='string'||/[\x00-\x1f]/.test(rule.name))fail('invalid_rule');
  const {enabled,...result}=clean({...rule,enabled:false},driver);
  for(const step of result.sequence){
    const group=step.parallel||[step];
    if(group.some(t=>'animation'in t || ('action'in t && t.action!==actionKey(t.action))))fail('nonportable');
    const delays=group.filter(t=>'say'in t||'effect'in t).map(t=>t.delayMs??0);
    if(new Set(delays).size>1)fail('different_delays');
  }
  return result;
}
function encode(input,driver){
  const {name,event,period,cooldown,idleSeconds,sequence}=input;
  const rule=portable({name,event,period,cooldown,idleSeconds,sequence},driver);
  const text=JSON.stringify({format,version:1,rule},null,2)+'\n';
  if(Buffer.byteLength(text)>limit)fail('too_large');
  return text;
}
function decode(bytes,driver){
  if(bytes.length>limit)fail('too_large');
  let pack;
  try{pack=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{fail('invalid_pack');}
  keys(pack,['format','version','rule']);
  if(pack.format!==format)fail('invalid_pack');
  if(pack.version!==1)fail('pack_version');
  return {...portable(pack.rule,driver),enabled:false};
}
async function handle(op,input,driver,win,dialog){
  if(op==='inspect')return inspect(input.sequence,driver);
  const filters=[{name:'SO1 玩法包',extensions:['json']}];
  if(op==='export'){
    const text=encode(input,driver);
    const choice=await dialog.showSaveDialog(win,{title:'导出玩法包（包含台词）',defaultPath:'SO1-play.so1.json',filters});
    if(choice.canceled)return {canceled:true};
    if(!/\.json$/i.test(choice.filePath))fail('invalid_pack');
    await fs.writeFile(choice.filePath,text,'utf8');
    return {ok:true};
  }
  if(op!=='import')fail('invalid_pack');
  const choice=await dialog.showOpenDialog(win,{title:'导入玩法包为新草稿',properties:['openFile'],filters});
  if(choice.canceled)return {canceled:true};
  const file=await fs.open(choice.filePaths[0],'r');
  try{
    const stat=await file.stat();
    if(!stat.isFile()||stat.size>limit)fail('too_large');
    const bytes=Buffer.alloc(stat.size);
    const {bytesRead}=await file.read(bytes,0,stat.size,0);
    if(bytesRead!==stat.size)fail('invalid_pack');
    const rule=decode(bytes,driver);
    return {rule,report:inspect(rule.sequence,driver)};
  }finally{await file.close();}
}
module.exports={inspect,encode,decode,handle};
