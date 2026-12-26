"""Install, upgrade, or remove the unpacked dsh-pet Windows helper extension."""
import argparse
import hashlib
import json
import os
import sys
import tempfile
from pathlib import Path

VERSION = "2.0.0-beta.5"
TESTED_HOST = "0.4.14"
SOURCE = Path(__file__).resolve().parent / "component"
# 保留旧版运行目录及注入标记，让已有安装继续原位升级和卸载。
HOOK = "  linuxPointer?.start();\n  petWindows.create();"
OLD = HOOK + "\n  // dsh-pet-inbox v1\n  require('./dsh-pet-inbox/main.cjs')();"
NEW = HOOK + "\n  // dsh-pet-inbox v2\n  require('./dsh-pet-inbox-v2/main.cjs')(petWindows.state.windows);"
PREVIOUS_WIRED = NEW.replace("petWindows.state.windows);", "petWindows.state.windows,bridge.hostRequest);")
INPUT = "    if (!S.dragHasFiles(e)) return;"
LEGACY_PAUSE = INPUT + "\n    if (!e.shiftKey) { this.stopMove(); this.stopThrow(); } // dsh-pet-inbox v2"
PAUSE = LEGACY_PAUSE.replace("if (!e.shiftKey)", "if (window.fishFeatures?.drop && !e.shiftKey)")
START = "\n// BEGIN dsh-pet-inbox-v2\n"
END = "// END dsh-pet-inbox-v2\n"


