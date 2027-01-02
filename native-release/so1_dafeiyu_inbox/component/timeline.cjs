'use strict';
// Compile the entire request before taking the pet's task guard. Only data crosses IPC.
const aliases=new Map([['proud','celebrate'],['happy','celebrate'],['receive','bite'],['deliver','place'],
  ['peek','gamePeek'],['inspect','desktopPeek'],['discover','desktopDiscover'],['annoyed','desktopReaction'],
  ['phone','qqReply'],['lift','lifted']]);
const effects=['sparkle','pulse','heart'];
function invalid(message='invalid_sequence',status=400){
  throw Object.assign(Error(message),{status});
}
function checkObject(obj,fields){
  if(!obj || Array.isArray(obj) || typeof obj!=='object' ||
    Object.keys(obj).some(k=>!fields.includes(k)))invalid();
}
function ms(value,min=0,max=10000){
  if(!Number.isInteger(value)||value<min||value>max)invalid('invalid_duration');
  return value;
}
const actionKey=name=>aliases.get(name)||name;
function compile(sequence,clips,roles){
  if(!Array.isArray(sequence)||!sequence.length||sequence.length>20)invalid();
  const choices=new Set(clips);
  function role(name){
    if(typeof name!=='string')invalid();
    const key=actionKey(name);
    if(!Object.hasOwn(roles,key))invalid('unknown_action',404);
    const clip=roles[key] || roles.idle;
    if(!choices.has(clip))invalid('unavailable_action',409);
    return clip;
  }
  function body(item){
    const durationMs=item.durationMs;
    if('animation' in item){
      checkObject(item,['animation','durationMs']);
      if(typeof item.animation!=='string')invalid();
      const clip=item.animation.replace(/\.webm$/i,'');
      if(!clip || /[\\/:%\x00-\x1f]/.test(clip) || !choices.has(clip))invalid('unknown_animation',404);
      return {kind:'play',clip,durationMs:durationMs===undefined?null:ms(durationMs,100)};
    }
    if(item.action==='return_home' || 'target' in item){
      checkObject(item,['action','target','durationMs']);
      const home=item.action==='return_home';
      if(home && 'target' in item || !home && item.action!=='walk')invalid();
      let to={};
      if(!home){
        const point=item.target==='screen_center'?{x:.5,y:.5}:item.target;
        checkObject(point,['x','y']);
        if(![point.x,point.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1))invalid('invalid_position');
        to={x:point.x,y:point.y};
      }
      return {kind:'move',clip:role('walk'),home,...to,durationMs:durationMs===undefined?1000:ms(durationMs,100)};
    }
    checkObject(item,['action','durationMs']);
    return {kind:'play',clip:role(item.action),durationMs:durationMs===undefined?null:ms(durationMs,100)};
  }
  return sequence.map(step=>{
    if(!step || typeof step!=='object' || Array.isArray(step))invalid();
    if('wait' in step){
      checkObject(step,['wait']);
      return {wait:ms(step.wait,1)};
    }
    const tracks={};
    if('parallel' in step)checkObject(step,['parallel']);
    const group='parallel' in step?step.parallel:[step];
    if(!Array.isArray(group)||!group.length||group.length>3)invalid();
    for(const item of group){
      if(!item||typeof item!=='object'||Array.isArray(item))invalid();
      const lane='say' in item?'speech':'effect' in item?'effect':'body';
      if(tracks[lane])invalid('track_conflict');
      if(lane==='body'){tracks.body=body(item);continue;}
      const delayMs='delayMs' in item?ms(item.delayMs,0,5000):0;
      if(lane==='speech'){
        checkObject(item,['say','durationMs','delayMs']);
        if(typeof item.say!=='string'||!item.say.trim()||item.say.length>160||/[\x00-\x1f]/.test(item.say))invalid('invalid_text');
        tracks.speech={text:item.say.trim(),durationMs:'durationMs' in item?ms(item.durationMs,500):2200,delayMs};
      }else{
        checkObject(item,['effect','durationMs','delayMs']);
        if(!effects.includes(item.effect))invalid('unknown_effect');
        tracks.effect={name:item.effect,durationMs:'durationMs' in item?ms(item.durationMs,200,3000):820,delayMs};
      }
    }
    return tracks;
  });
}
module.exports={compile,effects,actionKey};
