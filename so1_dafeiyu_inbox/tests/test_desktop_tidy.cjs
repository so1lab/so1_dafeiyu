'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const test=require('node:test');
const {plan,same,signature}=require('../component/desktop-tidy-plan.cjs');
const journal=require('../component/desktop-tidy-journal.cjs');
const {refine,classifyApps}=require('../component/desktop-icon-types.cjs');
const arrangeByType=require('../component/desktop-group-plan.cjs');
const icon=(id,x,y,movable=true)=>({id,file:id+'.lnk',x,y,movable});
const layout=icons=>({Hwnd:42,X:0,Y:0,StepX:75,StepY:98,visible:true,auto:false,icons});
const area={x:0,y:0,width:900,height:1010};

test('rightmost first, one direct sweep per distant icon, protect system icons and other screens',()=>{
  const source=layout([icon('recycle',13,2,false),icon('current-app',13,100,false),icon('work',13,198,false),
    icon('tidy',13,296),icon('outer',688,100),icon('middle',538,198),icon('other-monitor',913,2)]);
  const result=plan(source,area);
  assert.deepEqual(result.jobs.map(job=>job.id),['outer','middle']);
  const positions=new Map(source.icons.map(row=>[row.id,row]));
  for(const job of result.jobs){
    assert.equal(job.kind,'sweep');
    assert.equal(job.path.length,1);
    for(const next of job.path){
      assert.ok(next.x<job.from.x);
      assert.ok(![...positions].some(([id,point])=>id!==job.id && same(point,next)));
      positions.set(job.id,next);
    }
  }
  assert.deepEqual(result.jobs.at(0).path.at(-1),{x:13,y:394});
  assert.equal(plan(source,area,{limit:1}).jobs.length,1);
  assert.equal(plan(source,area,{maxSteps:1}).steps,1);
  assert.equal(plan(source,area,{maxSteps:0}).limited,2);
  assert.equal(signature(source),signature({...source,icons:[...source.icons].reverse()}));
  assert.notEqual(signature(source),signature({...source,icons:source.icons.map(row=>({...row,movable:false}))}));
});

test('a diagonal move can fill a pocket with occupied sides',()=>{
  const source=layout([icon('above',13,2,false),icon('beside',88,100,false),icon('below',13,198,false),
    icon('outer',88,2)]);
  const result=plan(source,area);
  assert.equal(result.blocked,0);
  assert.equal(result.jobs.length,1);
  assert.equal(result.jobs[0].kind,'sweep');
  assert.deepEqual(result.jobs[0].path.at(-1),{x:13,y:100});
  assert.equal(result.jobs[0].path.length,1);
});

test('ordinary files, folders, and links all compete for the same left-hand cells',()=>{
  const source=layout([
    {...icon('folder',163,198),file:'Desktop/Notes'},
    {...icon('file',238,198),file:'Desktop/Notes.txt'},
    {...icon('link',313,198),file:'Desktop/Notes.lnk'},
  ]);
  const result=plan(source,area);
  assert.deepEqual(result.jobs.map(job=>job.id),['link','file','folder']);
  assert.ok(result.jobs.every(job=>job.path.at(-1).x===13));
});
test('the rightmost item sweeps directly into an isolated gap',()=>{
  const source=layout([icon('north',13,2,false),icon('east',88,100,false),icon('corner',163,100,false),
    icon('first',88,2),icon('next',163,2)]);
  const result=plan(source,{x:0,y:0,width:238,height:196});
  assert.deepEqual(result.jobs.map(job=>job.id),['next']);
  assert.deepEqual(result.jobs[0].path,[{x:13,y:100}]);
});
test('short horizontal moves push through each open cell',()=>{
  const result=plan(layout([icon('near',163,198)]),area);
  assert.equal(result.jobs[0].kind,'push');
  assert.deepEqual(result.jobs[0].path,[{x:88,y:198},{x:13,y:198}]);
  assert.equal(plan(layout([icon('near',163,198)]),area,{maxSteps:1}).limited,1);
});
test('long horizontal and blocked horizontal moves both use one sweep',()=>{
  const far=plan(layout([icon('far',463,198)]),area);
  assert.equal(far.jobs[0].kind,'sweep');
  assert.deepEqual(far.jobs[0].path,[{x:13,y:198}]);
  const blocked=plan(layout([icon('near',163,198),icon('obstacle',88,198,false)]),area);
  assert.equal(blocked.jobs[0].kind,'sweep');
  assert.deepEqual(blocked.jobs[0].path,[{x:13,y:198}]);
});
test('the sparse last column of the left block is not scattered',()=>{
  const grouped=layout([icon('anchor',13,2),icon('inner',88,2),icon('edge',163,100)]);
  assert.ok(plan(grouped,area).jobs.some(job=>job.id==='edge'));
  const first=plan(grouped,area,{scatterOnly:true});
  assert.equal(first.eligible,0);
  assert.deepEqual(first.jobs,[]);
});
test('a file in the next column but several rows below the block is scattered',()=>{
  const source=layout([icon('anchor',13,2),icon('inner',88,2),icon('edge',163,100),
    icon('isolated',238,296),icon('far',538,296)]);
  const result=plan(source,area,{scatterOnly:true});
  assert.deepEqual(result.jobs.map(job=>job.id),['far','isolated']);
  assert.ok(result.jobs.every(job=>job.path.at(-1).x<job.from.x));
});

