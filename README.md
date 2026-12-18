# BetterBili

BetterBili 为 Windows 版哔哩哔哩客户端提供播放器插件支持。

[下载 BetterBili](https://github.com/IncrFunc/BetterBili/releases) · [示例插件](packages/) · [开发文档](sdk/README.md) · [1.0.2 更新说明](docs/RELEASE-1.0.2.md)

## 更新日志

### v1.0.2

#### 插件市场

- 插件市场接入客户端原生路由，保留顶部视频搜索框，进入后不再显示首页的「热门」「影视」等栏目。
- 打开插件市场时复用客户端页面的淡入效果。切换到其他页面时，避免短暂露出之前的页面。
- 深色模式下先应用主题，再加载插件列表，减少打开时的白屏闪烁。
- 修复从插件市场点击头像、设置等入口无法正常跳转的问题。

#### 框架优化

- 重构 Core，将客户端适配逻辑独立出来，方便跟进客户端更新。
- 优化插件加载和管理流程，减少不必要的目录扫描。

#### 兼容性

- 兼容 v1.0.1 的插件，无需重新打包。插件作者在清单中限定了版本范围的，以清单为准。
- 沿用原有 Installer，无需更新安装器。

[查看历史版本](https://github.com/IncrFunc/BetterBili/releases)

## 安装 BetterBili

1. 从 [Releases](https://github.com/IncrFunc/BetterBili/releases) 下载 `BetterBili.Core.dll`。
2. 从系统托盘完全退出哔哩哔哩客户端，用 BetterBili Installer 安装或更新 Core。
3. 重新启动客户端，点击左侧的 **插件**，或按 `Ctrl + Shift + M` 打开插件市场。

**第一次打开市场时，列表可能是空的。** BetterBili 不预装插件。当前版本的「发现插件」展示本地插件包，需要先导入你想用的插件。

## 试试这两个插件

| 插件 | 安装后怎么用 | 源码 |
| --- | --- | --- |
| [倍速增强](packages/speed-plus-1.0.0.bplugin) | 打开播放器的倍速菜单，选择 0.5、1、1.5、2 或 4 倍，也可以输入 0.01 到 16 之间的自定义倍速。 | [speed-plus](examples/speed-plus/) |
| [重听一句](packages/quick-replay-1.0.0.bplugin) | 按 `Alt + R` 或点击播放器左上角的回退按钮。默认回退 5 秒，可在插件设置中改为 1 到 60 秒。 | [quick-replay](examples/quick-replay/) |

点击表中的插件名，在 GitHub 文件页下载原始 `.bplugin` 文件，然后按以下步骤操作。

1. 在插件市场右上角点击 **管理**，选择文件并点击 **导入**。
2. 回到 **发现插件**，找到刚导入的插件，点击 **安装**。安装后会自动启用。
3. 打开一个点播视频，试试倍速菜单或回退快捷键。

## 管理插件

在 **我的插件** 中点击插件卡片上的 **管理**，可以修改设置、停用或卸载插件。想临时关闭某个功能，选择 **停用** 即可。卸载会同时删除插件设置和私有数据。

更新插件时，先导入新版 `.bplugin`，再点击插件卡片上的 **更新**。如果新版需要额外权限，市场会列出新增项，等你确认后再更新。

如果播放异常，可以在市场右上角打开 **管理 → 插件恢复 → 开启安全模式**，暂停所有插件。停用可疑插件后，关闭安全模式，再逐个启用排查。

## 开发插件

当前 SDK 面向点播播放器，支持播放控制、事件监听、播放器控件、快捷键、配置和私有数据。插件通过 `plugin` 和 `bili` 调用这些能力，不能直接操作客户端 DOM。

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

当前源码版本为 **1.0.2**，使用 Core ABI 2、插件 API Level 1 和清单格式 1。各模块的职责见 [架构文档](docs/ARCHITECTURE.md)。
