'use strict';

const fs=require('node:fs');
const path=require('node:path');

const requestName=/^([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.request$/;

module.exports=function watchQQDesktop(data,start){
  const directory=path.join(data,'qq-tidy');
  fs.mkdirSync(directory,{recursive:true});
  const born=Date.now();
  const running=new Set();
  const scan=()=>{
    for(const name of fs.readdirSync(directory)){
      const id=requestName.exec(name)?.[1];
      if(!id)continue;
      const file=path.join(directory,name);
      let request;
      try{
        if(fs.statSync(file).size<=180)request=JSON.parse(fs.readFileSync(file,'utf8'));
      }catch{}
      try{fs.unlinkSync(file);}catch{continue;}
      const now=Date.now();
      if(request?.action!=='tidy' || !Number.isSafeInteger(request.at) ||
        request.at<born || request.at>now || now-request.at>4200 || running.has(id))continue;
      const write=(suffix,value)=>{
        if(Date.now()>request.at+150000)return;
        try{fs.writeFileSync(path.join(directory,id+suffix),value,{flag:'wx'});}catch{}
      };
      running.add(id);
      let status;
      try{status=start(result=>{running.delete(id);write('.done',result);});}
      catch{status='offline';}
      if(status!=='accepted')running.delete(id);
      write('.ack',status);
    }
  };
  const scanSafely=()=>{try{scan();}catch{}};
  let watcher;
  try{
    watcher=fs.watch(directory,{persistent:false},(_event,name)=>{
      if(!name || requestName.test(name))scanSafely();
    });
    watcher.on('error',()=>watcher.close());
  }catch{}
  const timer=setInterval(scanSafely,400);
  timer.unref();
  return ()=>{clearInterval(timer);watcher?.close();};
};