def atomic_write(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(data)
    try:
        os.replace(f.name, path)
    finally:
        Path(f.name).unlink(missing_ok=True)


def component_files():
    """两种安装方式共用同一份组件清单，不读取用户版本目录。"""
    files = {p.name: p.read_bytes() for p in SOURCE.iterdir() if p.is_file() and p.name != "runtime.json"}
    required = ("main.cjs", "knowledge.cjs", "interactions.cjs", "actions.json", "game-mode.cjs",
                "game-core.cjs", "game-dock.html", "game-preload.js", "warehouse.py", "worker.py",
                "pet-hook.js", "feed-pose.cjs", "archive.cjs", "desktop-tidy.cjs", "pet-memory.cjs", "library.cjs",
                "desktop-reactions.cjs", "window-encounter.cjs", "life-environment.ps1")
    for name in required:
        if not files.get(name):
            raise ValueError("缺少 component/" + name + "，请重新下载并完整解压。")
    return files


def prepare_release(root):
    """只在内存中计算版本和加载器；--check 不创建目录或写临时文件。"""
    parent = root.parent.parent if root.parent.name == "node_modules" else root.parent
    files = component_files()
    files["runtime.json"] = json.dumps({"version": VERSION, "python": sys.executable,
                                       "assets": str(root / "assets/webm")}).encode()
    digest = hashlib.sha256()
    for name, body in sorted(files.items()):
        digest.update(name.encode() + b"\0" + hashlib.sha256(body).digest())
    release = parent / "so1_dafeiyu/releases" / digest.hexdigest()[:20]
    if release.exists():
        for name, body in files.items():
            if not (release / name).is_file() or (release / name).read_bytes() != body:
                raise ValueError(f"已存版本缺失或被修改，为避免覆盖已停止。请检查 {release / name}。")
    loaders = {name: ("module.exports=require(" + json.dumps(str(release / name)) + ");\n").encode()
               for name in ("main.cjs", "knowledge.cjs")}
    return release, files, loaders


def prepare_clips(root):
    """检查附带的素材，拦截未解压完整的 ZIP 和 Git LFS 指针。"""
    clips = {p.name: p.read_bytes() for p in (SOURCE.parent / "assets").glob("*.webm")}
    required = {"被提起来", "弹飞又爬起", "歪头偷看", "啊呜等投喂", "啊呜吞件", "尾巴一扫", "蹑手蹑脚走路-桌面靠近循环"}
    actions = json.loads((SOURCE / "actions.json").read_text("utf-8-sig"))
    if not isinstance(actions, dict) or not actions:
        raise ValueError("动作清单 actions.json 无效，请重新下载并完整解压。")
    for role, action in actions.items():
        if role not in ("idle", "receive") and isinstance(action, dict) and action.get("clip"):
            required.add(action["clip"])
    for name in sorted(required):
        if not clips.get(name + ".webm", b"").startswith(b"\x1a\x45\xdf\xa3"):
            raise ValueError(f"动作 {name}.webm 缺失或不是 WebM，请完整下载并解压 assets。")
    return {root / "assets/webm" / name: body for name, body in clips.items()}


WIRED = PREVIOUS_WIRED.replace("bridge.hostRequest);", "bridge.hostRequest,()=>!BRIDGE || !!bridge.callbackUrl());")


def prepare_helper(main, preload, controls, uninstall):
    """校验三个入口后再计算目标文本。旧版入口按原标记原地升级。"""
    if main.count(HOOK) != 1 or controls.count(INPUT) != 1:
        raise ValueError("桌宠启动或拖放入口不匹配。请确认 dsh-pet 版本及其他补丁。")
    main = main.replace(WIRED, NEW).replace(PREVIOUS_WIRED, NEW)
    controls = controls.replace(LEGACY_PAUSE, PAUSE)
    installed = NEW in main
    if installed:
        if preload.count(START) != 1 or preload.count(END) != 1 or PAUSE not in controls:
            raise ValueError("扩展接入点不完整。请修复 dsh-pet 后再次检查。")
        head, rest = preload.split(START)
        if END not in rest:
            raise ValueError("preload 标记顺序错误。")
        tail = rest.split(END, 1)[1]
        if uninstall:
            return main.replace(NEW, HOOK), head + tail, controls.replace(PAUSE, INPUT), True
    else:
        if uninstall:
            raise ValueError("未检测到可卸载的 SO1 Interactions 扩展。")
        if START in preload or END in preload or PAUSE in controls or "dsh-pet-inbox-v2" in main:
            raise ValueError("检测到不完整的扩展标记。请修复 dsh-pet 后再次检查。")
        head, tail = preload, ""
        main = main.replace(OLD if OLD in main else HOOK, NEW)
        controls = controls.replace(INPUT, PAUSE)
    hook = (SOURCE / "pet-hook.js").read_text("utf-8-sig").rstrip()
    return main.replace(NEW, WIRED), head + START + hook + "\n" + END + tail, controls, installed


def prepare_host(raw, uninstall):
    anchor = b"async function handleDesktopRoutes(deps, input) {"
    start = b"/* BEGIN inbox analysis */"
    end = b"/* END inbox analysis */"
    if raw.count(anchor)!=1 or b"async function generateWith(ctx, llm, sel, request)" not in raw:
        raise ValueError("当前宿主不兼容分析接口。")
    changed = raw
    awareness_start = b"\n/* BEGIN fish experience support */"
    awareness_end = b"/* END fish experience support */\n"
    chat_plain = b"system: patch?.system ?? system,"
    chat_old = b"system: (patch?.system ?? system) + fishAwarenessContext(petId, text),"
    chat_previous = b"system: (patch?.system ?? system) + fishContext,"
    chat_wired = chat_previous+b"\n\t\t\t\tquick: typeof options !== 'undefined' && options.silent === true,"
    qq_start = b"\n/* BEGIN fish QQ group */"
    qq_end = b"/* END fish QQ group */\n"
    qq_anchor = b"\tconst balancePoll = createBalancePoll({"
    legacy_qq = b"""
// The paired QQ account uses the same memory lock, model and persona as desktop chat.
const qqChatSymbol = Symbol.for('so1.dafeiyu.qq.private-chat');
const qqChat = (text) => chatWithPet('main', text, undefined, { silent: true });
ctx.effect(() => {
	globalThis[qqChatSymbol] = qqChat;
	return () => {
		if (globalThis[qqChatSymbol] === qqChat) delete globalThis[qqChatSymbol];
	};
}, 'so1.dafeiyu.qq.private-chat');
"""
    silent_chat = (
        (b"const chatWithPet = async (petId, text, image) => {",
         b"const chatWithPet = async (petId, text, image, options = {}) => {"),
        (b"const actions = found.conf.chatAnimationEnabled === true ?",
         b"const actions = !options.silent && found.conf.chatAnimationEnabled === true ?"),
        (b'if (generated.text !== "") state.writePet(petId, "say", {',
         b'if (!options.silent && generated.text !== "") state.writePet(petId, "say", {'),
    )
    call_plain = b"\t\t\tconst generated = await generateChat({"
    call_old = (b"\t\t\tconst fishContext = fishAwarenessContext(petId, text);\n"
                  b"\t\t\tconst generated = fishWantsFact(text) ? {ok:true,text:fishGroundedReply(petId,text,'')} : await generateChat({")
    call_previous = (b"\t\t\tconst fishContext = fishAwarenessContext(petId, text);\n"
                  b"\t\t\tconst fishMemory = await fishMemoryTurn(petId, text);\n"
                  b"\t\t\tconst generated = fishMemory !== null ? {ok:true,text:fishMemory} : fishWantsFact(text) ? {ok:true,text:fishGroundedReply(petId,text,'')} : await generateChat({")
    call_context = (b"\t\t\tconst fishTurn = await fishDescribeTurn(petId, text);\n"
                 b"\t\t\tconst fishContext = fishTurn.context || '';\n"
                 b"\t\t\tconst generated = fishTurn.reply !== null ? {ok:true,text:fishTurn.reply} : await generateChat({")
    call_wired = call_context.replace(b"await generateChat({", b"await fishGenerateFromKnowledge(fishTurn, {")
    answer_plain = b"\t\t\tif (!generated.ok) return generated;"
    answer_wired = answer_plain + b"\n\t\t\t/* fish grounded reply */ generated.text = fishGroundedReply(petId, text, generated.text);"
    # dsh-pet 0.4.13 routes recall, generation, and writeback through its
    # selected memory provider. Adapt at the generation boundary so native
    # providers keep their recall, streaming, turn capture, and history.
    provider_plain = b'''\t\tconst generated = await generateReply(provider, {
\t\t\tctx,
\t\t\tsystem: body.system,
\t\t\thistory: body.history,
\t\t\tuserText: body.userText,
\t\t\tpool,
\t\t\tactions,
\t\t\tpreferred: configuredModel(found.conf, "chatModel"),
\t\t\timage
\t\t});'''
    provider_wired = (
        b"\t\tconst fishTurn = await fishDescribeTurn(petId, text);\n"
        + provider_plain
            .replace(b"await generateReply(provider, {",
                     b"fishTurn.reply !== null ? {ok:true,text:fishTurn.reply} : await fishGenerateFromKnowledge(fishTurn, {")
            .replace(b"system: body.system,", b"system: body.system + (fishTurn.context || ''),")
            .replace(b"\t\t\tactions,", b"\t\t\tactions: options.silent ? [] : actions,")
            .replace(b"\t\t});", b"\t\t}, input => options.silent && !provider.generate ? fishGenerateQuickChat(input) : generateReply(provider, input));")
    )
    provider_answer = b"\t\tif (!generated.ok) return generated;"
    provider_answer_wired = provider_answer + b"\n\t\t/* fish grounded reply */ generated.text = fishGroundedReply(petId, text, generated.text);"
    provider_silent = (
        silent_chat[0],
        (b'if (generated.action !== void 0) {\n\t\t\tconst record = playback.create(petId, generated.action);',
         b'if (!options.silent && generated.action !== void 0) {\n\t\t\tconst record = playback.create(petId, generated.action);'),
        silent_chat[2],
    )
    for left, right in ((awareness_start, awareness_end), (qq_start, qq_end), (start, end)):
        if changed.count(left) != changed.count(right) or changed.count(left) > 1 or changed.find(left) > changed.find(right):
            raise ValueError("宿主模型入口的扩展标记损坏，请先修复 dsh-pet。")
    if awareness_start in changed:
        a = changed.index(awareness_start)
        b = changed.index(awareness_end,a)+len(awareness_end)
        changed = changed[:a]+changed[b:]
    if qq_start in changed:
        a = changed.index(qq_start)
        b = changed.index(qq_end,a)+len(qq_end)
        changed = changed[:a]+changed[b:]
    changed = changed.replace(legacy_qq,b"")
    for original_chat, silent in (*silent_chat, *provider_silent):
        changed = changed.replace(silent,original_chat)
    changed = changed.replace(provider_wired,provider_plain).replace(provider_answer_wired,provider_answer)
    changed = changed.replace(chat_wired,chat_plain).replace(chat_previous,chat_plain)
    changed = changed.replace(chat_old,chat_plain).replace(call_wired,call_plain).replace(call_context,call_plain).replace(call_previous,call_plain).replace(call_old,call_plain)
    changed = changed.replace(answer_wired,answer_plain)
    if start in changed:
        a = changed.index(start)
        b = changed.index(end,a)+len(end)
        changed = changed[:a]+changed[b:]
    if not uninstall:
        snippet = ((SOURCE/"analysis-route.txt").read_text("utf-8-sig") +
                   (SOURCE/"life-plan-route.txt").read_text("utf-8-sig") +
                   (SOURCE/"awareness-route.txt").read_text("utf-8-sig") +
                   (SOURCE/"persona-route.txt").read_text("utf-8-sig")).encode()
        changed = changed.replace(anchor,anchor+start+b"\n"+snippet+end)
        provider_host = changed.count(provider_plain) == 1
        if provider_host:
            if changed.count(provider_answer) != 1 or any(changed.count(original_chat) != 1 for original_chat, _ in provider_silent):
                raise ValueError("当前宿主的新记忆提供方入口不兼容对话扩展。")
            changed = changed.replace(provider_plain,provider_wired)
            for original_chat, silent in provider_silent:
                changed = changed.replace(original_chat,silent)
        else:
            if changed.count(chat_plain)!=1:
                raise ValueError("当前宿主聊天入口不兼容经历上下文。")
            changed = changed.replace(chat_plain,chat_wired)
            if changed.count(call_plain)!=1:
                raise ValueError("当前宿主对话入口不兼容事实回执。")
            changed = changed.replace(call_plain,call_wired)
        hook_chat = provider_silent if provider_host else silent_chat
        has_qq_chat = provider_host or all(changed.count(original_chat)==1 for original_chat, _ in hook_chat)
        if changed.count(qq_anchor)==1 and has_qq_chat:
            if not provider_host:
                for original_chat, silent in hook_chat:
                    changed = changed.replace(original_chat,silent)
            group_hook = b"""
	const fishPrivateChatKey = Symbol.for('so1.dafeiyu.qq.private-chat');
	const fishPrivateChat = text => chatWithPet('main', text, undefined, { silent: true });
	const fishGroupChatKey = Symbol.for('so1.dafeiyu.qq.group-chat');
	const fishGroupChat = (question, body, prompt) => {
		const found = findPetInstance(readAllConfig(configPaths), 'main');
		return found ? fishQuickQQGroup(ctx, found, question, body, prompt) : {ok:false};
	};
	ctx.effect(() => {
		globalThis[fishPrivateChatKey] = fishPrivateChat;
		globalThis[fishGroupChatKey] = fishGroupChat;
		return () => {
			if (globalThis[fishPrivateChatKey] === fishPrivateChat) delete globalThis[fishPrivateChatKey];
			if (globalThis[fishGroupChatKey] === fishGroupChat) delete globalThis[fishGroupChatKey];
		};
	}, 'so1.dafeiyu.qq.chat');
"""
            changed = changed.replace(qq_anchor,qq_start+group_hook+qq_end+qq_anchor)
        changed = changed+awareness_start+b"\n"+(SOURCE/"awareness-support.js").read_bytes()+b"\n"+awareness_end
    return changed


def read_existing(path):
    return path.read_bytes() if path.exists() else None


def save_changes(plan, release, files):
    """切换当前版本前验证快照，若任一入口替换失败，回滚本次写入。"""
    if release and not release.exists():
        release.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=release.parent) as tmp:
            stage = Path(tmp) / "plugin"
            stage.mkdir()
            for name, body in files.items():
                (stage / name).write_bytes(body)
            stage.rename(release)
    completed = []
    try:
        for path, old, new in plan:
            if read_existing(path) != old:
                raise ValueError(f"检查后文件发生变化，请重新运行安装器。{path}")
            if new is None:
                path.unlink()
            else:
                path.parent.mkdir(parents=True, exist_ok=True)
                atomic_write(path, new)
            completed.append((path, old))
    except (Exception, KeyboardInterrupt):
        for path, old in reversed(completed):
            if old is None:
                path.unlink(missing_ok=True)
            else:
                atomic_write(path, old)
        raise


