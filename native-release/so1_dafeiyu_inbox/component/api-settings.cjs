'use strict';
const {randomBytes}=require('node:crypto');
const {listen}=require('./local-api.cjs');

module.exports=function setup({app,safeStorage,clipboard,config,save,...context}){
  const driver=require('./api-pet.cjs')(context);
  let service,key,message='',closed=false,tail=Promise.resolve();
  function stop(){
    service?.close();
    service=null;
    key=null;
  }
  app.once('before-quit',()=>{closed=true;stop();});
  async function change(action){
    message='';
    try{
      if(action==='disable'){
        stop();
        config.apiEnabled=false;
        save();
      }else if(action==='copy' && service){
        clipboard.writeText(key);
        message='令牌已复制，请勿公开或发送给他人。';
      }else if(action==='enable' || action==='rotate'){
        if(!safeStorage.isEncryptionAvailable())throw Error('storage');
        const fresh=action==='rotate'||!config.apiKeyEncrypted;
        const next=fresh?randomBytes(32).toString('hex'):
          safeStorage.decryptString(Buffer.from(config.apiKeyEncrypted,'base64'));
        if(!/^[a-f0-9]{64}$/.test(next))throw Error('storage');
        const encrypted=fresh?safeStorage.encryptString(next).toString('base64'):config.apiKeyEncrypted;
        if(action==='rotate' && !service){
          config.apiKeyEncrypted=encrypted;
          config.apiEnabled=false;
          save();
          message='令牌已重置。开启后可复制。';
          return;
        }
        stop();
        const instance=await listen(driver,next);
        if(closed){instance.close();return;}
        service=instance;
        key=next;
        config.apiEnabled=true;
        config.apiKeyEncrypted=encrypted;
        save();
        if(action==='rotate')message='旧令牌已失效，请重新复制。';
      }
    }catch(error){
      stop();
      config.apiEnabled=false;
      try{save();}catch{}
      message=error.code==='EADDRINUSE'?'端口 18990 已被占用，请关闭冲突程序后重试。':'操作失败，请检查设置目录权限或重置令牌。';
    }
  }
  const request=action=>{
    tail=tail.then(async()=>{
      if(!closed && ['enable','disable','copy','rotate'].includes(action))await change(action);
      return {enabled:!!service,message};
    });
    return tail;
  };
  if(config.apiEnabled===true)void request('enable');
  return request;
};
