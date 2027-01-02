'use strict';
const {randomUUID}=require('node:crypto');
const {parse}=require('./local-api.cjs');
const events=['manual','mouseGreeting','headPat','windowPeek','idle'];
const presets=['any','day','night'];
const activeAt=(period,hour)=>period==='any'||(period==='day'?hour>=7&&hour<22:hour<7||hour>=22);
function error(reason){throw Error(reason);}
function props(config,id){
  const table=config.workshop;
  return table && Object.hasOwn(table,id) && Array.isArray(table[id])?table[id]:[];
}
// Only trigger metadata crosses into the desktop page. User text stays in local settings.
function triggers(config,id){
  const result={};
  for(const r of props(config,id)){
    if(r?.enabled===true && events.includes(r.event) && r.event!=='manual')
      result[r.event]={period:r.period,cooldown:r.cooldown,idleSeconds:r.idleSeconds};
  }
  return result;
}
const stepTime=x=>(x.wait||Math.max(
    x.body?(x.body.durationMs??0):0,x.speech?x.speech.durationMs+x.speech.delayMs:0,
    x.effect?x.effect.durationMs+x.effect.delayMs:0));
function clean(input,driver){
  if(!input || typeof input.name!=='string' || !input.name.trim() || input.name.length>40 ||
    !events.includes(input.event)||!presets.includes(input.period)||typeof input.enabled!=='boolean'||
    !Number.isInteger(input.cooldown)||input.cooldown<5||input.cooldown>3600||
    !Number.isInteger(input.idleSeconds)||input.idleSeconds<30||input.idleSeconds>3600)error('invalid_rule');
  if(JSON.stringify(input).length>16000)error('too_large');
  const {event,period,cooldown,idleSeconds,sequence}=input;
  const job=parse('sequence',{sequence},driver.clips(),driver.roles());
  const budget=job.steps.reduce((sum,x)=>sum+stepTime(x),0);
  if(budget>55000)error('too_long');
  return {name:input.name.trim(),event,period,cooldown,idleSeconds,sequence,enabled:event!=='manual'&&input.enabled};
}
function create({config,save,sync,driver,clock=()=>Date.now()}){
  const running=new Map(),next=new Map();
  function stop(id,ruleId){
    const active=running.get(id);
    if(active && (!ruleId||active.id===ruleId))active.controller.abort();
  }
  function write(id,operation,input){
    const before=config.workshop;
    const rows=props(config,id).slice();
    const index=rows.findIndex(r=>r.id===input?.id);
    if(input?.id && index<0)error('not_found');
    let selected=input?.id;
    if(operation==='remove'){
      if(index<0)error('not_found');
      rows.splice(index,1);
    }else{
      if(operation!=='save')error('invalid_rule');
      const rule=clean(input,driver(id));
      if(rule.enabled && rows.some((r,i)=>i!==index && r.enabled && r.event===rule.event))error('conflict');
      if(index<0 && rows.length>=32)error('full');
      selected=index<0?randomUUID():rows[index].id;
      rows[index<0?rows.length:index]={...rule,id:selected};
    }
    config.workshop={...before,[id]:rows};
    try{save();}catch{config.workshop=before;error('save_failed');}
    stop(id,selected);
    next.delete(selected);
    sync(id);
    return {rows,selected};
  }
  async function fire(id,event){
    if(event==='manual'||!events.includes(event)||running.has(id)||config.lifeQuiet)return false;
    const rule=props(config,id).find(r=>r.enabled && r.event===event);
    const now=clock(),flags=config.interactionProfiles?.[id]?.flags;
    if(!rule || flags?.[event]===false || (event==='idle' && config.lifeEnabled===false) ||
      !activeAt(rule.period,new Date(now).getHours()) || now<(next.get(rule.id)||0))return false;
    const runner=driver(id);
    if(!runner.ready())return false;
    const job=parse('sequence',{sequence:rule.sequence},runner.clips(),runner.roles());
    job.automatic=true;
    if(flags?.reactionSpeech===false){
      for(const step of job.steps)delete step.speech;
      job.steps=job.steps.filter(s=>s.body||s.effect||s.wait);
      if(!job.steps.length)return false;
    }
    const controller=new AbortController();
    running.set(id,{id:rule.id,controller});
    next.set(rule.id,now+rule.cooldown*1000);
    try{return await runner.run(job,controller.signal)==='completed';}
    finally{running.delete(id);}
  }
  return {list:id=>props(config,id),write,fire,stop};
}
module.exports={stepTime,create,triggers,clean,activeAt};