def locate(location, uninstall):
    candidates = (location, location / "runtime/electron-helper",
                  location / "dsh-pet/runtime/electron-helper")
    base = next((p for p in candidates if (p / "sprite/input.js").is_file()), None)
    if base is None:
        raise ValueError(f"未在 {location} 找到桌面版 dsh-pet。请先在 DSH desktop 配置中安装并启用桌宠。"
                         '\n自定义路径可运行 python .\\install.py --check "dsh-pet 实际目录"。')
    # 通过 junction 安装时，入口和素材必须落到同一个真实插件目录。
    base = base.resolve()
    root = base.parents[1]
    pkg = root / "package.json"
    if not pkg.is_file():
        raise ValueError(f"找不到 {pkg}，请确认这是已解压的 dsh-pet 插件。")
    info = json.loads(pkg.read_text("utf-8-sig"))
    if not isinstance(info, dict) or info.get("name") != "dsh-pet":
        raise ValueError("所选目录不是 dsh-pet，请核对插件路径。")
    version = info.get("version", "未知")
    print(f"桌宠  dsh-pet {version}  |  {root}")
    if version != TESTED_HOST and not uninstall:
        raise ValueError(f"当前安装包仅验证过 dsh-pet {TESTED_HOST}，请使用匹配版本。未修改安装。")
    return base


