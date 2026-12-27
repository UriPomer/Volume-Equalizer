# 实时积分响度基准

离线基准用真实素材评估节目平均响度和峰值保护，FFmpeg 独立测量输出。浏览器检查使用原生 Web Audio 验证限幅、动态和控制器协作。适用范围见[测试政策](../docs/testing.md)。

## 复现

在仓库根目录执行。离线基准需要 FFmpeg，浏览器检查需要 Playwright Chromium。

```sh
npm run test:audio:download
npm run test:audio:enforce
npm run test:browser
npm run test:realtime
```

素材版本和 SHA-256 见[素材清单](fixtures/audio-videos.json)。下载内容位于 `tests/fixtures/videos/`。基准还使用 clear layout 的 ±6 dB 变体。movie_300 提高 6 dB，用于诊断峰值受限的节目。

CI 使用 `test:audio:enforce`，验收失败时返回非零。普通 `test:audio:benchmark` 将质量失败写进报告。`test:audio:trace` 附带增益轨迹。可用 `node scripts/audio-benchmark.mjs --fixture video-captions --trace` 排查单个素材。各次运行会覆盖同一位置的汇总报告，正式验收须运行全量素材。

默认输出 `test-results/audio-benchmark.json`、`test-results/audio-benchmark.md` 和各素材的输出 WAV。`VOLUME_EQ_RESULTS_DIR` 可指定输出目录。

## 基准验收

基准以 -21 LUFS 为固定测试目标。浏览器实时测试另外验证扩展默认值 -17.5 LUFS。离线脚本以 100 ms 为单位用上一块决定的倍率调用生产峰值处理器。当前块渲染后，脚本根据增益前的输入更新下一块倍率。输出尾部补 0.5 秒静音以排空延迟，输出积分包含校准期。

- 所有素材的输入、输出积分测量与 FFmpeg 的差值均不超过 0.5 LU。FFmpeg 测得的输出真峰值应低于或等于 -0.9 dBTP。
- 普通素材的输出积分距目标不超过 2 LU。所有普通素材的输出积分最大差不超过 3 LU。
- 普通素材进入稳定态后，每个 100 ms 更新步长的普通增益变化不超过约 0.02 倍。峰值保护帧比例不超过 1%。
- 峰值受限的诊断素材仍执行测量偏差和峰值检查。目标差、增益总跨度以及 400 ms 和 3 秒历史最大响度保留在报告中，供定位素材差异。

阈值和报告字段由[音频基准脚本](../scripts/audio-benchmark.mjs)执行。

## 浏览器 E2E 与产物

`test:browser` 使用 Chromium 的 OfflineAudioContext 和构建后的 Worklet。用合成输入验证采样率、声道布局、非法 PCM、尾部、数字峰值和相对动态。响度超过节目目标的片段仍能按给定增益输出，峰值保护按 PCM 峰值介入。

`test:realtime` 在本地夹具中使用真实媒体、构建后的内容脚本、原生 Worklet、控制器和面板。它验证节目平均响度长期变化时的连续校正，也验证周期性响段中的稳定性、低响度素材的放大、seek、目标变更和倍率边界。混音场景检查最终 PCM 的峰值与连续发声，最后一个媒体移除后检查原生音频图连接释放。

复查切回标签页的音量时，先构建，再运行 `node scripts/test-realtime-browser.mjs --tab-return`。测试切换 Chromium 标签的焦点，延迟交付真实 Worklet 测量消息，录下切换前、中、后的输出 WAV。输入保持等幅，以相邻 100 ms 窗口的响度变化检查突增。

浏览器产物默认保存到系统临时目录。`VOLUME_EQ_ARTIFACT_ROOT` 可指定输出目录，`CHROME_PATH` 可指定浏览器。报告按场景保存命令、输入或构建 SHA-256、原生 GainNode 调度、音频图事件、独立 FFmpeg 测量、截图和输出 WAV。

这些结论适用于指定素材和浏览器环境。真实 B 站播放另由[站点连续性测试](../scripts/test-reported-video.mjs)验证。
