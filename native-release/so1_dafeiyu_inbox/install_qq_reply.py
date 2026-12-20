"""Connect the desktop animation to Tencent dsh-qqbot 0.5.5 text delivery."""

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


def patch_inbound(text, pair_owner=False):
    # Upgrade transports already patched for group replies in place.
    text = text.replace('beginGroupReply', 'beginQQReply').replace('finishGroupReply', 'finishQQReply')
    text = text.replace('sendImmediateReply', 'sendReplyAtAnimationTap')
    if pair_owner and "Symbol.for('so1.dafeiyu.qq.private-chat')" not in text:
        anchor = '    // ── 组装 agentBody（下载结果经 mwState.downloadedFiles 提供） ──'
        private = """    // One allowlisted QQ account can opt in to the native desktop pet conversation.
    const access = config.access;
    if (scope === 'c2c' && access?.c2cMode === 'allowlist' &&
        access.c2cAllow?.length === 1 && access.c2cAllow[0] === msg.senderId) {
        const text = String(msg.content ?? '').trim();
        if (!text) {
            await bot.sendText(replyTarget, '大肥鱼的私聊入口目前只接收文字。');
            return;
        }
        const petChat = globalThis[Symbol.for('so1.dafeiyu.qq.private-chat')];
        let reply;
        try {
            if (typeof petChat === 'function') reply = await petChat(text.slice(0, 2000));
        } catch {
            logger.warn('大肥鱼私聊处理失败');
        }
        await bot.sendText(replyTarget, reply?.ok && reply.text?.trim()
            ? [...reply.text].slice(0, 1800).join('')
            : '这会儿我没接上桌面的大肥鱼，过会儿再戳我一下。');
        logger.info(reply?.ok ? '大肥鱼私聊回复已送达' : '大肥鱼私聊未生成回复');
        return;
    }
"""
        text = replace_once(text, anchor, private+anchor)
    # The locally paired owner goes through native pet chat and sends directly from inbound.
    if "Symbol.for('so1.dafeiyu.qq.private-chat')" in text:
        sent = ("        await bot.sendText(replyTarget, reply?.ok && reply.text?.trim()\n"
                "            ? [...reply.text].slice(0, 1800).join('')\n"
                "            : '这会儿我没接上桌面的大肥鱼，过会儿再戳我一下。');")
        after_send = ("        const hasReply = Boolean(reply?.ok && reply.text?.trim());\n"
                       "        const finishPrivateReply = hasReply ? beginQQReply(replyTarget) : undefined;\n"
                       "        try {\n"
                       "            const delivered = hasReply ? qqReplyReceipt(replyTarget) : undefined;\n"
                       "            await bot.sendText(replyTarget, hasReply\n"
                       "                ? [...reply.text].slice(0, 1800).join('')\n"
                       "                : '这会儿我没接上桌面的大肥鱼，过会儿再戳我一下。');\n"
                       "            delivered?.();\n"
                       "        } finally {\n"
                       "            finishPrivateReply?.();\n"
                       "        }")
        before_send = ("        const hasReply = Boolean(reply?.ok && reply.text?.trim());\n"
                       "        if (hasReply) await waitForOwnerReplyAnimation();\n"
                       "        await bot.sendText(replyTarget, hasReply\n"
                       "            ? [...reply.text].slice(0, 1800).join('')\n"
                       "            : '这会儿我没接上桌面的大肥鱼，过会儿再戳我一下。');")
        pending = ('        if (hasReply && !mwState.fishOwnerQueued) await waitForOwnerReplyAnimation();\n'
                   '        await bot.sendText(replyTarget, hasReply\n'
                   "            ? [...reply.text].slice(0, 1800).join('')\n"
                   "            : '这会儿我没接上桌面的大肥鱼，过会儿再戳我一下。');")
        now = ("        await sendReplyAtAnimationTap(bot, replyTarget, hasReply\n"
               "            ? [...reply.text].slice(0, 1800).join('')\n"
               "            : reply?.reason === 'timeout' ? '这次模型回得有点慢，没生成完整答复。'\n"
               "                : '这会儿我没接上桌面的大肥鱼，过会儿再戳我一下。', hasReply && !mwState.fishOwnerQueued);")
        if now not in text:
            if pending in text:
                text = replace_once(text, pending, now)
            else:
                baseline = next((block for block in (after_send, before_send) if block in text), sent)
                text = replace_once(text, baseline,
                                    "        const hasReply = Boolean(reply?.ok && reply.text?.trim());\n"+now)
        opened = "    const access = config.access;\n    if (scope === 'c2c' && access?.c2cMode === 'allowlist' &&\n        access.c2cAllow?.length === 1 && access.c2cAllow[0] === msg.senderId) {"
        text = replace_once(text, opened, '    if (isPairedOwner(config, msg)) {')
        text = replace_once(text, "        const petChat = globalThis[Symbol.for('so1.dafeiyu.qq.private-chat')];",
                            "        const started = Date.now();\n"
                            "        const petChat = globalThis[Symbol.for('so1.dafeiyu.qq.private-chat')];")
        text = replace_once(text, '        const hasReply = Boolean(reply?.ok && reply.text?.trim());',
                            '        const generated = Date.now();\n'
                            '        const hasReply = Boolean(reply?.ok && reply.text?.trim());')
        text = replace_once(text, "        logger.info(reply?.ok ? '大肥鱼私聊回复已送达' : '大肥鱼私聊未生成回复');",
                            "        logger.info(`[fish-qq-owner] ${hasReply ? 'sent' : 'fallback'} modelMs=${generated-started} totalMs=${Date.now()-started} queued=${!!mwState.fishOwnerQueued}`);")
        tidy = """        if (isDesktopTidyCommand(config, msg)) {
            await replyToDesktopTidy(bot, replyTarget, logger);
            return;
        }
"""
        text = replace_once(text, '        const started = Date.now();', tidy+'        const started = Date.now();')
    text = text.replace('import { beginQQReply, isPairedOwner, needsFullGroupAgent, sendReplyAtAnimationTap, sendQuickGroupReply } from "./so1-qq-group-delivery.mjs";\n', '')
    for old in ('beginQQReply','beginQQReply, qqReplyReceipt','beginQQReply, waitForOwnerReplyAnimation',
                'beginQQReply, isPairedOwner, waitForOwnerReplyAnimation'):
        text = text.replace('import { '+old+' } from "./so1-qq-group-delivery.mjs";\n', '')
    text = replace_once(text, 'import { createUserMessage }',
                        'import { beginQQReply, isDesktopTidyCommand, isPairedOwner, needsFullGroupAgent, replyToDesktopTidy, sendReplyAtAnimationTap, sendQuickGroupReply } from "./so1-qq-group-delivery.mjs";\nimport { createUserMessage }')
    session = '    // ── 获取或创建会话 ──'
    group = """    if (scope === 'group') {
        const quickChat = globalThis[Symbol.for('so1.dafeiyu.qq.group-chat')];
        if (typeof quickChat === 'function' && !needsFullGroupAgent(msg, mwState)) {
            await sendQuickGroupReply(bot, replyTarget,
                () => quickChat(String(msg.content ?? ''), agentBody, config.groupPrompt), logger);
            clearGroupHistory(config.appId, msg.groupOpenid ?? msg.senderId);
            return;
        }
        if (needsFullGroupAgent(msg, mwState)) {
            void bot.sendText(replyTarget, '我先查一下，查到就回你。').catch(() => {});
        }
    }
"""
    text = replace_once(text, session, group+session)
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


