'use strict';
// Isolated role fixtures reuse bundled WebMs under new names. No real desktop icon or file is moved.
const {BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
module.exports=async function checkRoles({entry,helper,root,page,tmp}){
  const {create,actionsFor}=require(path.join(entry,'interactions.cjs'));
  const {evaluate,travel,strideFor}=require(path.join(entry,'archive.cjs')).motion;
  const motion=require(path.join(entry,'desktop-tidy-motion.cjs'));
  const prepare=require(path.join(entry,'game-mode.cjs')).prepare;
  const guard=require(path.join(entry,'task-guard.cjs'));
  for(const rich of [true,false]){
    const id=rich?'fox':'mini';
    const roleFolder=path.join(tmp,id);
    fs.mkdirSync(roleFolder);
    const animations={idle:['idle01'],moves:{actions:[{name:'M01'}]},clicks:['C01']};
    const videos={idle01:'待机呼吸休闲',M01:'歪头偷看',C01:'点击回应-元气挥手'};
    if(rich){
      Object.assign(videos,{Peek:'歪头偷看',Catch:'啊呜吞件',Push:'双手推箱子',Scan:'呆毛雷达',Lift:'被提起来'});
      animations.categories=[{id:'extra',actions:['Peek','Catch','Push','Scan','Lift']}];
    }
    for(const [name,file] of Object.entries(videos)){
      fs.copyFileSync(path.join(root,'assets/webm',file+'.webm'),path.join(roleFolder,name+'.webm'));
    }
    const pet=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});
    try{
      await pet.loadFile(page);
      const run=code=>pet.webContents.executeJavaScript(code);
      await run(`(()=>{
        class PetSprite {}
        const S={petTransform:()=>''};
        `+fs.readFileSync(path.join(helper,'sprite/playback.js'),'utf8')+`
        sprites[0]=Object.assign(new PetSprite(),{
          assetBase:`+JSON.stringify(pathToFileURL(roleFolder+path.sep).href)+`,assetRoot:'custom',
          animations:`+JSON.stringify(animations)+`,pet:{id:'custom'},dragState:{active:false},
          sleeping:false,frozen:false,halfW:60,halfH:75,size:120,pos:{x:100,y:200},front:0,gen:0,
          videoA:document.createElement('video'),videoB:document.createElement('video'),
          stopMove(){},stopThrow(){},sendBounds(x,y){this.pos={x,y}}
        });
      })()`);
      const pets=new Map([[id,pet]]);
      const api=create(pets,{},()=>{},[]);
      for(let i=0;i<60&&!api.update(id);i++)await new Promise(r=>setTimeout(r,30));
      const actions=actionsFor(pet);
      assert.equal(actions.gamePeek.clip,rich?'Peek':'idle01');
      assert.equal(actions.bite.clip,rich?'Catch':'idle01');
      assert.equal(actions.headPat.clip,'C01');
      const home=await evaluate(pet,prepare,id,actions.idle.clip,rich?actions.gamePeek.clip:null,rich?actions.lifted.clip:null);
      assert.ok(home.src.endsWith('idle01.webm'));
      assert.equal(home.peekUrl?.endsWith('Peek.webm')??false,rich);
      await run('delete sprites[0].fishGameToken');
      await evaluate(pet,guard,'acquire',id);
      const poses=require(path.join(entry,'feed-pose.cjs'))({pets,actionsFor});
      pet.isVisible=()=>true;
      const feed=poses.begin(pet);
      assert.ok(await feed.bite());
      assert.ok(await feed.canDeliver());
      await evaluate(pet,travel,210,0,'right',actions.walk,strideFor({w:120},actions.walk));
      assert.equal(await run('sprites[0].pos.x'),310);
      const actor=motion(pet,id);
      await actor.begin();
      await actor.scanStart();await actor.scanObserve();await actor.scanNod();await actor.scanFinish();
      await actor.push(false);await actor.follow({x:0,y:0},{x:20,y:0},true);
      await actor.sweep();await actor.trackSweep(true,60);await actor.recoverSweep(true);
      await actor.end();
      assert.equal(await run('sprites[0].anim'),'idle01');
      await evaluate(pet,guard,'release',id);
      assert.equal(await run('sprites[0].fishTaskGuard.tokens.size'),0);
    }finally{pet.destroy();}
  }
};