test('a detached icon is collected even when an attached arm extends farther right',()=>{
  const input=layout([icon('anchor',13,2),icon('one',88,2),icon('two',163,2),
    icon('three',238,2),icon('edge',313,2),icon('detached',238,296)]);
  assert.deepEqual(plan(input,area,{scatterOnly:true}).jobs.map(job=>job.id),['detached']);
});
test('step one only collects detached icons and still labels protected outliers',()=>{
  const source=layout([icon('left',13,2),icon('last-in-block',88,198),
    icon('detached',538,198),{...icon('open',613,198,false),reason:'active'}]);
  const first=plan(source,area,{scatterOnly:true});
  assert.deepEqual(first.jobs.map(job=>job.id),['detached']);
  assert.deepEqual(first.notices,[{x:613,y:198,reason:'active'}]);
  const emptyLeft=plan(layout([icon('detached',538,198)]),area,{scatterOnly:true});
  assert.deepEqual(emptyLeft.jobs[0].path,[{x:13,y:198}]);
});
test('off-grid icons land in a safe cell and respect protected footprints',()=>{
  const source=layout([icon('one',13,2,false),icon('two',13,100,false),icon('three',13,198,false),
    icon('offgrid-protected',88,149,false),icon('offgrid',544,199)]);
  const result=plan(source,area);
  assert.equal(result.jobs.length,1);
  const job=result.jobs[0];
  assert.deepEqual(job.from,{x:544,y:199});
  assert.equal(job.kind,'sweep');
  assert.deepEqual(job.path,[{x:13,y:296}]);
  assert.ok(job.path.every(cell=>cell.x!==88 || (cell.y!==100 && cell.y!==198)));
});

test('DeepSeek refinement sends basenames only and cannot replace the Windows type',async()=>{
  const app={file:'C:/Users/private/Desktop/Editor.lnk',type:'app'};
  const file={file:'C:/Users/private/Desktop/Example.xlsx',type:'file'};
  const result=await refine((method,route,body)=>{
    assert.equal(method,'POST');
    assert.equal(route,'/dsh-pet-7340/desktop-icon-types');
    assert.deepEqual(JSON.parse(body).items,[
      {id:0,type:'app',name:'Editor.lnk'},{id:1,type:'file',name:'Example.xlsx'}]);
    return Promise.resolve({body:JSON.stringify({ok:true,text:JSON.stringify({items:[
      {id:0,group:'开发'},{id:1,group:'游戏'},{id:99,group:'文档'}
    ]})})});
  },[app,file,{type:'system',file:'C:/Windows/system32/notepad.exe'}]);
  assert.equal(result.count,2);
  assert.deepEqual([...result.tags],[[app,'开发']]);
});

