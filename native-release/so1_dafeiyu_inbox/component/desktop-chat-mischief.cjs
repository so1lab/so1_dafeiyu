'use strict';

function classifyMischiefChat(value){
  if(typeof value!=='string' || value.length>100)return false;
  const text=value.normalize('NFKC')
    .replace(/(?:快|先)?(?:别|不要)(?:闲着|发呆|磨蹭|光站着)(?:了|啦|吧)?/g,' ')
    .trim();
  // Keep the trigger local and narrowly scoped to a remark aimed at the pet.
  if(!text || /["'“”‘’「」『』《》\u0060\r\n]|比如|例如|假如|如果|测试|怎么回复|翻译|复述|转述|他说|她说|我说|别|不要|停止|不触发/.test(text))return false;
  const nickname=/^(?:(?:嘿|喂|哎|大肥鱼|你这个|你)[，,、\s]*)*小胖子[，,、\s]*/;
  const trailingNickname=/[，,、\s]+小胖子[。!！?？~～]*$/;
  const request=text.replace(nickname,'').replace(trailingNickname,'').replace(/[，,、\s。!！?？~～]/g,'');
  const tidy=/^(?:(?:你|能|能不能|麻烦|请|快|帮我|给我|来|现在)){0,8}(?:(?:整理|收拾|规整)(?:一下|下)?(?:我的)?桌面(?:图标)?|(?:把)?(?:我的)?桌面(?:图标)?(?:给我)?(?:整理|收拾|规整)(?:一下|下)?)(?:好吗|可以吗|行吗|嘛|吗|吧|呀|啊|啦)?$/;
  if((nickname.test(text) || trailingNickname.test(text)) && tidy.test(request))return 'nickname';
  const address=/^(?:哈哈哈*|呵呵+|啧啧|切)?[，,、\s！!]*(?:大肥鱼[，,、\s]*你?|你)[，,、\s]*/;
  if(!address.test(text))return false;
  const remark=text.replace(address,'').replace(/[，,、\s！!。？?~～]+$/,'');
  if(/^(?:连)?桌面(?:图标)?都(?:不会|不懂)(?:整理|收拾)(?:啊|呀|吧)?$/.test(remark))return 'taunt';
  const taunt=/^(?:(?:也|可|真|还|就|居然|怎么|怎么会|看起来|根本|简直|难道|咋|这都|连这都|有点|太|这么|那么|很|实在|就是){0,6})(?:菜|笨|蠢|没用|不行|拉胯|垃圾|废物|啥都不会|什么都不会|根本不懂|(?:不懂|不会|搞不定|整不明白|整理不好|搞不明白|还不会|也不会|不会整理|不会收拾)(?:整理桌面|桌面图标|桌面|这个)?)(?:了吧|了啊|了嘛|了呢|了|吧|啊|呀|嘛|呢|呗|哈哈哈*)*$/u.test(remark);
  return taunt?'taunt':false;
}

function installDesktopChatMischief(match){
  const shared=typeof S!=='undefined'?S:null;
  if(typeof shared?.mountChatDialog!=='function' || shared.fishMischiefChatInstalled)return;
  const mount=shared.mountChatDialog;
  shared.mountChatDialog=function(options){
    const dialog=mount.call(this,options);
    if(options?.surface!=='desktop' || options.petId!=='main')return dialog;
    const input=dialog?.el?.querySelector('textarea');
    if(!input)return dialog;
    let composing=false,endedAt=-Infinity;
    input.addEventListener('compositionstart',()=>{composing=true;});
    input.addEventListener('compositionend',()=>{composing=false;endedAt=performance.now();});
    input.addEventListener('keydown',event=>{
      if(!event.isTrusted || event.key!=='Enter' || event.isComposing || composing || event.shiftKey ||
         event.repeat || event.keyCode===229 || input.disabled || performance.now()-endedAt<80)return;
      const text=input.value.trim();
      if(window.fishFeatures?.prank!==true || window.fishFeatures.chatPrank!==true || !match(text))return;
      // This is an explicit local action. Consume the submit before the
      // normal chat handler starts a model request, then release the chat UI.
      event.preventDefault();
      event.stopImmediatePropagation();
      dialog.close();
      window.postMessage({type:'fish-chat-mischief',text},'*');
    },true);
    return dialog;
  };
  shared.fishMischiefChatInstalled=true;
}

module.exports={classifyMischiefChat,installDesktopChatMischief};
