const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const player=require('../component/qq-reply.cjs');
const {sendAtSeconds}=require('../component/actions.json').qqReply;

async function main(){
  const {beginQQReply,qqReplyReceipt,isDesktopTidyCommand,replyToDesktopTidy}=await import('../component/qq-group-delivery.mjs');
  const config={access:{c2cMode:'allowlist',c2cAllow:['owner']}};
  const command={kind:'c2c',senderId:'owner',content:'大肥鱼，帮我规整桌面图标吧！'};
  assert.equal(isDesktopTidyCommand(config,command),true);
  assert.equal(isDesktopTidyCommand(config,{...command,kind:'group'}),false);
  assert.equal(isDesktopTidyCommand(config,{...command,senderId:'guest'}),false);
  assert.equal(isDesktopTidyCommand(config,{...command,content:'怎么使用「规整桌面图标」？'}),false);
  assert.equal(isDesktopTidyCommand(config,{...command,attachments:[{}]}),false);
  const desktopDir=fs.mkdtempSync(path.join(os.tmpdir(),'qq-tidy-test-'));
  const statements=[];
  let launches=0;
  const close=require('../component/qq-desktop-command.cjs')(desktopDir,report=>{
    launches++;
    report('done');
    return 'accepted';
  });
  try{
    const bot={async sendText(_target,line){statements.push(line);}};
    const target={scope:'c2c',targetId:'owner',msgId:'command'};
    const destination=path.join(desktopDir,'qq-tidy');
    await new Promise(resolve=>setTimeout(resolve,5));
    const replying=replyToDesktopTidy(bot,target,console,destination);
    const receipt=path.join(desktopDir,'qq-owner-reply.json');
    for(let i=0;i<30 && !fs.existsSync(receipt);i++)await new Promise(resolve=>setTimeout(resolve,20));
    const {id,settle}=JSON.parse(fs.readFileSync(receipt,'utf8'));
    assert.equal(settle,true);
    assert.equal(statements.length,0);
    fs.writeFileSync(path.join(desktopDir,'qq-owner-'+id+'.ack'),'send');
    for(let i=0;i<30 && !statements.length;i++)await new Promise(resolve=>setTimeout(resolve,20));
    assert.match(statements[0],/怎么又使唤我/);
    assert.equal(launches,0,'desktop tidying must wait until the phone is put away');
    fs.writeFileSync(path.join(desktopDir,'qq-owner-'+id+'.finished'),'finished');
    await replying;
    await replyToDesktopTidy(bot,target,console,destination);
    for(let i=0;i<30 && statements.length<2;i++)await new Promise(resolve=>setTimeout(resolve,20));
    assert.equal(launches,1);
    assert.match(statements[0],/怎么又使唤我/);
    assert.match(statements[1],/整好啦/);
    await replyToDesktopTidy(bot,{...target,msgId:'offline'},console,path.join(desktopDir,'missing','qq-tidy'));
    assert.match(statements[2],/还没上线/);
  }finally{
    close();
    fs.rmSync(desktopDir,{recursive:true,force:true});
  }
  const group={scope:'group',targetId:'test-target',msgId:'incoming'};
  const privateChat={...group,scope:'c2c'};
  const unsupported={...group,scope:'guild'};
  const published=[];
  const record=target=>qqReplyReceipt(target,cue=>published.push(cue));
  beginQQReply(unsupported);record(unsupported)();
  record(group)();
  assert.equal(published.length,0);
  const finish=beginQQReply(group);
  beginQQReply(privateChat);
  finish(); // A successful send may return after the agent becomes idle.
  assert.equal(published.length,0);
  record({...group})(); // The outbound router can copy the reply target.
  const cue=published[0];
  assert.deepEqual(Object.keys(cue),['id','at','expires']);
  record({...group})();
  assert.equal(published.length,1);
  record(privateChat)();record({...privateChat})();
  assert.equal(published.length,2,'private replies are tracked independently and deduplicated');

  const video=()=>({ended:false,currentTime:0,events:new Map(),
    addEventListener(name,fn){this.events.set(name,fn);},
    removeEventListener(name){this.events.delete(name);},
    emit(name){if(name==='ended')this.ended=true;this.events.get(name)?.();}});
  const s={assetRoot:'main',anim:'idle',front:0,animations:{idle:['idle']},videoA:video(),videoB:video(),
    fishTaskGuard:{tokens:new Set()},dragState:{active:false}};
  let frames=0,nextFrame,plays=0,releases=0,cancel,foregroundTask=true;
  s.playOnce=clip=>{s.anim=clip;s.front=1-s.front;plays++;};
  const context=vm.createContext({sprites:[s],setTimeout,clearTimeout,
    requestAnimationFrame:fn=>{nextFrame=fn;return ++frames;},cancelAnimationFrame(){}});
  const pet={isDestroyed:()=>false,isVisible:()=>true,webContents:{isLoadingMainFrame:()=>false,
    executeJavaScript:async code=>vm.runInContext(code,context)}};
  const ticker=player((_pet,onCancel,priority)=>{
    if(foregroundTask)return null;
    if(s.fishLife?.reactions?.active){
      s.fishLife.reactions.active=false;
      s.whisperOn=false;s.anim='idle';
    }
    if(priority && s.fishLife?.owns){
      s.fishLife.owns=false;
      s.anim='idle';
    }
    cancel=onCancel;s.fishTaskGuard.tokens.add('qq');
    return ()=>{s.fishTaskGuard.tokens.delete('qq');releases++;s.anim='idle';};
  });
  ticker.accept(cue);await ticker.tick(pet);
  assert.equal(plays,0,'an active filing task keeps the reply animation pending');
  foregroundTask=false;s.dragState.active=true;await ticker.tick(pet);
  assert.equal(plays,0,'dragging must not be interrupted');
  s.dragState.active=false;
  s.anim='挥手';s.whisperOn=true;s.fishLife={reactions:{active:true,speaking:false}};
  await ticker.tick(pet);
  assert.equal(plays,0,'a host bubble cannot be cleared by a reaction');
  s.fishLife.reactions.speaking=true;
  const firstPlay=ticker.tick(pet);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(s.fishLife.reactions.active,false,'QQ playback can take over a greeting');
  assert.equal(s.anim,'回复QQ消息');
  s.videoB.emit('playing');
  s.videoB.emit('ended');
  await firstPlay;
  ticker.accept(cue);await ticker.tick(pet);
  assert.equal(plays,1,'a duplicate bridge cue must not replay');
  const newer={...cue,id:'newer'},latest={...cue,id:'latest'};
  ticker.accept(newer);ticker.accept(latest);
  const secondPlay=ticker.tick(pet);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(ticker.seen(),'latest');
  await cancel();await secondPlay;
  await ticker.tick(pet);
  assert.equal(plays,2,'bursts coalesce and interrupted cues do not restart');
  assert.equal(releases,2);
  assert.equal(s.videoA.events.size+s.videoB.events.size,0);
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'fish-qq-cues-'));
  const file=path.join(directory,'qq-group-reply.json');
  fs.writeFileSync(file,JSON.stringify({...cue,id:'stale',at:Date.now()-500}));
  const stop=ticker.watch(directory,()=>pet);
  try{
    await new Promise(resolve=>setTimeout(resolve,440));
    assert.equal(ticker.seen(),'latest','restarting must not replay an old cue');
    fs.writeFileSync(file,JSON.stringify({...cue,id:'on-disk',at:Date.now()}));
    for(let i=0;i<25 && plays<3;i++)await new Promise(resolve=>setTimeout(resolve,30));
    assert.equal(plays,3,'file bridge starts playback without an awareness response');
    await cancel();
    const id='12345678-abcd-1234-abcd-123456789abc',at=Date.now();
    const ack=path.join(directory,'qq-owner-'+id+'.ack');
    s.fishLife={owns:true};
    s.anim='autonomous';
    fs.writeFileSync(path.join(directory,'qq-owner-reply.json'),JSON.stringify({id,at,startBy:at+2000,expires:at+10000,settle:true}));
    for(let i=0;i<25 && plays<4;i++)await new Promise(resolve=>setTimeout(resolve,30));
    assert.equal(plays,4,'the paired account can take priority over an autonomous action');
    const activeVideo=s.front===0?s.videoA:s.videoB;
    activeVideo.ended=false;
    activeVideo.emit('playing');
    activeVideo.currentTime=sendAtSeconds-.15;nextFrame();
    await new Promise(resolve=>setTimeout(resolve,80));
    assert.equal(fs.existsSync(ack),false,'starting and early playback do not trigger sending');
    activeVideo.currentTime=sendAtSeconds+.04;nextFrame();
    for(let i=0;i<25 && !fs.existsSync(ack);i++)await new Promise(resolve=>setTimeout(resolve,30));
    assert.equal(fs.readFileSync(ack,'utf8'),'send');
    assert.equal(activeVideo.ended,false,'the send acknowledgement precedes the end of playback');
    activeVideo.emit('ended');
    const finished=path.join(directory,'qq-owner-'+id+'.finished');
    for(let i=0;i<25 && !fs.existsSync(finished);i++)await new Promise(resolve=>setTimeout(resolve,30));
    assert.equal(fs.readFileSync(finished,'utf8'),'finished');
    assert.equal(fs.readFileSync(ack,'utf8'),'send','completion does not issue another acknowledgement');
  }finally{stop();fs.rmSync(directory,{recursive:true,force:true});}
  console.log('PASS QQ private and group success cues, coalescing, foreground priority and playback teardown');
}

main().catch(error=>{console.error(error);process.exitCode=1;});
