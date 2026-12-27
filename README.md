# BiliVolume

网页视频实时响度均衡扩展，当前版本为 v1.0.1。支持 bilibili、YouTube 和其他 HTTP/HTTPS 网页中的 `video`、`audio` 元素，包括匹配域名的嵌入播放器。扩展只分析已播放的音频，播放期间平滑调整增益，让不同节目的响度接近设定目标。行为细节见[产品行为](docs/user/index.md)。

## 安装

1. 从 [v1.0.1 Release](https://github.com/UriPomer/Volume-Equalizer/releases/tag/v1.0.1) 下载 `bili-volume-eq-v1.0.1.zip`。
2. 将安装包解压到固定目录。该目录下应直接包含 `manifest.json`、`content.js`、`limiter-worklet.js`、`options.html`、`options.css` 和 `options.js`。
3. 打开 `chrome://extensions`，开启开发者模式，选择“加载已解压的扩展程序”，加载这个目录。
4. 刷新播放页面。播放媒体后，网页右侧会出现 EQ 浮层；展开面板可查看版本和测量状态。

从源码安装见[开发](docs/development.md#构建)。设置、更新和隐私说明见[使用说明](docs/user/index.md)。

## 项目文档

| 文档 | 用途 |
| --- | --- |
| [使用与产品行为](docs/user/index.md) | 设置平台开关、使用直播规则、更新版本、了解隐私与权限，并核对响度、播放和开关的预期行为。 |
| [项目意图](docs/intent.md) | 查看用户确认的目标、范围与验收条件。 |
| [架构](docs/architecture.md) | 查找页面策略、设置保存、媒体控制和音频处理的实现入口。 |
| [开发](docs/development.md) | 构建、调试、打包和发布。 |
| [测试政策](docs/testing.md) | 按改动选择检查，并找到音频基准、浏览器测试和 CI 入口。 |
| [文档规范](docs/AGENTS.md) | 确定项目说明的归属、写法和交付检查。 |

## License

[MIT](LICENSE)
