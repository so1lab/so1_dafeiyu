import { randomUUID } from 'node:crypto';
import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const active=new Map();
const noop=()=>{};
const data=join(process.env.APPDATA || join(homedir(),'AppData','Roaming'),'dsh-pet-electron-helper','file-inbox');
let writes=Promise.resolve();
let waitingForTap=false;
const retryableRenameErrors=new Set(['EPERM','EBUSY','EACCES']);

export function isPairedOwner(config,msg){
  const access=config.access;
  return msg.kind==='c2c' && access?.c2cMode==='allowlist' &&
    access.c2cAllow?.length===1 && access.c2cAllow[0]===msg.senderId;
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

function writeCue(cue,name='qq-group-reply.json'){
  writes=writes.then(async()=>{
    const staged=join(data,'qq-reply-'+cue.id+'.tmp');
    try{
      await writeFile(staged,JSON.stringify(cue),{flag:'wx'});
      const destination=join(data,name);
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
async function waitForReplyTap(){
  if(waitingForTap)return;
  waitingForTap=true;
  const id=randomUUID(),at=Date.now(),startBy=at+2000,expires=at+12000;
  const ack=join(data,'qq-owner-'+id+'.ack'),playing=join(data,'qq-owner-'+id+'.playing');
  let started=false;
  try{
    if(!await writeCue({id,at,startBy,expires},'qq-owner-reply.json'))return;
    while(Date.now()<expires){
      const result=await readFile(ack,'utf8').catch(()=>null);
      if(result==='send' || result==='done' || result==='cancelled' || result==='skipped')return;
      if(!started)started=(await readFile(playing,'utf8').catch(()=>null))==='playing';
      if(!started && Date.now()>=startBy+800)return;
      await delay(75);
    }
  }finally{
    await Promise.all([ack,playing].map(file=>unlink(file).catch(()=>{})));
    waitingForTap=false;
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
