(()=>{
  const el=id=>document.getElementById(id);
  const controls=['apiOn','apiCopy','apiReset'];
  async function apply(action){
    for(const id of controls)el(id).disabled=true;
    try{
      const state=await window.fishSettings.api(action);
      el('apiOn').checked=state.enabled;
      el('apiCopy').disabled=!state.enabled;
      el('apiStatus').textContent=state.message || (state.enabled?'正在监听，仅限本机。':'接口已关闭。');
    }catch{el('apiStatus').textContent='未能读取接口状态，请重新打开设置。';}
    finally{el('apiOn').disabled=false;el('apiReset').disabled=false;}
  }
  el('apiOn').onchange=e=>apply(e.target.checked?'enable':'disable');
  el('apiCopy').onclick=()=>apply('copy');
  el('apiReset').onclick=()=>apply('rotate');
  document.querySelector('[data-page=api]').addEventListener('click',()=>apply('status'));
})();
