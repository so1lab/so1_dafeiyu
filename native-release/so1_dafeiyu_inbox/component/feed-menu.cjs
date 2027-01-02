// Run inside the dsh-pet desktop renderer, preserving its native menu and focus handling.
module.exports=function installFeedMenu(installed=[],extension=[],desktopTidy=false){
  const shared=typeof S!=='undefined'?S:null;
  if(!shared || typeof shared.mountContextMenu!=='function' || shared.fishFeedMenuInstalled)return;
  const mount=shared.mountContextMenu;
  const feed={label:'投喂大肥鱼',action:'fish-feed-recommendation'};
  const settings={label:'交互设置',action:'fish-life-settings'};
  const warehouse={label:'文件仓库',hint:'双击桌宠',action:'fish-open-warehouse'};
  const tools={label:'趣味交互',children:[
    settings,warehouse,
    {label:'游戏模式',hint:'藏到屏幕边',action:'fish-game-mode'},
    {label:'隔空互动',hint:'抓取 · 弹飞',action:'fish-hands'}
  ]};
  const graph={label:'记忆星图',action:'fish-memory-cabin'};
  const tidy={label:'规整桌面图标',action:'fish-tidy-preview'};
  const types={label:'查看图标类型',action:'fish-tidy-types'};
  const grouped={label:'按类型整理桌面',action:'fish-tidy-grouped'};
  const mischievous={label:'坏心眼整理桌面',action:'fish-tidy-mischievous'};
  const undo={label:'撤销桌面整理',action:'fish-tidy-undo'};
  const stop={label:'停止桌面整理',action:'fish-tidy-stop'};
  const actions=new Set([graph.action,feed.action,...tools.children.map(item=>item.action),tidy.action,types.action,grouped.action,mischievous.action,undo.action,stop.action]);
  const custom=new Set(extension);
  const local=new Set(installed);
  function addPreviews(tree){
    const sprite=typeof sprites!=='undefined'?sprites[0]:null;
    if(sprite?.assetRoot!=='main' || !installed.length)return;
    const index=tree.findIndex(item=>item.label==='动作' && Array.isArray(item.children));
    const native=index>=0?tree[index].children:[];
    const listed=new Set();
    function collect(items){
      for(const item of items){
        if(item.anim)listed.add(item.anim);
        if(Array.isArray(item.children))collect(item.children);
      }
    }
    collect(native);
    const missingExtension=extension.filter(name=>local.has(name) && !listed.has(name));
    const other=installed.filter(name=>!custom.has(name) && !listed.has(name));
    const group=(label,names)=>({label,children:names.map(anim=>({label:anim,anim,fishPreview:true}))});
    if(!missingExtension.length && !other.length)return;
    const children=[...native];
    if(missingExtension.length)children.unshift(group('趣味动作',missingExtension));
    if(other.length)children.push(group('其他已安装动作',other));
    const branch={label:'动作',children};
    if(index>=0)tree[index]=branch;
    else tree.push(branch);
  }
  shared.mountContextMenu=function(options){
    const tree=[...options.tree];
    tree.splice(tree.findIndex(item=>item.action==='open-site')+1,0,feed);
    const chat=tree.findIndex(item=>item.action==='chat');
    tree.splice(chat<0?tree.indexOf(feed)+1:chat+1,0,tools);
    const flags=window.fishFeatures || {};
    warehouse.hint=flags.doubleClick===false?'':'双击桌宠';
    if(desktopTidy && typeof sprites!=='undefined' && (sprites[0]?.assetRoot==='main' || flags.compatible)){
      const state=window.fishTidyState;
      const desktopActions=state?.active?[stop]:[
        ...(flags.tidy===false?[]:[{label:'规整桌面图标',children:[{...tidy,label:'推回左侧'},grouped,types]}]),
        ...(flags.prank?[mischievous]:[]),...(state?.canUndo?[undo]:[])];
      tree[tree.indexOf(tools)]={...tools,children:[...tools.children,...desktopActions]};
    }
    if(window.so1MemoryGraph){
      const i=tree.findIndex(x=>x.label==='趣味交互'&&x.children?.some(c=>c.action==='fish-life-settings'));
      if(i>=0)tree[i]={...tree[i],children:[...tree[i].children,graph]};
    }
    addPreviews(tree);
    const menu=mount.call(this,{...options,tree,onAction(leaf){
      if(leaf?.fishPreview){
        const sprite=typeof sprites!=='undefined'?sprites[0]:null;
        if(!sprite || sprite.fishTaskGuard?.tokens.size){sprite?.closeMenu();return;}
        // Use the native playback path, without invoking the task or sending anything to QQ.
        sprite.fishManualPreview=leaf.anim;
        try{return options.onAction(leaf);}
        finally{delete sprite.fishManualPreview;}
      }
      if(!actions.has(leaf?.action))return options.onAction(leaf);
      if(typeof sprites!=='undefined')sprites[0]?.closeMenu();
      window.postMessage({type:leaf.action},'*');
    }});
    // dsh-pet builds every submenu when mounting. Style only our own first row.
    for(const column of menu?.el?.querySelectorAll('.dsh-pet-menu-column')||[]){
      const label=column.children[0]?.querySelector('.dsh-pet-menu-label');
      if(label?.textContent!==settings.label ||
         column.children[1]?.querySelector('.dsh-pet-menu-label')?.textContent!==warehouse.label)continue;
      label.style.color='#b72b18';
      label.style.fontWeight='600';
      break;
    }
    return menu;
  };
  shared.fishFeedMenuInstalled=true;
};
