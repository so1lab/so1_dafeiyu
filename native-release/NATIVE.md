# SO1 桌面趣味交互扩展 · DSH 组合包

**2.1.0-beta.17**　Windows 桌面版 DSH **0.4.0-rc.2**、**0.4.0-rc.1**、**0.3.0-rc.5**、**0.3.0-rc.4** 或 **0.2.2-rc.5** · dsh-pet **0.4.15** · Python **3.10+**

先在同一个 desktop 配置中安装并启用 dsh-pet，确认可以正常显示桌宠。此包仅适配表中版本，不适用于独立绿色版。建议先备份大肥鱼仓库、交互数据和自定义动作。

## 隔空互动（Windows x64，选用）

右键桌宠 → 趣味交互 → 隔空互动。首次可安装本地手势引擎，选择摄像头并点“开启摄像头”。推荐 Python 3.12，需支持 venv 和 pip。依赖和经 SHA-256 校验的模型保存在 %LOCALAPPDATA%/SO1/Hand-v1。手势模块不需要 DeepSeek，视频帧在本机处理，不保存。关闭面板后摄像头仍在本机运行。再次打开「隔空互动」，点「停止识别」即可关闭摄像头。锁屏、休眠、桌宠重载或退出时会停止，恢复后需手动开启。

单手张掌约 0.35 秒唤醒。光圈在桌宠身上变橙后，食指和拇指捏合即可提起，保持捏合时大肥鱼会悬空晃动，分开后在当前位置落地。弹飞时对准头部或身体，中指弯曲抵住拇指，食指分开，等光圈变金再快速弹开中指。大肥鱼会沿屏幕纵深向后翻滚、落地，气呼呼地爬起并向前跑回原位，也可在「动作 → 趣味动作」中预览「被提起来」和「弹飞又爬起」。操作范围为开启时桌宠所在屏幕，切屏后请重新开启。固定位置、睡眠或任务执行期间暂停手势。

手部特征、手掌选择与锁定判定移植自守一 [So1Mate 0e87150](https://github.com/so1lab/So1Mate/tree/0e87150/UnityProject)，相关代码沿用[原项目许可](https://github.com/so1lab/So1Mate/blob/0e87150/LICENSE.md)及 [PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0/)。

## Windows 用户

1. 将原生版 Windows ZIP 完整解压。保存工作，从系统托盘退出 DSH 和桌宠。
2. 双击 `install-native.cmd`。检查目标目录与版本，输入 `Y`。安装器会校验本地 TGZ，把它留在当前配置的 `so1_dafeiyu/packages` 中，然后调用 DSH 自带的插件命令。完成后可以移走解压目录。
3. 重启 DSH，右键桌宠 → 趣味交互 → 交互设置。应显示「DSH 组合包 2.1.0-beta.17」。打开「动作搭配」试试预览招手，再进入游戏模式试试探头和拖出。

## 已有 TGZ 或交给智能体安装

确认 Windows、DSH、Python 及 dsh-pet 版本，先做备份，关闭 DSH 后在保存安装包的固定目录执行。CLI 直接安装会保留对本地文件的引用，请保留该文件。未配置 dsh 命令时优先使用上述 Windows 安装器。

```powershell
dsh plugin --profile desktop add ./dsh-pet-so1-interactions-2.1.0-beta.17.tgz --ignore-scripts
```

仅使用可信的预构建包。当前为本地兼容性测试包，请勿直接安装 Git 源码或假定 npm 上的同名包属于守一。此操作不需要把聊天、记忆、文件或 API 密钥发给安装者。

## 与旧版共存

- 已安装 ZIP 兼容版也可以安装本包。无需先卸载，原来的文件仓库、设置、动作搭配、记忆与知识库沿用原路径。无需再运行旧版 setup.cmd。交互设置的「保留旧版」表示停用组合包后会回到之前的 ZIP 版本。
- SO1 启用时，在 DSH 的组合配置中暂时停用原来的 dsh-pet 宿主行，由 SO1 加载同版本的独立运行副本。保留 dsh-pet 组合包和安装顺序。不要手动强制同时启动两个宿主行，也不要单独停用 SO1 内部的宿主行。
- 在插件页停用**整个 SO1 组合包**，随后重启 DSH，即可恢复先前的 dsh-pet。重新启用时先确保 dsh-pet 已启用，再启用 SO1。若要移除组合包，退出 DSH 后执行以下命令，再重启。

```powershell
dsh plugin --profile desktop remove dsh-pet-so1-interactions
```

卸载保留数据、版本缓存和用户素材。需要回到纯原版的旧 ZIP 用户还需按[兼容版卸载说明](https://github.com/so1lab/dsh-pet-so1-interactions/blob/main/so1_dafeiyu_inbox/README.md#升级与卸载)移除旧接入。准备升级 dsh-pet 时，先停用 SO1 并核对支持版本。

## 保留的功能与数据

鼠标与窗口互动、游戏模式、吞件归档、文件仓库、发现新文件、规整图标、记忆星图、交互设置、投喂页面和 QQ 相关功能共用现有组件。QQ 仍需另行安装腾讯插件并按[QQ 联动说明](https://github.com/so1lab/dsh-pet-so1-interactions#接入-qq-私聊和群聊)配置桥接。原生版安装不会改动腾讯插件，不会自动配对或发送消息。只装组合包时可在 `%USERPROFILE%\.dsh\profiles\desktop\node_modules\dsh-pet-so1-interactions\so1_dafeiyu_inbox` 找到可选的 QQ 脚本。

新装默认开启桌面观察和阶段规划，文件名可能发给模型。拖入文件会实际移动文件，分类可能上传正文样本。坏心眼整理会将部分文件放入回收站。测试请用副本。每次新打开投喂推荐页会发出一次计数请求。详见[数据与隐私](https://github.com/so1lab/dsh-pet-so1-interactions#数据与隐私)。

## 开发与限制

- 接入层使用 Cordis 的 bundle、配置覆盖和生命周期。Web 端在构建时复用 dsh-pet 的 MIT 客户端，替换模块注册名并保留许可。宿主只在启动时从本地 dsh-pet 生成独立副本，保存在 profile 的 `so1_dafeiyu/native/<版本指纹>`，每份约 83 MiB。副本不写回原版目录。启动复用前校验内容，角色动作、文件拖放、记忆与 QQ 路由仍依赖对应版本的内部接口。
- 若 Python 不可用或副本准备失败，会尝试加载原先的 dsh-pet。出现冲突或缺少依赖时停用 SO1 并重启，检查版本、插件顺序及 DSH 日志中的 `[SO1]`。停用期间不删除旧缓存。运行时不会自动替你下载 Python。
- 构建需要 Windows、Node.js 24、npm、Python 3.10+ 和原版 npm dsh-pet 0.4.15。将 `SO1_BUILD_PET` 设为原版目录，执行 `npm pack` 生成 TGZ。构建脚本检查上游客户端哈希。运行 `npm test`，并分别运行 `so1_dafeiyu_inbox/tests/test_*.py`。
- 隔离验证可运行 `python -X utf8 native/tests/integration.py <dsh-pet-0.4.15.tgz> <SO1.tgz>`。需要默认路径安装的 DSH 和已有的桌宠 Electron。脚本只修改临时 profile，启动本机回环 Web 服务和隐藏的 Electron 测试窗口，不使用真实账号或整理桌面。
