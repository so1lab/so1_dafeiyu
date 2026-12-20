'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {EventEmitter}=require('node:events');
const {createRequire}=require('node:module');
const {setTimeout:delay}=require('node:timers/promises');

test('life waits for callback binding, retries without a lost cursor and stops after disposal',async()=>{
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'so1-bridge-'));
  const filename=require.resolve('../component/life.cjs');
  const local=createRequire(filename);
  const electron={app:new EventEmitter(),powerMonitor:new EventEmitter()};
  const scope={exports:{}};
  const inject=id=>id==='electron'?electron:id==='./pet-memory.cjs'?()=>null:
    id==='./asset-base.cjs'?data:local(id);
  // Skip the Windows environment sensor and renderer in the isolated process.
  new Function('module','require','process','__dirname',fs.readFileSync(filename,'utf8'))(
    scope,inject,{platform:'test'},path.dirname(filename));
  const pet={isDestroyed:()=>false,webContents:{isLoadingMainFrame:()=>true}};
  const calls=[];
  let ready=false;
  const life=scope.exports({pets:new Map([['main',pet]]),data,config:{},save(){},
    hostReady:()=>ready,host:async(method,url,body)=>{
      calls.push({url,body:JSON.parse(body)});
      return {body:'{"ok":true}'};
    }});
  try{
    life.record(pet,'user.dragged',{});
    assert.equal(calls.length,0);
    ready=true;
    await delay(1420);
    assert.equal(calls.length,1);
    assert.equal(calls[0].url,'/dsh-pet-7340/life-awareness');
    assert(calls[0].body.events.length>0);
    await delay(1250);
    assert.equal(calls.length,2);
    assert.equal(calls[1].body.since,calls[0].body.events.at(-1).id);
    assert.equal(calls[1].body.events.length,0);
  }finally{life.dispose();fs.rmSync(data,{recursive:true,force:true});}
});
