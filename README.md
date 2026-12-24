# BetterBili

BetterBili 为 Windows 版哔哩哔哩客户端提供首页和播放器插件支持。

[下载 BetterBili](https://github.com/IncrFunc/BetterBili/releases) · [插件仓库](https://github.com/IncrFunc/BetterBili-Plugins) · [开发文档](sdk/README.md) · [2.0.0 更新说明](docs/RELEASE-2.0.0.md)

## v2.0.0 更新日志

- 插件可以用 HTML、CSS 和 JavaScript 自定义首页内容区和播放器面板，界面随客户端切换日夜模式。
- 首页开放推荐列表读取、刷新监听、按钮和视频跳转接口。
- 在线市场支持一键安装、单独更新和批量更新。离线时仍可查看上次缓存的列表。
- 在「管理」中查看 Core 版本和检查更新。下载并校验新版后，可重启客户端完成更新。新版启动失败时自动回滚。
- SDK 升级至 2.0.0，Core ABI 2、插件 API Level 1 和清单格式 1 保持兼容。

[查看历史版本](https://github.com/IncrFunc/BetterBili/releases)

## 安装 BetterBili

1. 从 [Releases](https://github.com/IncrFunc/BetterBili/releases/latest) 下载 `BetterBili.Core.dll`。
2. 从系统托盘完全退出哔哩哔哩客户端，用 BetterBili Installer 安装或更新 Core。
3. 重启客户端，点击左侧「插件」或按 `Ctrl + Shift + M` 打开插件市场。

Core 不预装插件。插件介绍、版本和安装说明见 [BetterBili-Plugins](https://github.com/IncrFunc/BetterBili-Plugins)。

## 管理插件

在 **我的插件** 中点击插件卡片上的 **管理**，可以修改设置、停用或卸载插件。想临时关闭某个功能，选择 **停用** 即可。卸载会同时删除插件设置和私有数据。

点击 **管理 → 检查更新** 可立即刷新市场。点击卡片上的 **更新** 安装新版，或使用 **全部更新** 批量更新无需额外权限的在线插件。手动导入的本地插件仍可通过导入新版文件更新。

如果播放异常，可以在市场右上角打开 **管理 → 插件恢复 → 开启安全模式**，暂停所有插件。停用可疑插件后，关闭安全模式，再逐个启用排查。

## 开发插件

当前 SDK 支持首页推荐和点播播放器，提供播放控制、事件监听、播放器控件、快捷键、配置和私有数据。插件通过 `plugin` 和 `bili` 调用这些能力，可以操作自己界面内的 DOM。

使用 Node.js 22 或更高版本，在仓库根目录运行以下命令创建插件。

```powershell
node sdk/cli.cjs init my-player
```

打开 `plugins_dev/my-player/`，在 `manifest.json` 中填写插件信息和所需权限，在 `index.js` 中编写功能。完成后检查并打包。

```powershell
node sdk/cli.cjs check plugins_dev/my-player
node sdk/cli.cjs pack plugins_dev/my-player packages
```

将生成的 `packages/my-player-1.0.0.bplugin` 导入插件市场即可试用。

[SDK 使用指南](sdk/README.md) · [插件协议](docs/PROTOCOL.md) · [TypeScript 类型声明](sdk/index.d.ts)

## 从源码构建

需要 Windows x64、PowerShell、Node.js 22 或更高版本，以及 MinGW-w64 的 `g++` 和 `windres`。浏览器测试使用本机的 Microsoft Edge。

```powershell
npm ci
.\native\build.ps1 -Configuration Release
npm test
```

构建产物为 `release/BetterBili.Core.dll`，校验文件为 `artifacts/BetterBili.Core.dll.sha256`。插件市场、运行时和 SDK 都已内嵌到 DLL 中，示例插件单独分发。

当前源码版本为 **2.0.0**，使用 Core ABI 2、插件 API Level 1 和清单格式 1。各模块的职责见 [架构文档](docs/ARCHITECTURE.md)。
