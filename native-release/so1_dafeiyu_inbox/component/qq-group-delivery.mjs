import { randomUUID } from 'node:crypto';
import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const active=new Map();
const noop=()=>{};
const data=join(process.env.APPDATA || join(homedir(),'AppData','Roaming'),'dsh-pet-electron-helper','file-inbox');
let writes=Promise.resolve();
let waitingForTap=false;
const retryableRenameErrors=new Set(['EPERM','EBUSY','EACCES']);
const desktopMessages=new Map();
const desktopReplies={
  accepted:'欸，怎么又使唤我？行吧，我去把你的桌面捋一捋。',
  busy:'我两只手都占着呢。等我忙完再使唤，成吗？',
  offline:'欸，我的桌面分身还没上线。先把大肥鱼叫出来。',
  done:'整好啦。你负责把桌面弄乱，我负责显得很有用，是吧？',
  already:'我看了一眼，已经挺整齐了。你这是想考察我有没有摸鱼？',
  partial:'能挪的我先挪了，还有几格挤着呢。桌面可没长出第二层。',
  stopped:'我停手了。已经挪过的图标，可以在桌面用「撤销桌面整理」。',
  auto:'Windows 开着「自动排列图标」呢，它跟我抢活。先把那个关掉。',
  covered:'桌面还被窗口挡着呢。我尾巴再长，也不能隔着窗户扫。把桌面露出来再喊我。',
  failed:'欸，桌面这会儿没让我继续挪。看看本机的整理面板，已经挪过的也能撤销。',
};

export function isPairedOwner(config,msg){
  const access=config.access;
  return msg.kind==='c2c' && access?.c2cMode==='allowlist' &&
    access.c2cAllow?.length===1 && access.c2cAllow[0]===msg.senderId;
}

export function isDesktopTidyCommand(config,msg){
  if(!isPairedOwner(config,msg) || msg.attachments?.length)return false;
  const text=String(msg.content ?? '').normalize('NFKC').trim();
  return /^(?:大肥鱼[\s,，:：]*)?(?:(?:请|帮我|麻烦你|给我)\s*)*(?:(?:按类型)?(?:规整|整理|收拾)(?:一下)?桌面(?:图标)?|把桌面(?:图标)?(?:规整|整理|收拾))(?:\s*一下)?[吧呗]?[\s。.!！~～]*$/u.test(text);
}

export async function replyToDesktopTidy(bot,target,logger,directory=join(data,'qq-tidy')){
  const key=replyKey(target);
  if(!key || target.scope!=='c2c')return;
  const now=Date.now();
  for(const [seen,until] of desktopMessages)if(until<=now)desktopMessages.delete(seen);
  if(desktopMessages.has(key))return;
  while(desktopMessages.size>=128)desktopMessages.delete(desktopMessages.keys().next().value);
  desktopMessages.set(key,now+5*60000);

  let replied=false;
  const acknowledge=()=>{
    replied=true;
    return bot.sendText(target,desktopReplies.accepted);
  };
  try{await waitForReplyTap(acknowledge,true,dirname(directory));}
  catch{logger.warn('[fish-qq-desktop] 整理确认发送失败');}

  const at=Date.now(),id=randomUUID(),file=suffix=>join(directory,id+suffix);
  const remove=async(...suffixes)=>Promise.all(suffixes.map(suffix=>unlink(file(suffix)).catch(()=>{})));
  const read=async(suffix,until)=>{
    while(Date.now()<until){
      const value=await readFile(file(suffix),'utf8').catch(()=>null);
      if(value && Object.hasOwn(desktopReplies,value))return value;
      await delay(150);
    }
    return null;
  };
  let accepted;
  try{
    await writeFile(file('.tmp'),JSON.stringify({action:'tidy',at}),{flag:'wx'});
    await rename(file('.tmp'),file('.request'));
    accepted=await read('.ack',at+4400);
  }catch{
    accepted='offline';
  }finally{
    await remove('.tmp','.request','.ack');
  }
  if(accepted!=='accepted'){
    await bot.sendText(target,desktopReplies[accepted] || desktopReplies.offline);
    return;
  }
  async function sendResult(){
    try{
      const result=await read('.done',at+150000);
      if(result)await bot.sendText(target,desktopReplies[result]);
    }catch{logger.warn('[fish-qq-desktop] 整理结果发送失败');}
    finally{await remove('.done');}
  }
  try{if(!replied)await acknowledge();}
  finally{void sendResult();}
}

