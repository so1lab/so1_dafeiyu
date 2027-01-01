(() => {
  const byId=id=>document.getElementById(id);
  const api=window.fishSettings.memory;
  const inputs=[...document.querySelectorAll('[data-mem]')];
  const status=byId('memState'), snapshots=byId('snapshot');
  let running=false;
  async function run(action='status',value){
    if(running)return;
    running=true;
    for(const el of byId('memory').querySelectorAll('button,input,select'))el.disabled=true;
    status.textContent='正在检查本机数据…';
    try{
      const s=await api(action,value);
      if(s.busy){setTimeout(()=>run(),550);return;}
      status.textContent=s.error||s.message||(s.active?'已启用 · 使用本机记忆库':'已关闭 · 不读取或写入记忆，已有文件会保留');
      for(const el of inputs){
        el.checked=el.dataset.mem==='enabled'?!!s.enabled:s.active&&s[el.dataset.mem];
        el.disabled=el.dataset.mem!=='enabled'&&!s.active;
      }
      byId('openGraph').disabled=!s.active||!s.graph;
      snapshots.replaceChildren(...s.backups.map(name=>new Option(name.slice(4,6)+'/'+name.slice(6,8)+' '+name.slice(9,11)+':'+name.slice(11,13)+' UTC · '+name.slice(-5),name)));
      if(!s.backups.length)snapshots.add(new Option('暂无备份',''));
      snapshots.disabled=byId('restoreMemory').disabled=!s.backups.length;
      byId('backupMemory').disabled=byId('exportMemory').disabled=!s.hasData;
    }catch{status.textContent='操作未完成。请重新进入此页检查状态。';}
    finally{running=false;}
  }
  for(const el of inputs)el.onchange=()=>run('set',{key:el.dataset.mem,value:el.checked});
  byId('openGraph').onclick=()=>api('graph');
  byId('backupMemory').onclick=()=>run('backup');
  byId('restoreMemory').onclick=()=>run('restore',snapshots.value);
  byId('exportMemory').onclick=()=>run('export');
  document.querySelector('[data-page=memory]').addEventListener('click',()=>run());
})();
