# BetterBili 1.0.1

BetterBili 1.0.1 是面向播放器插件的独立版本。它保留原生 Core、插件市场、`.bplugin` 包和插件 SDK，并把范围收敛到点播播放器能力。

最终发布目录只保留一个文件：

```text
release/BetterBili.Core.dll
```

对应校验值写入 `artifacts/BetterBili.Core.dll.sha256`。Core 版本为 `1.0.1`，SDK 版本为 `1.0.1`，原生 ABI 为 `2`。插件协议冻结为包格式 `manifest_version 1` 和 API Level `1`，规范见 [docs/PROTOCOL.md](docs/PROTOCOL.md)。

## 1.0.1 提供什么

- 原生 C++20 Core，负责包校验、摘要核对、配置校验、状态持久化、文件读写和内嵌资源完整性检查。
- 点播播放器分析，包括进度、缓冲、已播区间、预计剩余时间和跳转目标计算。
- 插件安装、更新、启停、卸载、配置、私有数据、故障记录和连续失败隔离。
- 更新时重新校验旧配置，卸载时删除配置和私有数据，新增权限需要用户再次确认。
- 连续三个插件被隔离后自动进入安全模式。
- 播放器 SDK，覆盖播放控制、事件、倍速、音量、静音、跳转、循环、画中画、镜像、弹幕显示、快捷键和声明式界面控件。
- 插件市场，提供本地导入、权限确认、配置表单、开发者模式、故障恢复和安全模式。
- 两个独立示例，分别演示回退播放和倍速增强。示例不会预装到 Core。
- 冻结的插件协议，包括严格的包字段、`sdk_versions` 兼容范围、包内图标和统一的原生/JS 校验。

## 1.0.1 不提供什么

- 不提供主题协议、全局 CSS 或 DOM 注入能力。
- 不提供自定义 HTML 页面或独立插件页面。
- 不提供插件向左侧导航添加入口的能力。
- 不提供插件依赖、跨插件调用或插件服务注册。
- 不预装任何插件，也不把 `.bplugin` 包嵌入 DLL。
- 不包含外部 `bridge.js`。框架、市场、运行时和 SDK 都从 DLL 内嵌资源读取。

这些边界同时体现在权限白名单、SDK 类型声明、插件市场和自动化测试中。

## 目录

| 路径 | 作用 |
| --- | --- |
| `native/` | C++ Core、N-API 适配层、C ABI、资源生成和原生构建脚本 |
| `framework/` | 插件平台、市场存储、页面加载器和主窗口入口 |
| `sdk/` | 插件作者使用的客户端 API、运行时、Worker 和命令行工具 |
| `examples/` | 播放器插件源码示例 |
| `packages/` | 由示例生成的独立 `.bplugin` 包 |
| `tests/` | 原生、平台、市场、播放器和加载器测试 |
| `market.html` | 会嵌入 DLL 的插件市场页面 |
| `docs/` | 架构说明和生成的资源清单 |
| `release/` | 最终单 DLL 发布目录 |
| `artifacts/` | 发布文件校验值 |

## 运行关系

```text
哔哩哔哩客户端 Electron 主进程
  -> 加载 BetterBili.Core.dll
  -> 读取内嵌 framework/bootstrap.cjs
  -> 主窗口只挂载插件市场入口
  -> 播放窗口执行已启用的播放器插件
  -> 插件通过 SDK 请求播放控制、数据存储和原生计算
```

Core 保持现有宿主接入契约，包括 ABI `2`、N-API 导出、C ABI 导出和 `framework/bootstrap.cjs` 内嵌入口。原项目及原 Installer 没有在本轮重构中修改。生成安装包时，需要把本目录的 `release/BetterBili.Core.dll` 作为安装器的 Core 输入。

## 构建

环境要求为 Windows x64、MinGW-w64 GCC/G++（支持 C++20）、Node.js 22+ 和 PowerShell。

```powershell
& .\native\build.ps1
```

构建脚本会重新生成 13 项内嵌资源，编译 C++20 Core 和测试宿主，清理 `release/` 后只放入 `BetterBili.Core.dll`，并更新 SHA-256 文件。

## 测试

安装测试依赖后可以运行完整测试集。浏览器测试使用本机 Microsoft Edge。

```powershell
npm install
npm test
```

原生、平台和加载器测试可以直接运行：

```powershell
node tests\native.test.cjs
node tests\platform.test.cjs
node tests\loader.test.cjs
```

浏览器测试需要 Playwright 和 Microsoft Edge：

```powershell
node tests\market.test.cjs
node tests\player.test.cjs
node tests\speed-plus.test.cjs
node tests\sidebar.test.cjs
node tests\controls.test.cjs
```

完整测试覆盖原生导出、资源完整性、权限边界、配置迁移与数据清理、故障隔离、安全模式、市场操作、权限更新确认、日夜主题同步、菜单接管、倍速插件、视频事件、播放控制、Worker 清理和主窗口/播放窗口注入隔离。

## 插件开发

示例：

```powershell
node sdk\cli.cjs check examples\quick-replay
node sdk\cli.cjs pack examples\quick-replay packages
node sdk\cli.cjs pack examples\speed-plus packages
```

详细接口见 [SDK 文档](sdk/README.md)，项目边界见 [架构说明](docs/ARCHITECTURE.md)。
