<!-- BEGIN SO1 INTRO -->
## Hi，我是守一 👋

**个人开发者 / DIY 爱好者**

喜欢折腾无人机、桌宠、智能体和各种小玩意儿<br />
把踩过的坑整理出来，分享**普通人也能做出来的硬核 DIY** ✨

---

### 👋 关于我

我是一个喜欢 DIY 的个人开发者。比起只做「能跑起来的 Demo」，我更想做「**能摸得到、能玩起来**」的东西：无人机飞起来、桌宠动起来、智能体接上现实世界，然后把这些过程完整地写下来、拍下来，分享给同样想动手的人。

我的内容主要围绕：

| 方向 | 我在折腾什么 |
| :--- | :--- |
| 🛩️ **DIY 无人机** | 飞控、机架、图传、续航 —— 从零攒一台能飞的 |
| 🤖 **桌宠 / 机器人** | 屏幕桌面宠物、舵机小机器人，软硬件一起调 |
| 🧠 **智能体（Agent）** | 大模型应用、语音交互，让智能体真正「有手有脚」 |
| 🔌 **IoT / 嵌入式** | 单片机、传感器、无线通信，把设备连起来 |

> 💡 我的原则：**硬核，但不高冷**。尽量把原理讲清楚、把步骤拆细，让第一次动手的人也能做出来。

---

### 📺 找到我

