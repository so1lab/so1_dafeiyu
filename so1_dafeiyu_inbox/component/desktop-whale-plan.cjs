'use strict';

const {grid,idOf,same,scatterTest}=require('./desktop-tidy-plan.cjs');

const recycleBinId=/\{645ff040-5081-101b-9f08-00aa002f954e\}$/i;

function recyclePreview(layout,area,protectedIds=new Set()){
  const desktop=grid({...layout,icons:layout.icons.filter(row=>!row.file || !protectedIds.has(idOf(row)))},area);
  const bin=desktop.rows.find(row=>!row.file && recycleBinId.test(row.id));
  if(!bin)return {bin,items:[]};
  const scattered=scatterTest(desktop);
  const items=desktop.rows.filter(row=>row.movable && row.recycleStamp && scattered(row))
    .sort((a,b)=>b.x-a.x || a.y-b.y)
    .map(row=>({...row,id:idOf(row)}));
  return {bin,items};
}

function arrangedWhaleIcons(layout,journal){
  const ids=new Set();
  if(!journal)return ids;
  const targets=new Set((journal.whaleTargets || []).map(point=>point.x+':'+point.y));
  const tracked=new Map(journal.items.map(row=>[row.id,row]));
  for(const icon of layout.icons){
    const id=idOf(icon),row=tracked.get(id);
    const atTarget=targets.has(icon.x+':'+icon.y);
    const atPreviousMove=row && !same(row.original,row.last) && same(icon,row.last);
    if(id && (atTarget || atPreviousMove))ids.add(id);
  }
  return ids;
}

// Blue region sampled from the supplied logo. The dotted cells preserve the
// white belly, face markings and the gap between the two tail flukes.
const whale=[
  '........................................#.................',
  '..........................#####........##.................',
  '.......................#######.........###................',
  '...........##################..........####...............',
  '.........####################..........######...........##',
  '.......######################..........#######.........###',
  '......########################.........########...########',
  '.....##########################........########.##########',
  '....############################.......##################.',
  '...###############################......#################.',
  '...################################.....################..',
  '..##################################.....###############..',
  '..###################################.....#############...',
  '.#####################################.....##########.....',
  '.######################################....########.......',
  '.####....###############################...######.........',
  '####.........####################################.........',
  '####...........################...###############.........',
  '####.............#############.....#############..........',
  '####...............##############...############..........',
  '####................###########.#....###########..........',
  '####.................############....###########..........',
  '#####.................###########.....##########..........',
  '#####..................###########.....########...........',
  '#####...................###########...#########...........',
  '.#####...................######################...........',
  '.#####...................#####################............',
  '.######...................####################............',
  '..#####....................##################.............',
  '..######...................##################.............',
  '...######...................################..............',
  '...######..........#.........##############...............',
  '....######.........###........############................',
  '....#######........#####......###########.................',
  '.....########......######......##########.................',
  '......########......#######.....###########...............',
  '.......#########...#########.....############.............',
  '........######################.....###########............',
  '.........#####################################............',
  '...........########################.......................',
  '............#####################.........................',
  '...............################...........................',
  '..................##########..............................',
];

function whaleSlots({dx,dy,cols,height,slots,count}){
  if(!count)return [];
  const open=new Set(slots);
  const width=whale[0].length,depth=whale.length;
  const cellRatio=width/depth*dy/dx;
  let best;
  for(let h=1;h<=height;h++){
    const ideal=Math.round(h*cellRatio);
    for(const w of new Set([ideal,ideal-1,ideal+1].map(value=>Math.max(1,Math.min(cols,value))))){
      if(w*h<count)continue;
      const distortion=Math.abs(w/h-cellRatio)/cellRatio;
      // Score the area covered by each icon cell, rather than punching holes
      // at regular intervals across whole rows when the logo has extra cells.
      const shape=[];
      const eye=w>=14 && h>=9?Math.floor(.484*h)*w+Math.floor(.54*w):-1;
      for(let r=0;r<h;r++)for(let c=0;c<w;c++){
        let coverage=0;
        for(const y of [.1,.3,.5,.7,.9])for(const x of [.1,.3,.5,.7,.9]){
          if(whale[Math.floor((r+y)*depth/h)][Math.floor((c+x)*width/w)]==='#')coverage++;
        }
        if(r*w+c!==eye && coverage>=11)shape.push({r,c,coverage});
      }
      const left=Math.floor((cols-w)/2),top=Math.floor((height-h)/2);
      for(const sx of [0,-2,2,-4,4])for(const sy of [0,-1,1,-2,2]){
        const x=left+sx,y=top+sy;
        if(x<0 || y<0 || x+w>cols || y+h>height)continue;
        const mapped=shape.map(({r,c,coverage})=>({id:(y+r)*cols+x+c,coverage}));
        const usable=mapped.filter(cell=>open.has(cell.id));
        // Fixed icons inside the silhouette or its white belly can both make
        // it harder to read. Prefer a clear patch of desktop for the logo.
        let fixed=0;
        for(let r=0;r<h;r++)for(let c=0;c<w;c++)if(!open.has((y+r)*cols+x+c))fixed++;
        const score=Math.abs(usable.length-count)+Math.max(0,count-usable.length)*8+
          fixed*2+distortion*count*.6+(Math.abs(sx)+Math.abs(sy))*.3;
        if(!best || score<best.score)best={score,usable,x,y,w,h};
      }
    }
  }
  if(!best)return slots.slice(0,count);
  const {usable,x,y,w,h}=best;
  const selected=usable.sort((a,b)=>b.coverage-a.coverage || a.id-b.id)
    .slice(0,count).map(cell=>cell.id);
  if(selected.length===count)return selected;

  // If a cramped desktop really cannot fit the outline, park overflow beside
  // it before filling any of the logo's negative space.
  const used=new Set(selected);
  const outside=n=>{
    const col=n%cols,row=Math.floor(n/cols);
    return col<x || col>=x+w || row<y || row>=y+h;
  };
  const overflow=slots.filter(n=>!used.has(n))
    .sort((a,b)=>Number(outside(b))-Number(outside(a)));
  return [...selected,...overflow.slice(0,count-selected.length)];
}

function compactSpacing(layout){
  return {...layout,
    sourceSpacing:{x:layout.StepX,y:layout.StepY},
    StepX:Math.max(20,Math.round(layout.StepX*.8)),
    StepY:Math.max(20,Math.round(layout.StepY*.74))
  };
}

module.exports={recyclePreview,arrangedWhaleIcons,whaleSlots,compactSpacing};
