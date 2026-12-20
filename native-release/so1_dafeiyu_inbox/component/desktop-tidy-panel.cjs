'use strict';

const {ipcRenderer}=require('electron');
addEventListener('DOMContentLoaded',()=>{
  document.addEventListener('click',event=>{
    if(!event.isTrusted)return;
    const action=event.target.closest('button')?.dataset.action;
    if(action)ipcRenderer.send('inbox:tidy-panel',action);
  });
  ipcRenderer.on('inbox:tidy-panel',(_,state)=>{
    document.querySelector('strong').textContent=state.title;
    document.querySelector('small').textContent=state.detail;
    const legend=document.querySelector('.legend');
    legend.replaceChildren();
    for(const {label,action,tone,selected} of state.legend || []){
      const button=document.createElement('button');
      button.textContent=label;button.dataset.action=action;
      if(tone)button.dataset.tone=tone;
      button.setAttribute('aria-pressed',String(selected));
      legend.append(button);
    }
    const bar=document.querySelector('.buttons');
    bar.replaceChildren();
    for(const [label,action] of state.buttons){
      const button=document.createElement('button');
      button.textContent=label;button.dataset.action=action;bar.append(button);
    }
  });
});
