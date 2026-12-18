# BetterBili SDK 1.0.2

SDK 1.0.2 只服务播放器插件。插件入口是 `index.js`，脚本在独立 Worker 中运行，只能通过 `plugin` 和 `bili` 两个对象访问宿主能力。冻结协议见 [PROTOCOL.md](../docs/PROTOCOL.md)。

## 最小插件

`manifest.json`：

```json
{
  "manifest_version": 1,
  "slug": "speed-demo",
  "name": "倍速演示",
  "version": "1.0.0",
  "author": "作者",
  "description": "把播放速度设为 2 倍。",
  "help": "安装后在播放窗口执行。",
  "entry": "index.js",
  "permissions": ["player.control"],
  "api_level": 1,
  "sdk_versions": ">=1.0.2"
}
```

`index.js`：

```js
plugin.onLoad(async () => {
  await bili.player.setSpeed(2)
})
```

## 清单

| 字段 | 说明 |
| --- | --- |
| `manifest_version` | 固定为 `1` |
| `slug` | 2 到 48 位小写字母、数字和连字符，不能以数字开头或使用保留名 |
| `version` | `x.y.z` |
| `entry` | 固定为 `index.js` |
| `permissions` | 只能使用下表权限 |
| `api_level` | 当前只支持 `1` |
| `client_versions` | 可选的客户端版本范围 |
| `sdk_versions` | 可选的 SDK 版本范围，例如 `>=1.0.2` |
| `settings` | 可选配置声明，最多 32 项，需要 `storage` 权限 |
| `icon` | 可选的插件图标路径，必须指向包内 `assets/` 下的图片 |

插件图片放在插件的 `assets/` 目录中。清单里的 `icon` 使用相对路径，例如
`"icon": "assets/icon.svg"`。打包命令会把图片写入 `.bplugin` 的 `assets` 字段，市场会直接读取插件包中的图标。

`preview` 会在插件详情中显示。API Level 1 没有任意资源读取接口，其他 `assets` 内容无法通过 SDK 在插件代码中访问。

权限白名单：

| 权限 | 能力 |
| --- | --- |
| `player.read` | 读取播放器状态、事件、统计和媒体信息 |
| `player.control` | 播放、暂停、跳转、倍速、音量、静音、循环、镜像和画中画 |
| `video.read` | 读取视频标题和时长 |
| `danmaku.control` | 显示或隐藏播放器弹幕层 |
| `ui` | 播放器按钮、菜单、数字输入框和提示 |
| `hotkey` | 注册有限范围的快捷键 |
| `storage` | 读写插件声明配置 |
| `data` | 使用插件私有 JSON 数据空间 |

主题、全局 CSS、DOM、自定义页面、侧栏入口、插件依赖和跨插件服务没有对应权限或 API。

## 配置声明

`settings` 支持六种字段：

| 类型 | 用途 |
| --- | --- |
| `string` | 单行文本 |
| `textarea` | 多行文本 |
| `number` | 数字，可设置 `min`、`max`、`step` 和默认值 |
| `boolean` | 布尔开关 |
| `select` | 固定选项 |
| `color` | `#RRGGBB` 颜色文本，只作为普通配置值 |

市场会根据声明生成表单，平台会在保存前校验类型、范围和选项。配置总大小上限为 8 KiB。

`plugin.getConfig()`、`plugin.setConfig()`、`bili.storage` 和 `onConfig` 只处理 `settings` 中声明的字段。插件更新后，旧配置会按新清单重新整理。卸载插件会删除声明配置和私有数据。

## 生命周期

```js
plugin.onLoad(async () => {})
plugin.onConfig(config => {})
plugin.onUnload(async () => {})
```

`onLoad` 必须注册。`onConfig` 会在启动完成后以及配置变化时收到完整配置副本。`onUnload` 在停用、卸载、重载和失败清理时执行。

## 播放器

`bili.player` 提供以下能力：

- 状态和事件：`getState()`、`on(event, callback)`。
- 基础控制：`play()`、`pause()`、`seek()`、`seekBy()`、`setSpeed()`。
- 音量控制：`getVolume()`、`setVolume()`、`isMuted()`、`setMuted()`、`toggleMute()`。
- 媒体信息：`getTime()`、`getDuration()`、`getSpeed()`、`getBuffered()`、`getResolution()`。
- 统计查询：`getStats()`、`getProgress()`、`getRemainingTime()`、`getBufferedAhead()`、`getPlayedDuration()`、`getCompletionRate()`。
- 高级播放：`toggleMirror()`、`togglePiP()`、`setLoop()`、`clearLoop()`。

统计计算由 Core 完成。SDK 只收集当前媒体数据并显示结果。

## 声明式界面

- `bili.ui.menu()` 接管已支持的播放器控制菜单，例如 `playbackrate`。
- `bili.ui.updateMenu()` 更新菜单选项。
- `bili.ui.numberInput()` 打开带范围和步长校验的数字输入框。
- `bili.ui.addButton()` 在播放窗口添加插件按钮。
- `bili.ui.toast()` 显示短暂提示。
- `bili.hotkey.register()` 注册白名单范围内的快捷键。

这些控件不接受插件提供的 HTML、脚本或任意 CSS 选择器。

## 存储

`plugin.getConfig()`、`plugin.setConfig()`、`bili.storage` 读写声明配置。`bili.data` 提供异步私有数据空间，支持 `get`、`set`、`remove`、`keys`、`clear` 和 `size`。单个值最大 1 MiB，单个插件数据文件最大 5 MiB。

## 命令行

```powershell
node sdk\cli.cjs init <slug>
node sdk\cli.cjs check <目录>
node sdk\cli.cjs pack <目录> [输出目录]
node sdk\cli.cjs import <文件.bplugin> [输出目录]
node sdk\cli.cjs index [包目录]
```

`pack` 会规范化清单、校验权限和源码语法、计算内容 SHA-256，并写出 `slug-version.bplugin`。
