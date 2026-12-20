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
const {recyclePreview,whaleSlots,compactSpacing}=require('../component/desktop-whale-plan.cjs');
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


test('mischief previews only stamped detached files and requires the actual Recycle Bin',()=>{
  const bin={id:'::{645FF040-5081-101B-9F08-00AA002F954E}',x:13,y:2};
  const items=[
    {...icon('left',13,100),recycleStamp:'left'},
    {...icon('outer',688,100),recycleStamp:'outer'},
    {...icon('running',613,198,false),recycleStamp:'running'},
    icon('folder',613,296),
    {...icon('other-screen',913,100),recycleStamp:'other'},
  ];
  assert.deepEqual(recyclePreview(layout(items),area).items,[]);
  const preview=recyclePreview(layout([bin,...items]),area);
  assert.equal(preview.bin,bin);
  assert.deepEqual(preview.items.map(item=>item.id),['outer']);
});

test('whale layout fills the outline without moving a pinned icon and can unwind each move',()=>{
  const pinned={...icon('bin',463,394,false),type:'system'};
  const icons=Array.from({length:25},(_,i)=>({
    ...icon('whale-'+i,13+(i%5)*75,2+Math.floor(i/5)*98),type:i%2?'app':'file'
  }));
  const input=layout([...icons,pinned]);
  const result=arrangeByType(input,area,null,whaleSlots);
  assert.equal(result.skipped,0);
  assert.equal(result.targets.length,icons.length);
  assert.ok(!result.targets.some(target=>same(target,pinned)));
  const points=new Map(input.icons.map(item=>[item.id,item]));
  const verifyMove=(job,from,to)=>{
    assert.ok(same(points.get(job.id),from));
    assert.ok(![...points].some(([id,point])=>id!==job.id && same(point,to)));
    points.set(job.id,to);
  };
  for(const job of result.jobs)verifyMove(job,job.from,job.path.at(-1));
  assert.ok(icons.every(icon=>result.targets.some(target=>same(target,points.get(icon.id)))));
  for(const job of result.jobs.toReversed())verifyMove(job,job.path.at(-1),job.from);
  assert.ok(input.icons.every(icon=>same(icon,points.get(icon.id))));
});


test('whale fillers survive restart for undo and leave edited or unrelated files alone',async()=>{
  const {temporaryIcons,isTemporary}=require('../component/desktop-whale-icons.cjs');
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'dafeiyu-whale-test-'));
  try{
    const desktop=path.join(directory,'desktop');
    fs.mkdirSync(desktop);
    const log=path.join(directory,'fillers.json');
    const fillers=temporaryIcons(log,desktop);
    await fillers.add(3,()=>{});
    const names=fs.readdirSync(desktop).sort();
    assert.equal(names.length,3);
    assert.ok(names.every(isTemporary));
    const edited=path.join(desktop,names[0]),deleted=path.join(desktop,names[1]);
    const original=path.join(desktop,'user.ico');
    fs.writeFileSync(edited,'user edited this');
    fs.unlinkSync(deleted);
    fs.writeFileSync(original,'user icon');
    const reopened=temporaryIcons(log,desktop);
    assert.equal(reopened.pending(),true);
    assert.equal(await reopened.clean(()=>{}),1);
    assert.equal(reopened.pending(),false);
    assert.equal(fs.readFileSync(edited,'utf8'),'user edited this');
    assert.equal(fs.readFileSync(original,'utf8'),'user icon');
    assert.equal(await reopened.clean(()=>{}),0);
  }finally{fs.rmSync(directory,{force:true,recursive:true});}
});


test('compact whale uses its own tighter pitch and still assigns 90 safe target cells',()=>{
  const desktop={x:0,y:0,width:2560,height:1392};
  const input=layout(Array.from({length:90},(_,i)=>({
    ...icon('compact-'+i,13+Math.floor(i/13)*75,2+(i%13)*98),type:'file'
  })));
  const compact=compactSpacing(input);
  assert.deepEqual([compact.StepX,compact.StepY],[60,73]);
  const result=arrangeByType(compact,desktop,null,whaleSlots);
  assert.equal(result.eligible,90);
  assert.equal(result.skipped,0);
  assert.equal(result.targets.length,90);
  assert.ok(result.targets.some(point=>(point.x-13)%input.StepX!==0 || (point.y-2)%input.StepY!==0));
  for(const a of result.targets)for(const b of result.targets){
    if(a===b)continue;
    assert.ok(Math.abs(a.x-b.x)>=input.StepX/2 || Math.abs(a.y-b.y)>=input.StepY/2);
  }
});


