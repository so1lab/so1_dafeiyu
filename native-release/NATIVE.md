# SO1 桌面趣味交互扩展 · DSH 组合包

**2.2.0-beta.3**　Windows 桌面版 DSH **0.4.0-rc.2**、**0.4.0-rc.1**、**0.3.0-rc.5**、**0.3.0-rc.4** 或 **0.2.2-rc.5** · dsh-pet **0.4.15** · Python **3.10+**

先在同一个 desktop 配置中安装并启用 dsh-pet，确认可以正常显示桌宠。此包仅适配表中版本，不适用于独立绿色版。建议先备份大肥鱼仓库、交互数据和自定义动作。

## 隔空互动（Windows x64，选用）

右键桌宠 → 趣味交互 → 隔空互动。首次可安装本地手势引擎，选择摄像头并点“开启摄像头”。推荐 Python 3.12，需支持 venv 和 pip。依赖和经 SHA-256 校验的模型保存在 %LOCALAPPDATA%/SO1/Hand-v1。手势模块不需要 DeepSeek，视频帧在本机处理，不保存。关闭面板后摄像头仍在本机运行。再次打开「隔空互动」，点「停止识别」即可关闭摄像头。锁屏、休眠、桌宠重载或退出时会停止，恢复后需手动开启。

单手张掌约 0.35 秒唤醒。光圈在桌宠身上变橙后，食指和拇指捏合即可提起，保持捏合时大肥鱼会悬空晃动，分开后在当前位置落地。弹飞时对准头部或身体，中指弯曲抵住拇指，食指分开，等光圈变金再快速弹开中指。大肥鱼会沿屏幕纵深向后翻滚、落地，气呼呼地爬起并向前跑回原位，也可在「动作 → 趣味动作」中预览「被提起来」和「弹飞又爬起」。操作范围为开启时桌宠所在屏幕，切屏后请重新开启。固定位置、睡眠或任务执行期间暂停手势。

