'use strict';

const same=(a,b)=>a?.x===b?.x && a?.y===b?.y;
const idOf=row=>row?.id?.toLowerCase();
const find=(layout,id)=>layout.icons.find(row=>idOf(row)===id);
const signature=(layout,includeEligibility=true)=>JSON.stringify([layout.Hwnd,layout.X,layout.Y,layout.StepX,layout.StepY,
  layout.auto,layout.visible,layout.icons.map(row=>[idOf(row),row.x,row.y,includeEligibility && row.movable])
    .sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))]);

function grid(layout,area){
  const {X,Y,StepX:dx,StepY:dy,sourceSpacing}=layout;
  if(dx<20 || dy<20 || dx>512 || dy>512)throw Error('无法识别 Windows 图标网格');
  const sourceX=sourceSpacing?.x ?? dx,sourceY=sourceSpacing?.y ?? dy;
  const rows=layout.icons.filter(row=>row.x+X+sourceX/2>=area.x && row.x+X+sourceX/2<area.x+area.width &&
    row.y+Y+sourceY/2>=area.y && row.y+Y+sourceY/2<area.y+area.height);
  function anchor(axis,step,edge){
    const residues=new Map();
    for(const row of rows){
      const residue=((row[axis]%step)+step)%step;
      residues.set(residue,(residues.get(residue)||0)+1);
    }
    const residue=[...residues].sort((a,b)=>b[1]-a[1] || a[0]-b[0])[0]?.[0] ?? 0;
    return residue+Math.ceil((edge-residue)/step)*step;
  }
  const x=anchor('x',dx,area.x-X),y=anchor('y',dy,area.y-Y);
  const cols=Math.floor((area.x+area.width-X-x-dx*.75)/dx)+1;
  const height=Math.floor((area.y+area.height-Y-y-dy*.8)/dy)+1;
  if(cols<1 || height<1 || cols*height>3000)throw Error('当前屏幕没有可用的桌面网格');

  const cell=(c,r)=>r*cols+c;
  const position=n=>({x:x+(n%cols)*dx,y:y+Math.floor(n/cols)*dy});
  const cells=Array.from({length:cols*height},(_,index)=>position(index));
  const occupied=new Map(), candidates=[];
  function reserve(n,owner){
    if(!occupied.has(n))occupied.set(n,new Set());
    occupied.get(n).add(owner);
  }
  for(const row of rows){
    const c=Math.floor((row.x-x)/dx),r=Math.round((row.y-y)/dy);
    const inside=c>=0 && c<cols && r>=0 && r<height;
    const n=cell(c,r);
    const id=idOf(row),owner=id || Symbol();
    // Free-position icons can straddle two cells. Reserve every cell they substantially overlap.
    if(!inside || !same(row,position(n))){
      const footprint=[];
      for(let i=0;i<cols*height;i++){
        const point=cells[i];
        if(Math.abs(point.x-row.x)<dx*.8 && Math.abs(point.y-row.y)<dy*.8){
          footprint.push(i);reserve(i,owner);
        }
      }
      // For a compact target grid, monitor membership was checked using the
      // native source spacing. It need not have a matching compact cell.
      if(row.movable && id && (sourceSpacing || (inside && footprint.length)))candidates.push({row,id,footprint});
      continue;
    }
    reserve(n,owner);
    if(row.movable && id)candidates.push({row,id,footprint:[n]});
  }

  return {rows,dx,dy,x,cols,height,cells,occupied,candidates,reserve};
}

function scatterTest({rows,dx,dy,x,cols,height,cells}){
  const leftCluster=new Set();
  // Connect actual neighboring cells, not merely occupied columns.
  // A file in the next column but several rows away is still scattered.
  const cellsWithIcons=new Set();
  const connected=[];
  for(const row of rows){
    const c=Math.round((row.x-x)/dx),r=Math.round((row.y-cells[0].y)/dy);
    if(c<0 || c>=cols || r<0 || r>=height)continue;
    const n=r*cols+c;
    if(c<=1){connected.push(n);leftCluster.add(n);}
    else cellsWithIcons.add(n);
  }
  for(let i=0;i<connected.length;i++){
    const n=connected[i],c=n%cols,r=Math.floor(n/cols);
    for(let y=Math.max(0,r-1);y<=Math.min(height-1,r+1);y++){
      for(let x=Math.max(0,c-1);x<=Math.min(cols-1,c+1);x++){
        const neighbor=y*cols+x;
        if(cellsWithIcons.delete(neighbor)){connected.push(neighbor);leftCluster.add(neighbor);}
      }
    }
  }
  return row=>{
    const c=Math.round((row.x-x)/dx),r=Math.round((row.y-cells[0].y)/dy);
    return c>1 && c<cols && r>=0 && r<height && !leftCluster.has(r*cols+c);
  };
}

