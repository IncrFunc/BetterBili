# BetterBili

BetterBili 为 Windows 版哔哩哔哩客户端提供首页和播放器插件支持。

[下载 BetterBili](https://github.com/IncrFunc/BetterBili/releases) · [示例插件](packages/) · [开发文档](sdk/README.md) · [2.0.0 更新说明](docs/RELEASE-2.0.0.md)

## 更新日志

### v2.0.0

- 打开插件页会检查 Core 正式版更新。可以查看更新日志，点击「下载更新」，下载并校验后点击「重启并更新」。客户端退出后由内嵌的独立更新程序替换 DLL，启动新版本并确认加载成功。确认失败时自动恢复旧版并重新启动客户端。
- 插件可以自带 HTML、CSS 和 JavaScript，在首页内容区或播放器面板中显示自己的界面。
- [推荐回溯 2.0.0](packages/recommend-rewind-2.0.0.bplugin) 已使用独立界面。切换历史批次、卡片布局和动画都由插件控制。
- 从旧版升级时，先更新 Core，再导入新版插件并确认新增的界面权限。直接更新会保留已有设置和本地回溯记录。

### v1.1.0

- 新增「推荐回溯」。导入下方插件包并安装后，点击首页刷新键上方的 **回溯** 时钟图标，可以找回刷新前的三批推荐。滚动加载的内容保留在同一批。
- 默认仅保存在内存中。可在插件设置中开启跨重启保存。同一客户端的不同账号共用记录。
- SDK 新增首页推荐读取、列表变化通知、按钮、视频列表和打开视频接口。

### v1.0.3

- 新增[在线插件市场](https://github.com/IncrFunc/BetterBili-Plugins)，支持一键安装「倍速增强」和「重听一句」。
- 打开市场时自动检查更新，可单独更新或批量更新。涉及新增权限时需单独确认。
- 断网后可浏览上次保存的列表，已安装的插件仍可使用。

[查看历史版本](https://github.com/IncrFunc/BetterBili/releases)

## 安装 BetterBili

1. 从 [Releases](https://github.com/IncrFunc/BetterBili/releases) 下载 `BetterBili.Core.dll`。
2. 从系统托盘完全退出哔哩哔哩客户端，用 BetterBili Installer 安装或更新 Core。
3. 重新启动客户端，点击左侧的 **插件**，或按 `Ctrl + Shift + M` 打开插件市场。

打开 **发现插件**，找到需要的插件并点击 **安装**。BetterBili 不预装任何插件。

## 示例插件

| 插件 | 安装后怎么用 | 源码 |
| --- | --- | --- |
| [推荐回溯](packages/recommend-rewind-2.0.0.bplugin) | 点击首页刷新键上方的时钟图标，切换历史批次，点击卡片播放视频。 | [recommend-rewind](examples/recommend-rewind/) |
| [倍速增强](packages/speed-plus-1.0.1.bplugin) | 打开播放器的倍速菜单，选择 0.5、1、1.5、2 或 4 倍，也可以输入 0.01 到 16 之间的自定义倍速。切换视频时保留所选倍速。 | [speed-plus](examples/speed-plus/) |
| [重听一句](packages/quick-replay-1.0.0.bplugin) | 按 `Alt + R` 或点击播放器左上角的回退按钮。默认回退 5 秒，可在插件设置中改为 1 到 60 秒。 | [quick-replay](examples/quick-replay/) |

也可以点击表中的插件名，在 GitHub 文件页下载原始 `.bplugin` 文件，然后按以下步骤操作。

1. 在插件市场右上角点击 **管理**，选择文件并点击 **导入**。
2. 回到 **发现插件**，找到刚导入的插件，点击 **安装**。安装后会自动启用。
3. 回到首页或打开点播视频，按表中说明使用对应插件。

## 管理插件

在 **我的插件** 中点击插件卡片上的 **管理**，可以修改设置、停用或卸载插件。想临时关闭某个功能，选择 **停用** 即可。卸载会同时删除插件设置和私有数据。

点击 **检查更新** 可立即刷新市场。点击卡片上的 **更新** 安装新版，或使用 **全部更新** 批量更新无需额外权限的在线插件。手动导入的本地插件仍可通过导入新版文件更新。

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