test('short-named filler icons are spread across the whale and legacy names still match',()=>{
  const {isTemporary}=require('../component/desktop-whale-icons.cjs');
  const desktop={x:0,y:0,width:2560,height:1392};
  const input=compactSpacing(layout(Array.from({length:90},(_,i)=>{
    const row=icon('distributed-'+i,13+Math.floor(i/13)*75,2+(i%13)*98);
    return {...row,type:'file',file:i<30?'鲸-'+i.toString(16).padStart(5,'0')+'.ico':row.file};
  })));
  assert.ok(isTemporary('鲸形补位-d21c6a45-9c5d-4155-8ac7-605c71af4f34.ico'));
  const result=arrangeByType(input,desktop,null,whaleSlots,isTemporary);
  assert.equal(result.skipped,0);
  const current=new Map(input.icons.map(row=>[row.id,row]));
  for(const job of result.jobs)current.set(job.id,{...current.get(job.id),...job.path.at(-1)});
  const mid=(Math.min(...result.targets.map(p=>p.x))+Math.max(...result.targets.map(p=>p.x)))/2;
  const left=[...current.values()].filter(row=>isTemporary(row.file) && row.x<mid).length;
  assert.ok(left>=8 && left<=22,'fillers are spread across both halves');
});


test('undo rebases after an external change and restores independent icons behind a blocked original',()=>{
  const actual=layout([
    icon('a',88,2),icon('b',163,2),icon('fixed',13,2,false),
    icon('c',313,2),icon('d',388,2),icon('e',538,2)
  ]);
  const items=[
    {id:'a',original:{x:13,y:2},last:{x:88,y:100},uncertain:true},
    {id:'b',original:{x:88,y:2}},
    {id:'c',original:{x:388,y:2}},
    {id:'d',original:{x:313,y:2}},
    {id:'e',original:{x:463,y:2}}
  ];
  journal.syncPositions({items},actual);
  assert.deepEqual(items[0].last,{x:88,y:2});
  assert.equal(items[0].uncertain,undefined);
  const positions=new Map(actual.icons.map(icon=>[icon.id,icon]));
  for(const {id,to} of journal.planRestore(actual,area,items)){
    assert.ok(![...positions].some(([owner,pos])=>owner!==id && same(pos,to)));
    positions.set(id,to);
  }
  for(const row of items.slice(1))assert.ok(same(positions.get(row.id),row.original),row.id);
  assert.ok(same(positions.get('fixed'),items[0].original));
  assert.ok(!same(positions.get('a'),items[0].original));
  const observed={...actual,icons:actual.icons.map(icon=>({...icon,...positions.get(icon.id)}))};
  assert.deepEqual(journal.planRestore(observed,area,items),[]);
});


test('the chat trigger consumes only a trusted, explicit desktop command',()=>{
  const vm=require('node:vm');
  const {classifyMischiefChat,installDesktopChatMischief}=require('../component/desktop-chat-mischief.cjs');
  for(const text of ['你也太菜了吧','大肥鱼，你真笨！','哈哈你根本不会整理桌面','你连桌面都不会整理']){
    assert.equal(classifyMischiefChat(text),'taunt',text);
  }
  for(const text of ['你整理得不太好','你不太笨','你笨吗','他说你真笨','测试：你太菜了吧',
    '「你太菜了吧」是什么意思','你太菜了吧，别整理桌面','坏心眼整理桌面','这个人真笨']){
    assert.equal(classifyMischiefChat(text),false,text);
  }
  for(const text of ['小胖子，帮我整理桌面','大肥鱼小胖子，帮我把桌面整理一下','小胖子，你能帮我整理桌面吗','收拾一下桌面，小胖子','小胖子 快别闲着了 快给我整理桌面!']){
    assert.equal(classifyMischiefChat(text),'nickname',text);
  }
  for(const text of ['小胖子','小胖子，帮我整理仓库','帮我整理桌面','有人说小胖子帮我整理桌面','小胖子，别整理桌面','小胖子 别闲着了，但别整理桌面','「小胖子，整理桌面」']){
    assert.equal(classifyMischiefChat(text),false,text);
  }
  const sent=[],handlers=new Map();
  let closed=0,prevented=0,intercepted=0,now=100;
  const input={value:'小胖子 快别闲着了 快给我整理桌面!',addEventListener(name,cb){handlers.set(name,cb);}};
  const context={S:{mountChatDialog(){return {el:{querySelector:()=>input},close(){closed++;}};}},
    window:{fishFeatures:{prank:true,chatPrank:true},postMessage:message=>sent.push(message.text)},performance:{now:()=>now}};
  vm.runInNewContext('('+installDesktopChatMischief.toString()+')('+classifyMischiefChat.toString()+')',context);
  context.S.mountChatDialog({surface:'web',petId:'main'});
  assert.equal(handlers.size,0);
  context.S.mountChatDialog({surface:'desktop',petId:'main'});
  const key=handlers.get('keydown');
  const enter={key:'Enter',isTrusted:true,preventDefault(){prevented++;},stopImmediatePropagation(){intercepted++;}};
  key({...enter,isTrusted:false});
  handlers.get('compositionstart')();
  key(enter);
  handlers.get('compositionend')();
  key(enter);
  assert.deepEqual(sent,[]);
  now+=100;
  key(enter);
  assert.deepEqual(sent,[input.value]);
  assert.deepEqual([closed,prevented,intercepted],[1,1,1]);
  input.value='小胖子，别整理桌面';
  key(enter);
  assert.equal(sent.length,1);
});


