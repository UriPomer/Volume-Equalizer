# Volume Equalizer 架构

本文描述 v1.0.1 的运行结构。安装和更新步骤见[使用说明](user/index.md)，默认参数以 [src/config.ts](../src/config.ts) 为准。

## 系统流程

用户在设置页关闭 bilibili 后，已打开的 B 站文档会收到设置通知，已接管的媒体切回原声。YouTube 等其他平台继续按各自开关工作。修改参数、保存失败和重试也通过同一设置入口更新面板与控制器。

```mermaid
flowchart TD
  Manifest["manifest：HTTP/HTTPS 顶层文档与 iframe"] -->|注入内容脚本| Main["main：设置状态与媒体编排"]
  Options["扩展设置页"] -->|保存变更字段| Storage[(chrome.storage.local)]
  Storage -->|设置加载与变更通知| Main
  Panel["网页 EQ 面板"] -->|开关、参数与重试操作| Main
  Main -->|待保存字段| Storage
  Main -->|有效设置与保存反馈| Panel
  Policy["媒体扫描与页面策略"] -->|媒体元素、域名、直播状态与节目身份| Main
  Main -->|有效设置与媒体元素| Controller["每个媒体的控制器"]
  Controller -->|测量与处理状态| Panel
  Controller -->|节目音频| Output["本帧公共混音与峰值保护"]
  Output -->|声音| Destination["浏览器音频输出"]
```

箭头标明注入、操作、配置或音频的流向，不表示对象所有权。每个匹配的文档独立运行内容脚本，持有自己的媒体集合和 AudioContext。父文档与 iframe 共享扩展存储，但分别处理音频，彼此不共享混音器。

## 设置与页面规则

持久化的 `Settings.enabled` 是总开关。`main.ts` 传给控制器和面板的设置对象也使用 `enabled` 字段，但这个值已经结合平台与直播规则计算，表示当前文档是否实际处理音频。

| 状态 | 创建、修改与读取方式 | 保存范围 |
|---|---|---|
| 总开关 `enabled` | 设置页修改，`main.ts` 读取并约束所有平台及直播。 | `chrome.storage.local`。 |
| `bilibiliEnabled`、`youtubeEnabled`、`otherEnabled` | 设置页修改；普通媒体网页的 EQ 开关也会修改当前平台。页面策略选择要读取的字段。 | `chrome.storage.local`。 |
| 目标响度、倍率边界和低频 | 网页面板修改，控制器读取；所有平台共享这些参数。 | `chrome.storage.local`。 |
| 直播临时开关 `liveEnabled` | `main.ts` 初始设为未选择；直播面板操作后修改，节目身份或直播状态变化时重置。 | 当前文档内存。 |

有效开关按以下条件计算：

```text
总开关 && 当前平台开关 &&（不是直播 || 当前节目已手动开启）
```

`page-policy.ts` 将 `bilibili.com` 及其子域名归为 bilibili，将 `youtube.com`、`youtube-nocookie.com` 及其子域名归为 YouTube，其余归为其他网页。`manifest.json` 的 `all_frames` 让匹配的 iframe 独立参与处理，因此嵌入播放器按自身域名分类。

直播识别覆盖 B 站直播间、YouTube 直播地址及播放器标记、Twitch 频道直播与嵌入直播。YouTube 会结合导航事件和播放器元数据区分直播与回放，等待新节目状态时先关闭均衡。其他站点没有统一直播识别能力。

