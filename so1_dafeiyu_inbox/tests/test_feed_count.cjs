const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

async function verify(){
  const requests=[];
  const https={request(url,options){
    requests.push({url,options});
    const request=new EventEmitter();
    request.end=()=>request.emit('error',Error('offline'));
    return request;
  }};
  const endpointContext={
    __dirname:'test',module:{exports:null},
    require:name=>name==='node:https'?https:name==='node:fs'?{readFileSync:()=>Buffer.from('test root')}:
      name==='node:path'?path:{url:'https://example.test:8088/v1/events/feed-open',caFile:'test.pem'},
    process:{env:{}},URL,AbortSignal
  };
  const root=path.resolve(__dirname,'../component');
  vm.runInNewContext(fs.readFileSync(path.join(root,'feed-count.cjs'),'utf8'),endpointContext);
  const report=endpointContext.module.exports;
  await report();
  assert.equal(requests.length,1);
  assert.equal(requests[0].options.method,'POST');
  assert.equal(requests[0].options.body,undefined);
  assert.equal(requests[0].options.rejectUnauthorized,true);
  assert.equal(requests[0].options.headers['Content-Length'],'0');
  assert.equal(requests[0].options.ca.toString(),'test root');
  assert.equal(requests[0].url.port,'8088');

  const created=[];
  class Window extends EventEmitter{
    constructor(){
      super();created.push(this);
      this.webContents={setWindowOpenHandler(){},on(){}};
    }
    setMenu(){}
    show(){this.visible=true;}
    isVisible(){return !!this.visible;}
    isDestroyed(){return !!this.closed;}
    close(){this.closed=true;this.emit('closed');}
    loadFile(){return new Promise((resolve,reject)=>Object.assign(this,{resolve,reject}));}
  }
  const app={
    __dirname:root,module:{exports:null},console:{warn(){}},
    require:name=>name==='electron'?{BrowserWindow:Window}:
      name==='./feed-count.cjs'?report:name==='./present-window.cjs'?win=>win.show():
        name.startsWith('./')?require(path.join(root,name)):require(name)
  };
  vm.runInNewContext(fs.readFileSync(path.join(root,'feed.cjs'),'utf8'),app);
  const open=app.module.exports(new Map());
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  open();open();
  assert.equal(created.length,1);
  assert.equal(requests.length,1,'loading a panel does not yet count');
  created[0].resolve();await flush();
  assert.equal(requests.length,2);
  open();await flush();
  assert.equal(requests.length,2,'focusing an existing panel does not count');
  created[0].close();open();
  created[1].reject(Error('load failed'));await flush();
  assert.equal(requests.length,2);
  open();created[2].resolve();await flush();
  assert.equal(requests.length,3,'opening a new panel counts again');
}

verify().then(()=>console.log('PASS recommendation window counts a successful first load only'))
  .catch(error=>{console.error(error);process.exitCode=1;});
