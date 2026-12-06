'use strict';

const fs=require('node:fs');
const {find,same,grid,idOf,scatterTest}=require('./desktop-tidy-plan.cjs');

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
function syncPositions(journal,layout){
  // An explicit undo can recover an icon even when Windows or the user moved
  // it after a recorded step. The original destination stays immutable.
  for(const row of journal.items){
    const actual=find(layout,row.id);
    if(!actual){row.uncertain=true;continue;}
    row.last={x:actual.x,y:actual.y};
    delete row.uncertain;
  }
  delete journal.pending;
}

function onMonitor(layout,area,point){
  const x=layout.X+point.x+layout.StepX/2,y=layout.Y+point.y+layout.StepY/3;
  return x>=area.x && x<area.x+area.width && y>=area.y && y<area.y+area.height;
}

function overlaps(layout,a,b){
  return Math.abs(a.x-b.x)*2<layout.StepX && Math.abs(a.y-b.y)*2<layout.StepY;
}

function planRestore(layout,area,items,excluded=new Set()){
  const spots=grid(layout,area).cells;
  const positions=new Map(layout.icons.map((icon,index)=>[idOf(icon) || index,icon]));
  const todo=items.filter(row=>{
    const actual=positions.get(row.id);
    return actual?.movable && !excluded.has(row.id) && !same(actual,row.original) &&
      onMonitor(layout,area,actual) && onMonitor(layout,area,row.original);
  });
  const blockers=(point,id)=>[...positions].filter(([owner,occupied])=>owner!==id && overlaps(layout,point,occupied));
  const goals=items.map(row=>row.original);
  const staged=new Set(),moves=[];
  function move(row,to){
    moves.push({id:row.id,to});
    positions.set(row.id,to);
  }
  while(todo.length){
    const next=todo.find(row=>!blockers(row.original,row.id).length);
    if(next){
      move(next,next.original);
      todo.splice(todo.indexOf(next),1);
      continue;
    }
    const buffer=spots.find(point=>!blockers(point).length && !goals.some(goal=>overlaps(layout,goal,point)));
    if(!buffer)break;
    const remaining=new Set(todo.map(row=>row.id));
    const owners=new Map(todo.map(row=>[row.id,blockers(row.original,row.id).map(([owner])=>owner)]));
    // Prune dependencies on fixed icons before choosing a cycle to break.
    let pruned;
    do{
      pruned=false;
      for(const id of remaining)if(owners.get(id).some(owner=>!remaining.has(owner))){
        remaining.delete(id);
        pruned=true;
      }
    }while(pruned);
    function reaches(start,current,seen){
      if(seen.has(current))return false;
      seen.add(current);
      return owners.get(current).some(owner=>owner===start || reaches(start,owner,seen));
    }
    const cycle=todo.find(row=>remaining.has(row.id) && !staged.has(row.id) &&
      reaches(row.id,row.id,new Set()));
    // An immovable endpoint can pin a long chain. Park a tracked, movable
    // blocker in a free cell so unrelated originals can still be restored.
    const blocker=cycle || todo.find(row=>!staged.has(row.id) &&
      todo.some(other=>other.id!==row.id && owners.get(other.id).includes(row.id)));
    if(!blocker)break;
    staged.add(blocker.id);
    move(blocker,buffer);
  }
  return moves;
}

function planUndoTail(layout,area,items){
  const icons=layout.icons.filter(icon=>onMonitor(layout,area,icon));
  const actual=new Map(icons.map((icon,index)=>[idOf(icon) || index,icon]));
  const pending=items.filter(row=>{
    const icon=actual.get(row.id);
    return icon?.movable && !same(icon,row.original) && !same(icon,row.fallback) &&
      onMonitor(layout,area,row.original) &&
      icons.some(other=>idOf(other)!==row.id && overlaps(layout,other,row.original));
  }).sort((a,b)=>a.original.x-b.original.x || a.original.y-b.original.y);
  if(!pending.length)return [];

  const tracked=new Map(items.map(row=>[row.id,row]));
  const untracked=icons.filter(icon=>!tracked.has(idOf(icon)));
  const isScattered=scatterTest(grid({...layout,icons:untracked},area));
  const settled=icons.filter(icon=>{
    const row=tracked.get(idOf(icon));
    return row?same(icon,row.original) || same(icon,row.fallback):!isScattered(icon);
  });
  // Original coordinates are a more reliable alignment reference than
  // arbitrary positions left behind by the compact whale layout.
  const native={...layout,icons:[...items.map(row=>row.original),...settled]};
  const {cells}=grid(native,area);
  const ordered=[...cells].sort((a,b)=>a.x-b.x || a.y-b.y);
  let last=-1;
  const occupied=ordered.map((point,index)=>{
    if(settled.some(icon=>overlaps(layout,icon,point)))last=index;
    return icons.some(icon=>overlaps(layout,icon,point));
  });
  const goals=items.map(row=>row.original);
  const free=ordered.map((point,index)=>({point,index}))
    .filter(({point,index})=>!occupied[index] && !goals.some(goal=>overlaps(layout,goal,point)));
  const after=free.filter(({index})=>index>last);
  // On a crowded screen, use the rightmost available earlier cells.
  const shortfall=Math.max(0,pending.length-after.length);
  const slots=[...(shortfall?free.filter(({index})=>index<=last).slice(-shortfall):[]),...after];
  return pending.slice(0,slots.length).map((row,index)=>({id:row.id,to:slots[index].point}));
}

module.exports={read,save,clear,commit,recover,syncPositions,planRestore,planUndoTail};
