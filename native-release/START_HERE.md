# 安装守一的 SO1 桌面趣味交互扩展

Windows · DeepSeek Harness **0.4.0-rc.2**、**0.4.0-rc.1**、**0.3.0-rc.5**、**0.3.0-rc.4** 或 **0.2.2-rc.5** · dsh-pet **0.4.15** · SO1 **2.1.0-beta.17**

## 给桌宠加上趣味交互

把下面一句发给能访问 GitHub 并在当前电脑执行命令的智能体。

```text
请按 https://github.com/so1lab/dsh-pet-so1-interactions/blob/main/START_HERE.md 给我安装或升级守一的 SO1 趣味交互原生插件，保留我的角色、设置和记忆。
```

保存当前工作。装好后请从托盘退出并重新打开 DSH，右键桌宠 → **趣味交互 → 交互设置**，确认「DSH 组合包 2.1.0-beta.17」。可以先试试游戏模式，鼠标靠近屏幕亮边，再把她拖回来。

**手动方式**　[下载 Windows ZIP](https://github.com/so1lab/dsh-pet-so1-interactions/releases/download/v2.1.0-beta.17/dsh-pet-so1-interactions-2.1.0-beta.17-windows.zip)，退出 DSH 后全部解压，双击 `install-native.cmd`，核对信息后输入 Y。参阅[原生版指南](NATIVE.md)。

## 试试隔空互动

右键桌宠 → **趣味交互 → 隔空互动**，按提示安装手势引擎并选择摄像头。关闭面板后识别仍在运行，结束时请点 **停止识别**。[查看抓取和弹飞手势](NATIVE.md)

## 给安装智能体

先检查同一配置中的 dsh-pet 是否为 0.4.15。如果仍是 0.4.14，请先升级原版再安装本版，或继续使用 beta.16。

仅在用户请求安装或升级时执行。使用用户当前的 Windows 桌面环境，无需管理员权限。先告知用户新安装默认开启桌面观察与阶段规划，近期文件名可能进入模型请求，可在交互设置关闭。请保留已有功能开关和个人资料。QQ 桥接需[单独配置](README.md#接入-qq-私聊和群聊)。

1. 确认原版已安装启用，使用 desktop profile。只检查版本和必要路径，不打印凭据、记忆或文件列表。若用户自定义了 DSH_HOME，先确认与正在使用的 DSH 一致。
2. 执行下面的 PowerShell 命令。它下载本页锁定版本的 Python 安装脚本，验证 SHA256，然后由脚本获取预编译 Windows ZIP，校验 ZIP 和内层 TGZ，检查环境，通过 DSH 添加本地组合包。只做预检时将 `--yes` 换成 `--check`。禁止在校验失败时继续。
3. 安装前提醒保存工作。不强制关闭 DSH，不运行旧版 setup.cmd，不操作桌面文件。若当前会话由 DSH 承载，请等命令结束后提醒用户重启。若文件被占用，请改用上方退出后双击安装的方式。
4. 退出码为 0 才报告安装成功。说明是否实际重启并验证过菜单。安装器核对的是已安装版本和组合包顺序，重启后的界面需要另行检查。

```powershell
$ErrorActionPreference = 'Stop'
$py = Join-Path $env:LOCALAPPDATA 'Programs\DeepSeek Harness\resources\runtime\primary-runtime\dependencies\python\python.exe'
if (!(Test-Path -LiteralPath $py)) { $py = (Get-Command python.exe -CommandType Application | Select-Object -First 1).Source }
$scriptPath = Join-Path ([IO.Path]::GetTempPath()) ("so1-" + [guid]::NewGuid().ToString('N') + ".py")
$url = 'https://raw.githubusercontent.com/so1lab/dsh-pet-so1-interactions/v2.1.0-beta.17/install-so1.py'
try {
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $scriptPath -TimeoutSec 60
    if ((Get-FileHash -LiteralPath $scriptPath -Algorithm SHA256).Hash -ne 'e43a0a40b457113277a9ff98a38381d1cbb9360dc4419635918f6aa209c515e1') { throw 'SO1 安装脚本校验失败' }
    & $py -I -B -X utf8 $scriptPath --yes
    if ($LASTEXITCODE -ne 0) { throw 'SO1 安装未完成，请检查上方提示' }
} finally {
    if (Test-Path -LiteralPath $scriptPath) { Remove-Item -LiteralPath $scriptPath }
}
```

## 常见问题

- **版本不兼容**　当前仅支持本页列出的宿主版本和 Python 3.10+。请勿自动降级宿主或改动用户的其他插件。
- **升级到 DSH 0.3.0-rc.4 后找不到官方模型？** 如果原来能用的 DeepSeek 消失，日志显示 `no adapter registered for provider "deepseek-official"`，请完全退出 DSH，备份 `%USERPROFILE%\.dsh\profiles\desktop\cordis.patch.yml`。仅当 `llm-deepseek` 的模型配置中存在旧字段 `imageMaxBytes` 且同一项没有 `imageTargetBytes` 时，将字段名改为 `imageTargetBytes`，保留数值和缩进。重启后检查模型列表。旧版 DSH 无需修改，插件安装器不会改写模型配置。
- **无法访问 GitHub**　使用可信网络下载 [Release](https://github.com/so1lab/dsh-pet-so1-interactions/releases/tag/v2.1.0-beta.17) 的 Windows ZIP，核对 SHA256 后手动安装。
- **已安装但没有菜单**　确认 dsh-pet 和 SO1 组合包均已启用，顺序为 dsh-pet 在前。完全退出并重新打开 DSH。不要同时运行两份桌宠宿主。
- **升级与回退**　重复发送同一句话即可按 main 分支当前推荐版本升级。停用整个 SO1 组合包并重启可回到之前的桌宠。参阅[卸载与回退](NATIVE.md#与旧版共存)。
