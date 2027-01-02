'use strict';
const http=require('node:http');
const {randomUUID,timingSafeEqual}=require('node:crypto');
const host='127.0.0.1';
const fields={
  sequence:['sequence'],play:['animation','loop'],move:['x','y','durationMs'],say:['text','durationMs'],stop:['id']
};
function reject(status,error){throw Object.assign(new Error(error),{status});}
function parse(kind,b,clips,roles={}){
  const keys=fields[kind];
  if(!b || typeof b!=='object' || Array.isArray(b) ||
    Object.keys(b).some(k=>!keys.includes(k) && (kind==='stop'||k!=='priority')))reject(400,'invalid_fields');
  if(kind==='stop'){
    if('id' in b && typeof b.id!=='string')reject(400,'invalid_id');
    return b;
  }
  const priority=b.priority===undefined?0:b.priority;
  if(!Number.isInteger(priority)||priority<0||priority>9)reject(400,'invalid_priority');
  const job={id:randomUUID(),kind,priority};
  if(kind==='sequence'){
    job.steps=require('./timeline.cjs').compile(b.sequence,clips,roles);
  }else if(kind==='play'){
    if(typeof b.animation!=='string'||/[\\/:%\x00-\x1f]/.test(b.animation) ||
       ('loop' in b && typeof b.loop!=='boolean'))reject(400,'invalid_animation');
    job.clip=b.animation.replace(/\.webm$/i,'');
    if(!clips.includes(job.clip))reject(404,'unknown_animation');
    job.loop=!!b.loop;
  }else{
    const move=kind==='move';
    job.durationMs='durationMs' in b?b.durationMs:(move?800:3000);
    if(!Number.isInteger(job.durationMs)||job.durationMs<(move?100:500)||job.durationMs>10000)reject(400,'invalid_duration');
    if(move){
      if(![b.x,b.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1))reject(400,'invalid_position');
      job.x=b.x;job.y=b.y;
    }else{
      if(typeof b.text!=='string'||!b.text.trim()||b.text.length>160||/[\x00-\x1f]/.test(b.text))reject(400,'invalid_text');
      job.text=b.text.trim();
    }
  }
  return job;
}

// Only this queue owns API jobs. Never stop a host action, file delivery or a user drag.
function queue(driver){
  const pending=[],recent=[];
  let active=null;
  const summary=({id,kind,priority,clip,loop})=>({id,kind,priority,clip,loop});
  function record(job,result){
    recent.unshift({...summary(job),result});
    recent.length=Math.min(20,recent.length);
  }
  function pump(){
    if(active || !pending.length)return;
    const job=pending.shift(),controller=new AbortController();
    active={job,controller};
    const timer=setTimeout(()=>controller.abort('timeout'),job.loop?300000:60000);
    Promise.resolve().then(()=>controller.signal.aborted?'stopped':driver.run(job,controller.signal))
      .catch(()=>'failed').then(result=>{
        clearTimeout(timer);
        record(job,controller.signal.reason || result);
        active=null;
        pump();
      });
  }
  function stop(id){
    let count=0;
    for(let i=pending.length-1;i>=0;i--)if(id===undefined||pending[i].id===id){
      record(pending.splice(i,1)[0],'stopped');count++;
    }
    if(active && (id===undefined||id===active.job.id)){
      active.controller.abort('stopped');count++;
    }
    return {stopped:count};
  }
  return {stop,status:()=>({active:active?summary(active.job):null,queue:pending.map(summary),recent}),
    submit(job){
      if(pending.length>=16)reject(429,'queue_full');
      if(!active && !driver.ready())reject(409,'pet_busy');
      pending.push(job);
      pending.sort((a,b)=>b.priority-a.priority);
      if(active && job.priority>active.job.priority)active.controller.abort('interrupted');
      pump();
      return {id:job.id};
    }};
}
function listen(driver,key,port=18990){
  const jobs=queue(driver);
  let closed=false;
  const server=http.createServer({maxHeaderSize:4096,requestTimeout:5000,headersTimeout:4000},async(req,res)=>{
    function reply(status,data){
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Connection':'close'});
      res.end(JSON.stringify(data));
    }
    try{
      if(closed || req.headers.host!==host+':'+server.address().port || req.headers.origin!==undefined ||
        req.headers['sec-fetch-site'])reject(403,'local_clients_only');
      const auth=Buffer.from(req.headers.authorization||''),expected=Buffer.from('Bearer '+key);
      if(auth.length!==expected.length||!timingSafeEqual(auth,expected))reject(401,'unauthorized');
      const route=req.url.slice(1);
      if(req.method==='GET' && route==='status')return reply(200,{ready:driver.ready(),...jobs.status()});
      if(req.method==='GET' && route==='capabilities')return reply(200,{roles:driver.roles(),effects:require('./timeline.cjs').effects,maxSteps:20});
      if(req.method==='GET' && route==='actions')return reply(200,{actions:driver.clips().map(n=>n+'.webm')});
      if(req.method!=='POST'||(!Object.hasOwn(fields,route)&&route!=='preflight'))reject(404,'unknown_route');
      if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))reject(415,'json_required');
      const chunks=[];
      let size=0;
      for await(const chunk of req){
        if((size+=chunk.length)>(route==='preflight'?65536:4096))return reply(413,{error:'too_large'});
        chunks.push(chunk);
      }
      if(closed)reject(503,'closed');
      let body;
      try{body=JSON.parse(Buffer.concat(chunks).toString());}catch{reject(400,'invalid_json');}
      if(route==='preflight'){
        if(!body||Object.keys(body).length!==1||!Array.isArray(body.sequence)||!body.sequence.length||body.sequence.length>20)
          reject(400,'invalid_sequence');
        return reply(200,require('./workshop-pack.cjs').inspect(body.sequence,driver));
      }
      const job=parse(route,body,driver.clips(),route==='sequence'?driver.roles():{});
      if(route==='stop')return reply(200,jobs.stop(job.id));
      reply(202,jobs.submit(job));
    }catch(e){reply(e.status||500,{error:e.status?e.message:'internal_error'});}
  });
  server.maxConnections=32;
  server.setTimeout(5000,s=>s.destroy());
  return new Promise((resolve,fail)=>{
    server.once('error',fail);
    server.listen({host,port,exclusive:true},()=>resolve({
      port:server.address().port,
      close(){
        closed=true;jobs.stop();
        server.close();server.closeAllConnections();
      }
    }));
  });
}
module.exports={listen,queue,parse};
