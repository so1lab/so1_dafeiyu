const assert=require('node:assert/strict');
const vm=require('node:vm');
const install=require('../component/feed-menu.cjs');

const delivered=[];
let closed=0;
const existing={label:'查看余额',action:'show-balance'};
const sender={postMessage(message){delivered.push(message.type);}};
const context=vm.createContext({
  S:{mountContextMenu:options=>options},
  sprites:[{assetRoot:'main',closeMenu(){closed++;}}],
  window:sender
});
const args='(["回复QQ消息","待机","睡觉-起来"],["回复QQ消息","缺失素材"])';
vm.runInContext('('+install.toString()+')'+args,context);
vm.runInContext('('+install.toString()+')'+args,context);
const idle={label:'待机',children:[{label:'待机',anim:'待机'}]};
const root=[{label:'打开软件',action:'open-site'},existing,{label:'对话',action:'chat'}, {label:'动作',children:[idle]}];
const menu=context.S.mountContextMenu({tree:root,onAction:leaf=>{
  if(leaf.fishPreview)assert.equal(context.sprites[0].fishManualPreview,leaf.anim);
  delivered.push(leaf.action || leaf.anim);
}});
assert.equal(root.length,4);
assert.deepEqual(Array.from(menu.tree,leaf=>leaf.label),['打开软件','投喂大肥鱼','查看余额','对话','趣味交互','动作']);
const tools=menu.tree[4].children;
assert.deepEqual(Array.from(tools,leaf=>leaf.label),['交互设置','文件仓库','游戏模式','隔空互动']);
assert.equal(tools[0].hint,undefined);
assert.equal(tools[1].hint,'双击桌宠');
menu.onAction(menu.tree[1]);
for(const leaf of tools)menu.onAction(leaf);
menu.onAction(existing);
assert.equal(closed,5);
assert.deepEqual(delivered,['fish-feed-recommendation','fish-life-settings','fish-open-warehouse','fish-game-mode','fish-hands','show-balance']);
assert.deepEqual(Array.from(menu.tree[5].children,row=>row.label),['趣味动作','待机','其他已安装动作']);
assert.equal(root[3].children.length,1);
const previews=menu.tree[5].children[0].children;
assert.deepEqual(Array.from(previews,row=>row.anim),['回复QQ消息']);
assert.equal(menu.tree[5].children[2].children[0].anim,'睡觉-起来');
menu.onAction(previews[0]);
assert.equal(delivered.at(-1),'回复QQ消息');
assert.equal(context.sprites[0].fishManualPreview,undefined);
context.sprites[0].fishTaskGuard={tokens:new Set(['filing'])};
menu.onAction(previews[0]);
assert.equal(delivered.filter(x=>x==='回复QQ消息').length,1);
context.sprites[0].assetRoot='custom';
assert.equal(context.S.mountContextMenu({tree:root}).tree[5],root[3]);
sender.fishFeatures={prank:true};
const tidyContext=vm.createContext({
  S:{mountContextMenu:options=>options},sprites:[{assetRoot:'main',closeMenu(){}}],window:sender,
});
vm.runInContext('('+install.toString()+')([],[],true)',tidyContext);
const tidyMenu=()=>tidyContext.S.mountContextMenu({tree:root,onAction:()=>{}});
let tidy=tidyMenu();
const desktopTools=menu=>menu.tree.find(node=>node.label==='趣味交互').children;
assert.equal(tidy.tree.some(node=>node.label==='规整桌面图标'),false);
tidy.onAction(desktopTools(tidy).find(node=>node.label==='规整桌面图标').children[0]);
assert.equal(delivered.at(-1),'fish-tidy-preview');
tidy.onAction(desktopTools(tidy).find(node=>node.label==='坏心眼整理桌面'));
assert.equal(delivered.at(-1),'fish-tidy-mischievous');
sender.fishTidyState={active:true,canUndo:true};
tidy=tidyMenu();
tidy.onAction(desktopTools(tidy).find(node=>node.label==='停止桌面整理'));
assert.equal(delivered.at(-1),'fish-tidy-stop');
sender.fishTidyState.active=false;
tidy=tidyMenu();
tidy.onAction(tidy.tree.find(node=>node.label==='趣味交互').children.at(-1));
assert.equal(delivered.at(-1),'fish-tidy-undo');
console.log('PASS feed: native menu insertion, idempotence and action dispatch');
