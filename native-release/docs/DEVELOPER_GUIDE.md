# SO1 Interactions 开发者设计指南

适用范围为 Windows、dsh-pet 0.4.15、SO1 2.5.0-beta.5 测试版。下文最后一节是规划建议，其余描述当前实现。

**让应用决定发生了什么，让玩法决定怎么演，让角色决定用哪段动作。** 例如构建成功后，IDE 只需通知桌宠庆祝。大肥鱼可以叉腰，另一只桌宠可以摇尾巴。两个角色使用同一份演出，动作素材由各自提供。

## 选一条接入路线

| 你在做什么 | 从哪里开始 | 怎么验收 |
| --- | --- | --- |
| IDE、下载器、番茄钟、AI 智能体 | [本地 API](LOCAL_API.md) | 构建成功一次，只演一次；用户正在拖拽时不抢占 |
| 桌宠角色或动作包 | 交互设置 → 动作搭配 | 换角色后，同一个 `celebrate` 能播放新角色自己的庆祝动作 |
| 自定义互动玩法 | 交互设置 → 交互工坊 | 用预览调整节奏，保存后关掉设置，重新触发一次 |
| 维护 SO1 或适配宿主新版 | 文末的源码索引 | 在隔离环境验证角色切换、任务中断、旧配置迁移与卸载 |

## 一次接入示例：构建成功后邀功