def install(opts):
    if sys.version_info < (3, 10):
        raise ValueError("请安装 Python 3.10 或更高版本，再运行安装器。")
    print(f"SO1 Interactions (dsh-pet-so1-interactions) {VERSION}  |  Python {sys.version.split()[0]}")
    base = locate(opts.location, opts.uninstall)
    root = base.parents[1]
    dest = base / "dsh-pet-inbox-v2"
    main, preload, controls = (base / p for p in ("main.js", "preload.js", "sprite/input.js"))
    host = root / "lib/index.js"
    before = {p: p.read_bytes() for p in (main, preload, controls, host)}
    text = [before[p].decode("utf-8").replace("\r\n", "\n") for p in (main, preload, controls)]
    launch, hook, drag, installed = prepare_helper(*text, opts.uninstall)
    route = prepare_host(before[host], opts.uninstall)
    release, files = None, {}
    changes = {}
    if not opts.uninstall:
        release, files, loaders = prepare_release(root)
        changes.update(prepare_clips(root))
        for name, body in loaders.items():
            if not installed and (dest / name).exists():
                raise ValueError(f"检测到残留加载器 {dest / name}。请修复 dsh-pet 后再次检查。")
            changes[dest / name] = body
    # 最后切换宿主入口。卸载只移除两个加载器，不改仓库、记忆或角色。
    for path, value in ((preload, hook), (controls, drag), (main, launch)):
        if b"\r\n" in before[path]:
            value = value.replace("\n", "\r\n")
        changes[path] = value.encode()
    changes[host] = route
    if opts.uninstall:
        changes[dest / "main.cjs"] = changes[dest / "knowledge.cjs"] = None
    plan = []
    for path, data in changes.items():
        old = before[path] if path in before else read_existing(path)
        if old != data:
            plan.append((path, old, data))
    current = installed and not plan and release and release.exists()
    action = "卸载" if opts.uninstall else ("升级或修复" if installed else "安装")
    print("状态  " + ("已安装，当前版本与安装包一致。" if current else
                     f"已检测到扩展，可以{action}。" if installed else "未安装当前扩展，可以安装。"))
    if opts.check:
        print("只读检查完成。未改动任何文件，未测试运行中的界面。")
        return
    if opts.interactive:
        if current:
            print("如果尚未看到菜单，请完全退出并重新打开 DSH。")
            return
        print("请先保存工作并完全退出 DSH 和桌宠。将更新宿主入口和随包动作，保留设置、记忆和文件仓库。")
        print("只安装基础扩展，不配置 QQ。新装默认启用桌面观察与阶段规划，文件名可能进入模型请求。")
        if input(f"确认{action}请输入 Y 并回车，其他输入取消 > ").strip().lower() != "y":
            print("已取消，未修改安装。")
            return
    save_changes(plan, release, files)
    if opts.uninstall:
        if dest.is_dir() and not any(dest.iterdir()):
            dest.rmdir()
        print("已卸载基础扩展。个人仓库、记忆、历史版本和素材保留。请重启 DSH。")
    else:
        print("基础扩展已就绪。请重启 DSH 应用本身，右键桌宠 → 趣味交互 → 游戏模式。")
        print("无需配置 QQ。仅在已单独接入 QQ 时，按 README 核对其升级步骤。")


def main():
    parser = argparse.ArgumentParser(description="安装、更新或只读检查 Windows 桌面版 dsh-pet 趣味交互扩展。")
    parser.add_argument("location", nargs="?", type=Path, help="可选，dsh-pet 插件目录")
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--check", action="store_true", help="只读检查，不写文件")
    action.add_argument("--install", action="store_true", help="安装、升级或修复，执行前请退出 DSH")
    action.add_argument("--uninstall", action="store_true", help="卸载基础扩展，需指定 dsh-pet 目录")
    action.add_argument("--interactive", action="store_true", help="检查并询问是否安装")
    args = parser.parse_args()
    if args.location is None:
        if args.uninstall:
            parser.error("卸载请指定 dsh-pet 的实际目录。")
        args.check = not (args.install or args.interactive)
        args.location = Path.home() / ".dsh/profiles/desktop/node_modules/dsh-pet"
    try:
        install(args)
    except (ValueError, OSError) as e:
        parser.exit(1, f"未完成：{e}\n")
    except (KeyboardInterrupt, EOFError):
        parser.exit(1, "\n已中止。可使用 --check 检查当前状态。\n")


if __name__ == "__main__":
    main()
