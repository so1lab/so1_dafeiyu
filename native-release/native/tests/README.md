# SO1 Interactions 2.1.0-beta.3 测试记录

测试环境为 Windows，使用 DSH 桌面程序附带的 0.3.0-rc.4 命令行、dsh-pet 0.4.14、Node.js 24.21.0 和 Python 3.12。所有安装操作都指向独立的 DSH_HOME。测试时没有向真实 QQ 账号发消息，也没有整理、移动或回收用户桌面文件。

可用环境变量 `SO1_TEST_DSH` 指向解压后的 DSH 程序目录。测试先建立网页会话，再读取受保护的桌宠配置。

## 已验证

| 范围 | 验证方法和结果 |
| --- | --- |
| 组件回归 | 88 项 Node 测试全部通过，含生活状态首次发布的回调就绪检查。5 份 Python 测试脚本通过。覆盖游戏模式、动画中断、文件分类与撤销、图标规划、记忆、QQ 回复时机与旧安装器。 |
| DSH 组合 | 用 DSH 命令安装原版 TGZ 和 SO1 TGZ，实际启动回环 Web 服务，读取客户端清单、角色配置、图标、探头视频和角色接口。每次只加载预期客户端。 |
| 启停和恢复 | 在临时 profile 的 bundles 列表中模拟插件管理器停用与重新启用，分别重启 DSH。实际执行 plugin remove，重新启动原版并逐文件核对 dsh-pet，文件内容未改变。 |
| 旧版迁移 | 在临时目录用原安装器生成带兼容接入的宿主，重新安装 SO1，确认原目录未被改写、独立副本只有一组 QQ 和桌面接入。测试发现并修复新旧副本缓存键碰撞。 |
| 桌面设置 | 隐藏 Electron 窗口使用真实 preload、扩展、设置面板和临时角色。故意在角色初始化前打开设置，验证自动就绪、132 个动作、21 个搭配项、预览请求、仓库和记忆库初始化。 |
| 动画 | 另用本机隐藏窗口回归脚本播放测试副本中的实际素材。招手、摸头、探头、打断、忙碌屏蔽、安静模式和气泡替换共 7 组通过。 |
| QQ | 在腾讯插件 0.5.5 的代码副本中重复安装普通及个人桥接，检查 JS 语法。未使用账号或连接实际收发链路。 |
| Windows 包 | 用临时 desktop 清单运行解压后的安装器，验证取消、安装、重复安装、删除临时解压目录后的缓存引用、插件列表和卸载。预检拒绝未初始化的 desktop。 |
| 发布边界 | TGZ 包含 17 个随包动作，检查了组件内容、上游许可、运行配置和个人数据库排除规则。Windows ZIP 内嵌 TGZ 的 SHA256 与独立包一致。 |

## 仍需人工或专机验证

- 实际桌面应用中插件管理器的按钮和热重载。本轮按重启后生效验收。
- 独占全屏游戏、多显示器混合 DPI、实际文件投放、资源管理器和回收站操作。
- 真实 QQ 群聊与私聊、在线模型调用、第三方记忆提供方和非默认桌宠的实际搭配。
- 新版 DSH 和 dsh-pet 需要重复验证。保持当前版本约束。pnpm 在隔离 profile 中提示上游 dsh-pet 的 DSH peer 依赖由宿主提供，实际 DSH 加载已通过。

## 复测

1. 在仓库根目录运行 `npm test`，逐个运行 `so1_dafeiyu_inbox/tests/test_*.py`。
2. 用 `npm pack dsh-pet@0.4.14 --ignore-scripts` 获取原版。设置 `SO1_BUILD_PET` 为已解压的原版 package 目录。运行 `npm pack`。
3. 在装有 DSH 的 Windows 测试机运行 `python -X utf8 native/tests/integration.py dsh-pet-0.4.14.tgz dsh-pet-so1-interactions-2.1.0-beta.3.tgz`。该脚本验证 DSH、隐藏设置窗口、卸载与旧版切换。动画七组、QQ 副本及 Windows 外层安装器是额外验收项。
4. 用 `python -X utf8 scripts/package-windows.py dsh-pet-so1-interactions-2.1.0-beta.3.tgz` 打包 Windows ZIP。复测安装时使用隔离的 desktop 配置和测试数据。
