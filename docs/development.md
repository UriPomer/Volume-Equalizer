# 开发

## Summary

本页面向贡献者，说明 BiliVolume 的构建、调试、打包和发布。运行结构见[架构](architecture.md)，测试选择见[测试政策](testing.md)。

## Table of Contents

- [构建](#构建)
- [调试](#调试)
- [打包](#打包)
- [发布与 CI](#发布与-ci)
- [Dev Note](#dev-note)

-----

## 构建

使用 Node.js 22.12 或更高版本（CI 使用 Node.js 22），安装依赖后构建：

```powershell
npm ci
npm run build
```

`vite.config.mjs` 构建 `dist/content.js`，插件通过 esbuild 单独构建 `dist/options.js` 和 `dist/limiter-worklet.js`。`public/` 提供 manifest、设置页 HTML 和 CSS。安装目录及发布 ZIP 的根目录都包含这六个文件。

从源码安装时，加载 `dist/`，而不是仓库根目录或 `public/`。

-----

## 调试

`npm run watch` 可在修改源码后重新构建；浏览器仍需重新加载扩展并刷新网页。

-----

## 打包

保持 `package.json`、`package-lock.json` 和 `public/manifest.json` 的版本一致。在 Windows PowerShell 环境运行 `npm run pack`，生成 `bili-volume-eq-v1.0.1.zip`。其他系统可先构建，再将 `dist/` 内的六个文件压缩到 ZIP 根目录。

-----

## 发布与 CI

GitHub 发布使用通过完整 CI 校验的安装包，并核对包内容与版本标签。构建、打包和发布是不同步骤；用户安装和更新以 Release 中的 ZIP 为准，步骤见[使用说明](user/index.md#更新)。[CI](../.github/workflows/verify.yml) 校验的内容见[测试政策](testing.md)。

-----

## Dev Note

<details>
<summary>工作材料</summary>

None.

</details>
