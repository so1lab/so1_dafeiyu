'use strict';

const path=require('node:path').win32;
const {setTimeout:delay}=require('node:timers/promises');

const labels={system:'系统项',app:'应用',folder:'文件夹',file:'文件'};
const groups={
  app:['办公','开发','沟通','影音','系统工具','游戏','浏览器','其他'],
  folder:['工作','项目','素材','归档','其他'],
  file:['文档','表格','演示','图片','影音','压缩包','代码','其他'],
};
const appOrder=['办公','开发','沟通','浏览器','影音','游戏','系统工具','其他'];
const appNames={
  办公:/\b(?:microsoft 365|wps|libreoffice|onlyoffice|onenote|outlook|sumatrapdf|adobe acrobat|xmind|notion|obsidian)\b|\b(?:office|word|excel|powerpoint)\b|有道云笔记|福昕|无纸化/,
  开发:/\b(?:visual studio(?: code)?|vs code|vscode|cursor|jetbrains|intellij|pycharm|webstorm|clion|rider|eclipse|android studio|git bash|github desktop|docker|arduino|platformio|powershell|python|qwen|deepseek|workbuddy|codeblocks|espressif|inav configurator|motionpro)\b|\bqwen\d|微信开发者工具|(?:本地|大)模型|esp[ -]?idf/,
  沟通:/\b(?:wechat|weixin|tim|dingtalk|feishu|lark|zoom|microsoft teams|slack|discord|telegram|skype)\b|\bqq\b(?!\s*(?:音乐|影音|游戏|浏览器))|微信|钉钉|飞书|企业微信|腾讯会议/,
  浏览器:/\b(?:chrome|chromium|edge|firefox|brave|opera|vivaldi|safari|qaxbrowser)\b|浏览器|^夸克$/,
  影音:/\b(?:vlc|potplayer|spotify|obs studio|photoshop|lightroom|premiere|after effects|davinci resolve|audacity|capcut|warudo)\b|剪映|音乐|全民k歌|即梦/,
  游戏:/\b(?:steam|wegame|epic games|battle[ .]?net|minecraft|ubisoft connect|gog galaxy|vrchat)\b|英雄联盟|原神|明日方舟|崩坏|游戏中心/,
  系统工具:/\b(?:aida64|cpu[ -]?z|hwinfo|rufus|7[ -]?zip|winrar|everything|powertoys|logitech g hub|nvidia app|geforce experience|raspberry pi imager|creality print|bitz net)\b|远程桌面|云电脑|任务管理器|设备管理器|电脑管家|磁盘管理/,
};

function localAppGroup(icon){
  const name=path.parse(icon.file || '').name.normalize('NFKC').toLowerCase().replace(/[_-]+/g,' ');
  const named=appOrder.find(group=>appNames[group]?.test(name));
  // A Steam launch URL can also point to a known creative tool such as Warudo.
  return named || (path.extname(icon.file || '').toLowerCase()==='.url'?'游戏':undefined);
}

async function refine(host,icons,timeout=32000,signal,compact=false) {
  // Use temporary numeric IDs so file paths never cross the host bridge.
  const sampled=icons.filter(icon=>Object.hasOwn(groups,icon.type) && icon.file).slice(0,100);
  const items=sampled.map((icon,i)=>({
    id:i,type:icon.type,name:path.basename(icon.file).replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,58),
  }));
  if(!items.length)return {tags:new Map(),count:0};
  const response=await Promise.race([
    host('POST','/dsh-pet-7340/desktop-icon-types',JSON.stringify(compact?{items,compact:true}:{items})),
    delay(timeout,null,{ref:false,signal}),
  ]);
  const result=response && JSON.parse(response.body);
  if(!result?.ok || typeof result.text!=='string')throw Error('DeepSeek 暂不可用，仍可按 Windows 类型查看。');
  const decoded=JSON.parse(result.text.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''));
  const rows=compact && Array.isArray(decoded?.g) && decoded.g.length===items.length
    ?decoded.g.map((value,id)=>({id,group:Number.isInteger(value)?appOrder[value]:undefined})):decoded?.items;
  if(!Array.isArray(rows))throw Error('没有收到可用的细分结果。');
  const tags=new Map();
  for(const {id,group} of rows.filter(item=>item && typeof item==='object')){
    if(!Number.isInteger(id) || !items[id] || !groups[items[id].type].includes(group))continue;
    tags.set(sampled[id],group);
  }
  return {tags,count:items.length};
}

async function classifyApps(host,icons,signal,report=()=>{}){
  const tags=new Map();
  const apps=icons.filter(icon=>icon.type==='app');
  for(const icon of apps)tags.set(icon.id,localAppGroup(icon) || '其他');
  if(typeof host==='function' && apps.length && !signal?.aborted){
    try{
      const result=await refine(host,apps,12000,signal,true);
      for(const [icon,group] of result.tags)if(group!=='其他')tags.set(icon.id,group);
      if(result.tags.size){report('deepseek',result.tags.size);return tags;}
    }catch{
      // Keep locally recognized categories if DeepSeek cannot complete in time.
    }
  }
  report(apps.length?'local':'none',0);
  return tags;
}

module.exports={labels,refine,classifyApps,appOrder};
