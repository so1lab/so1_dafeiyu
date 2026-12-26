'use strict';
const statusText=document.querySelector('output'),cam=document.querySelector('select');
const toggle=document.querySelector('#toggle'),refresh=document.querySelector('#refresh');
const text={
  missing:'首次使用需要下载本地识别引擎和手部模型。安装后再手动开启摄像头。',
  installing:'正在安装手势依赖和模型，请保持联网…',empty:'没有检测到摄像头，连接后点刷新。',
  ready:'摄像头已关闭。画面仅在本机处理。',off:'识别已停止。',loading:'正在准备…',
  blocked:'摄像头不可用，请检查权限，或关闭正在使用它的其他应用。',
  error:'手势引擎启动失败。可重新安装依赖，或重启 DSH 后重试。',
  waiting:'等待单手张掌，请让手指完整入镜。',waking:'保持张掌…',near:'已对准 · 食指和拇指捏合抓取',
  free:'移动掌心光圈，对准桌宠。',landing:'落地啦！',held:'抓住啦！分开食指和拇指放下。',aim:'把紫圈移到头部或身体。',charge:'保持中指抵住拇指，等光圈变金…',
  armed:'已锁定 · 快速弹开中指！',fire:'咻！',flight:'飞出去啦！',lost:'手掌离开，已放下。',fixed:'请先关闭桌宠的位置固定。',
  busy:'桌宠正忙，等她空闲后重新张掌。'
};
let op='start';
hand.watch(({state,devices,active,index})=>{
  if(devices)cam.replaceChildren(...devices.map(d=>new Option(d.name,d.index)));
  const setup=['missing','error'].includes(state);
  if(active&&devices)cam.value=String(index);
  op=active?'stop':setup?'install':'start';
  refresh.disabled=cam.disabled=active||state==='installing'||state==='loading';
  toggle.disabled=state==='installing'||(!active&&state==='loading')||(op==='start'&&cam.selectedIndex<0);
  toggle.classList.toggle('live',active);
  toggle.textContent=active?'停止识别':setup?'安装手势引擎':state==='installing'?'安装中…':'开启摄像头';
  statusText.textContent=text[state]||'等待手掌';
});
toggle.onclick=()=>hand.send(op,Number(cam.value));
refresh.onclick=()=>hand.send('list');
window.onkeydown=e=>{if(e.key==='Escape')hand.send('stop');};
hand.send('sync');