1. 在「交互工坊」预览庆祝动作、气泡和星光。工坊本身无需开启端口。构建完成事件由你的应用监听，当前工坊没有这个触发器。
2. 用户在「本地接口」启用 API 后，应用按[授权说明](LOCAL_API.md#开启与授权)请求 `GET /capabilities`，检查 `roles.celebrate` 和 `effects`。若庆祝动作缺失或与待机相同，可只发 `POST /say`。若没有星光，删掉对应特效。
3. 构建成功时向 `http://127.0.0.1:18990/sequence` 发送以下 POST 正文。应用应按构建 ID 去重，避免多个成功回调反复庆祝。

```json
{
  "sequence": [
    {
      "parallel": [
        {"action": "celebrate", "durationMs": 2400},
        {"say": "过了！这次一次就过了。", "delayMs": 250, "durationMs": 1800},
        {"effect": "sparkle", "delayMs": 250, "durationMs": 850}
      ]
    }
  ]
}
```

4. HTTP 202 只表示已接收。保存返回的 `id`，在 `GET /status` 的 `active`、`queue` 和 `recent` 中跟踪。只有 `completed` 表示演完。任务被取消时向 `POST /stop` 提交该 ID，避免用空对象停止其他应用的任务。
5. 收到 `busy` 或 `interrupted` 时，普通庆祝可以直接放弃。请求超时时先核对已知任务，避免盲目重发。构建结果仍以 IDE 为准，桌宠离线不应阻塞构建。

可直接照着 [PowerShell 或 Python 示例](LOCAL_API.md) 调用。外部 API 目前只控制主角色，不会替你执行构建、读取项目、发送 QQ 或整理真实文件。

## 五个值得保留的设计

### 1. 让动作名称表达意图

跨角色玩法优先用 `action`，如 `think`、`celebrate`、`walk`。只有确实依赖某段素材时，才从 `GET /actions` 挑选文件名，通过 `animation` 精确点播。切换角色后重新查询，不缓存上一个角色的文件名。

动作匹配优先尊重用户手动指定的有效素材，再考虑原动作、角色动作池、名称和相近动作。某些动作会退回待机。建议角色作者先配好待机、移动、问候、思考和庆祝，逐个检查动作幅度、脚底位置和循环接缝。专属视频的关键帧时间不宜直接套到另一套素材。

### 2. 把演出描述成数据

`sequence` 依次推进，`parallel` 让身体、气泡和特效同时开始，`delayMs` 调整说话与视觉反馈的时机。移动和身体动作共用一条轨道，同一步不能既走路又播放另一个身体动作。先检查整段再入队，错误不会导致只演前半段。

位置用 0 到 1 的屏幕比例表达。需要往返时最后加 `return_home`，但中断会跳过余下步骤。不要用最后一步承担必须执行的业务清理。

### 3. 让用户决定什么时候接管原互动

工坊支持手动、鼠标停留、摸摸头、窗口靠近和电脑空闲。新规则默认关闭自动触发。每个角色同一事件只允许一条启用规则，即使两条规则分别设为白天和夜间也不能同时启用。生效时段外恢复原互动。空闲事件还要求开启自主互动。

工坊「复制 JSON」只带演出内容，不带触发条件、冷却、角色配置或访问令牌。要分享触发条件，请用「导出玩法包」。分享前检查气泡中的个人信息。

### 4. 区分自动反应和外部任务

工坊自动反应在忙碌时跳过，不积攒过期反应。外部 API 同时执行一个任务，最多排队 16 个，优先级 0–9，高优先级可以打断低优先级 API 任务。建议普通通知使用默认值 0。宿主拖拽、文件投放、游戏模式、桌面整理优先。

### 5. 分清接口和工坊的限制

| 项目 | 当前约束 |
| --- | --- |
| 工坊保存 | 每角色 32 套，每套 1–20 步，显式时长预算 55 秒 |
| API 请求 | 1–20 步，UTF-8 请求正文最多 4096 字节，整段超时 60 秒 |
| 分享长演出 | 先压缩 JSON 空白并计算 UTF-8 字节数，仍超限则缩短台词或减少步骤。分成多个请求会失去统一取消和顺序保证 |
| 授权 | 默认关闭，仅本机回环地址，使用 Bearer 令牌。不要放入仓库、截图、提示词或日志 |
| AI 接入 | 建议由宿主程序保管令牌，向模型提供有限的动作选项和文本参数，由宿主校验后发送 |

## 玩法包与预检

- [示例包](headpat.so1.json) 可直接在交互工坊导入。[JSON Schema](workshop.schema.json) 使用 Draft 2020-12，方便编辑器补全和静态检查。运行时还会检查实际动作、UTF-16 字数、延迟一致性、时长与体积。
- v1 文件为 UTF-8 JSON，最大 64 KiB，根字段为 `format`（`so1-workshop`）、`version`（数字 1）和 `rule`。每包一个玩法。触发事件、时段、冷却秒数、空闲秒数、名称和步骤随包分享。只用标准动作键，不能用素材文件、别名或自定义脚本。同一步的特效和气泡共用延迟。
- 导入后按本机角色重新映射，先显示预检和可编辑草稿。点击某一步更换动作，再点「动作预检」。相似动作与待机替代可以预览；冲突或非法输入需修正。导入不改写现有规则，不自动启用。要接管已有事件，请先停用旧规则。
- 桌面应用可用 [POST /preflight](LOCAL_API.md#动作兼容性预检) 单独检查演出。预检依赖当前清单，不解码视频，也不保证执行时桌宠空闲。
- 文件读写和预检实现见 [workshop-pack.cjs](../so1_dafeiyu_inbox/component/workshop-pack.cjs)。

## 维护者的源码索引

| 想调整的行为 | 源码 |
| --- | --- |
| 角色动作匹配与映射 | [action-match.cjs](../so1_dafeiyu_inbox/component/action-match.cjs) · [interactions.cjs](../so1_dafeiyu_inbox/component/interactions.cjs) |
| 演出语法、轨道与执行 | [timeline.cjs](../so1_dafeiyu_inbox/component/timeline.cjs) · [timeline-player.cjs](../so1_dafeiyu_inbox/component/timeline-player.cjs) |
| 规则编辑、保存、触发 | [workshop-ui.js](../so1_dafeiyu_inbox/component/workshop-ui.js) · [workshop.cjs](../so1_dafeiyu_inbox/component/workshop.cjs) · [desktop-reactions.cjs](../so1_dafeiyu_inbox/component/desktop-reactions.cjs) |
| 接口参数和调度 | [local-api.cjs](../so1_dafeiyu_inbox/component/local-api.cjs) |
| 回归检查 | [规则测试](../so1_dafeiyu_inbox/tests/test_workshop.cjs) · [Electron 集成测试](../native/tests/electron.cjs) |

## 下一步建议（尚未实现）

| 顺序 | 建议 | 验收方式 |
| --- | --- | --- |
| 1 | 增加应用独立授权、任务归属和幂等请求 ID | IDE 和番茄钟同时接入时能分别撤销授权，重发同一事件只演一次 |
| 2 | 基于稳定协议提供 Python、TypeScript 示例客户端和模拟桌宠 | 开发者无需启动真实桌宠就能测试忙碌、取消、动作缺失和版本差异 |