function plan(layout,area,{limit=15,maxSteps=45,scatterOnly=false}={}){
  const desktop=grid(layout,area);
  const {rows,dx,x,cols,cells,occupied,candidates,reserve}=desktop;
  const isScattered=scatterOnly?scatterTest(desktop):()=>true;
  const selected=candidates.filter(item=>isScattered(item.row) && (!scatterOnly || item.row.type!=='system'));
  const jobs=[];
  let steps=0;
  function route(from,remaining){
    let goal=-1;
    for(let n=0;n<cells.length;n++){
      const point=cells[n],best=cells[goal];
      if(point.x>=from.x || occupied.has(n))continue;
      if(!best || point.x<best.x ||
          (point.x===best.x && Math.abs(point.y-from.y)<Math.abs(best.y-from.y)))goal=n;
    }
    if(goal<0)return {status:from.x>x?'blocked':'settled'};
    if(!remaining)return {status:'limited'};
    const target=cells[goal],columns=(from.x-target.x)/dx;
    // A short same-row push needs each intervening cell. A sweep only
    // reserves the final cell and has a single commit regardless of distance.
    if(target.y===from.y && (columns===1 || (columns===2 && !occupied.has(goal+1)))){
      return columns>remaining?{status:'limited'}:{kind:'push',path:columns===1?[goal]:[goal+1,goal]};
    }
    return {kind:'sweep',path:[goal]};
  }

  selected.sort((a,b)=>b.row.x-a.row.x || a.row.y-b.row.y);
  const outcomes=new Map();
  function addJob(item){
    for(const n of item.footprint){
      const contents=occupied.get(n);
      contents?.delete(item.id);
      if(!contents?.size)occupied.delete(n);
    }
    const result=route(item.row,jobs.length<limit?maxSteps-steps:0);
    const {path}=result;
    if(!path){
      for(const n of item.footprint)reserve(n,item.id);
      return result.status;
    }
    jobs.push({id:item.id,file:item.row.file,from:{x:item.row.x,y:item.row.y},kind:result.kind,path:path.map(n=>cells[n])});
    reserve(path.at(-1),item.id);
    steps+=path.length;
    return 'planned';
  }
  // A newly freed cell may make a path possible for an earlier candidate.
  // Revisit them without scheduling any single icon twice.
  let changed;
  do{
    const before=jobs.length;
    for(const item of selected){
      if(outcomes.get(item.id)!=='planned')outcomes.set(item.id,addJob(item));
    }
    changed=jobs.length>before && jobs.length<limit && steps<maxSteps;
  }while(changed);
  const counts=[...outcomes.values()];
  const blocked=counts.filter(status=>status==='blocked').length;
  const limited=counts.filter(status=>status==='limited').length;
  const settled=counts.filter(status=>status==='settled').length;
  // Label skipped items outside the dense part of the desktop so users can
  // distinguish a detected blocker from an icon the preview did not see.
  const columns=rows.map(row=>row.x).sort((a,b)=>a-b);
  const clusterEdge=columns[Math.floor(columns.length*.85)];
  const notices=rows.filter(row=>row.file && (scatterOnly?isScattered(row):row.x>clusterEdge))
    .map(row=>{
      const outcome=outcomes.get(idOf(row));
      const reason=row.reason!=='ready' && !row.movable ? row.reason : outcome;
      return {x:row.x,y:row.y,reason};
    }).filter(row=>['active','unavailable','outside','blocked','limited'].includes(row.reason))
    .sort((a,b)=>b.x-a.x || a.y-b.y).slice(0,10);
  return {jobs,steps,skipped:blocked+limited,blocked,limited,settled,
    eligible:selected.length,notices};
}
module.exports={grid,plan,same,idOf,find,signature,scatterTest};
