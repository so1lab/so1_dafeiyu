# SO1 本地交互 API

适用于 Windows 版 SO1 2.2.0-beta.3。外部应用可以让主桌宠播放一个已经安装的 WebM 动作、移动到指定位置或显示文字气泡。调用不消耗模型额度，无需打开记忆增强。

## 开启与授权

1. 先启用 dsh-pet 0.4.15 和 SO1，重启 DSH。右键桌宠 → 趣味交互 → 交互设置 → 本地接口。
2. 勾选「启用本地 API」，看到正在监听后，点击「复制访问令牌」。关闭设置窗口不影响运行。开启选择会保留，下次启动桌宠时自动监听。
3. 仅允许本机应用访问 `http://127.0.0.1:18990`。每次请求都带 `Authorization: Bearer <令牌>`。请勿使用 localhost、网页脚本、代理或端口转发。POST 请求使用 UTF-8、`Content-Type: application/json`，正文不超过 4096 字节。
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

## 故障排查

连接失败请核对开关、DSH 是否仍在运行以及端口是否被占用。不要把令牌发给占用端口的其他服务。遇到 HTTP 401 请重新复制令牌，403 请检查地址及浏览器来源，400 请核对参数类型，404 请核对路径或动作清单，409 请等当前交互结束，413 请缩短正文，415 请指定 JSON 类型，429 请减少排队。错误正文提供 `error` 字段。
