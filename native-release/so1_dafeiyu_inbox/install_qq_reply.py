"""Connect the desktop animation to Tencent dsh-qqbot 0.5.5/0.5.6 text delivery."""

import argparse
import json
from pathlib import Path

from install import SOURCE, atomic_write


def replace_once(text, old, new):
    if new in text:
        return text
    if text.count(old) != 1:
        raise ValueError(f'QQ 插件入口不匹配：{old.strip().splitlines()[0]}')
    return text.replace(old, new, 1)


def patch_inbound(text, desktop=False):
    # Leave the original bot in charge of every chat.
    if "so1.dafeiyu.qq.private-chat" in text or "so1.dafeiyu.qq.group-chat" in text:
        raise ValueError("已有个人 QQ 桥接，请保留原配置，或先还原官方 QQ 插件。")
    imp = 'import { beginQQReply, isDesktopTidyCommand, replyToDesktopTidy } from "./so1-qq-group-delivery.mjs";\n'
    if imp not in text:
        text = imp + text
    anchor = '    const agentBody = assembleAgentBody(msg, mwState, scope, logger);'
    command = """    if (isDesktopTidyCommand(config, msg)) {
        await replyToDesktopTidy(bot, replyTarget, logger);
        return;
    }
"""
    text = text.replace(command, '')
    if desktop:
        text = replace_once(text, anchor, command + anchor)
    if 'const finishQQReply = beginQQReply(replyTarget);' in text:
        return text
    start = text.index('    record.agent.followup(message);')
    end = text.index('\n}', start)
    turn = text[start:end]
    if 'await record.agent.whenIdle();' not in turn:
        raise ValueError('QQ 插件缺少轮次结束入口')
    wrapped = '\n'.join('    '+line if line else line for line in turn.splitlines())
    return (text[:start] + '    const finishQQReply = beginQQReply(replyTarget);\n    try {\n' + wrapped
            + '\n    } finally {\n        finishQQReply();\n    }' + text[end:])


def patch_sender(text, buffered=False):
    text = text.replace('groupReplyReceipt', 'qqReplyReceipt')
    header = 'import { chunkMarkdownText }'
    text = text.replace('import { qqReplyReceipt } from "./so1-qq-group-delivery.mjs";\n', '')
    text = replace_once(text, header,
                        'import { qqReplyReceipt, waitForGroupReplyTap } from "./so1-qq-group-delivery.mjs";\n'+header)
    if buffered:
        line = '            for (const chunk of chunks) {\n                await this.bot.sendMarkdown(this.record.replyTarget, chunk);'
        replacement = ('            const target = this.record.replyTarget;\n'
                       '            const delivered = qqReplyReceipt(target);\n'
                       '            for (const chunk of chunks) {\n'
                       '                await this.bot.sendMarkdown(target, chunk);\n'
                       '                delivered();')
        marker = '            const delivered = qqReplyReceipt(target);'
        timed = '            await waitForGroupReplyTap(target);'
    else:
        line = '        for (const chunk of chunks) {\n            try {\n                await this.bot.sendMarkdown(record.replyTarget, chunk);'
        replacement = ('        const target = record.replyTarget;\n'
                       "        const delivered = tag === 'sendMarkdown' ? qqReplyReceipt(target) : undefined;\n"
                       '        for (const chunk of chunks) {\n            try {\n'
                       '                await this.bot.sendMarkdown(target, chunk);\n'
                       '                delivered?.();')
        marker = "        const delivered = tag === 'sendMarkdown' ? qqReplyReceipt(target) : undefined;"
        timed = "        if (tag === 'sendMarkdown') await waitForGroupReplyTap(target);"
    # 0.5.6 carries a frozen reply target instead of the mutable session record.
    if buffered and "this.bot.sendMarkdown(this.target, chunk)" in text:
        line = line.replace("this.record.replyTarget", "this.target")
        replacement = replacement.replace("this.record.replyTarget", "this.target")
    if not buffered and "async send(target, text, tag)" in text:
        line = line.replace("record.replyTarget", "target")
        replacement = replacement.split('\n',1)[1]
    if timed not in text:
        text = replace_once(text, line, replacement)
        text = replace_once(text, marker, marker+'\n'+timed)
    return text


def patch_streaming(text):
    text = replace_once(text, 'export class StreamingWriter',
                        'import { qqReplyReceipt } from "./so1-qq-group-delivery.mjs";\nexport class StreamingWriter')
    sent = '        try {\n            await this.session.update(this.fullText);\n            this.sentChunkCount++;'
    block = ('        const delivered = qqReplyReceipt(this.deps.target);\n'
             + sent + '\n            if (!this.aborted) delivered();')
    return replace_once(text, sent, block)


def install(root, desktop=False):
    metadata = json.loads((root/'package.json').read_text(encoding='utf-8'))
    if metadata.get('name') != '@tencent-connect/dsh-qqbot' or metadata.get('version') not in ('0.5.5', '0.5.6'):
        raise ValueError('需要 @tencent-connect/dsh-qqbot 0.5.5 或 0.5.6')
    directory = root/'lib/transport'
    patches = {'inbound.js': lambda text: patch_inbound(text, desktop), 'outbound.js': patch_sender,
               'outbound-buffer.js': lambda text: patch_sender(text, buffered=True),
               'streaming-writer.js': patch_streaming}
    original = {name: (directory/name).read_bytes() for name in patches}
    modified = {name: patch(original[name].decode('utf-8').replace('\r\n', '\n')).encode('utf-8')
                for name, patch in patches.items()}
    atomic_write(directory/'so1-qq-group-delivery.mjs', (SOURCE/'qq-group-delivery.mjs').read_bytes())
    completed = []
    try:
        for name, data in modified.items():
            backup = directory/(name+'.before-so1-qq-animation.bak')
            if not backup.exists():
                atomic_write(backup, original[name])
            atomic_write(directory/name, data)
            completed.append(name)
    except OSError:
        for name in reversed(completed):
            atomic_write(directory/name, original[name])
        raise
    print('已接入 QQ 私聊和群聊回复动画，请重启 DSH。')


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('plugin', type=Path)
    cli.add_argument('--desktop-control',action='store_true',help='仅允许单一白名单账号发起桌面规整')
    args = cli.parse_args()
    install(args.plugin, args.desktop_control)