test('type layout stages a swap into an empty cell and reverses every move in order',()=>{
  const typed=(id,x,type)=>({...icon(id,x,2),type});
  const input=layout([
    typed('folder',13,'folder'),typed('app',88,'app'),typed('doc',163,'file'),typed('bin',238,'system')
  ]);
  const result=arrangeByType(input,{x:0,y:0,width:540,height:87});
  assert.deepEqual(result.zones.map(zone=>zone.type),['app','folder','file']);
  assert.equal(result.total,2);
  assert.equal(result.jobs.filter(job=>job.temporary).length,1);
  const state=new Map(input.icons.map(row=>[row.id,{x:row.x,y:row.y}]));
  const record={moves:[],items:input.icons.map(row=>({id:row.id,last:state.get(row.id),original:state.get(row.id)}))};
  function step(id,to,undo){
    assert.ok(![...state].some(([key,pos])=>key!==id && same(pos,to)));
    const row=record.items.find(item=>item.id===id),from=state.get(id);
    record.pending={id,from,to,undo};
    state.set(id,to);
    // The same path is used after an unexpected exit between a move and its acknowledgement.
    journal.recover(record,{icons:[...state].map(([id,pos])=>({id,...pos}))});
    assert.equal(record.pending,undefined);
    assert.ok(same(row.last,to));
  }
  for(const job of result.jobs)for(const to of job.path)step(job.id,to,false);
  assert.deepEqual([...state.values()].map(point=>point.x),[88,13,163,238]);
  while(record.moves.length){
    const move=record.moves.at(-1);
    step(move.id,move.from,true);
  }
  assert.deepEqual([...state.values()].map(point=>point.x),[13,88,163,238]);
  const full=arrangeByType(input,{x:0,y:0,width:300,height:87});
  assert.equal(full.jobs.length,0);assert.equal(full.skipped,2);
});

test('automatic grouping reviews application names together and preserves local matches on failure',async()=>{
  const app=(id,name)=>({id,type:'app',file:'C:/Private/Desktop/'+name});
  const icons=[app('word','Microsoft Word.lnk'),app('git','Git Bash.lnk'),app('game','Unknown Game.url'),
    app('unknown','FieldNotes.lnk'),{id:'doc',type:'file',file:'C:/Private/Desktop/Notes.docx'}];
  let request,status;
  const host=async (_method,_route,body)=>{
    request=JSON.parse(body);
    return {body:JSON.stringify({ok:true,text:'{"g":[7,1,5,0]}'})};
  };
  const tags=await classifyApps(host,icons,undefined,(...args)=>{status=args;});
  assert.deepEqual(request,{compact:true,items:[
    {id:0,type:'app',name:'Microsoft Word.lnk'},{id:1,type:'app',name:'Git Bash.lnk'},
    {id:2,type:'app',name:'Unknown Game.url'},{id:3,type:'app',name:'FieldNotes.lnk'}]});
  assert.deepEqual(status,['deepseek',4]);
  assert.deepEqual([...tags],[['word','办公'],['git','开发'],['game','游戏'],['unknown','办公']]);
  assert.equal((await classifyApps(async()=>{throw Error('offline');},icons)).get('unknown'),'其他');
  const controller=new AbortController();
  const waiting=classifyApps(()=>new Promise(()=>{}),icons,controller.signal);
  controller.abort();
  assert.equal((await waiting).get('unknown'),'其他');
});

test('application purposes reserve separate slots and leave active apps where they are',()=>{
  const typed=(id,x,y,type,movable=true)=>({...icon(id,x,y,movable),type});
  const input=layout([typed('game',13,2,'app'),typed('active',13,100,'app',false),
    typed('office-b',13,198,'app'),typed('dev',88,2,'app'),typed('office-a',88,100,'app'),
    typed('folder',88,198,'folder'),typed('file',163,2,'file')]);
  const groups=new Map([['game','游戏'],['active','游戏'],['office-a','办公'],['office-b','办公'],['dev','开发']]);
  const board={x:0,y:0,width:540,height:295};
  const result=arrangeByType(input,board,groups);
  assert.deepEqual(result.zones.filter(zone=>zone.label).map(zone=>zone.appPurpose || zone.type),
    ['办公','开发','游戏','folder','file']);
  const positions=new Map(input.icons.map(row=>[row.id,{x:row.x,y:row.y}]));
  for(const job of result.jobs){
    assert.notEqual(job.id,'active');
    for(const to of job.path){
      assert.ok(![...positions].some(([id,at])=>id!==job.id && same(at,to)));
      positions.set(job.id,to);
    }
  }
  const sorted=input.icons.map(row=>({...row,...positions.get(row.id)}))
    .sort((a,b)=>a.x-b.x || a.y-b.y).filter(row=>row.movable);
  assert.deepEqual(sorted.map(row=>groups.get(row.id) || row.type),['办公','办公','开发','游戏','folder','file']);
  assert.equal(arrangeByType(layout(sorted.concat(input.icons[1])),board,groups).total,0);
});

