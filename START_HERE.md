# 给 dsh-pet 装上桌面趣味交互扩展

> **从守一的视频搜到 `so1_dafeiyu`？你找对地方了。** 新版已发布在 [dsh-pet-so1-interactions](https://github.com/so1lab/dsh-pet-so1-interactions)，可以直接升级，无需先卸载。
>
> **2.1.0-beta.17** · Windows · DSH **0.4.0-rc.2**、**0.4.0-rc.1**、**0.3.0-rc.5**、**0.3.0-rc.4** 或 **0.2.2-rc.5** · dsh-pet **0.4.15** · Python **3.10+**。本版支持 DSH 0.4.0-rc.2，保留桌宠自由走动修复。两库提供同一份安装包，只需安装一次。[本版源码](native-release/) · [新版 DSH 模型配置排错](https://github.com/so1lab/dsh-pet-so1-interactions/blob/main/START_HERE.md)
>
> **[新版三步安装](https://github.com/so1lab/dsh-pet-so1-interactions/blob/main/START_HERE.md)** · **[下载新版](https://github.com/so1lab/so1_dafeiyu/releases/download/v2.1.0-beta.17/dsh-pet-so1-interactions-2.1.0-beta.17-windows.zip)**　下方保留旧版说明和下载，方便对照视频。

<img align="right" src="docs/game-mode/peek.png" width="138" alt="躲在蓝色光边旁偷看的大肥鱼">

**让你的桌宠真正参与桌面上发生的事情。**

守一开发的 [so1_dafeiyu](README.md) 给已有的 [dsh-pet](https://github.com/PC2005-cloud/dsh-pet) 加上趣味交互。保留原角色与聊天。第一次体验只需要鼠标。

**[下载 Windows 测试版 ZIP](https://github.com/so1lab/so1_dafeiyu/releases/download/v2.0.0-beta.3/so1_dafeiyu-2.0.0-beta.3-windows.zip)**　·　[版本说明与 SHA256](https://github.com/so1lab/so1_dafeiyu/releases/tag/v2.0.0-beta.3)　·　[复制给智能体](#让智能体帮忙)

<br clear="right">

解压后也可双击 `docs/guide.html` 离线查看带复制按钮的安装指引。

## 先确认适合这台电脑

- Windows 桌面版 DeepSeek Harness（DSH）中已安装 **dsh-pet 0.4.15**，能正常显示桌宠。独立绿色版、其他版本和其他系统未适配。
- 已安装 [Python 3.10 或更高版本](https://www.python.org/downloads/windows/)。不需要 Git、Node.js 或 QQ 账号。
- 这个版本通过安装器接入桌宠。安装会更新四处宿主入口和随包动作。升级前请先备份「大肥鱼仓库」、`file-inbox` 和自行替换过的同名动作素材。
- 新装默认开启桌面观察和阶段规划。最近经历里的文件名可能进入模型请求，可以在「趣味交互 → 交互设置」关闭。请先了解[数据与隐私](so1_dafeiyu_inbox/README.md#数据与隐私)。

## 三步装好

1. **解压。** 右键下载好的 `so1_dafeiyu-2.0.0-beta.3-windows.zip`，选「全部解压」。打开解压后的 `so1_dafeiyu_inbox` 文件夹，里面应同时有 `setup.cmd`、`install.py`、`assets` 和 `component`。
2. **检查并安装。** 保存工作，完全退出 DSH 和桌宠。双击 **`setup.cmd`**，对照输出里的 Python 版本、dsh-pet 版本和路径。确认无误后输入 `Y` 并按回车。未确认时不会改动安装。显示版本一致可以直接关闭。
3. **验收。** 重新启动 **DSH 应用本身**。右键桌宠，进入 **趣味交互 → 游戏模式**。如果已固定桌宠位置，先解除固定。

| 等一等 | 抓住她 | 换个位置 |
| --- | --- | --- |
| 先把鼠标放远。她藏好约 1.5 秒就会偷看。 | 靠近蓝光，她可能先缩回去。继续停留，出现「揪出来」后点击，她会回原位。 | 再玩一次，等她展开后按住身体拖出来，松手就落在新位置。 |

第一次试用无需投放文件。日后想看她送件，用不含敏感信息的**副本**试，收纳会移动文件，分类时可能向模型发送正文样本。「坏心眼整理桌面」会把符合条件的文件送进回收站。[先看收纳和撤销说明](so1_dafeiyu_inbox/README.md#第一次投喂)

## 装好后，不用拿文件试

在桌面待机时，把鼠标放在大肥鱼身上停稳约 1.2 秒，她会挥手。试试不按键来回揉揉头，或把一个普通窗口的边挪到她身旁停一下。在「趣味交互 → 交互设置 → 鼠标与窗口」点「搭配动作和台词」，每种互动都能单独调整。[看操作示例](README.md#搭配自己的桌宠)

## 让智能体帮忙

把下面这段复制给能操作 Windows 的智能体。如果正在用 DSH 对话，可先把本页留在外部浏览器中。

```text
请给我已有的 dsh-pet 安装 so1_dafeiyu 基础趣味交互。
按 https://github.com/so1lab/so1_dafeiyu/blob/v2.0.0-beta.3/START_HERE.md 下载对应的 Windows ZIP 并核对 SHA256。
先检查 Windows、Python 3.10+、DSH 的实际 profile 和 dsh-pet 0.4.15。完整解压，在 so1_dafeiyu_inbox 运行 install.py --check，必要时指定实际插件路径。版本、路径或接入点不匹配就停止并告诉我原因。
保留角色、聊天、设置、仓库与记忆，不配置 QQ，不投放或回收真实文件。
请先提醒我保存工作。若退出 DSH 会中断本次对话，先告诉我在哪里双击 setup.cmd 完成剩余步骤。否则等 DSH 和桌宠完全退出后，用同一路径执行 install.py --install 并重启 DSH。
核对右键「趣味交互 → 游戏模式」能否进入和退出。请分开报告安装结果与实际验证过的操作。
```

## 遇到问题

| 情况 | 处理方法 |
| --- | --- |
| 找不到 Python | 安装 Python 后重新打开安装器。可以在新终端运行 `py -3 --version` 或 `python --version` 核对。 |
| 找不到桌宠 | 默认检查 `%USERPROFILE%\.dsh\profiles\desktop\node_modules\dsh-pet`。其他位置按[指定目录安装](so1_dafeiyu_inbox/README.md#安装)。 |
| 版本或入口不匹配 | 暂停安装，确认版本和目录，检查是否有其他补丁。不要手改版本号绕过检查。 |
| 重启后没有菜单 | 核对正在加载的 profile，完全退出托盘中的 DSH 并重启。更新宿主后请重新预检。 |
| 想卸载 | 退出 DSH 后，按[升级与卸载](so1_dafeiyu_inbox/README.md#升级与卸载)指定实际目录解除接入。个人文件、记忆、版本缓存和动作保留，QQ 桥接独立管理。 |

只想检查安装条件时，在 `so1_dafeiyu_inbox` 文件夹打开 PowerShell。此命令不写入文件，结果里会区分可以安装、需要升级和已安装。

```powershell
python -X utf8 .\install.py --check
```

[看完整玩法](README.md#现在能做什么)　·　[另行接入 QQ](README.md#接入-qq-私聊和群聊)　·　[角色与素材来源](so1_dafeiyu_inbox/README.md#许可与素材)
