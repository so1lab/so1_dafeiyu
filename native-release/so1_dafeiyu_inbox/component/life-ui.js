(() => {
  const panel=document.getElementById('behavior');
  let loading=false,pendingPatch=null;
  const enabled=panel.querySelector('[data-enabled]'),quiet=panel.querySelector('[data-quiet]'),ai=panel.querySelector('[data-ai]');
  const desktopToggle=panel.querySelector('[data-desktop]');
  const dialogueAI=panel.querySelector('[data-dialogue-ai]');
  async function render(patch) {
    if(loading){if(patch)pendingPatch={...pendingPatch,...patch};return;} loading=true;
    try {
      const status=await window.fishSettings.life(patch);if(!status)return;
      enabled.checked=status.enabled;quiet.checked=status.quiet;quiet.disabled=!status.enabled;
      ai.checked=status.ai!==false;ai.disabled=!status.enabled;
      const desktop=status.desktop;desktopToggle.checked=!!desktop?.enabled;
      dialogueAI.checked=!!desktop?.dialogueAI;dialogueAI.disabled=!desktop?.enabled;
      const desktopStatus=panel.querySelector('[data-desktop-status]');desktopStatus.replaceChildren();
      if(desktop?.enabled){
        const labels={starting:'正在建立桌面存量快照',watching:'已就绪，等待新文件',locating:'正在查找新文件图标',
          'waiting-pet':'等待桌宠空闲并可移动',reacting:'正在回应新文件',reacted:'已发现文件，准备定位桌面图标','waiting-desktop':'等待桌面图标可见且能够准确定位',
          approaching:'正在靠近文件',arrived:'已到文件旁边',observed:'已在原地观察',cancelled:'靠近已取消',skipped:'文件已离开桌面或等待超时',error:'观察暂时不可用'};
        const summary=document.createElement('small');summary.textContent='桌面观察：'+(labels[desktop.phase] || desktop.phase);desktopStatus.append(summary);
        if(desktop.last){const file=document.createElement('small');file.textContent=desktop.last.name+' · '+desktop.last.path;file.style.overflowWrap='anywhere';desktopStatus.append(file);}
        if(Number.isFinite(desktop.last?.x) && Number.isFinite(desktop.last?.y)){
          const position=document.createElement('small');position.textContent='图标位置：('+Math.round(desktop.last.x)+', '+Math.round(desktop.last.y)+')'+(desktop.last.visible===false?' · 当前被遮挡或隐藏':'');desktopStatus.append(position);
        }
        if(desktop.error){const problem=document.createElement('small');problem.textContent='最近提示：'+desktop.error;desktopStatus.append(problem);}
        const notice=document.createElement('small');
        notice.textContent='开启 DeepSeek 桌面台词后，靠近时会发送文件名及最多 900 字可提取正文，用于生成两句台词。';
        desktopStatus.append(notice);
      }
      const body=panel.querySelector('[data-state]'),history=panel.querySelector('[data-history]');
      const planning=panel.querySelector('[data-planner]');planning.replaceChildren();
      panel.querySelector('[data-replan]').disabled=!status.enabled || status.quiet || status.ai===false;
      body.replaceChildren();history.replaceChildren();
      if(!status.pets.length)body.textContent='等待桌宠就绪…';
      for(const pet of status.pets) {
        const row=document.createElement('p');row.textContent=!status.enabled?'自主生活已暂停':pet.reason;
        const current=pet.awareness?.current,previous=pet.awareness?.previous;
        const names={mouse_greeting:'停留招手',head_pat:'摸摸头',window_peek:'窗口探头',
          quiet:'安静陪伴',observe:'观察',stretch:'伸展',play:'玩耍',stroll:'散步',rest:'休息',nap:'打盹',wake:'起床',receive:'吞件',walk:'送件步行',place:'投放',magic:'施法',celebrate:'等夸',external:'宿主动作',discover_file:'发现桌面新增文件',approach_file:'小跑靠近桌面文件',peek_file:'偷偷看桌面文件',disdain_file:'一脸嫌弃'};
        const labelsSelf={preparing:'准备',running:'正在',paused:'暂停',completed:'刚刚结束',interrupted:'已被打断',failed:'未成功执行'};
        if(current && status.enabled)row.textContent=(labelsSelf[current.status] || '状态待确认')+' · '+(names[current.activity] || '活动');
        body.append(row);
        if(pet.home){const detail=document.createElement('small');detail.textContent='已记住你放我的位置';body.append(detail);}
        if(previous){const line=document.createElement('small');line.textContent='刚才：'+(names[previous.activity] || '活动')+'被打断，'+previous.reason+'；'+previous.decision;body.append(line);}
        const resume=panel.querySelector('[data-resume]');resume.hidden=!pet.canResume;
        resume.disabled=!status.enabled || status.quiet || pet.activity==='task';
        const info=document.createElement('p'),request=pet.planner || {};
        const labels={waiting:'等待适合的时机',planning:'正在规划，当前活动照常进行',ready:'新计划已就绪',discarded:'情境已变化，继续本地活动',fallback:'本次规划未成功，继续本地活动',budget:'本小时规划次数已用完'};
        const reasons={'deepseek-unavailable':'未找到可用的 DeepSeek','model-unavailable':'宿主模型服务不可用','model-request-failed':'模型请求失败','timeout':'请求超时','invalid-response':'返回内容无法使用','invalid-step':'计划含不可用活动','too-frequent':'活动安排过于频繁','invalid-plan':'计划格式不完整','plan-too-long':'计划过长','empty-response':'模型没有返回内容'};
        info.textContent=status.ai===false?'DeepSeek 规划已关闭':(labels[request.status] || '本地活动中')+
          (request.reason && reasons[request.reason]?' · '+reasons[request.reason]:'');
        if(request.model)info.textContent+=' · '+request.model;
        planning.append(info);
        if(pet.planning?.goal){const goal=document.createElement('small');goal.textContent='接下来的打算：'+pet.planning.goal;planning.append(goal);}
        const source=document.createElement('small');source.textContent='当前活动来源：'+(pet.source==='deepseek'?'DeepSeek 阶段计划':'本地行为引擎');planning.append(source);
        for(const event of [...pet.history].reverse()) {
          const item=document.createElement('li'),time=new Date(event.at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});
          item.textContent=time+'　'+event.text;history.append(item);
        }
      }
      if(!history.children.length){const li=document.createElement('li');li.textContent='还没有新的小经历，先一起待一会儿。';history.append(li);}
    } catch { panel.querySelector('[data-state]').textContent='暂时无法读取状态，请稍后重试。'; }
    finally { loading=false;if(pendingPatch){const next=pendingPatch;pendingPatch=null;void render(next);} }
  }
  enabled.onchange=()=>render({enabled:enabled.checked});quiet.onchange=()=>render({quiet:quiet.checked});
  ai.onchange=()=>render({ai:ai.checked});panel.querySelector('[data-replan]').onclick=()=>render({replan:true});
  panel.querySelector('[data-resume]').onclick=()=>render({resume:true});
  desktopToggle.onchange=()=>render({desktop:desktopToggle.checked});
  dialogueAI.onchange=()=>render({dialogueAI:dialogueAI.checked});

  const $=id=>document.getElementById(id);
  const editor=$('personaText'),save=$('personaSave'),reset=$('personaReset'),reload=$('personaReload');
  const feedback=$('personaStatus');
  let page='games',savedPersona=null,personaBusy=false;
  const dirty=()=>savedPersona!==null && editor.value.trim()!==savedPersona.prompt.trim();
  function updateEditor(){
    editor.disabled=personaBusy || !savedPersona;
    save.disabled=editor.disabled || !dirty();
    reset.disabled=editor.disabled || !editor.value.trim();
    reload.disabled=personaBusy;
  }
  function applyPersona(result){
    savedPersona=result;
    editor.value=result.prompt;syncStyle();
    editor.placeholder=result.defaultPrompt;
    $('personaScope').textContent='当前桌宠：'+result.name+'。仅用于偷看文件的生成台词，留空跟随原桌宠。';
  }
  async function readPersona(){
    if(personaBusy)return;
    personaBusy=true;updateEditor();feedback.textContent='正在读取性格…';
    try{
      const result=await window.fishSettings.persona();
      if(!result?.ok)throw Error();
      applyPersona(result);
      feedback.textContent=result.prompt?'当前使用自定义性格。':'当前使用默认人设。';
    }catch{feedback.textContent='暂时无法读取性格，请重试。';}
    finally{personaBusy=false;updateEditor();}
  }
  $('personaForm').onsubmit=async event=>{
    event.preventDefault();
    if(save.disabled)return;
    personaBusy=true;updateEditor();feedback.textContent='正在保存…';
    try{
      const result=await window.fishSettings.persona({prompt:editor.value,expected:savedPersona.prompt});
      if(result?.ok){
        applyPersona(result);
        feedback.textContent=result.prompt?'已保存，下次生成桌面台词时生效。':'已恢复默认人设。';
      }else if(result?.reason==='changed'){
        feedback.textContent='性格已在别处修改。请复制当前草稿，再重新读取。';
      }else if(result?.reason==='config-unreadable'){
        feedback.textContent='dsh-pet 配置无法读取，当前草稿已保留。';
      }else feedback.textContent='保存失败，当前草稿已保留。';
    }catch{feedback.textContent='保存失败，当前草稿已保留。';}
    finally{personaBusy=false;updateEditor();}
  };
  editor.oninput=()=>{feedback.textContent=dirty()?'有未保存的修改。':'';updateEditor();};
  reset.onclick=()=>{
    editor.value='';
    feedback.textContent=dirty()?'保存后将恢复默认人设。':'已使用默认人设。';
    updateEditor();
  };
  reload.onclick=()=>{
    if(!dirty() || window.confirm('放弃当前未保存的修改？'))void readPersona();
  };
  const styles=$('styles');
  const syncStyle=()=>styles.value=[...styles.options].some(o=>o.value===editor.value)?editor.value:'custom';
  styles.onchange=()=>{if(styles.value==='custom'){editor.focus();return;}editor.value=styles.value;editor.oninput();};
  editor.addEventListener('input',syncStyle);
  reset.addEventListener('click',syncStyle);
  const flags=[...document.querySelectorAll('[data-feature]')];
  const api=async patch=>{
    const result=await window.fishSettings.options(patch);
    if(!result)throw Error('不可用');
    return result;
  };
  const mapping={}, lines={};
  const values=fields=>Object.fromEntries(Object.entries(fields).map(([key,el])=>[key,el.value]));
  const mapStatus=$('mapStatus');
  const changed=()=>{mapStatus.textContent='有未保存的修改。';};
  $('editReactions').onclick=()=>document.querySelector('[data-page=motions]').click();
  async function load(){
    try{
      // 刚启动就打开面板时，等待同一个角色完成初始化，避免要求用户关闭再打开。
      let data=await window.fishSettings.options();
      for(let retry=0;!data && retry<50;retry++){
        $('scope').textContent='正在读取桌宠动作…';
        await new Promise(resolve=>setTimeout(resolve,250));
        data=await window.fishSettings.options();
      }
      if(!data)throw Error('角色未就绪');
      $('scope').textContent=[data.classic?'大肥鱼经典版':'通用桌宠版',data.clips.length+' 个可选动作',data.edition].filter(Boolean).join(' · ');
      const syncPrank=()=>{panel.ownerDocument.querySelector('[data-feature=chatPrank]').disabled=!document.querySelector('[data-feature=prank]').checked;};
      for(const el of flags){
        const key=el.dataset.feature;
        el.checked=data.flags[key];el.disabled=false;
        el.onchange=async()=>{
          el.disabled=true;
          try{const saved=await api({flags:{[key]:el.checked}});el.checked=saved.flags[key];$('gameStatus').textContent='已保存';}
          catch{el.checked=!el.checked;$('gameStatus').textContent='保存失败，请重试。';}
          finally{el.disabled=false;syncPrank();}
        };
      }
      syncPrank();
      const lineDefault=data.classic?'留空使用内置短句':'留空保持安静';
      $('lineHint').textContent='每句最多 40 字，只在本机使用。'+lineDefault+'。'+
        (data.classic?'':'可单独写台词，也可以搭配自己的动作。');
      for(const [key,[name]] of Object.entries(data.roles)){
        const reaction=data.reactionKeys.includes(key);
        const row=document.createElement('div'),label=document.createElement('label');
        const select=document.createElement('select'),play=document.createElement('button');
        row.className='motion-row';
        select.id='motion-'+key;
        label.htmlFor=select.id;
        label.textContent=name;
        const automatic=data.automatic[key];
        select.add(new Option(automatic?'自动 · '+automatic:'未选动作',''));
        for(const clip of data.clips)select.add(new Option(clip,clip));
        select.value=data.clips.includes(data.mapping?.[key])?data.mapping[key]:'';
        mapping[key]=select;
        function refreshChoice(){
          select.title=select.selectedOptions[0].textContent;
          play.disabled=!select.value && !automatic;
        }
        refreshChoice();
        select.onchange=()=>{refreshChoice();changed();};
        play.textContent='预览';
        play.setAttribute('aria-label','预览'+name);
        play.onclick=async()=>{
          try{await api({preview:select.value || automatic});mapStatus.textContent='正在预览 · '+name;}
          catch{mapStatus.textContent='当前动作不可用或桌宠正在忙。';}
        };
        row.append(label,select,play);
        if(reaction){
          const line=document.createElement('input');
          line.type='text';
          line.placeholder='台词可选，'+lineDefault;
          line.setAttribute('aria-label',name+'台词');
          line.setAttribute('aria-describedby','lineHint');
          line.value=data.lines?.[key] || '';
          // 单行输入框默认直接吞掉换行，粘贴时留一个空格，避免把两个词连起来。
          line.onpaste=event=>{
            const text=event.clipboardData?.getData('text/plain');
            if(!text || !/[\r\n]/.test(text))return;
            event.preventDefault();
            line.setRangeText(text.replace(/[\r\n]+/g,' '),line.selectionStart,line.selectionEnd,'end');
            line.dispatchEvent(new Event('input'));
          };
          line.oninput=event=>{
            if(event.isComposing)return;
            const chars=Array.from(line.value);
            if(chars.length>40)line.value=chars.slice(0,40).join('');
            changed();
          };
          lines[key]=line;
          row.append(line);
        }
        $(reaction?'reactionMapping':'mapping').append(row);
      }
      $('saveMap').disabled=$('resetMap').disabled=false;
      $('saveMap').onclick=async()=>{
        const controls=[...Object.values(mapping),...Object.values(lines),$('saveMap'),$('resetMap')];
        for(const control of controls)control.disabled=true;
        try{
          const saved=await api({mapping:values(mapping),lines:values(lines)});
          for(const [key,el] of Object.entries(lines))el.value=saved.lines?.[key] || '';
          mapStatus.textContent='已保存，下次互动生效。';
        }catch{mapStatus.textContent='保存失败，当前草稿已保留。';}
        finally{for(const control of controls)control.disabled=false;}
      };
      $('resetMap').onclick=()=>{
        for(const select of Object.values(mapping)){select.value='';select.onchange();}
        for(const line of Object.values(lines))line.value='';
        mapStatus.textContent='保存后恢复默认动作和台词。';
      };
    }catch{$('scope').textContent='角色暂未就绪，请稍后重新打开设置。';}
  }
  void load();
  const tabs=[...document.querySelectorAll('[data-page]')];
  for(const tab of tabs)tab.onclick=()=>{
    page=tab.dataset.page;
    window.scrollTo(0,0);
    for(const item of tabs){
      item.setAttribute('aria-pressed',String(item===tab));
      $(item.dataset.page).hidden=item!==tab;
    }
    if(page==='persona' && !savedPersona)void readPersona();
    if(page==='behavior')void render();
  };
  void render();
  setInterval(()=>{if(page==='behavior' && !document.hidden)void render();},2500);
})();
