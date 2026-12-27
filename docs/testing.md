# 测试政策

## Summary

测试保护网页播放连续性、节目平均响度、混音峰值保护，以及平台和直播开关。改动时按受影响的行为选择下表中的验证入口，发布时执行完整的 Windows CI。离线 PCM、浏览器夹具和真实站点各提供不同的证据。

## Table of Contents

- [测试分层与变化要求](#测试分层与变化要求)
- [运行前提与证据](#运行前提与证据)
- [覆盖边界](#覆盖边界)
- [Dev Note](#dev-note)

-----

## 测试分层与变化要求

以[产品行为](user/index.md)为预期。回归用例应从受影响的入口观察最终音频、播放状态、重新读取的设置或资源释放，并用旧行为或有针对性的错误输入确认断言能失败。

| 改动 | 验证入口 | 实际经过的组件和预期结果 |
| --- | --- | --- |
| TypeScript、构建入口或扩展资源 | `npx tsc --noEmit`、`npm run build` | 检查类型和构建。核对 manifest 引用的文件和六个扩展产物。 |
| 响度计、增益、设置规范化或控制器状态 | `npm run test:unit` | Node.js 运行生产模块。控制器使用媒体与 Web Audio 替身，验证状态、增益和连接管理。 |
| 音频算法、增益限制或限幅器 | [离线基准与原生 DSP 检查](../tests/AUDIO_BENCHMARK.md) | 离线渲染用 FFmpeg 独立测量保存的 WAV。原生 DSP 检查通过 Chromium 的 OfflineAudioContext 渲染生产 Worklet，检查峰值、动态和声道布局。 |
| 测量、音频图、校准、标签切换、seek 或多媒体混音 | `npm run test:realtime` | 本地夹具加载构建后的内容脚本并播放媒体。录制切走、切回时的输出 PCM，检查连续发声与增益变化，复现步骤见[音频基准](../tests/AUDIO_BENCHMARK.md#浏览器-e2e-与产物)。多媒体场景还检查移除媒体后的发声与音频图释放。 |
| 平台开关、设置页或保存恢复 | `npm run test:settings` | Chromium 加载完整扩展，使用本地站点夹具和原生扩展存储。检查平台独立性、跨文档同步、跨域 iframe、直播优先级、重载后的值和连续操作。通过注入存储故障检查重试。 |
| 直播识别、回放或单页导航 | `npm run test:live-pages` | 本地媒体页加载构建后的内容脚本。夹具提供站点地址、播放器标记、导航事件和存储。检查默认关闭、手动开启、节目切换和总开关约束。 |
| 处理器失败或播放启动 | `npm run test:failures`、[播放启动检查](../scripts/test-playback-startup.mjs) | 本地媒体走原生 Web Audio。注入处理器或播放故障，验证旁路继续发声、失败归因和证据保留。 |
| 浏览器自动播放限制 | [自动播放回归](../scripts/test-autoplay.mjs) | 使用要求用户激活的 Chromium，观察暂停媒体和静音自动播放在点击前的节点与告警，以及真实点击后录得的均衡输出。 |
| B 站播放器集成、导航或连续播放 | `npm run test:continuity`、[本地登录提示回归](../scripts/test-reported-player-controls.mjs) | 真实站点测试安装完整扩展，检查播放器状态、连续输出及音频图（CI 仅在手动触发 `run-bilibili-e2e` 时运行，不阻塞发版）。登录提示回归使用本地英文播放器夹具，仅在调整 `test-reported-video.mjs` 时手动跑。 |
| CI、夹具下载、证据或发行包 | [常规 CI](../.github/workflows/verify.yml)（[ci.yml](../.github/workflows/ci.yml) / [release.yml](../.github/workflows/release.yml)） | PR（跳过纯文档）和标签推送分别运行一次核心验证并核对打包 ZIP 与版本标签；失败时上传诊断产物。`test-fixture-download.mjs`、`test-ci-runtime.mjs`、`test-evidence-failure.mjs` 与 `test-playback-startup.mjs` 仅在修改测试设施时手动运行。 |

-----

## 运行前提与证据

先按[开发](development.md#构建)准备 Node.js 和依赖。浏览器测试使用 Playwright 的 Chromium，通过 `npx playwright install chromium` 安装。音频基准与输出测量需要 PATH 上的 FFmpeg。基准素材和复现命令见[音频基准](../tests/AUDIO_BENCHMARK.md)。

`npm run test:*` 的具体入口以 [package.json](../package.json) 为准。带构建的 npm 命令会写入 `dist/`，其中的文件受 Git 跟踪。[CI](../.github/workflows/verify.yml) 构建并验证 ZIP 后复用同一组构建文件运行浏览器测试，发布任务在 `ubuntu-latest` 上校验哈希并发布 Release。Windows PowerShell 打包及真实站点验证需要各自的运行环境。

浏览器脚本将报告和按场景采集的音频、截图、追踪写入系统临时目录，或写入 `VOLUME_EQ_ARTIFACT_ROOT` 指定的目录。报告应能定位失败阶段、输入和输出。提交验证结果时分别报告静态检查、单元测试、离线 PCM、浏览器夹具和真实站点的结果。环境失败、跳过和未执行都应单独说明。

-----

## 覆盖边界

本地站点夹具可重复验证开关和生命周期。它们用本地页面替换站点，也用脚本提供部分播放器事件和参数输入。对应结果覆盖产品与这些信号的交互。真实站点运行用于验证线上播放器、地区跳转和实际媒体链路。

录音和峰值检测针对扩展接管的媒体及指定素材。涉及设备输出或界面视觉的变化，需在相应设备或实际页面上复核。

-----

## Dev Note

<details>
<summary>工作材料</summary>

None.

</details>