test('compact whale keeps movable icons left of the dense grid origin',()=>{
  const {grid}=require('../component/desktop-tidy-plan.cjs');
  const desktop={x:0,y:0,width:2560,height:1392};
  const middle=Array.from({length:77},(_,i)=>({
    ...icon('center-'+i,688+(i%11)*60,221+Math.floor(i/11)*73),type:'file'
  }));
  const left=Array.from({length:13},(_,i)=>({...icon('left-'+i,13,100+i*98),type:'app'}));
  const pinned={...icon('recycle-bin',13,2,false),type:'system'};
  const input=compactSpacing(layout([...middle,...left,pinned]));
  const desktopGrid=grid(input,desktop);
  assert.equal(desktopGrid.cells[0].x,28);
  assert.ok(left.every(icon=>desktopGrid.candidates.some(item=>item.id===icon.id)));
  const result=arrangeByType(input,desktop,null,whaleSlots);
  assert.equal(result.eligible,90);
  assert.equal(result.targets.length,90);
  assert.equal(result.skipped,0);
  assert.ok(left.every(icon=>result.jobs.some(job=>job.id===icon.id)));
  assert.ok(!result.jobs.some(job=>job.id===pinned.id));
});


test('a whale reflow still recycles detached files while protecting the existing shape',()=>{
  const {arrangedWhaleIcons}=require('../component/desktop-whale-plan.cjs');
  const bin={id:'::{645FF040-5081-101B-9F08-00AA002F954E}',x:13,y:2};
  const body={...icon('body',463,296),recycleStamp:'body'};
  const added={...icon('new-file',688,100),recycleStamp:'new'};
  const displaced={...icon('displaced',763,198),recycleStamp:'moved-out'};
  const locked=icon('active',763,2,false);
  const input=layout([bin,body,added,displaced,locked]);
  const journal={whaleTargets:[{x:463,y:296},{x:538,y:296},{x:13,y:2}],items:[
    {id:body.id,original:{x:13,y:198},last:{x:463,y:296}},
    {id:displaced.id,original:{x:13,y:296},last:{x:538,y:296}},
  ]};
  const protectedIds=arrangedWhaleIcons(input,journal);
  assert.ok(protectedIds.has(body.id));
  assert.ok(!protectedIds.has(displaced.id));
  const result=recyclePreview(input,area,protectedIds);
  assert.equal(result.bin,bin);
  assert.deepEqual(result.items.map(row=>row.id),['displaced','new-file']);
});


test('undo spares fixed icons and puts blocked originals after the last settled cell',()=>{
  const placed=layout([
    icon('protected-a',13,2,false),icon('protected-b',13,100,false),
    icon('settled-end',88,198),icon('other-monitor',913,2,false),
    icon('b',463,2),icon('a',538,2),icon('available-original',613,2),icon('running',688,2,false)
  ]);
  const rows=[
    {id:'b',original:{x:13,y:100}},
    {id:'a',original:{x:13,y:2}},
    {id:'available-original',original:{x:13,y:198}},
    {id:'running',original:{x:13,y:100}}
  ];
  assert.deepEqual(journal.planUndoTail(placed,area,rows),[
    {id:'a',to:{x:88,y:296}},
    {id:'b',to:{x:88,y:394}},
  ]);
  const retry=layout(placed.icons.map(row=>row.id==='a'?{...row,x:88,y:296}:row));
  rows[1].fallback={x:88,y:296};
  assert.deepEqual(journal.planUndoTail(retry,area,rows),[{id:'b',to:{x:88,y:394}}]);
});


test('whale can be replanned around a rejected icon after partial movement',()=>{
  const desktop={x:0,y:0,width:2560,height:1392};
  const input=compactSpacing(layout(Array.from({length:30},(_,i)=>({
    ...icon('replan-'+i,13+Math.floor(i/13)*75,2+(i%13)*98),type:'file'
  }))));
  const first=arrangeByType(input,desktop,null,whaleSlots);
  const applied=first.jobs[0],rejected=first.jobs[1];
  const observed={...input,icons:input.icons.map(row=>row.id===applied.id
    ? {...row,...applied.path.at(-1)}:row.id===rejected.id?{...row,movable:false}:row)};
  const plan=arrangeByType(observed,desktop,null,whaleSlots);
  assert.equal(plan.eligible,29);
  assert.equal(plan.targets.length,29);
  assert.equal(plan.skipped,0);
  assert.ok(!plan.jobs.some(job=>job.id===rejected.id));
  const pinned=observed.icons.find(row=>row.id===rejected.id);
  assert.ok(!plan.targets.some(target=>Math.abs(target.x-pinned.x)*2<75 && Math.abs(target.y-pinned.y)*2<98));
});
