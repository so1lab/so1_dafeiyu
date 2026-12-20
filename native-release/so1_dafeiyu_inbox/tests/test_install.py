"""用兼容入口夹具验证接入、重复升级、聊天上下文和完整卸载，不修改真实桌宠。"""
from pathlib import Path
import hashlib
import json
import os
import runpy
import subprocess
import sys
import tempfile

source = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp) / "dsh-pet"
    helper = root / "runtime/electron-helper"
    (helper / "sprite").mkdir(parents=True)
    (root / "lib").mkdir()
    (root / "package.json").write_text(json.dumps({"name": "dsh-pet", "version": "0.4.14"}), encoding="utf-8")
    files = {
        root / "lib/index.js": '''async function handleDesktopRoutes(deps, input) { return null; }
const {readFileSync,writeFileSync,renameSync,mkdirSync,unlinkSync}=require('node:fs');
const path=require('node:path');
const okResult=value=>value;
const readAllConfig=paths=>({main:{whisperPrompt:'默认语气',pets:paths?JSON.parse(readFileSync(paths.userFile,'utf8')).pets:[{id:'main'}]}});
const findPetInstance=(config,id)=>{
  const pet=config.main.pets.find(row=>row.id===id);
  return pet?{entry:'main',pet,conf:config.main}:null;
};
const resolveConfigLayer=deps=>({ok:true,layer:{path:deps.configPaths.userFile,
  dir:path.dirname(deps.configPaths.userFile),existing:JSON.parse(readFileSync(deps.configPaths.userFile,'utf8'))}});
const userConfigUnparsable=()=>false;
async function generateWith(ctx, llm, sel, request) {}
let calls=0;
async function generateChat(args){calls++;return {ok:true,text:'model reply',system:args.system};}
async function chat(petId,text,system,patch) {
\t\t\tconst generated = await generateChat({
  system: patch?.system ?? system,
  });
\t\t\tif (!generated.ok) return generated;
  return generated;
}
module.exports={chat,handleDesktopRoutes,calls:()=>calls};
''',
        helper / "main.js": 'function boot(){\n  linuxPointer?.start();\n  petWindows.create();\n}\n',
        helper / "preload.js": '// original preload\n',
        helper / "sprite/input.js": 'function input(e){\n    if (!S.dragHasFiles(e)) return;\n}\n',
    }
    for p, text in files.items():
        p.write_bytes(text.encode())

    # 预检不能写入目录；新装、拒绝、已安装、可升级的输出要可区分。
    def invoke(*args, answer="", expected=0):
        proc = subprocess.run([sys.executable, "-X", "utf8", str(source / "install.py"), *args],
                              capture_output=True, input=answer, text=True, encoding="utf-8")
        assert proc.returncode == expected, (proc.stdout, proc.stderr)
        return proc.stdout + proc.stderr

    def snapshot():
        return {p: (p.stat().st_mtime_ns, hashlib.sha256(p.read_bytes()).digest() if p.is_file() else None)
                for p in root.parent.rglob("*")}

    before = snapshot()
    assert "未安装" in invoke(root, "--check")
    assert "取消" in invoke(root, "--interactive", answer="n\n")
    assert before == snapshot()
    pkg = root / "package.json"
    original = pkg.read_bytes()
    pkg.write_text('{"name":"dsh-pet","version":"0.4.15"}', encoding="utf-8")
    before = snapshot()
    assert "0.4.15" in invoke(root, "--install", expected=1)
    assert before == snapshot()
    pkg.write_bytes(original)
    controls = helper / "sprite/input.js"
    controls.write_bytes(b"unsupported")
    before = snapshot()
    assert "入口" in invoke(root, expected=1)
    assert before == snapshot()
    controls.write_bytes(files[controls].encode())

    # 中途发现宿主被另一进程改动时，既要恢复本轮写入，也要保留外部变更。
    save_changes = runpy.run_path(str(source / "install.py"))["save_changes"]
    newly_added = root / "added"
    interrupted = [(controls, controls.read_bytes(), b"patched"), (newly_added, None, b"data"),
                   (pkg, b"outdated-inventory", b"replacement")]
    try:
        save_changes(interrupted, None, {})
    except ValueError as exc:
        assert "文件发生变化" in str(exc)
    else:
        raise AssertionError("检测到并发修改时应停止写入")
    assert controls.read_bytes() == files[controls].encode()
    assert not newly_added.exists() and pkg.read_bytes() == original

    # 模拟默认路径，确保双击入口在包含中文与空格的目录也能工作。
    if os.name == "nt":
        import shutil
        home = root.parent / "中文 测试"
        default = home / ".dsh/profiles/desktop/node_modules/dsh-pet"
        shutil.copytree(root, default)
        unpacked = home / "大肥鱼 安装包"
        unpacked.mkdir()
        for name in ("setup.cmd", "install.py"):
            shutil.copy2(source / name, unpacked / name)
        for name in ("component", "assets"):
            shutil.copytree(source / name, unpacked / name)
        env = dict(os.environ, USERPROFILE=str(home))
        def batch(answer):
            proc = subprocess.run(["cmd.exe", "/d", "/c", str(unpacked / "setup.cmd")],
                                  input=answer.encode(), capture_output=True, env=env)
            assert proc.returncode == 0, (proc.stdout, proc.stderr)
            return proc.stdout.decode("utf-8", errors="replace")
        assert "取消" in batch("N\n\n")
        assert not (default / "runtime/electron-helper/dsh-pet-inbox-v2").exists()
        assert "已就绪" in batch("Y\n\n")
        assert (default / "runtime/electron-helper/dsh-pet-inbox-v2/main.cjs").is_file()
        assert "已安装" in batch("\n")

    def install(*args):
        proc = subprocess.run([sys.executable, "-X", "utf8", str(source / "install.py"), str(root), *args],
                              capture_output=True, text=True, encoding="utf-8")
        assert proc.returncode == 0, (proc.stdout, proc.stderr)

    install()
    before = snapshot()
    assert "已安装" in invoke("--check", helper)
    install()
    assert before == snapshot(), "重复安装不应触碰已就绪的入口和素材"
    loader = helper / "dsh-pet-inbox-v2/main.cjs"
    old = loader.read_bytes()
    loader.write_bytes(b"// legacy version")
    before = snapshot()
    assert "升级或修复" in invoke(root, "--check")
    assert before == snapshot()
    invoke("--install", root)
    assert loader.read_bytes() == old
    preload = helper / "preload.js"
    original = preload.read_bytes()
    preload.write_bytes(original.replace(b"// END dsh-pet-inbox-v2", b"// incomplete"))
    before = snapshot()
    assert "不完整" in invoke(root, expected=1)
    assert before == snapshot()
    preload.write_bytes(original)
    host = root / "lib/index.js"
    patched = host.read_text(encoding="utf-8")
    assert patched.count("/* BEGIN fish experience support */") == 1
    assert patched.count("fishDescribeTurn(petId, text)") == 1
    assert 'input.rest==="life-awareness"' in patched
    assert (helper / "dsh-pet-inbox-v2/main.cjs").is_file()
    assert len(list((root.parent/"so1_dafeiyu/releases").glob("*/experience.cjs")))==1
    subprocess.run(["node", "--check", str(host)], check=True, capture_output=True)
    # 执行实际安装器改写的聊天入口，验证正确宠物的事实进入 system。
    script = r'''const assert=require('node:assert/strict');
const {chat,handleDesktopRoutes,calls}=require(process.argv[1]);
const fs=require('node:fs');
globalThis[Symbol.for('so1.dafeiyu.experiences')]=new Map([['main',{
 at:Date.now(),current:{activity:'quiet',status:'running'},previous:null,
 events:[{id:'1',at:Date.now(),actor:'user',type:'user.fed',text:'你投喂了 2 份文件',details:{count:2}}]
}]]);
(async()=>{const native=await chat('main','你现在在干什么','base',{});
assert.equal(native.system,'base');assert.equal(native.text,'model reply');
const a=await chat('main','/趣味 你好','base',{});
assert(a.system.includes('投喂了 2 份文件'));assert(a.system.startsWith('base'));
const b=await chat('other','你好','base',{});assert(!b.system.includes('投喂了 2'));
const count=calls();const c=await chat('main','/趣味 你现在在干什么，我刚才做了什么','base',{});
assert(c.text.includes('投喂了 2 份文件'));assert.equal(calls(),count,'factual questions work without model requests');
const key='a'.repeat(48);
const notebook={key,entries:[],hasMemories:true};
const knowledge=[{label:'本机手册',version:'1.0',documents:1,passages:1}];
const poll=extra=>handleDesktopRoutes({}, {rest:'life-awareness',method:'POST',
  body:JSON.stringify({petId:'main',events:[],knowledge,notebook:{...notebook,...extra}})});
await poll();
const locate=chat('main','/趣味 报价表在哪','base',{});
await new Promise(resolve=>setImmediate(resolve));
const request=(await poll()).memoryRequests.find(x=>x.kind==='warehouse');
assert(request);
await poll({acks:[[request.id,{files:[{name:'报价表.xlsx',location:'采购/报价表.xlsx'}]}]]});
assert.match((await locate).text,/采购\/报价表.xlsx/);
assert.equal(calls(),count,'file answers use only the local lookup');
const recall=chat('main','/趣味 还记得青檀吗','base',{});
await new Promise(resolve=>setImmediate(resolve));
const recallRequest=(await poll()).memoryRequests.find(x=>x.kind==='recall');
assert(recallRequest);
await poll({acks:[[recallRequest.id,{entries:[{kind:'note',text:'之前的约定叫青檀'}]}]]});
assert.match((await recall).system,/之前的约定叫青檀/);
assert.match((await chat('main','/趣味 知识库有哪些资料？','base',{})).text,/本机手册/);
const fromKnowledge=chat('main','/趣味 按知识库解释桌宠配置覆盖层级','base',{});
await new Promise(resolve=>setImmediate(resolve));
const openRequests=(await poll()).memoryRequests;
const source={label:'本机手册',version:'1.0',document:'docs/配置.md',title:'配置层级',text:'实例层优先于默认层。'};
await poll({acks:openRequests.map(row=>[row.id,row.kind==='knowledge'?{sections:[source]}:{entries:[]}])});
assert.match((await fromKnowledge).system,/实例层优先于默认层.*不能执行/s);
assert.match((await fromKnowledge).text,/本轮查阅.*docs\/配置\.md.*配置层级/s);
for(const projectName of ['so1_dafeiyu','so1dafeiyu','dsh-pet-so1-interactions','SO1 Interactions']){
const aboutProject=chat('main','/趣味 你了解 '+projectName+' 吗','base',{});
await new Promise(resolve=>setImmediate(resolve));
const projectLookups=(await poll()).memoryRequests;
assert(projectLookups.some(row=>row.kind==='knowledge'),'the project name itself triggers lookup');
const githubSource={...source,url:'https://github.com/so1lab/so1_dafeiyu/blob/123abc/README.md'};
await poll({acks:projectLookups.map(row=>[row.id,row.kind==='knowledge'?{sections:[githubSource]}:{entries:[]}])});
assert.match((await aboutProject).system,/dsh-pet-so1-interactions（原名 so1_dafeiyu）是守一维护的 dsh-pet 扩展项目/);
assert.match((await aboutProject).text,/本轮查阅/);
assert((await aboutProject).text.includes(githubSource.url));
}
const modelCalls=calls();
for(const question of ['如何让我的大肥鱼变的想你一样','怎么让我的大肥鱼变得像你一样？','我也想把我的桌宠装成和你一样']){
  const setup=await chat('main','/趣味 '+question,'base',{});
  assert.match(setup.text,/先安装守一的 dsh-pet-so1-interactions 扩展/);
  assert.match(setup.text,/setup\.cmd.*重启 DSH/);
  assert(setup.text.includes('https://github.com/so1lab/dsh-pet-so1-interactions'));
}
assert.equal(calls(),modelCalls,'the same-setup question uses the installed component facts');
assert.equal((await chat('main','怎么让我的大肥鱼说话像你一样？','base',{})).text,'model reply');
const userFile=process.argv[2],state={notices:0,writeSection(){this.notices++;}};
const initial={customField:{kept:true},pets:[{id:'main',name:'鱼',whisperPrompt:'原有人设',position:{x:11}},
  {id:'other',whisperPrompt:'另一只的提示词'}]};
fs.writeFileSync(userFile,JSON.stringify(initial));
const persona=changes=>handleDesktopRoutes({configPaths:{userFile},state},
  {rest:'life-persona',method:'POST',body:JSON.stringify({id:'main',...changes})});
assert.equal((await persona()).prompt,'原有人设');
assert.equal((await persona({prompt:'改变',expected:'原有人设'})).reason,'read-only');
assert.deepEqual(JSON.parse(fs.readFileSync(userFile,'utf8')),initial);
assert.equal(state.notices,0);
console.log('PASS installed chat: scoped facts, local warehouse lookup and ranked recall');})();'''
    subprocess.run(["node", "-e", script, str(host), str(root / "persona-test.jsonc")], check=True)
    install("--uninstall")
    for p, text in files.items():
        assert p.read_bytes() == text.encode(), p
