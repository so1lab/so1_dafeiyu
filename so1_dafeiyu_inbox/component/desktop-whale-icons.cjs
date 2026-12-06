'use strict';

const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const journal=require('./desktop-tidy-journal.cjs');

const iconName=/^(?:鲸形补位-[0-9a-f-]{36}|鲸-[0-9a-f]{5})\.ico$/u;
const targetCount=90;
const isTemporary=filePath=>!!filePath && iconName.test(path.basename(filePath));

// A normal Windows icon with a blue glass dot. The ID also makes each file
// identifiable when deciding whether it is still safe to remove on undo.
function iconBytes(name){
  const size=32;
  const header=22,dib=40,bitmap=size*size*4,mask=size*4;
  const bytes=Buffer.alloc(header+dib+bitmap+mask+name.length);
  bytes.writeUInt16LE(1,2);bytes.writeUInt16LE(1,4);
  bytes[6]=bytes[7]=size;
  bytes.writeUInt16LE(1,10);bytes.writeUInt16LE(32,12);
  bytes.writeUInt32LE(dib+bitmap+mask,14);bytes.writeUInt32LE(header,18);
  bytes.writeUInt32LE(dib,header);bytes.writeInt32LE(size,header+4);bytes.writeInt32LE(size*2,header+8);
  bytes.writeUInt16LE(1,header+12);bytes.writeUInt16LE(32,header+14);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const edge=Math.hypot(x-15.5,y-15.5);
    const offset=header+dib+(y*size+x)*4;
    bytes[offset]=246;
    bytes[offset+1]=Math.round(108+Math.max(0,12-Math.hypot(x-10,y-21))*10);
    bytes[offset+2]=Math.round(46+Math.max(0,12-Math.hypot(x-10,y-21))*9);
    bytes[offset+3]=Math.round(Math.max(0,Math.min(1,13.75-edge))*255);
  }
  bytes.write(name,header+dib+bitmap+mask,'ascii');
  return bytes;
}

function temporaryIcons(file,desktop){
  const read=()=>journal.read(file) || [];
  const persist=names=>names.length?journal.save(file,names):journal.clear(file);
  return {
    pending:()=>read().length>0,
    async add(count,check){
      const names=read(),pending=[];
      for(let i=0;i<count;i++){
        let name;
        do{name='鲸-'+randomUUID().slice(0,5)+'.ico';}while(names.includes(name));
        names.push(name);
        pending.push(name);
      }
      if(!pending.length)return [];
      check();
      // One durable write covers the batch, including files created before
      // a pause, collision or process interruption.
      persist(names);
      for(let start=0;start<pending.length;start+=6){
        check();
        const results=await Promise.allSettled(pending.slice(start,start+6).map(name=>
          fs.writeFile(path.join(desktop,name),iconBytes(name),{flag:'wx'})));
        const failure=results.find(result=>result.status==='rejected');
        if(failure)throw failure.reason;
      }
      return pending.map(name=>path.join(desktop,name).toLowerCase());
    },
    async clean(check,onRemoved=()=>{}){
      const remaining=read();
      let removed=0;
      for(const name of [...remaining]){
        check();
        if(iconName.test(name)){
          const original=path.join(desktop,name);
          let item,bytes;
          try{
            item=await fs.lstat(original);
            if(item.isFile() && item.size===iconBytes(name).length)bytes=await fs.readFile(original);
          }catch(error){if(error.code!=='ENOENT')throw error;}
          if(bytes?.equals(iconBytes(name))){
            try{await fs.unlink(original);}
            catch(error){
              if(['EACCES','EPERM','EBUSY'].includes(error.code))continue;
              if(error.code!=='ENOENT')throw error;
            }
            removed++;
            onRemoved(original.toLowerCase());
          }
        }
        remaining.splice(remaining.indexOf(name),1);
        persist(remaining);
      }
      return removed;
    },
  };
}

module.exports={temporaryIcons,targetCount,isTemporary};
