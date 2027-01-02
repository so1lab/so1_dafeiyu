'use strict';
// Match only names exposed by this sprite. Pool membership also works for opaque clip IDs.
const patterns={
  idle:/待机|呼吸|idle|stand/,
  walk:/行走|走路|步行|小跑|奔跑|散步|踏步|walk|run|stroll|float/,
  mouseGreeting:/招手|挥手|打招呼|问好|欢迎|wave|greet|hello/,
  headPat:/摸头|摸摸|撒娇|蹭蹭|挠痒|抚摸|petting|headpat|purr/,
  windowPeek:/探头|偷看|窥探|peek/,
  ready:/等待投喂|准备接|张嘴|hungry|ready/,
  bite:/吞|进食|吃东西|投喂|接住|接收|(?<!br)eat|bite|receive|catch/,
  place:/放入|放下|递出|丢文件|投递|交接|deliver|place|drop/,
  celebrate:/邀功|得意|等夸|庆祝|开心|欢呼|雀跃|鼓掌|proud|happy|cheer|celebrat|clap/,
  desktopDiscover:/发现|惊讶|吓一跳|吃惊|好奇|discover|surpris|curious/,
  desktopPeek:/查看|观察|打量|检查|阅读|看文件|inspect|look|read/,
  desktopReaction:/嫌弃|不屑|摇头|吐槽|annoy|disdain|disgust/,
  desktopPush:/推箱|推动|推开|推物|push/,
  desktopSweep:/扫尾|甩尾|尾巴一弹|挥尾|sweep|tailswipe/,
  desktopScan:/扫描|雷达|scan|radar/,
  magic:/施法|魔法|魔术|magic|castspell/,
  qqReply:/回复|手机|发消息|打字|phone|reply|typing/,
  think:/思考|托腮|沉思|疑惑|think|ponder/,
  sleeves:/撸袖|挽袖|热身|warmup/,
  rest:/休息|喘气|擦汗|伸懒腰|rest|tired|stretch/,
  lifted:/悬空|提起|拎起|拖拽|lift|drag/,
  flick:/弹飞|被弹|翻滚|碰撞|撞击|flick|impact|tumble/,
  nod:/点头|nod/,
};
patterns.desktopWalk=patterns.walk;
patterns.gamePeek=patterns.windowPeek;
const substitutes={
  ready:['bite','mouseGreeting'],bite:['nod','celebrate'],place:['mouseGreeting','nod'],
  celebrate:['nod','mouseGreeting'],desktopDiscover:['think','windowPeek'],
  desktopPeek:['windowPeek','think'],desktopReaction:['nod','think'],
  desktopPush:['mouseGreeting','magic'],desktopSweep:['desktopPush','magic','mouseGreeting'],
  desktopScan:['desktopPeek','think'],magic:['mouseGreeting','nod'],qqReply:['think','nod'],
  sleeves:['mouseGreeting'],rest:['nod'],gamePeek:['desktopPeek','desktopDiscover'],
};
const groups={walk:'moves',desktopWalk:'moves',lifted:'drag',flick:'impacts',headPat:'clicks'};
function match(profile,clips,classic,idle,pools,roles,defaults,reactions){
  const choices=new Set(clips);
  const supplied=key=>defaults[key]?.clip || roles[key]?.[1];
  const named={};
  for(const [key,re] of Object.entries(patterns)){
    named[key]=clips.find(n=>re.test(n.normalize('NFKC').toLowerCase().replace(/[\s_-]/g,'')));
  }
  const base=choices.has(profile.mapping?.idle)?profile.mapping.idle:choices.has(idle)?idle:named.idle||clips[0]||'';
  const result={...defaults};
  for(const key of Object.keys(roles)){
    const original=supplied(key);
    const mapped=profile.mapping?.[key];
    let clip='',source='missing';
    const pool=pools?.[groups[key]]?.find(n=>choices.has(n));
    if(choices.has(mapped)){clip=mapped;source='manual';}
    else if(choices.has(original) && (classic || key!=='idle')){clip=original;source='exact';}
    else if(key==='idle'){clip=base;source=clip?'native':'missing';}
    else if(pool && key!=='headPat'){clip=pool;source='pool';}
    else if(named[key]){clip=named[key];source='name';}
    else if(pool){clip=pool;source='pool';}
    else{
      const alt=substitutes[key]?.map(k=>named[k]).find(Boolean);
      if(alt){clip=alt;source='similar';}
      else if(!Object.hasOwn(reactions,key) && base){clip=base;source='idle';}
    }
    // Dedicated cue points are valid only for the original SO1 video.
    const portable=!classic || clip!==original;
    result[key]={...defaults[key],clip,source,portable};
    if(portable && (key==='desktopPeek'||key==='desktopReaction')){
      Object.assign(result[key],{speechAtMs:120,speechUntilMs:2400});
    }
  }
  return result;
}
module.exports=match;
