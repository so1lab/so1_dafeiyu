'use strict';

const {spawn}=require('node:child_process');
const readline=require('node:readline');
const path=require('node:path');

module.exports=function openShell(){
  const child=spawn('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-STA','-ExecutionPolicy','Bypass',
    '-File',path.join(__dirname,'desktop-tidy.ps1')],{windowsHide:true,stdio:['pipe','pipe','pipe']});
  const lines=readline.createInterface({input:child.stdout});
  let pending,closed=false,stderr='';
  function fail(error){
    const request=pending;pending=null;
    if(request){clearTimeout(request.timer);request.reject(error);}
  }
  child.stderr.setEncoding('utf8').on('data',s=>{stderr=(stderr+s).slice(-1024);});
  child.stdin.on('error',fail);
  child.on('error',error=>{closed=true;fail(error);});
  child.on('close',()=>{closed=true;fail(Error(stderr || '桌面接口已关闭'));});
  lines.on('line',line=>{
    if(!pending)return;
    let result;
    try{result=JSON.parse(line.replace(/^\uFEFF/,''));}
    catch{shutdown();return;}
    if(!result.ok){fail(Error(result.error));return;}
    const request=pending;pending=null;
    clearTimeout(request.timer);
    request.resolve(result.value);
  });
  function shutdown(){
    if(!closed){closed=true;lines.close();child.stdin.end();child.kill();}
    fail(Error('桌面接口没有返回结果'));
  }
  return {
    request(message){
      if(closed || pending)return Promise.reject(Error('桌面接口暂不可用'));
      return new Promise((resolve,reject)=>{
        pending={resolve,reject,timer:setTimeout(shutdown,6500)};
        child.stdin.write(JSON.stringify(message)+'\n','utf8');
      });
    },
    close:shutdown
  };
};