| 平台 | 账号 |
| :--- | :--- |
| 📺 哔哩哔哩 | [守一工作室](https://space.bilibili.com/8676747) · UID `8676747` |
| 📱 抖音 | @守一 · 抖音号 `56732943701` |
| 📕 小红书 | 守一 · 小红书号 `94235311118` |
| 💬 QQ 技术交流群 | 守一 DIY 爱好者交流群 · 群号 `672632842` |

> 视频教程、DIY 过程和翻车日常都会同步更新，欢迎来玩；技术问题优先在 QQ 群里问，回复最快。

---

### 🎁 顺手推荐

登录智算方舟可**免费领 30 万算力点**，体验额度 3 天有效。平台由国企运营，支持 DeepSeek、GLM 等主流模型，月包 **¥18 起**。

价格便宜，大肥鱼用着不烧心。

价格约为官网 API 费用的 **1/2** 到 **1/5**（部分用量场景）。

<p align="center">
  <img src="./fangzhou-qr.jpg" alt="智算方舟推广二维码 · 推广码 XBnapu5a" width="320" />
</p>

<p align="center"><strong>📱 扫一扫，开通你的专属算力服务</strong> · 推广码 <code>XBnapu5a</code></p>
<!-- END SO1 INTRO -->

---

# so1_dafeiyu · 桌面趣味交互扩展

> 从视频找到这里？新版项目在 [dsh-pet-so1-interactions](https://github.com/so1lab/dsh-pet-so1-interactions)。两个仓库发布相同的安装包，只需安装一次。[查看完整源码和使用说明](native-release/)

## 本地交互 API · 2.2.0-beta.3

**默认关闭。** 新安装和从没有接口的旧版升级都不会启动监听。日常使用无需配置。手动开启后会记住选择，关闭设置窗口不影响运行。

1. 右键桌宠 → **趣味交互 → 交互设置 → 本地接口**，勾选「启用本地 API」。
2. 看到正在监听后，点击「复制访问令牌」。只把令牌交给可信的本机程序，请勿截图或提交到仓库。
3. 打开 Windows PowerShell，运行以下示例。它会读取剪贴板里的令牌，列出主角色动作并播放「歪头偷看」。如果角色没有这个动作，就播放清单中的第一个。

```powershell
$base = 'http://127.0.0.1:18990'
$headers = @{ Authorization = 'Bearer ' + (Get-Clipboard -Raw).Trim() }
Set-Clipboard -Value ' '
$clips = (Invoke-RestMethod "$base/actions" -Headers $headers).actions
if (!$clips) { throw '请等待桌宠加载完成后再试' }
$clips
$name = if ($clips -contains '歪头偷看.webm') { '歪头偷看.webm' } else { $clips[0] }
$json = @{ animation = $name; loop = $false } | ConvertTo-Json
$job = Invoke-RestMethod "$base/play" -Method Post -Headers $headers -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($json))
$job.id
Invoke-RestMethod "$base/status" -Headers $headers | ConvertTo-Json -Depth 5
```

| 接口 | 用途 | JSON 请求示例 |
| --- | --- | --- |
| `GET /actions` | 获取主角色可用的 WebM 动作 | 无正文 |
| `POST /play` | 点播清单中的动作，支持循环 | `{"animation":"歪头偷看.webm","loop":false}` |
| `POST /move` | 移动到虚拟桌面的相对位置，坐标范围 0 至 1 | `{"x":0.7,"y":0.6,"durationMs":1300}` |
| `POST /say` | 显示原生文字气泡 | `{"text":"搞定啦！"}` |
| `POST /stop` | 取消指定任务，空对象取消全部接口任务 | `{"id":"返回的任务 ID"}` 或 `{}` |
| `GET /status` | 查看正在执行、排队及最近结束的任务 | 无正文 |

所有调用都需要 `Authorization: Bearer <令牌>`。POST 使用 UTF-8 JSON。动作、移动和气泡返回 HTTP 202 表示已接收，按任务 ID 查询 `/status` 确认结果。同级按顺序执行，优先级 0 至 9，数字越大越优先，可打断低优先级接口任务。

只监听本机 `127.0.0.1:18990`，不接受任意文件路径或网址。关闭接口会停止监听并取消接口任务。令牌泄露时请在设置中重置。

**[查看完整 API 文档、Python 和 PowerShell 示例、错误码与排查方法](native-release/docs/LOCAL_API.md)**

## 安装 2.2.0-beta.3

[下载 Windows ZIP](https://github.com/so1lab/so1_dafeiyu/releases/download/v2.2.0-beta.3/dsh-pet-so1-interactions-2.2.0-beta.3-windows.zip) · [下载插件 TGZ](https://github.com/so1lab/so1_dafeiyu/releases/download/v2.2.0-beta.3/dsh-pet-so1-interactions-2.2.0-beta.3.tgz) · [安装指南](START_HERE.md)

Windows x64 · Python 3.10+ · 已验证 DSH 0.4.0-rc.2 和 dsh-pet 0.4.15。先确认原版桌宠可用。**老用户请先看下方备份步骤**，无需卸载旧版或重复安装。

- **手动安装**　把 ZIP 完整解压到新文件夹，运行 `install-native.cmd`，核对配置后安装，从托盘退出并重启 DSH。TGZ 供手动加载插件使用，二选一即可。
- **社区索引**　在支持自定义索引的 DSH 中添加 `https://raw.githubusercontent.com/so1lab/dsh-pet-so1-interactions/main/index.json`，搜索「守一」，确认版本号。
- **一句话安装**　复制下面这句话给本机智能体。

> 请按 https://github.com/so1lab/dsh-pet-so1-interactions/blob/main/START_HERE.md 安装或升级 SO1 2.2.0-beta.3，先检查兼容性并备份旧数据，保留我的角色、记忆、聊天、文件仓库和 QQ 配置。遇到个人定制版请先停下，不要覆盖。

## 记忆增强与旧版兼容

右键桌宠，打开 **趣味交互 → 交互设置 → 记忆增强**。开启「记忆星图可视化」后，从 **趣味交互 → 记忆星图** 查看经历和管理偏好。

| 你的情况 | 升级后会怎样 |
| --- | --- |
| 用过旧版星图 | 检测到 `memory.sqlite`、`knowledge.sqlite` 或非空 `experiences.jsonl` 时，首次加载前先备份并校验，成功后沿用旧数据 |
| 升到 2.2.0-beta.1 后入口消失 | 入口消失不代表文件被删除。保留原数据目录，直接升级，无需降级 |
| 首次安装且没有旧数据 | 默认关闭，想用时再打开 |
| 之前手动关闭过 | 保留关闭选择。关闭不会删除数据，重新打开即可继续使用 |

可以分别开关 **记录互动经历、记住用户偏好、对话关联长期记忆、关联文件仓库、关联本地知识库、记忆星图可视化**。例如只想看星图，就关闭「对话关联长期记忆」。只想聊天时能记事，也可以隐藏星图。

同一数据目录共享开关，偏好和经历按角色 ID 区分。只有主角色能关联仓库和知识库。对话关联可能把相关经历、偏好、文件名或知识片段发给当前模型。原桌宠的人设和 QQ 回复逻辑保持不变。

### 老用户升级与恢复

1. **先备份**。保存工作，从托盘完全退出 DSH。将 `%APPDATA%\dsh-pet-electron-helper\file-inbox` 整个文件夹复制到安全位置。原版资料 `%USERPROFILE%\.dsh\dsh-pet` 和仓库原件另行备份。有定制宿主或私人 QQ 桥接时请保留原环境，在独立配置测试。
2. **原地升级**。沿用原 Windows 账户、数据目录和角色 ID。重启后检查记忆增强开关，打开星图核对一条熟悉的经历或偏好。若内容为空，先检查角色、路径和开关，不要清空目录重装。
3. **需要恢复时**，在记忆增强中从本机 `memory-backups` 选择有效快照。恢复前会再备份当前数据。遇到损坏时记忆功能会停用，恢复时损坏原件可留在 `memory-recovery`。没有有效快照时请保留现场和手动副本。

自动备份只覆盖存在的 `memory.sqlite`、`knowledge.sqlite`、`experiences.jsonl` 和 `life-state.json`。开关另存于 `memory-options.json`。聊天、人设、QQ 桥接和仓库原文件不在自动备份内。导出副本请私下保存，恢复列表只显示本机快照。

<details>
<summary>查看记忆设置和星图示例（模拟数据）</summary>

![记忆增强设置](native-release/docs/memory/settings.png)
![记忆星图](native-release/docs/memory/graph.png)

</details>

[查看本版完整玩法和隐私说明](native-release/README.md) · [原生插件使用说明](native-release/NATIVE.md)

以下折叠部分为旧版资料，安装新版请使用上方链接。

<details>
<summary>早期视频对应的旧版资料，以下步骤不适用于独立版</summary>

## 旧版资料 · 仅供对照早期视频

以下说明和下载对应旧版 `2.0.0-beta.3`。安装新版后无需再执行下面的步骤。

**让你的桌宠真正参与桌面上发生的事情。**

为 [dsh-pet](https://github.com/PC2005-cloud/dsh-pet) 增加丰富的桌面趣味交互能力。让桌宠能够感知鼠标、文件、窗口和消息，通过动作、表情、语言与真实桌面产生互动。保留原有角色与性格设置，支持用户自由搭配玩法和动作。

**[下载旧版 Windows ZIP](https://github.com/so1lab/so1_dafeiyu/releases/download/v2.0.0-beta.3/so1_dafeiyu-2.0.0-beta.3-windows.zip)**　·　**[三步安装](START_HERE.md)**　·　[旧版安装指令](#交给智能体安装旧版)　·　[完整手册](so1_dafeiyu_inbox/README.md)　·　[可选 QQ 联动](#接入-qq-私聊和群聊)

`2.0.0-beta.3`　｜　Windows 桌面版 DeepSeek Harness (DSH)　｜　dsh-pet **0.4.14**　｜　Python **3.10+**

| 你在桌面上做什么 | 桌宠怎么回应 |
| --- | --- |
| **鼠标**　移到她身上停一下，或在头顶左右轻揉 | 她会朝你挥手，被摸到痒处还会笑。试着给她配一句「呆毛！我的呆毛！」 |
| **文件**　把文件拖给她，或在桌面放一份新资料 | 主动投喂时她吞下文件、施法送件。新资料放在桌面时，她可以跑过去偷偷看一眼。 |
| **窗口**　把一个普通窗口的边缘移到她身旁，停稳半秒 | 她歪头探看，给窗沿配上一句吐槽。不会替你移动或关闭这个窗口。 |
| **消息**　[单独接入 QQ](#接入-qq-私聊和群聊) 后收到私聊或群聊消息 | 回复时她掏出手机，点按屏幕再收好。仅联动已接入的机器人。 |

**想打游戏又舍不得关掉她？** 让她躲到屏幕边。等一小会儿，她会偷偷探头。把鼠标凑过去，她又心虚地缩了回去。

| 藏在左边 | 从右边偷看 | 抓个正着 |
| :---: | :---: | :---: |
| ![大肥鱼从左边的蓝光探头](docs/game-mode/peek.png) | ![大肥鱼从右边偷看](docs/game-mode/peek-right.png) | ![鼠标靠近时可以把她揪出来](docs/game-mode/game.png) |

## 旧版使用步骤

1. **确认原版能用。** 通过 DSH 安装的桌宠应当已能显示。备好 [Python](https://www.python.org/downloads/windows/)，下载上方 ZIP，右键「全部解压」。
2. **退出 DSH 和桌宠。** 进入 `so1_dafeiyu_inbox`，双击 **`setup.cmd`**。核对检查结果和桌宠路径，输入 `Y` 回车安装或升级。其他输入取消。
3. **重新启动 DSH 本身。** 右键桌宠 → **趣味交互 → 游戏模式**。也可以先让鼠标在她身上停留约 1.2 秒，等她挥手。两种玩法都无需 QQ 或投放文件。

安装会修改四处宿主入口并写入扩展和动作素材。新装默认开启桌面观察和阶段规划，近期文件名可能随经历发送给模型，可在「趣味交互 → 交互设置」关闭。升级前请备份个人数据。详见[数据与隐私](#数据与隐私)和[升级与卸载](#升级与卸载)。

> 如果你是从视频来的，可以直接收藏这份 [图文安装页](START_HERE.md)。使用其他 profile、想先只读检查或菜单没有出现，请看[安装与排错](so1_dafeiyu_inbox/README.md#安装)。

## 交给智能体安装旧版

把下面这段发给能操作你电脑的智能体。这段只安装基础玩法，已有 QQ 接入的升级说明见[QQ 联动](#接入-qq-私聊和群聊)。

```text
请给我已有的 dsh-pet 安装 so1_dafeiyu 基础趣味交互。
按 https://github.com/so1lab/so1_dafeiyu/blob/v2.0.0-beta.3/START_HERE.md 下载对应的 Windows ZIP 并核对 SHA256。
先检查 Windows、Python 3.10+、DSH 的实际 profile 和 dsh-pet 0.4.14。完整解压，在 so1_dafeiyu_inbox 运行 install.py --check，必要时指定实际插件路径。版本、路径或接入点不匹配就停止并告诉我原因。
保留角色、聊天、设置、仓库与记忆，不配置 QQ，不投放或回收真实文件。
请先提醒我保存工作。若退出 DSH 会中断本次对话，先告诉我在哪里双击 setup.cmd 完成剩余步骤。否则等 DSH 和桌宠完全退出后，用同一路径执行 install.py --install 并重启 DSH。
核对右键「趣味交互 → 游戏模式」能否进入和退出。请分开报告安装结果与实际验证过的操作。
```

## 搭配自己的桌宠

进入 **右键桌宠 → 趣味交互 → 交互设置**。在「玩法管理」选要开启的互动，点「搭配动作和台词」选择当前角色的动作，预览后点「保存搭配」。

| 选玩法 | 换动作、写台词 |
| :---: | :---: |
| ![鼠标与窗口互动开关](docs/interactions/settings-games.png) | ![每种互动各自选择动作并编辑台词](docs/interactions/settings-actions.png) |

三种新互动默认开启。每句最多 40 字，大肥鱼留空时使用内置短句。其他角色只使用自己的动作和自选台词。新互动不改动原生聊天性格，文件任务、QQ 回复和用户拖拽优先。[查看触发和暂停规则](so1_dafeiyu_inbox/README.md#鼠标与窗口)

## 现在能做什么

| 想试试 | 怎么玩 |
| --- | --- |
| [躲猫猫](#游戏模式) | 从屏幕边揪出她，拖到任意位置再松手。 |
| [让她送文件](so1_dafeiyu_inbox/README.md#第一次投喂) | 把一份无敏感信息的副本拖给她。她会吞下、跑到文件夹旁施法、放好再回来等夸。双击桌宠可查找和调整归类。 |
| [看看她记得什么](so1_dafeiyu_inbox/README.md#交互记忆) | 在聊天里输入 `/趣味 报价表在哪`，或从记忆舱星图浏览经历和仓库。普通聊天不会自动检索插件记忆。 |
| [整理图标](#规整桌面图标) | 先预览散落图标的落点，再看她推格子、甩尾巴。也可以按应用用途、文件夹和文件分类排好。 |
| [看她自己找乐子](#自主生活怎样工作) | 让她观察、闲逛、休息。新文件出现时她会凑近偷看，想安静时可暂停自主活动。 |
| [自选角色动作](so1_dafeiyu_inbox/README.md#交互设置) | 右键「趣味交互 → 交互设置」，预览并搭配 21 个动作位置。新互动还可以只设台词。 |
| [QQ 有人找她](#接入-qq-私聊和群聊) | 另行绑定机器人。她会掏出手机，点屏幕回复消息，再把手机收好。 |

**文件收纳会移动原件。** 分类可能把正文样本发给模型。「坏心眼整理桌面」点击后会直接把符合条件的散落项送进系统回收站，请先了解[操作范围和撤销限制](so1_dafeiyu_inbox/README.md#坏心眼整理桌面)。一级菜单的「投喂大肥鱼」打开算力推荐页，收纳文件请直接拖到桌宠身上。

### 游戏模式

右键 **趣味交互 → 游戏模式**，她会跑到离自己更近的屏幕边缘，留下蓝色呼吸光。藏好约 **1.5 秒**后第一次歪头偷看，之后每隔 90～180 秒随机探头一次。有时只露半张脸，有时还会再往外探一点。

平时把鼠标停在蓝光处约 0.2 秒，大肥鱼就会探出身子，随后显示「揪出来」按钮。如果她正在偷看，鼠标靠近时她会心虚地缩回去。鼠标继续停留，她就会重新出来。

- **回到原位**　点击「揪出来」退出游戏模式，她会回到藏起来之前的位置。
- **换个位置**　按住她的身体拖动，松手时退出游戏模式。她会保持被拎起来的姿势跟着鼠标，落在你松手的位置。靠近屏幕边缘时，身体会留在工作区内。
- **让她继续藏着**　移开鼠标约 1.35 秒，她就会缩回去。鼠标停留约 5.5 秒没有操作，她也会自己收回。按住拖动时不会超时。

蓝光和自动探头期间，鼠标点击会穿透到下方窗口。若已固定桌宠位置，请先解除固定。独占全屏游戏可能遮住浮层，切回桌面即可操作。

### 安装结构

标准安装将每份扩展保存在当前 profile 的 `so1_dafeiyu/releases/`。安装器会适配 dsh-pet 的启动、预加载、拖放和模型路由，并在写入失败时尝试恢复本次已经修改的文件。相同版本和环境可复用已安装的内容。通过 [Python 安装器](so1_dafeiyu_inbox/install.py) 分发，暂未上架 DSH 插件商店。

### 规整桌面图标

在可见的 Windows 桌面上，右键大肥鱼打开「趣味交互」。关闭 Windows 的「自动排列图标」后，可以选择以下入口。

- **规整桌面图标 → 推回左侧**会预览散落项和落点。确认后，近距离同排图标用双手推，远距离或跨行图标用「尾巴一弹」。
- **查看图标类型**会尝试调用 DeepSeek 并显示分类标签，模型不可用时回退到本地规则。可点击图例筛选。
- **按类型整理桌面**会先收拢散落项，再按应用用途、文件夹和文件排组。思考时图标边框交替闪亮，施法后蓝光扫过，最后核对落点。系统项和正在使用的应用保留原位，可停止或撤销两阶段的整理。
- **坏心眼整理桌面**默认显示在菜单中。点击后会先尾扫回收符合条件的散落项，再扫描并摆出鲸形。另行开启「聊天触发恶作剧」后，也可在本机聊天里说「小胖子，帮我整理桌面」。撤销会还原本次回收的文件、清理补位图标，并重新开启网格对齐。详见[坏心眼整理桌面使用说明](so1_dafeiyu_inbox/README.md#坏心眼整理桌面)。

## 接入 QQ 私聊和群聊

需要 Windows 版 DeepSeek Harness（DSH）、同一 `desktop` 配置下正常运行的 dsh-pet、可对话的模型和 Python 3.10+。QQ 扩展安装器已适配 `@tencent-connect/dsh-qqbot@0.5.5`，早期桌面联动曾在 dsh-pet 0.4.9 验证。本包安装器要求 0.4.14，本次未实测真实 QQ 消息。

1. 在 DSH 左侧打开 **插件 → 添加插件**，输入 `@tencent-connect/dsh-qqbot@0.5.5`，安装并启动。已有插件时先核对版本。
2. 打开 DSH 左下角的 **设置 → QQ 机器人**，用手机 QQ 扫码连接。已有 QQ 机器人凭据时也可在 DSH 页面手动填入。绑定由手机 QQ 或 DSH 页面完成。
3. 若要让**自己的 QQ 私聊**使用桌宠上下文，在 QQ 机器人设置中选 **私聊白名单**，只保留你用于绑定的一个账号。名单使用机器人收到的 **OpenID**，页面需要补填时，可通过 QQ 插件的 `/bot-me` 获取。只用群聊时可跳过这步。
4. 退出 DSH，在仓库的 `so1_dafeiyu_inbox` 目录运行下列命令。使用自定义配置目录时，把两个路径改成当前 DSH 实际加载的插件目录。

```powershell
$modules = Join-Path $env:USERPROFILE '.dsh\profiles\desktop\node_modules'
$petPath = Join-Path $modules 'dsh-pet'
$qqPath = Join-Path $modules '@tencent-connect\dsh-qqbot'
Test-Path "$petPath\runtime\electron-helper\sprite\input.js"
(Get-Content "$qqPath\package.json" -Raw | ConvertFrom-Json).version
python -X utf8 .\install.py --check "$petPath"
```

确认目录检查为 `True`、QQ 插件版本是 `0.5.5` 且桌宠预检通过，再运行以下命令。默认接入普通会话。

```powershell
python -X utf8 .\install.py --install "$petPath"
python -X utf8 .\install_qq_reply.py "$qqPath"
```

仅当你需要绑定自己的私聊、已确认单人白名单并接受访问本地上下文时，才在最后一行末尾加 `--pair-owner`。

5. 重启 **DSH 应用本身**，在 QQ 机器人设置中确认已连接。先发一句普通私聊文字测试。群聊测试时，从 QQ 的群机器人入口添加机器人，再发一条 **@机器人** 的普通文字。保留群聊的 @ 触发设置可以避免机器人打断群友聊天。相关入口见[腾讯插件安装说明](https://github.com/tencent-connect/dsh-qqbot#安装)和 [QQ 机器人官方文档](https://bot.q.qq.com/wiki/)。

| 场景 | 会发生什么 |
| --- | --- |
| 绑定账号私聊 | 共用桌面大肥鱼的对话性格与本地上下文。连发时逐条处理，已排队的回复可以直接发送 |
| 群里 @ 大肥鱼 | 普通文字走短答，可查公开项目资料。明确要求联网、打开链接或处理附件时，先确认收到，再交给群聊智能体 |
| 桌面动画 | 动作全长约 8 秒。大肥鱼点屏幕时发出正式答复，随后收起手机。桌宠忙碌或不可见时，文字仍可发出 |
| 私聊规整桌面 | 启用 `--pair-owner` 后，由白名单里的绑定账号发送「规整桌面图标」。大肥鱼点屏幕时回吐槽，收起手机后在本机整理，结束再发一条结果 |

私聊接入会让指定账号通过 QQ 访问桌面大肥鱼的对话上下文。建议只给自己的账号使用单人白名单。普通群聊短答读取公开项目资料。群聊智能体能使用哪些工具，取决于 DSH 给该会话配置的权限。AppSecret、扫码信息、私聊记录和本地记忆资料请留在自己的设备上。

### 交给智能体接入 QQ

可以把下面这段和本仓库链接一起发给能操作 Windows 的智能体。

> 请按本 README 的「接入 QQ 私聊和群聊」为当前 Windows 用户配置 so1_dafeiyu。先确认 DSH 使用的 profile、dsh-pet 和腾讯 QQ 插件的实际安装位置及版本。使用同一 profile，按文档顺序运行两个安装器；我要求自己的 QQ 账号共用桌面记忆时，才加 `--pair-owner`，并确认私聊为单人白名单。扫码或输入 AppSecret 的步骤交给我在 DSH 页面完成。安装后重启 DSH，核对插件显示已连接、桌宠运行正常，并报告真实私聊或群聊是否已测试。保持现有设置、记录和本地知识库，安装输出中省略凭据。

如果能聊天但看不到动作，先确认桌宠正在显示，且两个插件都来自同一 profile。`install_qq_reply.py` 会校验 QQ 插件版本和接入点。升级或重新安装上游插件后，要重新运行对应安装器并重启 DSH。

## 与 dsh、dsh-pet、DeepSeek 配合

- **dsh** 提供模型服务与配置，API Key 无需在本组件重复填写。
- **dsh-pet** 提供角色素材、桌面窗口、聊天和播放能力；天气与语音等属于上游功能。
- **本项目** 提供文件仓库、自主生活、阶段规划和送件编排，安装时接入宿主与桌面 helper。

| 模型用途 | 选择方式 |
| --- | --- |
| 文件分类 | 使用宿主当前默认模型；提供商或模型名称需包含 DeepSeek，否则使用本地规则 |
| 生活规划 | 优先使用默认 DeepSeek；默认模型不是 DeepSeek 时，从已配置的 DeepSeek 提供商中选文本模型，不改聊天设置 |

规划失败时继续本地活动。**安静陪伴**暂停自主散步等活动；**关闭自主生活**会恢复上游原有随机动作。

## 自主生活怎样工作

```mermaid
flowchart LR
    E[时间、空闲、窗口几何、交互] --> C[本地状态与情境]
    M[近期经历与位置偏好] --> C
    C --> L[DeepSeek 阶段建议]
    C --> D[本地行为决策]
    L --> D
    T[投喂、聊天、用户操作] --> A[优先级与动作调度]
    D --> A
    A --> R[动画、步态位移、休息]
    R --> M
```

模型每次建议两到四段活动，到活动边界才接入，等待时原活动继续。用户任务优先，过晚或情境已变化的计划会被丢弃。动作可用性、时长、冷却、散步条件与身体占用由本地程序检查。

正常规划间隔至少五分钟；同一运行周期所有宠物合计每小时最多六次调用。失败采用退避，重启不积压补发。阶段规划是行为模拟，不代表角色具有主观意识。

## 连续经历：知道刚才发生了什么

生活面板区分实际播放状态与阶段打算。点击、拖动、放置、投喂、分类纠正、归档结果与送件演出分别形成事实；被打断后保留原活动、原因和后续策略。拖动不恢复旧路线，文件任务始终优先。明确的状态和刚才操作询问使用本地事实回执，交互查询和规划共享同一份事件上下文，可问“/趣味 刚才你在干什么，我做了什么？”；事实不足或状态过期时明确提示无法确认。

事实日志保留最近两千条，重启后读取并标记未确认结束的旧活动；不会将旧调度计划补记为已发生事件。生活面板可手动继续最近的安全原地活动。详见[连续经历说明](so1_dafeiyu_inbox/README.md#0180-连续经历与共同事实)。

## 数据与隐私

| 数据 | 用途 |
| --- | --- |
| 用户投放的文件 | 本地仓库保存；可提取正文样本及相关案例可能发送给 DeepSeek 用于分类 |
| DeepSeek 桌面台词 | 单独开启后，发送当前靠近的新文件名和最多 900 字可提取文本，用于生成两句台词 |
| 文件索引与纠正记录 | 本地 SQLite 保存，用于查找、调整及后续分类参考 |
| 生活状态与经历 | 分别保存在 Electron userData 的 `file-inbox/life-state.json` 和 `file-inbox/experiences.jsonl` |
| 记忆舱 | 用户记忆存于本地 `file-inbox/memory.sqlite`。仓库星图从本地台账读取文件名与归属。启用 DeepSeek 沟通重点建议后，限量对话文字会用于提炼，建议经确认才进入长期记忆 |
| 互动风格 | 插件将每个角色的提示词和动作搭配保存在本机 file-inbox/settings.json。生成偷看文件台词时发送风格提示词。原生性格只读 |
| 投喂页面打开次数 | 本项目默认配置统计地址。每次成功新开推荐窗口发送一次无正文的请求。统计库只保存北京时间的日期和打开总数 |
| 交互查询与生活规划 | 使用活动事实、中断信息、文件数量、分类目录名称及观察测试发现的文件名；规划取最近八条，交互查询另检索相关事件；不发送文件正文、完整路径、窗口标题或截图 |

新互动在本机判断鼠标是否停留或来回移动、前台窗口边缘是否靠近桌宠。不会记录鼠标轨迹或读取窗口标题和正文。互动台词不调用模型，动作名称可能作为近期经历参与已开启的生活规划。

环境感知读取时间、系统空闲、锁屏/休眠与前台窗口几何，不持续截屏或读取其它应用正文。生活面板支持关闭 DeepSeek 规划。

打开次数的计数方式和服务端部署见[投喂页面统计](so1_dafeiyu_inbox/analytics/README.md)。

## 升级与卸载

- **升级扩展或重装宿主后**，先备份仓库、`file-inbox` 和自定义素材，再用新版 `setup.cmd` 预检。确认版本匹配并完全退出 DSH 后再安装。已接 QQ 的用户需另行[核对 QQ 桥接](#接入-qq-私聊和群聊)。
- **卸载基础扩展**，退出 DSH，进入 `so1_dafeiyu_inbox` 文件夹打开 PowerShell。先核对下面的路径，若使用其他 profile 请相应修改。卸载后再启动 DSH。

```powershell
$petPath = Join-Path $env:USERPROFILE '.dsh\profiles\desktop\node_modules\dsh-pet'
python -X utf8 .\install.py --uninstall "$petPath"
```

卸载解除宿主接入，保留个人仓库、记忆、设置、版本缓存及额外动作。QQ 桥接单独管理。更多细节见[卸载与排错](so1_dafeiyu_inbox/README.md#升级与卸载)。

**已知限制**　依赖上游内部接入点，仅支持列出的宿主版本。混合 DPI 多屏、独占全屏及持续移动目标窗口尚未完整验收。

**睡眠投喂修复**　感谢 [mahe-404 的 PR #1](https://github.com/so1lab/so1_dafeiyu/pull/1)。本版在实际投放后唤醒桌宠，等起床动作播完再吞件。拖过不松手会让她继续睡。

## 开发与验证

组件源码位于 [`so1_dafeiyu_inbox`](so1_dafeiyu_inbox)，关键状态、占用令牌、视频同步与模型回退逻辑配有注释。模块职责见[开发结构](so1_dafeiyu_inbox/README.md#开发结构)。

```powershell
cd so1_dafeiyu_inbox
python tests/test_worker.py
python tests/test_catalog.py
python tests/test_filing.py
node tests/test_desktop_reactions.cjs
node tests/test_window_encounter.cjs
node tests/test_game.cjs
node tests/test_magic.cjs
node tests/test_magic_flow.cjs
node tests/test_life.cjs
node tests/test_life_planner.cjs
node tests/test_experience.cjs
node tests/test_desktop.cjs
node tests/test_task_guard.cjs
python tests/test_install.py
```

自动测试覆盖归档、同名与撤销冲突、分类纠正、八小时虚拟生活节奏、任务优先级、步行取消、计划校验、限流、超时与过期响应。另已在本机验证真实视频、文件归档及 DeepSeek 调用；虚拟时间测试不等同于真实连续运行八小时。

## 许可与致谢

扩展代码采用 [MIT 许可](so1_dafeiyu_inbox/LICENSE)。感谢 [dsh-pet 原项目](https://github.com/PC2005-cloud/dsh-pet) 提供桌宠基础能力。形象原型「溟月」来自[上善无形](https://space.bilibili.com/4456176)，女仆鲸鱼娘设计来自 [ZipZipPipe](https://space.bilibili.com/4168597)。游戏模式截图展示了本项目新增的靠边、探头和拖出效果。涉及上游角色的素材遵循[上游许可](https://github.com/PC2005-cloud/dsh-pet#许可)及 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hans) 的相应要求。独立使用动作前请核对[素材说明](so1_dafeiyu_inbox/README.md#许可与素材)。

</details>