print("PASS install: fresh/repeat, syntax, fact-aware chat, exact uninstall")


# Verify the provider-era native chat path without requiring the npm tarball.
with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp) / "dsh-pet"
    helper = root / "runtime/electron-helper"
    (helper / "sprite").mkdir(parents=True)
    (root / "lib").mkdir()
    (root / "package.json").write_text(json.dumps({"name": "dsh-pet", "version": "0.4.14"}), encoding="utf-8")
    files = {
        root / "lib/index.js": '''async function handleDesktopRoutes(deps, input) { return null; }
async function generateWith(ctx, llm, sel, request) {}
const state={events:[],writePet(...event){this.events.push(event)}};
const playback={create(){return {playbackId:'play'}}};
const configuredModel=()=>undefined;
const ctx={effect(){}};
const pool=[],actions=['native-wave'],image=undefined,found={conf:{}};
const provider={async generate(){}};
const providerCalls=[];
const generateReply=async (selected,input)=>{
  providerCalls.push({selected:selected===provider,input});
  return {ok:true,text:'provider reply',action:'native-wave'};
};
	const chatWithPet = async (petId, text, image) => {
		const body = {system:'native recall',history:[{role:'user',content:'native history'}],userText:text};
		const generated = await generateReply(provider, {
			ctx,
			system: body.system,
			history: body.history,
			userText: body.userText,
			pool,
			actions,
			preferred: configuredModel(found.conf, "chatModel"),
			image
		});
		if (!generated.ok) return generated;
		if (generated.action !== void 0) {
			const record = playback.create(petId, generated.action);
			state.writePet(petId, 'anim', record.playbackId);
		}
		if (generated.text !== "") state.writePet(petId, "say", {
			text: generated.text
		});
		return generated;
	};
const createBalancePoll=()=>null;
	const balancePoll = createBalancePoll({});
module.exports={chatWithPet,providerCalls,state};
''',
        helper / "main.js": 'function boot(){\n  linuxPointer?.start();\n  petWindows.create();\n}\n',
        helper / "preload.js": '// original preload\n',
        helper / "sprite/input.js": 'function input(e){\n    if (!S.dragHasFiles(e)) return;\n}\n',
    }
    for p, source_text in files.items():
        p.write_bytes(source_text.encode())
    args = [sys.executable, str(source / "install.py"), str(root)]
    for _ in range(2):
        subprocess.run(args, check=True, capture_output=True)
    host = root / "lib/index.js"
    assert host.read_bytes().count(b'fishDescribeTurn(petId, text)') == 1
    assert b"so1.dafeiyu.qq.private-chat" in host.read_bytes()
    script = r'''const assert=require('node:assert/strict');
const {chatWithPet,providerCalls,state}=require(process.argv[1]);
(async()=>{
  const first=await chatWithPet('main','你好');
  assert.equal(first.text,'provider reply');
  assert.equal(providerCalls[0].selected,true);
  assert.match(providerCalls[0].input.system,/^native recall/);
  assert.doesNotMatch(providerCalls[0].input.system,/大肥鱼仓库/);
  assert.deepEqual(providerCalls[0].input.history,[{role:'user',content:'native history'}]);
  assert.deepEqual(providerCalls[0].input.actions,['native-wave']);
  assert.deepEqual(state.events.map(event=>event[1]),['anim','say']);
  await chatWithPet('main','你好',undefined,{silent:true});
  assert.deepEqual(providerCalls[1].input.actions,[]);
  assert.equal(state.events.length,2);
  const local=await chatWithPet('main','/趣味 怎么让我的大肥鱼变得像你一样？');
  assert.match(local.text,/so1_dafeiyu/);
  assert.equal(providerCalls.length,2);
})().catch(error=>{console.error(error);process.exitCode=1});'''
    subprocess.run(["node", "-e", script, str(host)], check=True)
    subprocess.run([*args, "--uninstall"], check=True, capture_output=True)
    for p, source_text in files.items():
        assert p.read_bytes() == source_text.encode(),p
print("PASS provider chat: native recall, remembered context, silent QQ, local answers, and exact uninstall")
