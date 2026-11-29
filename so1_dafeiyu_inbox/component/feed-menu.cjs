// Run inside the dsh-pet desktop renderer, preserving its native menu and focus handling.
module.exports=function installFeedMenu(installed=[],extension=[]){
  const shared=typeof S!=='undefined'?S:null;
  if(!shared || typeof shared.mountContextMenu!=='function' || shared.fishFeedMenuInstalled)return;
  const mount=shared.mountContextMenu;
  const feed={label:'投喂大肥鱼',action:'fish-feed-recommendation'};
  const tools={label:'大肥鱼工具',children:[
    {label:'打开仓库',hint:'双击桌宠',action:'fish-open-warehouse'},
    {label:'记忆星图',action:'fish-memory-cabin'},
    {label:'生活设置',action:'fish-life-settings'}
  ]};
  const actions=new Set([feed.action,...tools.children.map(item=>item.action)]);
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
    if(missingExtension.length)children.unshift(group('大肥鱼扩展',missingExtension));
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
    addPreviews(tree);
    return mount.call(this,{...options,tree,onAction(leaf){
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
  };
  shared.fishFeedMenuInstalled=true;
};