手部特征、手掌选择与锁定判定移植自守一 [So1Mate 0e87150](https://github.com/so1lab/So1Mate/tree/0e87150/UnityProject)，相关代码沿用[原项目许可](https://github.com/so1lab/So1Mate/blob/0e87150/LICENSE.md)及 [PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0/)。

## 本地交互接口

安装本版后，打开「趣味交互 → 交互设置 → 本地接口」并复制令牌。默认关闭，仅限本机。[查看接口说明与示例](docs/LOCAL_API.md)

## Windows 用户

1. 将原生版 Windows ZIP 完整解压。保存工作，从系统托盘退出 DSH 和桌宠。
2. 双击 `install-native.cmd`。检查目标目录与版本，输入 `Y`。安装器会校验本地 TGZ，把它留在当前配置的 `so1_dafeiyu/packages` 中，然后调用 DSH 自带的插件命令。完成后可以移走解压目录。
3. 重启 DSH，右键桌宠 → 趣味交互 → 交互设置。应显示「DSH 组合包 2.2.0-beta.3」。打开「动作搭配」试试预览招手，再进入游戏模式试试探头和拖出。

## 已有 TGZ 或交给智能体安装

确认 Windows、DSH、Python 及 dsh-pet 版本，先做备份，关闭 DSH 后在保存安装包的固定目录执行。CLI 直接安装会保留对本地文件的引用，请保留该文件。未配置 dsh 命令时优先使用上述 Windows 安装器。

```powershell
dsh plugin --profile desktop add ./dsh-pet-so1-interactions-2.2.0-beta.3.tgz --ignore-scripts
```

仅使用可信的预构建包。请从本版 GitHub Release 下载安装包，请勿直接安装 Git 源码或假定 npm 上的同名包属于守一。此操作不需要把聊天、记忆、文件或 API 密钥发给安装者。

## 与旧版共存

## 记忆增强与旧版兼容

在 **趣味交互 → 交互设置 → 记忆增强** 中管理。开关对使用同一数据目录的角色生效，个人偏好和经历按角色 ID 隔离。启用可视化后，右键菜单会出现「记忆星图」。

- 首次安装默认关闭。检测到已有 SO1 记忆库、知识库或非空经历记录时，先备份再启用。曾手动关闭的用户保持关闭。关闭不删数据。
- 可以分别选择记录互动经历、记住用户偏好、对话关联长期记忆、关联文件仓库、关联本地知识库和记忆星图可视化。偏好在星图管理页维护。关闭星图仍可保留对话关联。
- 桌宠仍使用原有角色和聊天模型。对话关联会将相关偏好、经历、知识片段或文件名作为参考发给当前模型。仅希望本地查看星图时请关闭对话关联。仓库和知识库只关联主角色。
- 备份和恢复仅针对 SO1 的记忆、知识库、经历及旧活动状态。恢复前另存当前数据，备份未包含的文件保留原样。导出会在所选目录中创建含校验清单的本地副本，请勿上传或公开。此版恢复列表仅列出本机备份。
- Windows 默认数据目录为 %APPDATA%\dsh-pet-electron-helper\file-inbox。开关保存在 memory-options.json，备份位于 memory-backups。损坏时停用记忆，保留原件。在有可用备份时可恢复，必要时损坏原件单独放在 memory-recovery。原版聊天、人设、仓库原件及个人 QQ 桥接不属于备份范围。升级前建议退出 DSH，另存整个数据目录。

已有私人定制的 QQ 桥接或修改过的聊天入口请保留个人版，另用隔离配置试用。
- SO1 启用时，在 DSH 的组合配置中暂时停用原来的 dsh-pet 宿主行，由 SO1 加载同版本的独立运行副本。保留 dsh-pet 组合包和安装顺序。不要手动强制同时启动两个宿主行，也不要单独停用 SO1 内部的宿主行。
- 在插件页停用**整个 SO1 组合包**，随后重启 DSH，即可恢复先前的 dsh-pet。重新启用时先确保 dsh-pet 已启用，再启用 SO1。若要移除组合包，退出 DSH 后执行以下命令，再重启。

```powershell
dsh plugin --profile desktop remove dsh-pet-so1-interactions
```

卸载保留数据、版本缓存和用户素材。需要回到纯原版的旧 ZIP 用户还需按[兼容版卸载说明](https://github.com/so1lab/dsh-pet-so1-interactions/blob/main/so1_dafeiyu_inbox/README.md#升级与卸载)移除旧接入。准备升级 dsh-pet 时，先停用 SO1 并核对支持版本。

## 保留的功能与数据

鼠标和窗口互动、游戏模式、手势、吞件归档、文件仓库、发现新文件、规整图标、交互设置与投喂页面均可独立使用。安装组合包不会修改 QQ 插件。QQ 动画需要另外运行 install_qq_reply.py，桌面控制需要单独启用 --desktop-control。

新装默认开启桌面观察和阶段规划，文件名可能发给模型。拖入文件会实际移动文件，分类可能上传正文样本。坏心眼整理会将部分文件放入回收站。测试请用副本。每次新打开投喂推荐页会发出一次计数请求。详见[数据与隐私](https://github.com/so1lab/dsh-pet-so1-interactions#数据与隐私)。

## 开发与限制

- 接入层使用 Cordis 的 bundle、配置覆盖和生命周期。Web 端在构建时复用 dsh-pet 的 MIT 客户端，替换模块注册名并保留许可。宿主只在启动时从本地 dsh-pet 生成独立副本，保存在 profile 的 `so1_dafeiyu/native/<版本指纹>`，每份约 83 MiB。副本不写回原版目录。启动复用前校验内容，角色动作和文件拖放仍依赖对应版本的内部接口。
- 若 Python 不可用或副本准备失败，会尝试加载原先的 dsh-pet。出现冲突或缺少依赖时停用 SO1 并重启，检查版本、插件顺序及 DSH 日志中的 `[SO1]`。停用期间不删除旧缓存。运行时不会自动替你下载 Python。
- 构建需要 Windows、Node.js 24、npm、Python 3.10+ 和原版 npm dsh-pet 0.4.15。将 `SO1_BUILD_PET` 设为原版目录，执行 `npm pack` 生成 TGZ。构建脚本检查上游客户端哈希。运行 `npm test`，并分别运行 `so1_dafeiyu_inbox/tests/test_*.py`。
- 隔离验证可运行 `python -X utf8 native/tests/integration.py <dsh-pet-0.4.15.tgz> <SO1.tgz>`。需要默认路径安装的 DSH 和已有的桌宠 Electron。脚本只修改临时 profile，启动本机回环 Web 服务和隐藏的 Electron 测试窗口，不使用真实账号或整理桌面。
