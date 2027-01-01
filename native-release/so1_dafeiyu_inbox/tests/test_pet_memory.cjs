const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const open=require('../component/pet-memory.cjs');

async function main(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fish-memory-'));
  let at=new Date(2026,10,27,23,0).getTime(),notebook=open(dir,()=>at);
  try{
    const rule=notebook.insert('fish','work_move',true,{source:'chat',evidence:'工作时别跑来跑去',requestId:'req-1'});
    assert.equal(notebook.insert('fish','work_move',true,{requestId:'req-1'}),null);
    assert.equal(notebook.policy('fish',{working:true}).stationary,rule);
    assert.equal(notebook.policy('other',{working:true}).stationary,null);
    assert.equal(notebook.policy('fish',{working:false}).stationary,null);
    const quiet=notebook.insert('fish','quiet_hours',{start:'22:00',end:'07:00'});
    notebook.decide('fish','episode','observe_in_place',[rule]);
    notebook.close();notebook=open(dir,()=>at);
    assert.equal(notebook.policy('fish',{working:true}).stationary,rule);
    assert.equal(notebook.policy('fish').quiet,quiet);
    assert.equal(notebook.snapshot('fish',['episode']).decisions[0].evidence[0],rule);
    assert.equal(notebook.policy('fish',{at:new Date(2026,10,28,7,0).getTime()}).quiet,null);
    at++;
    const replacement=notebook.insert('fish','work_move',false);
    assert.equal(notebook.policy('fish',{working:true}).stationary,null);
    assert.equal(notebook.snapshot('fish').memories.find(x=>x.id===rule).status,'superseded');
    assert.equal(notebook.snapshot('fish').memories.find(x=>x.id===replacement).supersedes,rule);
    assert(notebook.forget('fish',replacement));
    assert(!notebook.snapshot('fish').memories.some(x=>x.key==='work_move'));
    const draft=notebook.insert('fish','note','在做桌宠', {suggestion:true,source:'model'});
    assert(!notebook.chatContext('fish').some(x=>x.text==='在做桌宠'));
    assert(!notebook.confirm('other',draft));
    assert(notebook.confirm('fish',draft));
    assert(notebook.chatContext('fish').some(x=>x.text==='在做桌宠'));
    const old=notebook.insert('fish','note','最早约定代号青檀');
    for(let i=0;i<155;i++){at++;notebook.insert('fish','note','合成新记忆 '+i);}
    assert(notebook.snapshot('fish').memories.some(row=>row.id===old));
    assert(notebook.snapshot('fish').memories.some(row=>row.id===quiet));
    assert.equal(notebook.chatContext('fish','还记得青檀吗')[0].text,'最早约定代号青檀');
    assert.equal(notebook.chatContext('other','青檀').length,0);
    assert.throws(()=>notebook.insert('fish','run_shell','cmd'));

    const {warehouseSearch}=require('../component/memory-search.cjs');
    const match=warehouseSearch([
      {name:'报价表.xlsx',path:'采购/报价表.xlsx',added:'2026-11-21 09:00:00'},
      {name:'报价表.xlsx',path:'新项目/报价表.xlsx',added:'2026-11-27 09:00:00'}
    ],'上周收进去的报价表在哪',new Date(2026,10,27,12));
    assert.equal(match.length,1);assert.equal(match[0].path,'采购/报价表.xlsx');
    const {warehouseOverview}=require('../component/memory-search.cjs');
    const overview=warehouseOverview([{...match[0],folder:'采购'}]);
    assert.deepEqual(overview.categories,[['采购',1]]);
  }finally{notebook.close();fs.rmSync(dir,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
