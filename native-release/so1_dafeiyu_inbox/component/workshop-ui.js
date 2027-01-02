'use strict';
(()=>{
  const el=k=>document.getElementById('ws'+k);
  const api=window.fishSettings;
  const tab=document.querySelector('[data-page=workshop]');
  const effects={'':'无',sparkle:'星光',heart:'爱心',pulse:'光环'};
  const events=Object.fromEntries([...el('Event').options].map(o=>[o.value,o.textContent]));
  const errors={invalid_pack:'请选择 SO1 玩法包 JSON 文件。',pack_version:'暂不支持该版本的玩法包。',too_large:'玩法包或步骤过大。',nonportable:'玩法包仅支持通用动作，请使用工坊导出。',different_delays:'同一步的特效与气泡需要相同延迟。',invalid_sequence:'请检查步骤格式。',track_conflict:'同一步动作轨道冲突。',unknown_action:'未识别的动作。',unavailable_action:'当前角色没有可用素材。',unknown_effect:'不支持的特效。',invalid_position:'位置需在 0 到 1 之间。',api_limit:'超过 4096 字节，请缩短内容或导出玩法包。',conflict:'此事件已有启用的玩法，请先停用原玩法。',invalid_rule:'请填写名称并检查冷却或空闲时间。',too_long:'请将总时长缩短到 55 秒以内。',
    invalid_duration:'请检查各步骤时长和延迟。',full:'最多保存 32 个玩法。',invalid_text:'气泡不能为空。',save_failed:'保存失败，请检查设置目录权限。',
    busy:'桌宠正在忙，请稍后再试。',completed:'播放完成。',stopped:'已停止。',interrupted:'已中断。',copied:'已复制，可用于本地接口 /sequence。'};
  const opts=(sel,pairs)=>sel.replaceChildren(...Object.entries(pairs).map(([v,text])=>new Option(text,v)));
  const msg=(text,warn=false)=>{el('Message').textContent=text;el('Message').classList.toggle('warn',warn);};
  const button=(text,title,click)=>{
    const b=document.createElement('button');
    b.textContent=text;b.title=title;b.setAttribute('aria-label',title);b.onclick=click;return b;
  };
  let rows=[],data,selected='',steps=[],dirty=false,opened=0,drag=-1,playing=false,loading=false,writing=false;
  function mark(){el('Report').hidden=true;dirty=true;msg('有未保存的修改');}
  function discard(){return !dirty||window.confirm('放弃当前未保存的修改？');}
  function lock(){
    const noEdit=playing||writing||loading||!data;
    for(const k of ['Inspect','Import','Export','Form','List','New','Clone','Remove','Play','Copy','Save'])el(k).disabled=noEdit;
    el('Remove').disabled=noEdit||!selected;
    el('Stop').disabled=loading||!data;
  }
  function when(){
    const event=el('Event').value,manual=event==='manual';
    el('When').hidden=manual;
    el('IdleLabel').hidden=event!=='idle';
    el('Enabled').disabled=manual;
    if(manual)el('Enabled').checked=false;
    el('Hint').textContent=manual?'仅在工坊里手动播放。':event==='idle'?
      '需开启自主互动。每次空闲最多触发一次，安静模式下暂停。':
      (data.flags[event]?'启用后，在所选时段替代原互动。':'此事件在玩法管理中已关闭，打开后才会自动触发。')+
      (data.flags.reactionSpeech?'':'互动气泡已关闭，自动演出不说话。');
  }
  function fresh(){
    return {name:'见面打个招呼',event:'mouseGreeting',enabled:false,period:'any',cooldown:45,idleSeconds:120,
      sequence:[{parallel:[{action:'mouseGreeting',durationMs:2400},{say:'嘿，我在这儿！',durationMs:1800,delayMs:180},
        {effect:'sparkle',durationMs:900,delayMs:180}]},{wait:350},{action:'celebrate',durationMs:1700}]};
  }
  // Editing uses the same track vocabulary as the runtime. No script or file path is stored.
  function expand(step){
    if('wait' in step)return {type:'wait',duration:step.wait};
    const tracks=step.parallel||[step];
    const b=tracks.find(x=>x.action)||{},speech=tracks.find(x=>x.say),fx=tracks.find(x=>x.effect);
    return {type:b.target||b.action==='return_home'?'move':'act',action:b.action||'',
      duration:b.durationMs??(b.target||b.action==='return_home'?1000:0),home:b.action==='return_home',x:b.target?.x??.5,y:b.target?.y??.5,
      text:speech?.say||'',speech:speech?.durationMs??(speech?2200:1800),effect:fx?.effect||'',
      fx:fx?.durationMs??820,delay:speech?.delayMs??fx?.delayMs??0};
  }
  function pack(s){
    if(s.type==='wait')return {wait:s.duration};
    const tracks=[];
    if(s.type==='move')tracks.push(s.home?{action:'return_home',durationMs:s.duration}:
      {action:'walk',target:{x:s.x,y:s.y},durationMs:s.duration});
    else if(s.action)tracks.push({action:s.action,...(s.duration?{durationMs:s.duration}:{})});
    if(s.text.trim())tracks.push({say:s.text.trim(),durationMs:s.speech,delayMs:s.delay});
    if(s.effect)tracks.push({effect:s.effect,durationMs:s.fx,delayMs:s.delay});
    if(!tracks.length)throw Error('请添加动作、气泡或特效。');
    return tracks.length===1?tracks[0]:{parallel:tracks};
  }
  function read(){
    return {id:selected,name:el('Name').value.trim(),event:el('Event').value,period:el('Period').value,
      enabled:el('Enabled').checked,cooldown:+el('Cooldown').value,idleSeconds:+el('Idle').value,sequence:steps.map(pack)};
  }
  function show(rule){
    el('Report').hidden=true;selected=rule.id||'';dirty=false;
    el('List').replaceChildren(new Option('新玩法草稿',''),...rows.map(r=>new Option(
      (r.enabled?'● ':'')+r.name+' · '+events[r.event],r.id)));
    el('List').value=selected;
    for(const k of ['Name','Event','Period','Cooldown'])el(k).value=rule[k.toLowerCase()];
    el('Idle').value=rule.idleSeconds;el('Enabled').checked=rule.enabled;
    steps=rule.sequence.map(expand);opened=-1;
    when();draw();lock();
    msg(selected?(rule.enabled?'已启用，关闭设置后仍然生效。':'已保存，自动触发关闭。'):'示例草稿 · 保存后仅对当前角色生效');
  }
  function title(s){
    if(s.type==='wait')return '等待 · '+s.duration+' 毫秒';
    const name=s.type==='move'?(s.home?'返回出发点':'移动到 '+Math.round(s.x*100)+'% / '+Math.round(s.y*100)+'%'):data.roles[s.action]?.[0];
    return [name,s.text.trim()?'「'+s.text.trim()+'」':'',effects[s.effect]&&s.effect?effects[s.effect]:''].filter(Boolean).join(' · ')||'空步骤';
  }
  function reorder(i,j){
    if(i<0||j<0||j>=steps.length||i===j)return;
    steps.splice(j,0,steps.splice(i,1)[0]);opened=j;mark();draw();
  }
  function insert(i,step){
    if(steps.length>=20){msg('每个玩法最多 20 步。',true);return;}
    steps.splice(i,0,step);opened=i;mark();draw();
    el('Steps').children[i]?.scrollIntoView({block:'nearest'});
  }
  function draw(){
    el('Count').textContent='演出步骤  '+steps.length+'/20';
    const root=el('Steps');root.replaceChildren();
    steps.forEach((s,i)=>{
      const card=document.createElement('div'),bar=document.createElement('div'),grip=document.createElement('span');
      card.className='ws-item'+(i===opened?' open':'');bar.className='ws-bar';
      grip.className='ws-grip';grip.textContent='⠿';grip.draggable=true;grip.title='拖动排序';
      grip.ondragstart=e=>{if(el('Form').disabled){e.preventDefault();return;}drag=i;e.dataTransfer.setData('text/plain',String(i));e.dataTransfer.effectAllowed='move';};
      grip.ondragend=()=>{drag=-1;root.querySelectorAll('.drop').forEach(n=>n.classList.remove('drop'));};
      card.ondragover=e=>{if(drag>=0){e.preventDefault();card.classList.add('drop');}};
      card.ondragleave=()=>card.classList.remove('drop');
      card.ondrop=e=>{if(drag<0)return;e.preventDefault();reorder(drag,i);drag=-1;};
      const toggle=button('','编辑第 '+(i+1)+' 步',()=>{opened=i===opened?-1:i;draw();});
      toggle.className='ws-title';toggle.setAttribute('aria-expanded',String(i===opened));
      const n=document.createElement('b'),summary=document.createElement('span');
      n.textContent=String(i+1).padStart(2,'0');summary.textContent=title(s);toggle.append(n,summary);
      const up=button('↑','上移',()=>reorder(i,i-1)),down=button('↓','下移',()=>reorder(i,i+1));
      up.disabled=i===0;down.disabled=i===steps.length-1;
      const del=button('×','删除步骤',()=>{steps.splice(i,1);opened=Math.min(i,steps.length-1);mark();draw();});
      del.disabled=steps.length===1;
      bar.append(grip,toggle,up,down,button('＋','复制步骤',()=>insert(i+1,{...s})),del);
      card.append(bar);root.append(card);
      if(i!==opened)return;
      const edit=document.createElement('div');edit.className='ws-edit';card.append(edit);
      function field(key,label,choices=null,wide=false){
        const parent=document.createElement('label'),input=document.createElement(choices?'select':'input');
        parent.textContent=label;if(wide)parent.className='wide';
        const numeric=typeof s[key]==='number';
        if(choices)opts(input,choices);
        else if(numeric){
          const position=['x','y'].includes(key);
          input.type='number';input.min=position||key==='delay'||(key==='duration'&&s.type==='act')?0:
            key==='fx'?200:key==='speech'?500:s.type==='wait'?1:100;
          input.max=position?1:key==='fx'?3000:key==='delay'?5000:10000;
          input.step=position ? 0.01 : 1;
        }else input.maxLength=160;
        input.value=String(s[key]);input.dataset.key=key;
        input.oninput=()=>{
          s[key]=numeric?(input.value===''?-1:Number(input.value)):key==='home'?input.value==='true':input.value;
          mark();summary.textContent=title(s);
          if(choices && (key==='home'||key==='action'))draw();
        };
        parent.append(input);edit.append(parent);
      }
      if(s.type==='wait'){field('duration','等待毫秒',null,true);return;}
      if(s.type==='move'){
        field('home','目的地',{false:'指定位置（0 到 1）',true:'返回出发点'},true);
        if(!s.home){field('x','横向');field('y','纵向');}
      }else{
        const actions={'':'不播放动作'};
        for(const [k,[name]] of Object.entries(data.roles))actions[k]=name+' · '+(data.resolved[k]||'待机替代');
        field('action','动作',actions,true);
      }
      if(s.action)field('duration',s.type==='move'?'移动毫秒':'动作上限毫秒（0 完整播放）',null,true);
      field('text','气泡',null,true);field('effect','特效',effects);
      field('delay','同步延迟毫秒');field('speech','气泡毫秒');field('fx','特效毫秒');
    });
  }
  el('Form').oninput=e=>{if(e.target===el('Event'))when();mark();};
  el('List').onchange=()=>{if(!discard()){el('List').value=selected;return;}show(rows.find(r=>r.id===el('List').value)||fresh());};
  el('New').onclick=()=>{if(discard())show({...fresh(),name:'我的新玩法',event:'manual',sequence:[{action:'celebrate'}]});};
  el('Clone').onclick=()=>{try{show({...read(),name:(el('Name').value.slice(0,35)+' 副本'),id:'',enabled:false});mark();}catch(e){msg(e.message,true);}};
  const snippets={act:{action:'mouseGreeting',durationMs:1800},speak:{say:'你好呀！'},fx:{effect:'heart'},move:{action:'walk',target:'screen_center',durationMs:1200},wait:{wait:500}};
  document.querySelectorAll('#workshop [data-add]').forEach(b=>b.onclick=()=>insert(steps.length,expand(snippets[b.dataset.add])));
  const sources={manual:'手动指定',exact:'原动作',native:'角色待机',pool:'角色动作池',name:'名称匹配',
    similar:'相似动作',idle:'待机替代',missing:'未匹配',wait:'等待',overlay:'气泡或特效',matched:'已匹配',file:'指定素材'};
  function report(r){
    const box=el('Report'),count=r.items.length;
    box.replaceChildren();box.hidden=false;
    const header=document.createElement('strong');
    header.textContent=count+' 步 · '+(r.errors?r.errors+' 处错误':r.warnings?'请确认 '+r.warnings+' 处替代':'兼容')+
      ' · '+r.bytes+' / 4096 字节';
    box.append(header);
    for(const item of r.items){
      const label=data.roles[item.action]?.[0]||item.action||'';
      const line=button(item.index+'  '+(item.error?(errors[item.error]||'步骤格式有误'):
        [label,item.clip,sources[item.source]].filter(Boolean).join('  ·  ')),'编辑步骤 '+item.index,()=>{
        if(el('Form').disabled)return;
        opened=item.index-1;draw();el('Steps').children[opened]?.scrollIntoView({block:'center'});
      });
      if(item.error||item.warning)line.className='ws-alert';
      box.append(line);
    }
    const notes=[!r.apiFits&&'超过接口上限，可使用玩法包分享。',!r.workshopFits&&'显式时长超过 55 秒，请缩短。',
      r.unbounded&&'完整播放的素材按实际时长结束。'];
    for(const text of notes.filter(Boolean)){
      const note=document.createElement('div');note.textContent=text;box.append(note);
    }
    box.scrollIntoView({block:'nearest'});
  }
  async function transfer(op){
    if(playing||writing||loading)return;
    writing=true;lock();
    try{
      const result=await api.workshop(op,op==='import'?undefined:read());
      if(result.canceled)return;
      if(result.error){msg(errors[result.error]||'操作失败，请检查玩法格式和文件权限。',true);return;}
      if(op==='import'){
        if(!discard())return;
        const rule=result.rule;
        const base=rule.name.slice(0,32);
        for(let n=1;rows.some(r=>r.name===rule.name);n++)rule.name=base+' ('+n+')';
        show(rule);mark();report(result.report);
        msg('已载入新草稿。请检查台词和动作，预览后再保存。自动触发已关闭。');
      }else if(op==='inspect'){
        report(result);
        msg(result.errors?'点击出错的步骤修改。':'预检完成，点击结果可修改步骤。',!!result.errors);
      }else msg('玩法包已导出，包含台词，不包含角色素材或启用状态。');
    }catch(e){msg(e.message,true);}finally{writing=false;lock();}
  }
  el('Inspect').onclick=()=>transfer('inspect');
  el('Import').onclick=()=>transfer('import');
  el('Export').onclick=()=>transfer('export');
  async function write(op){
    if(op==='remove'&&!window.confirm('删除这个角色的已保存玩法？'))return;
    writing=true;lock();
    try{
      const result=await api.workshop(op,op==='remove'?{id:selected}:read());
      if(result.error){msg(errors[result.error]||'请检查步骤时长、延迟和动作。',true);return;}
      rows=result.rows;
      show(rows.find(r=>r.id===result.selected)||rows[0]||fresh());
      if(op==='remove')msg('已删除。');
    }catch(e){msg(e.message,true);}finally{writing=false;lock();}
  }
  el('Save').onclick=()=>write('save');
  el('Remove').onclick=()=>write('remove');
  async function preview(operation){
    playing=true;lock();msg('正在预览…');
    try{
      const outcome=await api.scene(operation,read().sequence);
      msg(errors[outcome]||'未能播放，请检查动作或时长。',!['completed','copied','stopped'].includes(outcome));
    }catch(e){msg(e.message,true);}finally{playing=false;lock();}
  }
  el('Play').onclick=()=>preview('play');el('Copy').onclick=()=>preview('copy');
  el('Stop').onclick=async()=>{await api.scene('stop');await api.workshop('stop');msg('已停止。');};
  let draft=null;
  window.addEventListener('workshop-draft',e=>{
    if(playing||loading||writing||!discard())return;
    draft={...fresh(),...e.detail,event:'manual'};tab.click();
  });
  tab.addEventListener('click',async()=>{
    if(playing||loading||writing)return;
    loading=true;lock();
    try{
      const [options,library]=await Promise.all([api.options(),api.workshop('list')]);
      if(!options?.clips.length||!library.rows)throw Error();
      data=options;rows=library.rows;
      if(draft){show(draft);draft=null;mark();}
      else if(!steps.length)show(rows[0]||fresh());
      else {el('Report').hidden=true;when();draw();}
    }catch{msg('当前角色尚未就绪，请稍后再打开工坊。',true);}
    finally{loading=false;lock();}
  });
  lock();
})();