直播默认播放原声，总开关和对应平台开启后才允许手动启用。关闭总开关或平台开关会屏蔽当前节目的临时选择，但不会清除它。临时选择的重置条件见[直播规则](user/index.md#直播规则)；直播开关不会写回持久化总开关或平台开关。

## 保存与失败恢复

`settings.ts` 负责校验布尔值、限制数值范围、填充缺省值，以及通过 `chrome.storage.local` 读写设置。保存只写入传入的字段，避免平台开关覆盖音频参数。存储变化会通知其他文档重新读取设置。

设置页自行管理加载、保存和重试状态。加载失败时保持开关不可操作；保存未确认时显示重试入口，重试后读取实际保存值。

网页面板的保存由 `main.ts` 管理：`savedSettings` 保存已确认的快照，`pendingSettings` 保存尚未确认的用户改动。计算有效设置时将两者合并，所以当前文档可先应用选择。写入按顺序执行，成功后只移除仍与本次写入相同的待保存字段，保留期间产生的新操作。

保存失败会保留待保存字段，并通过 `PanelState` 显示“重试保存”。下一次用户修改也会重试这些字段；失败本身不会触发无限重试。外部存储通知不会覆盖本帧尚未保存的选择，其他文档也不会收到未成功保存的值。刷新会清空这些内存状态。

## 音频处理与职责

```mermaid
flowchart LR
  Media["媒体源"] -->|PCM| Bass["低频滤波"]
  Bass -->|PCM| Gain["节目增益"]
  Gain -->|节目 PCM| Input["逐媒体输入测量 Worklet"]
  Bass -->|增益前 PCM| Input
  Input -->|各媒体输出汇入同一节点| Peak["公共关联峰值保护"]
  Peak -->|约 15 ms 延迟的音频| Destination["浏览器 destination"]
  Input -->|PCM 与 epoch 消息| Meter["输入响度测量"]
  Meter -->|积分与瞬时响度| Agc["节目增益状态机"]
  Agc -->|写入未来增益| Gain
  Peak -->|最终 PCM 与保护倍率| OutputMeter["输出响度统计"]
```

实线箭头分别标注音频、测量消息或增益控制的流向。每个控制器持有自己的源、滤波、GainNode 和输入测量节点；同一 AudioContext 内的控制器共享一个 `SharedAudioOutput`。输入测量节点透明传递节目音频，公共保护按浏览器 destination 的声道布局处理混音。

| 模块 | 职责 |
|---|---|
| [src/main.ts](../src/main.ts) | 设置快照、待保存字段、有效开关、媒体集合与当前活动媒体。 |
| [src/page-policy.ts](../src/page-policy.ts) / [src/media-scanner.ts](../src/media-scanner.ts) | 域名分类、直播识别、节目身份与媒体发现。 |
| [src/options.ts](../src/options.ts) / [src/settings.ts](../src/settings.ts) | 扩展设置页交互、设置校验、增量持久化与存储订阅。 |
| [src/ui-panel.ts](../src/ui-panel.ts) | 呈现有效设置、保存反馈和测量值，将用户操作交给主流程。 |
| [src/controller.ts](../src/controller.ts) | 单媒体身份和生命周期、输入测量代际、音频连接与增益写入。 |
| [src/audio-context.ts](../src/audio-context.ts) / [src/audio-output.ts](../src/audio-output.ts) | 本帧上下文、媒体源缓存、Worklet 加载、公共输出与引用释放。 |
| [src/gain-control.ts](../src/gain-control.ts) | 根据累计积分响度平滑调整节目增益，不访问 DOM、存储或网络。 |
| [src/loudness-meter.ts](../src/loudness-meter.ts) / [src/k-weighting.ts](../src/k-weighting.ts) | 积分、400 ms 和 3 秒响度测量，以及声道权重与滤波。 |
| [public/limiter-worklet.js](../public/limiter-worklet.js) | 音频线程中的关联峰值保护、逐媒体输入测量及有限 PCM 消息回传。 |

状态机按有效声音依次收集、校准、稳定，阈值与时长见[产品行为](user/index.md#增益与混音)；累计节目内容变化后，仍可平滑修正增益。峰值保护用于降低削波风险，面板中的瞬时和短时响度最大值用于观测，不作为额外的响度限幅条件。

后台音频消息推进测量和增益控制，动画帧回调只刷新界面。每次增益调整取测量块时长和距上次写入的 AudioContext 时间中较短的一项。消息集中送达时，累计处理的测量数据可以追上播放进度，增益变化仍受音频渲染时间约束。

换源、seek 与多媒体场景的可观察行为见[产品行为](user/index.md#播放和设置变更)。多个媒体共享输出时，移除或重置其中一个不会清空其他媒体的输出历史；最后一个控制器释放时断开公共输出。

关闭均衡时，已接管的源直接连接 destination；冷启动时已关闭的文档不接管媒体。处理器加载中或失败时同样旁路。

首次遇到有声播放时，内容脚本准备 AudioContext。AudioContext 进入 `running` 后才创建媒体源节点。浏览器要求页面交互时，播放器继续使用原有输出路径。交互后恢复 AudioContext，由状态变更触发重新扫描和绑定。

## 构建与验证

构建产物与命令见[开发](development.md#构建)。浏览器升级扩展后，已打开文档里的旧内容脚本需要通过刷新替换，操作见[使用说明](user/index.md#更新)；直播选择和待保存字段只在内存中，刷新后清空。

按[测试政策](testing.md)选择对应验证。用户可观察的约束见[产品行为](user/index.md)。
