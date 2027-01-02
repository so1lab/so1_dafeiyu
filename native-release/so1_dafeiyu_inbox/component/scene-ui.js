(()=>{
  const el=id=>document.getElementById(id);
  const presets=[
    ['sleeves','celebrate','搞定啦！夸我！','sparkle'],
    ['desktopDiscover','desktopPeek','让我瞅瞅，这是什么？','heart'],
    ['think','magic','小小魔法，送给你。','pulse']
  ];
  const tabs=Array.from(el('scenePresets').children);
  const status=el('sceneStatus'),play=el('scenePlay'),stop=el('sceneStop'),copy=el('sceneCopy');
  let index=0,loaded=false,running=false;
  function preset(i){
    index=i;
    tabs.forEach((button,j)=>button.setAttribute('aria-pressed',String(i===j)));
    const [first,last,text,effect]=presets[i];
    el('entrance').value=first;el('highlight').value=last;
    el('sceneText').value=text;el('sceneEffect').value=effect;
    status.textContent='';
  }
  tabs.forEach((button,i)=>button.onclick=()=>preset(i));
  el('sceneDelay').oninput=()=>{el('sceneMs').value=el('sceneDelay').value+' 毫秒';};
  document.querySelector('[data-page=scene]').addEventListener('click',async()=>{
    if(running)return;
    try{
      const opts=await window.fishSettings.options();
      if(!opts?.clips.length)throw Error();
      for(const target of [el('entrance'),el('highlight')]){
        const previous=target.value;
        target.replaceChildren();
        for(const [k,[label]] of Object.entries(opts.roles)){
          target.add(new Option(label+' · '+(opts.resolved[k]||'待机替代'),k));
        }
        if(previous)target.value=previous;
      }
      if(!loaded)preset(index);
      loaded=true;el('toWorkshop').disabled=play.disabled=copy.disabled=false;
    }catch{status.textContent='请等角色加载完成后再试。';}
  });
  function build(){
    const delayMs=Number(el('sceneDelay').value),line=el('sceneText').value.trim(),effect=el('sceneEffect').value;
    const parallel=[{action:el('highlight').value,durationMs:Math.max(2800,delayMs+1800)}];
    if(line)parallel.push({say:line,delayMs,durationMs:1800});
    if(effect)parallel.push({effect,delayMs});
    const sequence=[{action:el('entrance').value,durationMs:1350},{parallel}];
    if(el('sceneTrip').value==='trip'){
      sequence.unshift({action:'walk',target:'screen_center',durationMs:1500});
      sequence.push({action:'return_home',durationMs:1500});
    }
    return sequence;
  }
  async function execute(operation){
    if(running)return;
    const sequence=build();
    running=true;el('toWorkshop').disabled=play.disabled=copy.disabled=el('sceneControls').disabled=true;
    for(const tab of tabs)tab.disabled=true;
    stop.disabled=operation!=='play';
    status.textContent='演出中…';
    try{
      const result=await window.fishSettings.scene(operation,sequence);
      status.textContent=({busy:'桌宠正在忙，请稍后再试。',completed:'演出完成',stopped:'已停止',copied:'已复制，可用于 /sequence',interrupted:'已中断'})[result]||'演出未完成，请检查动作素材。';
    }catch{status.textContent='暂时无法连接桌宠。';}
    finally{
      running=false;stop.disabled=true;
      el('toWorkshop').disabled=play.disabled=copy.disabled=el('sceneControls').disabled=false;
      for(const tab of tabs)tab.disabled=false;
    }
  }
  el('toWorkshop').onclick=()=>window.dispatchEvent(new CustomEvent('workshop-draft',{
    detail:{name:tabs[index].textContent,sequence:build()}}));
  play.onclick=()=>execute('play');
  copy.onclick=()=>execute('copy');
  stop.onclick=()=>window.fishSettings.scene('stop');
})();
