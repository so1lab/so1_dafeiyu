# SO1 本地交互 API

适用于 Windows 版 SO1 2.5.0-beta.5。外部应用可以让主桌宠播放一个已经安装的 WebM 动作、移动到指定位置或显示文字气泡。调用不消耗模型额度，无需打开记忆增强。

## 开启与授权

1. 先启用 dsh-pet 0.4.15 和 SO1，重启 DSH。右键桌宠 → 趣味交互 → 交互设置 → 本地接口。
2. 勾选「启用本地 API」，看到正在监听后，点击「复制访问令牌」。关闭设置窗口不影响运行。开启选择会保留，下次启动桌宠时自动监听。
3. 仅允许本机应用访问 `http://127.0.0.1:18990`。每次请求都带 `Authorization: Bearer <令牌>`。请勿使用 localhost、网页脚本、代理或端口转发。POST 请求使用 UTF-8、`Content-Type: application/json`，执行请求正文不超过 4096 字节，预检请求最多 65536 字节。
4. 令牌用 Electron safeStorage 加密保存。请勿将它写入源码、URL、日志或发给别人。用完清理剪贴板。怀疑泄露时点击「重置令牌」，旧令牌立即失效。关闭接口会清空队列并停止监听，重新开启后原令牌仍可用，除非已重置。

## 第一次调用 · PowerShell

复制令牌后，在 **Windows PowerShell** 执行以下命令。先获取动作清单，再点播「歪头偷看」。如果主角色没有这个动作，示例会选取清单中的第一个动作。

```powershell
$base = 'http://127.0.0.1:18990'
$headers = @{ Authorization = 'Bearer ' + (Get-Clipboard -Raw).Trim() }
Set-Clipboard -Value ' '
function Invoke-So1Action($route, $data) {
    $json = $data | ConvertTo-Json -Compress
    Invoke-RestMethod -Uri "$base/$route" -Method Post -Headers $headers -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($json))
}
$clips = (Invoke-RestMethod "$base/actions" -Headers $headers).actions
if (!$clips) { throw '请等桌宠加载完毕后重试' }
$name = if ($clips -contains '歪头偷看.webm') { '歪头偷看.webm' } else { $clips[0] }
$job = Invoke-So1Action play @{ animation = $name }
Invoke-RestMethod "$base/status" -Headers $headers | ConvertTo-Json -Depth 5
```

接着可以试试移动、说话和取消。最后两行是取消示例，需要时单独执行。

```powershell
Invoke-So1Action move @{ x = 0.7; y = 0.6; durationMs = 1300 }
Invoke-So1Action say @{ text = '我来了，有什么好玩的？' }
# Invoke-So1Action stop @{ id = $job.id }
# Invoke-So1Action stop @{}
```

## 接口速查

| 方法与路径 | 请求示例 | 行为 |
| --- | --- | --- |
| `GET /actions` | 无正文 | 返回 `{"actions":["歪头偷看.webm"]}` 形式的当前主角色动作清单 |
| `POST /play` | `{"animation":"歪头偷看.webm","loop":false,"priority":2}` | 按清单名称播放，可省略 .webm，默认单次。禁止任意文件路径与 URL |
| `POST /move` | `{"x":0.7,"y":0.6,"durationMs":1300}` | 使用角色的行走动作，移动桌宠中心。x、y 为虚拟桌面的比例，左上为 0,0，右下为 1,1。实际位置受宿主工作区限制。默认 800 毫秒，范围 100 至 10000 |
| `POST /say` | `{"text":"搞定啦！","durationMs":3000}` | 原生气泡，单行纯文本，最多 160 个 UTF-16 单元。默认 3000 毫秒，范围 500 至 10000。不触发模型回复或语音合成 |
| `POST /stop` | `{"id":"任务返回的 id"}` 或 `{}` | 取消指定任务或全部 API 任务，返回 `{"stopped":1}`。不撤销已完成的位移，不停止宿主自有任务 |
| `GET /status` | 无正文 | 返回 `ready`、`active`、`queue` 和最近 20 条 `recent`。仅反映本接口任务，不返回对话或气泡正文 |

## 执行顺序与结果

- `play`、`move`、`say` 返回 HTTP 202 和 `{"id":"…"}`，表示请求已接收。通过 `/status` 对照任务 id 确认结果。`ready` 是主进程的可用性初检，渲染端会再检查拖拽、睡眠、菜单和锁定状态。
- 同时执行一个任务，最多另排 16 个。`priority` 可选 0 到 9 的整数，默认 0。高优先级打断低优先级，同级按接收顺序执行。被打断的任务不自动恢复。循环最多 5 分钟，普通任务最多 60 秒。循环时请先停止或用更高优先级切换动作。
- `recent[].result` 可能为 `completed` 完成、`stopped` 主动停止、`interrupted` 被打断、`busy` 宿主忙、`unavailable` 动作或角色不可用、`failed` 播放失败或 `timeout` 超时。重启或重置令牌会清空记录。请勿把 API 队列当永久任务存储。
- 拖拽、文件投放、游戏模式及桌面整理优先。遇到忙碌请稍后再试。开启桌宠位置锁定时无法移动。

## Python 示例 · 无需额外依赖

在本机终端运行。提示输入令牌时粘贴，输入不会回显。示例以 250 毫秒间隔轮询单次播放，完成后显示气泡。