def patch_owner_queue(text, pair_owner):
    header = 'import { buildCommandList }'
    text = text.replace('import { isPairedOwner } from "../transport/so1-qq-group-delivery.mjs";\n', '')
    text = replace_once(text, header,
                        'import { isPairedOwner, needsFullGroupAgent } from "../transport/so1-qq-group-delivery.mjs";\n'+header)
    old = """    bot.use(concurrencyGuard({
        strategy: 'merge',
        maxQueue: config.maxQueue,
        maxProcessingMs: config.processingTimeoutMs,
    }));
    // 10. C2C 输入状态指示
    bot.use(typingIndicator());"""
    new = """    const generalGuard = concurrencyGuard({
        strategy: 'merge',
        maxQueue: config.maxQueue,
        maxProcessingMs: config.processingTimeoutMs,
    });
    // Paired private conversations keep each message and show typing even while queued.
    const ownerGuard = concurrencyGuard({
        strategy: 'queue',
        maxQueue: config.maxQueue,
        maxProcessingMs: config.processingTimeoutMs,
        onDrop: ctx => ctx.bot.sendText(ctx.replyTarget, '我还有几条在回，这条可以等我回完再发一次。'),
    });
    const ownerTyping = typingIndicator();
    bot.use((ctx, next) => {
        if (!isPairedOwner(config, ctx.message)) return generalGuard(ctx, next);
        const received = Date.now();
        return ownerTyping(ctx, () => ownerGuard(ctx, () => {
            ctx.state.fishOwnerQueued = Date.now() - received >= 750;
            return next();
        }));
    });
    // 10. C2C 输入状态指示
    bot.use(typingIndicator({ predicate: ctx => !isPairedOwner(config, ctx.message) }));"""
    text = replace_once(text, old, new) if 'const generalGuard = concurrencyGuard({' not in text else text
    guard = """    const ownerTyping = typingIndicator();
    bot.use((ctx, next) => {
        if (!isPairedOwner(config, ctx.message)) return generalGuard(ctx, next);"""
    prioritized = """    // A long research turn must not hold up ordinary questions in the same group.
    const quickGroupGuard = concurrencyGuard({
        strategy: 'queue', maxQueue: config.maxQueue, maxProcessingMs: config.processingTimeoutMs,
    });
    const ownerTyping = typingIndicator();
    bot.use((ctx, next) => {
        if (ctx.message.kind === 'group' && !ctx.message.refMsgIdx &&
            typeof globalThis[Symbol.for('so1.dafeiyu.qq.group-chat')] === 'function' &&
            !needsFullGroupAgent(ctx.message, ctx.state)) return quickGroupGuard(ctx, next);
        if (!isPairedOwner(config, ctx.message)) return generalGuard(ctx, next);"""
    if 'const isOwnerQQMessage =' not in text:
        text = replace_once(text, guard, prioritized)
        text = text.replace('    const ownerTyping = typingIndicator();',
                            '    const isOwnerQQMessage = message => isPairedOwner(config, message);\n'
                            '    const ownerTyping = typingIndicator();')
        text = text.replace('!isPairedOwner(config, ctx.message)', '!isOwnerQQMessage(ctx.message)')
    enabled = '    const isOwnerQQMessage = message => isPairedOwner(config, message);'
    disabled = '    const isOwnerQQMessage = () => false;'
    return text.replace(disabled, enabled) if pair_owner else text.replace(enabled, disabled)


def install(root, pair_owner=False):
    metadata = json.loads((root/'package.json').read_text(encoding='utf-8'))
    if (metadata.get('name'), metadata.get('version')) != ('@tencent-connect/dsh-qqbot', '0.5.5'):
        raise ValueError('此接入已验证 @tencent-connect/dsh-qqbot 0.5.5')
    directory = root/'lib/transport'
    paired = pair_owner or b"Symbol.for('so1.dafeiyu.qq.private-chat')" in (directory/'inbound.js').read_bytes()
    patches = {'inbound.js': lambda text: patch_inbound(text, paired), 'outbound.js': patch_sender,
               'outbound-buffer.js': lambda text: patch_sender(text, buffered=True),
               'streaming-writer.js': patch_streaming,
               '../gateway/middleware-setup.js': lambda text: patch_owner_queue(text, paired)}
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
    cli.add_argument('--pair-owner', action='store_true', help='enable desktop memory for the only allowlisted QQ account')
    args = cli.parse_args()
    install(args.plugin, args.pair_owner)
