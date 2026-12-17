# BetterBili

BetterBili 是给 Windows 版哔哩哔哩客户端使用的播放器插件框架。

安装后，客户端里会出现插件市场。你可以导入 `.bplugin` 插件，给播放器增加倍速档位、快捷回退等能力。插件市场、插件运行时和 SDK 都打包在一个 `BetterBili.Core.dll` 里，不需要额外的 `bridge.js`。

当前版本：**1.0.1**

## 能做什么

- 导入、安装、更新、启用、停用和卸载 `.bplugin` 插件。
- 修改插件设置，查看插件说明和所需能力。
- 控制播放、暂停、跳转、倍速、音量、静音、循环、镜像和画中画。
- 注册播放器按钮、倍速菜单、快捷键和数字输入框。
- 监听播放事件，读取播放进度、缓冲、分辨率和统计信息。
- 为插件保存独立配置和私有数据。
- 插件启动失败时自动重试，连续失败后停用，避免拖垮播放器。
- 多个插件持续出错时进入安全模式，之后可以单独恢复。
- 更新插件时重新检查旧配置，新增能力需要用户确认。
- 卸载插件时一并删除设置和私有数据。

仓库提供两个示例插件：

- `quick-replay`：添加回退按钮和 `Alt+R` 快捷键。
- `speed-plus`：提供 `0.5`、`1`、`1.5`、`2`、`4` 和 `0.01` 到 `16` 的自定义倍速。

DLL 不会预装任何插件。

## 当前不包含

1.0.1 只处理点播播放器插件。下面这些功能留到后续版本：

- 全局主题、CSS 和 DOM 注入。
- 插件自定义页面和左侧导航入口。
- 插件依赖、跨插件调用和插件服务。

## 安装

1. 从 [GitHub Releases](https://github.com/IncrFunc/BetterBili/releases) 下载 `BetterBili.Core.dll`。
2. 从系统托盘完全退出哔哩哔哩客户端。
3. 使用 BetterBili installer 安装或更新。
4. 启动客户端，打开插件市场导入 `.bplugin` 插件。

安装器兼容的 Core ABI 为 `2`。

## 开发插件

一个插件至少包含 `manifest.json` 和 `index.js`。

`manifest.json`：

```json
{
  "manifest_version": 1,
  "slug": "speed-demo",
  "name": "倍速演示",
  "version": "1.0.0",
  "author": "你的名字",
  "description": "把播放速度设为 2 倍。",
  "entry": "index.js",
  "permissions": ["player.control"],
  "api_level": 1,
  "sdk_versions": ">=1.0.1"
}
```

`index.js`：

```js
plugin.onLoad(async () => {
  await bili.player.setSpeed(2)
})
```

插件代码只能使用宿主提供的 `plugin` 和 `bili`。界面控件由宿主创建，插件不能直接操作页面 DOM。

完整清单、权限和 SDK 接口见：

- [插件协议](docs/PROTOCOL.md)
- [SDK 文档](sdk/README.md)
- [类型声明](sdk/index.d.ts)

### 打包和检查

```powershell
node sdk\cli.cjs check examples\speed-plus
node sdk\cli.cjs pack examples\speed-plus packages
```

命令会检查清单和源码，计算内容摘要，并生成 `slug-version.bplugin`。

## 源码结构

| 路径 | 内容 |
| --- | --- |
| `native/` | C++ 原生 Core、资源生成和构建脚本 |
| `framework/` | 插件管理、状态存储和客户端页面加载 |
| `sdk/` | 插件作者使用的 SDK、类型声明和命令行工具 |
| `examples/` | 两个示例插件源码 |
| `packages/` | 已打包的示例插件 |
| `market.html` | 插件市场页面 |
| `tests/` | 原生、市场、播放器和插件测试 |
| `docs/` | 架构、协议和发布说明 |

## 构建

需要 Windows x64、PowerShell、MinGW-w64 GCC/G++ 和 Node.js 22 或更高版本。

```powershell
& .\native\build.ps1
```

构建完成后会生成：

```text
release\BetterBili.Core.dll
artifacts\BetterBili.Core.dll.sha256
```

## 测试

浏览器测试使用本机 Microsoft Edge。

```powershell
npm install
npm test
```

## 版本信息

| 项目 | 版本 |
| --- | --- |
| BetterBili | 1.0.1 |
| Core | 1.0.1 |
| SDK | 1.0.1 |
| Core ABI | 2 |
| 插件包格式 | 1 |
| 插件 API | 1 |

更详细的实现说明见 [架构文档](docs/ARCHITECTURE.md)，1.0.1 的改动见 [发布说明](docs/RELEASE-1.0.1.md)。