```python
import getpass
import json
import time
from urllib.request import Request, build_opener, ProxyHandler

token = getpass.getpass("SO1 访问令牌 ")
client = build_opener(ProxyHandler({}))

def call(route, data=None):
    body = None if data is None else json.dumps(data).encode("utf-8")
    req = Request("http://127.0.0.1:18990/" + route, data=body, headers={
        "Authorization": "Bearer " + token, "Content-Type": "application/json"
    })
    with client.open(req, timeout=5) as reply:
        return json.load(reply)

clips = call("actions")["actions"]
if not clips:
    raise SystemExit("桌宠还没加载好")
name = "歪头偷看.webm" if "歪头偷看.webm" in clips else clips[0]
job = call("play", {"animation": name})
for _ in range(260):
    time.sleep(0.25)
    result = next((j["result"] for j in call("status")["recent"] if j["id"] == job["id"]), None)
    if result:
        print(result)
        if result == "completed":
            call("say", {"text": "看到我了吗？"})
        break
else:
    call("stop", {"id": job["id"]})
```

## 动作兼容性预检

`POST /preflight` 只解析主角色动作清单与步骤，不播放、不入队。沿用本地授权，输入仅含 `sequence`，例如：

```json
{"sequence":[{"action":"celebrate"},{"wait":300},{"action":"return_home"}]}
```

HTTP 200 返回逐步报告。`items` 中的 `index` 从 1 开始，`clip` 表示实际素材，`source` 标记来源，`similar` 和 `idle` 分别代表相似动作和待机替代。`error` 表示步骤错误，例如 `track_conflict`。`compatible` 只表示没有步骤错误，仍需检查 `warnings`、`apiFits` 和 `workshopFits`。`bytes` 是紧凑格式的 UTF-8 正文字节数，不含额外优先级字段；`budget` 为显式毫秒预算，`unbounded` 表示存在按素材实际长度播放的动作。预检不能保证视频解码成功、桌宠处于空闲状态或最终播放时长。

## 组合演出

交互工坊中的「复制 JSON」可直接生成请求体。只复制演出步骤，不会导入触发条件或启用自动播放。工坊本身不需要开启接口。

在交互设置的「组合演出」页可以先预览，再复制 JSON。外部客户端用相同的令牌请求 `GET /capabilities` 读取 `roles`（当前角色的动作名映射）、`effects` 和 `maxSteps`。用 `POST /sequence` 发送演出。下例先走到虚拟桌面中央，播放邀功动作，出画 250 毫秒后同时说话和亮起星光，最后回到出发点。

```json
{
  "priority": 2,
  "sequence": [
    {"action":"walk","target":"screen_center","durationMs":1400},
    {"parallel":[
      {"action":"celebrate","durationMs":3000},
      {"say":"搞定啦！夸我！","delayMs":250,"durationMs":2000},
      {"effect":"sparkle","delayMs":250,"durationMs":900}
    ]},
    {"wait":300},
    {"action":"return_home","durationMs":1400}
  ]
}
```

在上方 PowerShell 示例已设置 `$base` 和 `$headers` 后，用下面的命令发送从组合演出页复制的 JSON。此时剪贴板中应为演出配置。

```powershell
$scene = (Get-Clipboard -Raw) | ConvertFrom-Json
$payload = $scene | ConvertTo-Json -Depth 8 -Compress
Invoke-RestMethod "$base/sequence" -Method Post -Headers $headers -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($payload))
```

- 每次 1 至 20 步，整段共用一个任务 ID、优先级和 60 秒超时。按 `/status` 查看结果，用 `/stop` 取消。中断后不再执行后续步骤，包括返回原位。
- `parallel` 可同时包含一个身体动作、一个气泡和一个特效，不支持嵌套。身体动作和移动共用同一轨道。冲突返回 HTTP 400 和 `track_conflict`。所有步骤在排队前统一检查。
- `action` 使用 `roles` 中的键，也可用 `{"animation":"歪头偷看.webm"}` 精确点播当前角色素材。可用别名包括 proud、happy、receive、deliver、peek、inspect、discover、annoyed、phone、lift。已知动作留空时使用角色待机。未指定时长则播到结束，指定 `durationMs` 则限制最长播放时间（100 至 10000 毫秒）。
- `walk` 可指定 `target` 为 `"screen_center"` 或 `{"x":0.7,"y":0.6}`。`return_home` 返回本段开始时的位置，移动默认 1000 毫秒。位置锁定时包含位移的演出会返回 busy。
- `wait` 为 1 至 10000 毫秒。`say` 使用单行文字，默认 2200 毫秒，范围 500 至 10000。`effect` 可选 sparkle、pulse、heart，默认 820 毫秒，范围 200 至 3000。气泡与特效可用 `delayMs` 延后 0 至 5000 毫秒，所有同拍内容结束后才进入下一步。
- 本地 API 只控制主角色。组合指令不调用文件整理、回收站、外部命令或真实 QQ 消息发送。

## 故障排查

连接失败请核对开关、DSH 是否仍在运行以及端口是否被占用。不要把令牌发给占用端口的其他服务。遇到 HTTP 401 请重新复制令牌，403 请检查地址及浏览器来源，400 请核对参数类型，404 请核对路径或动作清单，409 请等当前交互结束，413 请缩短正文，415 请指定 JSON 类型，429 请减少排队。错误正文提供 `error` 字段。