test('starting an application does not resize its type band or shift other types',()=>{
  const typed=(id,x,y,type)=>({...icon(id,x,y),type});
  const input=layout([
    typed('app-a',13,2,'app'),typed('app-b',13,100,'app'),typed('app-c',88,2,'app'),
    typed('folder',88,100,'folder'),typed('doc',163,2,'file'),
  ]);
  const board={x:0,y:0,width:570,height:197};
  const before=arrangeByType(input,board);
  input.icons[1].movable=false;
  const after=arrangeByType(input,board);
  const edges=plan=>plan.zones.map(zone=>[zone.type,zone.x,zone.width]);
  assert.deepEqual(edges(after),edges(before));
  assert.equal(after.total,0);
});

test('the next type fills available holes in the previous column instead of leaving blank bands',()=>{
  const typed=(id,x,y,type,movable=true)=>({...icon(id,x,y,movable),type});
  const input=layout([
    typed('system',13,2,'system',false),
    typed('app-a',13,100,'app'),typed('app-b',88,198,'app'),
    typed('folder',163,198,'folder'),typed('doc',238,198,'file'),
  ]);
  const board={x:0,y:0,width:570,height:393};
  const plan=arrangeByType(input,board);
  for(const job of plan.jobs){
    const icon=input.icons.find(row=>row.id===job.id);
    for(const to of job.path){
      assert.ok(!input.icons.some(row=>row!==icon && same(row,to)));
      Object.assign(icon,to);
    }
  }
  assert.deepEqual(input.icons.map(({x,y})=>[x,y]),[[13,2],[13,100],[13,198],[13,296],[88,2]]);
  assert.equal(arrangeByType(input,board).total,0);
});

test('a protected shortcut outside its category is marked even when everything movable is sorted',()=>{
  const row=(id,x,y,type,movable,reason)=>({...icon(id,x,y,movable),type,reason});
  const input=layout([
    row('active-inside',13,2,'app',false,'active'),row('app',13,100,'app',true),
    row('doc',88,2,'file',true),row('active-outside',238,2,'app',false,'active'),
  ]);
  const result=arrangeByType(input,{x:0,y:0,width:540,height:197});
  assert.equal(result.total,0);
  assert.equal(result.pinned,1);
  assert.deepEqual(result.notices,[{x:238,y:2,reason:'active'}]);
});

test('durable interrupted move, ambiguous external edit, and unchanged write',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'so1-tidy-test-'));
  try{
    const file=path.join(root,'layout.json');
    const from={x:13,y:2},to={x:88,y:2};
    const make=()=>({items:[{id:'shortcut',original:from,last:from}],pending:{id:'shortcut',from,to}});
    journal.save(file,make());
    let saved=journal.read(file);
    journal.recover(saved,layout([icon('shortcut',88,2)]));
    assert.deepEqual(saved.items[0].last,to);
    assert.equal(saved.pending,undefined);
    journal.save(file,saved);
    assert.deepEqual(journal.read(file),saved);
    saved=make();journal.recover(saved,layout([icon('shortcut',163,2)]));
    assert.equal(saved.items[0].uncertain,true);
    saved=make();journal.recover(saved,layout([icon('shortcut',13,2)]));
    assert.deepEqual(saved.items[0].last,from);
    assert.equal(saved.items[0].uncertain,undefined);
    journal.clear(file);
    assert.equal(journal.read(file),null);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
