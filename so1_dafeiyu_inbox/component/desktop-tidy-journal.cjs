'use strict';

const fs=require('node:fs');
const {find,same}=require('./desktop-tidy-plan.cjs');

function read(file){
  try{return JSON.parse(fs.readFileSync(file,'utf8'));}
  catch(error){if(error.code==='ENOENT')return null;throw error;}
}
function save(file,value){
  const temp=file+'.tmp';
  const fd=fs.openSync(temp,'w');
  try{fs.writeFileSync(fd,JSON.stringify(value));fs.fsyncSync(fd);}
  finally{fs.closeSync(fd);}
  fs.renameSync(temp,file);
}
function clear(file){
  try{fs.unlinkSync(file);}
  catch(error){if(error.code!=='ENOENT')throw error;}
}
function commit(journal,row,actual){
  const {id,from,to,undo}=journal.pending;
  if(!actual)row.uncertain=true;
  else{
    row.last={x:actual.x,y:actual.y};
    if(journal.moves){
      if(undo){
        if(same(actual,to))journal.moves.pop();
        else if(!same(actual,from))row.uncertain=true;
      }else if(!same(actual,from))journal.moves.push({id,from,to:row.last});
    }
  }
  delete journal.pending;
}
function recover(journal,layout){
  if(!journal.pending)return;
  const {id,from,to}=journal.pending;
  const row=journal.items.find(item=>item.id===id);
  const actual=find(layout,id);
  if(actual && same(actual,to)){commit(journal,row,actual);return;}
  else if(!actual || !same(actual,from))row.uncertain=true;
  delete journal.pending;
}
module.exports={read,save,clear,commit,recover};