export function needsFullGroupAgent(msg,state){
  return Boolean(msg.attachments?.length || state.quote?.attachments?.length ||
    /(?:请|帮我|麻烦|需要)?(?:联网|上网|网上)(?:查|搜|核对|验证)|(?:打开|读取|查看)(?:这个|这条|下面的)?链接|查证|深度研究|https?:\/\//iu.test(msg.content || ''));
}

export async function sendReplyAtAnimationTap(bot,target,text,animate=true){
  if(animate)await waitForReplyTap();
  await bot.sendText(target,text);
}

export async function sendQuickGroupReply(bot,target,generate,logger){
  const started=Date.now();
  const notice=setTimeout(()=>{
    void bot.sendText(target,'我在想怎么答，稍等一下。').catch(()=>{});
  },3000);
  let result;
  try{result=await generate();}
  catch{result={ok:false,reason:'generate-error'};}
  finally{clearTimeout(notice);}
  const hasReply=!!(result?.ok && result.text?.trim());
  const generated=Date.now();
  await sendReplyAtAnimationTap(bot,target,hasReply?[...result.text].slice(0,1500).join(''):
    result?.reason==='timeout'?'这次模型回得有点慢，没生成完整答复。可以把最想问的一点再发我。':
      '我这会儿没生成答复，稍后再试一下。',hasReply);
  logger.info(`[fish-qq-group] ${hasReply?'sent':result?.reason || 'fallback'} modelMs=${generated-started} sendMs=${Date.now()-generated}`);
}

function replyKey(target){
  if(!target || !['group','c2c'].includes(target.scope) || !target.targetId || !target.msgId)return '';
  return JSON.stringify([target.scope,target.targetId,target.msgId]);
}

export function beginQQReply(target){
  const key=replyKey(target);
  if(!key)return noop;
  const now=Date.now();
  for(const [id,turn] of active)if(turn.until<=now)active.delete(id);
  while(active.size>=128)active.delete(active.keys().next().value);
  const turn={delivered:false,until:now+30*60000};
  active.set(key,turn);
  return ()=>{if(active.get(key)===turn)turn.until=Date.now()+30000;};
}

function writeCue(cue,name='qq-group-reply.json',directory=data){
  writes=writes.then(async()=>{
    const staged=join(directory,'qq-reply-'+cue.id+'.tmp');
    try{
      await writeFile(staged,JSON.stringify(cue),{flag:'wx'});
      const destination=join(directory,name);
      // Windows can briefly lock the last receipt while the helper reads it.
      for(let attempt=0;;attempt++){
        try{await rename(staged,destination);break;}
        catch(error){
          if(attempt===5 || !retryableRenameErrors.has(error.code))throw error;
          await delay(25*(attempt+1));
        }
      }
      return true;
    }finally{await unlink(staged).catch(()=>{});}
  }).catch(error=>{
    if(error.code!=='ENOENT')console.warn('[fish-qq-reply] 本地回执写入失败：'+error.code);
    return false;
  });
  return writes;
}

// The desktop can perform one reply at a time. Concurrent replies can still leave on time.
async function waitForReplyTap(onTap,settle=false,directory=data){
  if(waitingForTap)return;
  waitingForTap=true;
  const id=randomUUID(),at=Date.now(),startBy=at+2000,expires=at+12000;
  const ack=join(directory,'qq-owner-'+id+'.ack'),playing=join(directory,'qq-owner-'+id+'.playing');
  const finished=join(directory,'qq-owner-'+id+'.finished');
  let started=false,delivery;
  try{
    if(!await writeCue({id,at,startBy,expires,...settle?{settle:true}:{}},'qq-owner-reply.json',directory))return;
    while(Date.now()<expires){
      const result=await readFile(ack,'utf8').catch(()=>null);
      if((result==='send' || result==='done') && onTap && !delivery){
        delivery=Promise.resolve().then(onTap);
        void delivery.catch(()=>{});
      }
      if(result==='done' || result==='cancelled' || result==='skipped' ||
        (result==='send' && (!settle || await readFile(finished,'utf8').catch(()=>null))))return;
      if(!started)started=(await readFile(playing,'utf8').catch(()=>null))==='playing';
      if(!started && Date.now()>=startBy+800)return;
      await delay(75);
    }
  }finally{
    await Promise.all([ack,playing,finished].map(file=>unlink(file).catch(()=>{})));
    waitingForTap=false;
    await delivery;
  }
}

export async function waitForGroupReplyTap(target){
  if(target?.scope!=='group')return;
  const turn=active.get(replyKey(target));
  if(!turn || turn.until<=Date.now() || turn.delivered)return;
  turn.delivered=true;
  await waitForReplyTap();
}

// The same reply target can be recreated, and the durable response can arrive after whenIdle.
export function qqReplyReceipt(target,publish=writeCue,priority=false){
  const turn=active.get(replyKey(target));
  if(!turn || turn.until<=Date.now())return noop;
  return ()=>{
    if(turn.delivered)return;
    turn.delivered=true;
    const at=Date.now();
    // The helper can detect this independently of Cordis and the awareness request queue.
    return publish({id:randomUUID(),at,expires:at+45000,...priority?{priority:true}:{}});
  };
}
