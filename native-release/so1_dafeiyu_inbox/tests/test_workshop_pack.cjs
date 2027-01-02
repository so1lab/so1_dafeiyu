'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {encode,decode,inspect,handle}=require('../component/workshop-pack.cjs');
const {listen}=require('../component/local-api.cjs');
const {resolve}=require('../component/interactions.cjs');
const driver={roles:()=>({idle:'sleep',walk:'walk',celebrate:'jump',think:'sleep',magic:''}),
  clips:()=>['sleep','jump','walk'],sources:()=>({think:'similar',celebrate:'manual'})};
const rule={name:'试试',event:'headPat',period:'night',cooldown:60,idleSeconds:120,
  enabled:true,id:'private',sequence:[{parallel:[{action:'celebrate'},{say:'好耶'},{effect:'heart'}]},{wait:350},{action:'return_home'}]};
const load=obj=>decode(Buffer.from(JSON.stringify(obj)),driver);
test('包往返只保留玩法字段，不含映射、私有字段或启用标志',()=>{
  const text=encode({...rule,token:'secret',path:'C:\\home'},driver);
  assert.doesNotMatch(text,/private|enabled|secret|jump|sleep|path/);
  const decoded=decode(Buffer.from('\ufeff'+text),driver);
  const {id,...rest}=rule;
  assert.deepEqual(decoded,{...rest,enabled:false});
  assert.equal(encode(decoded,driver),text);
});
test('跨角色重解语义动作，待机与相似动作提示，精确素材和手动指定保留来源',()=>{
  const role=resolve({},['idle'],false,'idle');
  const alt={clips:()=>['idle'],roles:()=>({celebrate:role.celebrate.clip,idle:'idle'}),sources:()=>({celebrate:role.celebrate.source})};
  const other=decode(Buffer.from(encode({...rule,sequence:[{action:'celebrate'}]},driver)),alt);
  const a=inspect(other.sequence,alt);
  assert.equal(a.warnings,1);assert.equal(a.items[0].clip,'idle');
  const b=inspect([{action:'proud'},{action:'think'},{action:'magic'},{animation:'walk.webm'}],driver);
  assert.deepEqual(b.items.map(x=>x.source),['manual','similar','idle','file']);
  assert.equal(b.warnings,2);assert.ok(b.unbounded);
});
test('预检一次列出所有无效步骤和轨道冲突',()=>{
  const r=inspect([{action:'unknown'},{parallel:[{action:'think'},{action:'walk'}]},{wait:0},null,{wait:10}],driver);
  assert.equal(r.errors,4);assert.equal(r.items[1].error,'track_conflict');assert.equal(r.items[4].index,5);
  assert.equal(r.compatible,false);assert.equal(r.budget,10);
});
test('未知版本、自动启用、路径、非声明字段、嵌套、独立延迟、过长规则均拒绝',()=>{
  const pack=JSON.parse(encode(rule,driver));
  assert.throws(()=>load({...pack,version:2}),/pack_version/);
  for(const extra of [{id:'123'},{enabled:true},{event:'disk'},{command:'run'},
    {sequence:[{animation:'jump.webm'}]},{sequence:[{action:'../jump'}]},
    {sequence:[{parallel:[{parallel:[]}]}]},{sequence:[{parallel:[{say:'a'},{effect:'heart',delayMs:100}]}]},
    {sequence:Array(6).fill({wait:10000})},{sequence:Array(21).fill({wait:1})}]){
    assert.throws(()=>load({...pack,rule:{...pack.rule,...extra}}));
  }
  assert.throws(()=>decode(Buffer.alloc(65537),driver),/too_large/);
  assert.throws(()=>decode(Buffer.from([255]),driver),/invalid_pack/);
});
test('取消文件选择不落盘',async()=>{
  const cancel=async()=>({canceled:true});
  for(const op of ['import','export'])assert.deepEqual(await handle(op,rule,driver,null,
    {showOpenDialog:cancel,showSaveDialog:cancel}),{canceled:true});
});
test('预检 API 需授权且不入队，按 UTF-8 实际字节报告超限',async t=>{
  const server=await listen(driver,'fixture',0);t.after(()=>server.close());
  const post=(body,token='fixture')=>fetch('http://127.0.0.1:'+server.port+'/preflight',{method:'POST',
    headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)});
  const body={sequence:Array(12).fill({say:'鱼'.repeat(150)})};
  assert.equal((await post(body,'wrong')).status,401);
  assert.equal((await post({...body,unknown:1})).status,400);
  assert.equal((await post({sequence:[{say:'鱼'.repeat(23000)}]})).status,413);
  const response=await post(body);assert.equal(response.status,200);
  const r=await response.json();assert.equal(r.bytes,Buffer.byteLength(JSON.stringify(body)));
  assert.equal(r.apiFits,false);assert.equal(r.errors,0);
  assert.ok(!JSON.stringify(r).includes('鱼'));
});

test('随包示例使用实际角色清单，换成仅有待机素材的角色也可导入',()=>{
  const {roles}=require('../component/interactions.cjs');
  const schema=require('../../docs/workshop.schema.json');
  assert.deepEqual(schema.$defs.body.oneOf[0].properties.action.enum,[...Object.keys(roles),'return_home']);
  const actions=resolve({},['idle'],false,'idle');
  const values=key=>Object.fromEntries(Object.keys(roles).map(k=>[k,actions[k][key]]));
  const minimal={clips:()=>['idle'],roles:()=>values('clip'),sources:()=>values('source')};
  const bytes=require('node:fs').readFileSync(require.resolve('../../docs/headpat.so1.json'));
  const rule=decode(bytes,minimal);
  assert.equal(rule.enabled,false);
  assert.equal(inspect(rule.sequence,minimal).warnings,2);
  assert.deepEqual(decode(Buffer.from(encode(rule,minimal)),minimal),rule);
});
