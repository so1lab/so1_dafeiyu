"""Install, upgrade, or remove the unpacked dsh-pet Windows helper extension."""
import argparse
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

SOURCE = Path(__file__).resolve().parent / "component"
# 保留旧版运行目录及注入标记，让已有安装继续原位升级和卸载。
HOOK = "  linuxPointer?.start();\n  petWindows.create();"
OLD = HOOK + "\n  // dsh-pet-inbox v1\n  require('./dsh-pet-inbox/main.cjs')();"
NEW = HOOK + "\n  // dsh-pet-inbox v2\n  require('./dsh-pet-inbox-v2/main.cjs')(petWindows.state.windows);"
INPUT = "    if (!S.dragHasFiles(e)) return;"
PAUSE = INPUT + "\n    if (!e.shiftKey) { this.stopMove(); this.stopThrow(); } // dsh-pet-inbox v2"
START = "\n// BEGIN dsh-pet-inbox-v2\n"
END = "// END dsh-pet-inbox-v2\n"


def atomic_write(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(data)
    try:
        os.replace(f.name, path)
    finally:
        Path(f.name).unlink(missing_ok=True)


def install_helper(opts):
    base = next((p for p in (opts.location, opts.location/"runtime/electron-helper",
                opts.location/"dsh-pet/runtime/electron-helper") if (p/"sprite/input.js").is_file()), None)
    if base is None:
        raise ValueError("未找到完整的 electron-helper。")
    # Windows 版本隔离部署可能通过 junction 暴露 runtime；后续路径按真实插件根解析。
    base = base.resolve()
    main, preload, controls = [base/p for p in ("main.js","preload.js","sprite/input.js")]
    dest = base/"dsh-pet-inbox-v2"
    changes = {}
    original = {}
    for p in [main, preload, controls]:
        original[p] = p.read_bytes()
        changes[p] = original[p].decode("utf-8").replace("\r\n","\n")
    code = changes[main]
    if opts.uninstall:
        if NEW not in code or PAUSE not in changes[controls] or changes[preload].count(START)!=1:
            raise ValueError("组件入口不完整。")
        head, tail = changes[preload].split(START)
        if END not in tail:
            raise ValueError("preload 标记缺失。")
        changes[preload] = head + tail.split(END,1)[1]
        changes[main] = code.replace(NEW,HOOK)
        changes[controls] = changes[controls].replace(PAUSE,INPUT)
    else:
        if NEW in code:
            # 更新已嵌入上游 preload 的事件处理器，只替换本组件的标记区域。
            pre = changes[preload]
            if pre.count(START)!=1 or pre.count(END)!=1:
                raise ValueError("preload 标记不完整。")
            head, rest = pre.split(START)
            tail = rest.split(END,1)[1]
            updated = head + START + (SOURCE/"pet-hook.js").read_text("utf-8-sig").rstrip() + "\n" + END + tail
            if b"\r\n" in original[preload]:
                updated = updated.replace("\n","\r\n")
            for item in SOURCE.iterdir():
                if item.is_file():
                    atomic_write(dest/item.name,item.read_bytes())
            atomic_write(dest/"runtime.json",json.dumps({"python":sys.executable}).encode())
            atomic_write(preload,updated.encode())
            print("0.19.6-test 已更新，请重启 dsh。")
            return
        if dest.exists() or START in changes[preload] or changes[controls].count(INPUT)!=1 or code.count(HOOK)!=1:
            raise ValueError("上游版本或组件目录不匹配。")
        changes[main] = code.replace(OLD if OLD in code else HOOK,NEW)
        changes[controls] = changes[controls].replace(INPUT,PAUSE)
        changes[preload] += START + (SOURCE/"pet-hook.js").read_text("utf-8-sig").rstrip() + "\n" + END
        with tempfile.TemporaryDirectory(dir=base) as tmp:
            stage = Path(tmp)/"component"
            shutil.copytree(SOURCE,stage,ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
            (stage/"runtime.json").write_text(json.dumps({"python":sys.executable}),encoding="utf8")
            stage.rename(dest)
    completed = []
    try:
        for p in [preload,controls,main]:
            updated = changes[p]
            if b"\r\n" in original[p]:
                updated = updated.replace("\n","\r\n")
            atomic_write(p,updated.encode())
            completed.append(p)
    except Exception:
        for p in reversed(completed):
            atomic_write(p,original[p])
        if not opts.uninstall:
            shutil.rmtree(dest)
        raise
    if opts.uninstall and dest.is_dir():
        for name in [p.name for p in SOURCE.iterdir() if p.is_file()] + ["runtime.json"]:
            (dest/name).unlink(missing_ok=True)
        cache=dest/"__pycache__"
        if cache.is_dir() and cache.resolve()==cache:
            for item in cache.glob("*.pyc"):
                if item.is_file():
                    item.unlink()
            if not any(cache.iterdir()):
                cache.rmdir()
        if not any(dest.iterdir()):
            dest.rmdir()
    print("已卸载。" if opts.uninstall else "已安装，请重启桌面宠物。")


def install(opts):
    base = next((p for p in (opts.location,opts.location/"runtime/electron-helper",
                opts.location/"dsh-pet/runtime/electron-helper") if (p/"sprite/input.js").is_file()),None)
    if base is None:
        raise ValueError("未找到桌宠 helper。")
    base = base.resolve()
    host = base.parents[1]/"lib/index.js"
    main = base/"main.js"
    anchor = b"async function handleDesktopRoutes(deps, input) {"
    start = b"/* BEGIN inbox analysis */"
    end = b"/* END inbox analysis */"
    raw = host.read_bytes()
    original = main.read_bytes()
    wired = NEW.replace("petWindows.state.windows);","petWindows.state.windows,bridge.hostRequest);").splitlines()[-1].encode()
    plain = NEW.splitlines()[-1].encode()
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
    if not opts.uninstall:
        snippet = ((SOURCE/"analysis-route.txt").read_text("utf-8-sig") +
                   (SOURCE/"life-plan-route.txt").read_text("utf-8-sig") +
                   (SOURCE/"awareness-route.txt").read_text("utf-8-sig") +
                   (SOURCE/"persona-route.txt").read_text("utf-8-sig")).encode()
        changed = changed.replace(anchor,anchor+start+b"\n"+snippet+end)
        provider_host = changed.count(provider_plain) == 1
        if provider_host:
            if changed.count(provider_answer) != 1 or any(changed.count(original_chat) != 1 for original_chat, _ in provider_silent):
                raise ValueError("当前宿主的新记忆提供方入口不兼容对话扩展。")
            changed = changed.replace(provider_plain,provider_wired).replace(provider_answer,provider_answer_wired)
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
    if wired in original:
        atomic_write(main,original.replace(wired,plain))
    try:
        # Copy the component-owned clips before enabling the new entry point.
        # User data and upstream animation files are separate from these names.
        clips=Path(__file__).resolve().parent/"assets"
        if not opts.uninstall:
            target=base.parents[1]/"assets/webm"
            target.mkdir(parents=True,exist_ok=True)
            for clip in clips.glob("*.webm"):
                atomic_write(target/clip.name,clip.read_bytes())
        install_helper(opts)
        if not opts.uninstall:
            atomic_write(main,main.read_bytes().replace(plain,wired))
        atomic_write(host,changed)
    except Exception:
        atomic_write(main,original)
        raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("location",type=Path)
    parser.add_argument("--uninstall",action="store_true")
    try:
        install(parser.parse_args())
    except (ValueError,OSError) as e:
        parser.exit(1,str(e)+"\n")
