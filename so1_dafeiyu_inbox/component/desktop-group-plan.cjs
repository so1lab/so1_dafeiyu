'use strict';

const {grid,same}=require('./desktop-tidy-plan.cjs');
const {appOrder}=require('./desktop-icon-types.cjs');

const order=['app','folder','file'];

function distributeFillers(targets,cells,count,distance){
  const selected=new Set();
  const nearest=new Map(targets.map(n=>[n,Infinity]));
  for(let i=0;i<count && nearest.size;i++){
    let next;
    for(const [n,gap] of nearest)if(next===undefined || gap>nearest.get(next))next=n;
    selected.add(next);
    nearest.delete(next);
    for(const [n,gap] of nearest)nearest.set(n,Math.min(gap,distance(cells[n],cells[next])));
  }
  return selected;
}

function arrangeByType(layout,area,appGroups,shape,isFiller){
  const movable=icon=>icon.movable && order.includes(icon.type);
  const input={...layout,icons:layout.icons.map(icon=>movable(icon)?icon:{...icon,movable:false})};
  const groupOf=icon=>icon.type==='app' && appGroups?(appGroups.get(icon.id) || '其他'):icon.type;
  const {rows,dx,dy,cols,height,cells,occupied,candidates,reserve}=grid(input,area);
  const ids=new Set(candidates.map(item=>item.id));
  const slots=cells.map((_,n)=>n)
    .filter(n=>![...(occupied.get(n) || [])].some(id=>!ids.has(id)))
    .sort((a,b)=>a%cols-b%cols || a-b);
  const partitions=shape?['whale']:appGroups?[...appOrder,'folder','file']:order;
  const column=n=>n%cols;
  const rank=n=>column(n)*height+Math.floor(n/cols);
  const bands=new Map();
  const plans=[],goals=new Set(),zones=[];
  const distance=(a,b)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
  let cursor=0,firstRank=0;
  for(const key of partitions){
    const appPurpose=appGroups && appOrder.includes(key)?key:undefined;
    const type=appPurpose?'app':key;
    const group=shape?candidates:candidates.filter(item=>groupOf(item.row)===key);
    const targets=shape?shape({dx,dy,cols,height,slots,count:group.length}):slots.slice(cursor,cursor+group.length);
    cursor+=targets.length;
    if(targets.length){
      const lastRank=rank(targets.at(-1));
      bands.set(key,{first:firstRank,last:lastRank});
      firstRank=lastRank+1;
    }
    // Fill the earliest usable squares, top to bottom then left to right.
    // The next group can start in the unused rows of the last column.
    for(let i=0;!shape && i<targets.length;){
      const first=targets[i],col=column(first);
      let end=i+1;
      while(end<targets.length && column(targets[end])===col && targets[end]-targets[end-1]===cols)end++;
      const label=i===0;
      zones.push({type,appPurpose,count:targets.length,label,x:cells[first].x-dx*.16,y:cells[first].y+2,
        width:dx,height:(end-i)*dy-4});
      i=end;
    }
    const remaining=new Set(targets);
    const fillers=isFiller?distributeFillers(targets,cells,group.filter(item=>isFiller(item.row.file)).length,distance):null;
    const fits=(item,n)=>!fillers || fillers.has(n)===isFiller(item.row.file);
    const displaced=[];
    for(const item of group){
      const at=item.footprint.length===1?item.footprint[0]:-1;
      if(remaining.has(at) && fits(item,at) && same(item.row,cells[at]) && occupied.get(at)?.size===1){
        remaining.delete(at);
        goals.add(at);
        continue;
      }
      displaced.push({...item,position:{x:item.row.x,y:item.row.y},type});
    }
    for(const item of displaced){
      let best;
      for(const n of remaining){
        if(!fits(item,n))continue;
        if(best===undefined || distance(item.position,cells[n])<distance(item.position,cells[best]))best=n;
      }
      if(best!==undefined){item.target=best;remaining.delete(best);goals.add(best);}
    }
    plans.push(...displaced);
  }
  const todo=plans.filter(item=>item.target!==undefined);
  const jobs=[];
  const free=(n,id)=>![...(occupied.get(n) || [])].some(owner=>owner!==id);
  function move(item,n,temporary){
    const from=item.position,to=cells[n],columns=(to.x-from.x)/dx;
    const between=n-Math.sign(columns);
    const push=from.y===to.y && (Math.abs(columns)===1 || (Math.abs(columns)===2 && free(between,item.id)));
    const path=push && Math.abs(columns)===2?[cells[between],to]:[to];
    for(const cell of item.footprint){
      const owners=occupied.get(cell);
      owners?.delete(item.id);
      if(!owners?.size)occupied.delete(cell);
    }
    jobs.push({id:item.id,file:item.row.file,from,kind:push?'push':'sweep',path,type:item.type,temporary});
    reserve(n,item.id);
    item.position=to;item.footprint=[n];
  }
  let last=null;
  while(todo.length){
    const available=todo.filter(item=>free(item.target,item.id))
      .sort((a,b)=>last?distance(a.position,last)-distance(b.position,last):b.position.x-a.position.x);
    if(available.length){
      const item=available[0];
      move(item,item.target,false);
      last=item.position;
      todo.splice(todo.indexOf(item),1);
      continue;
    }
    const buffer=slots.find(n=>!goals.has(n) && !occupied.has(n));
    const item=todo.find(row=>!row.staged && row.footprint.some(n=>goals.has(n)));
    if(buffer===undefined || !item)break;
    item.staged=true;
    move(item,buffer,true);
    last=item.position;
  }
  if(todo.some(item=>item.staged)){
    // If a partially blocked cycle can't finish, only retain work before staging began.
    jobs.splice(jobs.findIndex(job=>job.temporary));
  }
  const total=jobs.filter(job=>!job.temporary).length;
  const pinned=rows.filter(row=>{
    if(!order.includes(row.type) || movable(row))return false;
    const band=bands.get(groupOf(row));
    if(!band)return true;
    const col=Math.round((row.x-cells[0].x)/dx),r=Math.round((row.y-cells[0].y)/dy);
    const place=col*height+r;
    return col<0 || col>=cols || r<0 || r>=height || place<band.first || place>band.last;
  });
  const notices=pinned.slice(0,10).map(({x,y,reason})=>({x,y,reason:reason || 'outside'}));
  if(shape)for(const n of goals)zones.push({type:'app',x:cells[n].x-dx*.16,y:cells[n].y+2,width:dx,height:dy*.84});
  return {jobs,zones,...(shape?{targets:[...goals].map(n=>cells[n])}:{}),steps:jobs.reduce((count,job)=>count+job.path.length,0),
    total,eligible:candidates.length,skipped:plans.length-total,pinned:pinned.length,notices};
}

module.exports=arrangeByType;
