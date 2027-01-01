'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const flush = () => new Promise(resolve => setImmediate(resolve));
function gate() {
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  return {wait, release};
}

// 运行真实 IPC 校验和两个队列。仅从仓库读源码，所有文件、窗口和工作进程都是替身。
function fixture({bite = () => true, canDeliver = () => true, deliver, reduced = false} = {}) {
  const ipc = new EventEmitter(), noop = () => {};
  const filed = [], show = [], previews = [], scripts = [], errors = [];
  let holds = 0, locators = 0, jobs = 0, busy;
  const timers = new Set();
  const sender = {mainFrame:{}, send:noop, executeJavaScript:async code => scripts.push(code)};
  const pet = {webContents:sender, isDestroyed:() => false, isVisible:() => true};
  const event = {sender, senderFrame:sender.mainFrame};
  const poses = {
    preview:(_, stage) => previews.push(stage),
    begin() {
      const id = ++jobs;
      return {
        bite() { show.push('bite ' + id); return bite(id); },
        canDeliver:() => canDeliver(id),
      };
    },
  };
  const archive = async (_, groups) => {
    const name = groups[0].folder;
    show.push('deliver ' + name);
    await deliver?.(name);
    return true;
  };
  archive.prepareLocator = () => { locators++; return {cancel:() => locators--}; };

  // 通过 stdin / stdout 回送假 worker 结果，保留 main 的 databaseTail 排队和错误路径。
  function spawn() {
    const child = new EventEmitter();
    for (const key of ['stdin','stdout','stderr']) child[key] = new EventEmitter();
    child.stdin.end = data => {
      const name = path.basename(JSON.parse(data).paths[0]);
      if (name === 'failed') return child.emit('close', 1);
      filed.push(name);
      child.stdout.emit('line', JSON.stringify({message:'ok', deliveries:[{folder:name, count:1, ids:[name]}]}));
      child.emit('close', 0);
    };
    return child;
  }
  const mocks = {
    electron:{app:{getPath:() => '/virtual', once:noop}, ipcMain:Object.assign(ipc,{handle:noop}),
      BrowserWindow:{fromWebContents:() => pet}, dialog:{showErrorBox:(_, message) => errors.push(message)}},
    'node:path':path, 'node:crypto':require('node:crypto'),
    'node:fs':{mkdirSync:noop, readdirSync:() => [], existsSync:() => true,
      readFileSync:() => JSON.stringify({python:'virtual', reduced})},
    'node:child_process':{spawn, spawnSync:() => ({status:0, stdout:'"/virtual/warehouse"'})},
    'node:readline':{createInterface:({input}) => input},
    './asset-base.cjs':'/virtual', './interactions.cjs':{create:() => ({}), allows:() => true},
    './life.cjs':() => ({attachDesktop:noop, complete:noop, record:noop,
      acquire() { holds++; return () => holds--; }}),
    './analyze.cjs':Object.assign(async function* (paths) { for (const file of paths) yield {file}; },
      {desktopDialogue:noop}),
    './feed-pose.cjs':() => poses, './archive.cjs':archive,
    './hand-main.cjs':()=>{},
    './game-mode.cjs':opts => { busy = () => opts.busy(pet); return {}; },
    './desktop-tidy.cjs':() => ({interrupt:noop, running:() => false}),
    './desktop-chat-mischief.cjs':{}, './qq-desktop-command.cjs':noop, './desktop-visit.cjs':noop,
    './present-window.cjs':noop, './feed.cjs':noop, './memory-panel.cjs':noop,
    './api-settings.cjs':noop, './life-settings.cjs':noop, './courier.cjs':noop,
  };
  function load(name) {
    const module = {};
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../component', name), 'utf8'), {
      module, __dirname:'/virtual', process:{platform:'win32'}, console:{warn:noop},
      require(id) { assert.ok(Object.hasOwn(mocks, id), id); return mocks[id]; },
      setTimeout() { const token = {}; timers.add(token); return token; },
      clearTimeout:token => timers.delete(token),
    }, {filename:name});
    return module.exports;
  }
  mocks['./library.cjs'] = load('library.cjs');
  load('main.cjs')(new Map([['main', pet]]));
  return {
    filed, show, previews, busy,
    drop:(...paths) => ipc.emit('inbox:auto', event, paths),
    hover:stage => ipc.emit('inbox:mouth-pose', event, stage),
    clean() {
      assert.deepEqual({holds, locators, timers:timers.size, busy:busy()},
        {holds:0, locators:0, timers:0, busy:false});
      assert.deepEqual(errors, []);
      assert.deepEqual(scripts, [], '主进程不能绕过姿势检查强制切回待机');
    },
  };
}

test('悬停、过期的 bite 消息和无效路径不会启动投喂', async () => {
  const q = fixture();
  q.hover('ready'); q.hover('leave'); q.hover('bite');
  q.drop(); q.drop('relative');
  await flush();
  assert.deepEqual(q.previews, ['ready','leave']);
  assert.deepEqual(q.show, []);
  assert.deepEqual(q.filed, []);
  q.clean();
});

test('归档不等唤醒，第二次吞件必须等第一次送件结束', async () => {
  const wake = gate(), first = gate();
  const q = fixture({bite:id => id === 1 ? wake.wait : true,
    deliver:name => name === 'A' ? first.wait : undefined});
  q.hover('ready'); q.drop('/A'); q.drop('/B');
  await flush();
  assert.deepEqual(q.filed, ['A','B']);
  assert.deepEqual(q.show, ['bite 1']);
  assert.ok(q.busy());
  wake.release(true);
  await flush();
  q.hover('ready'); q.hover('leave');
  assert.deepEqual(q.previews, ['ready']);
  assert.deepEqual(q.show, ['bite 1','deliver A']);
  first.release();
  await flush();
  assert.deepEqual(q.show, ['bite 1','deliver A','bite 2','deliver B']);
  q.clean();
});

test('唤醒失败或吞件后被拖走时只归档，不送件也不抢回待机', async () => {
  const q = fixture({bite:id => id !== 1, canDeliver:id => id !== 2});
  q.drop('/asleep'); q.drop('/dragged');
  await flush();
  assert.deepEqual(q.filed, ['asleep','dragged']);
  assert.deepEqual(q.show, ['bite 1','bite 2']);
  q.clean();
});

test('文件处理失败、送件异常都能释放占用，后续批次仍可演出', async () => {
  const q = fixture({deliver(name) { if (name === 'stop') throw Error('interrupted'); }});
  q.drop('/failed'); q.drop('/stop'); q.drop('/ok');
  await flush();
  assert.deepEqual(q.filed, ['stop','ok']);
  assert.deepEqual(q.show, ['bite 1','bite 2','deliver stop','bite 3','deliver ok']);
  q.clean();
});

test('精简动画不影响归档', async () => {
  const q = fixture({reduced:true});
  q.drop('/quiet');
  await flush();
  assert.deepEqual(q.filed, ['quiet']);
  assert.deepEqual(q.show, []);
  q.clean();
});
