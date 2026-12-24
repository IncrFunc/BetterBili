# BetterBili SDK 2.0.0

SDK 2.0.0 支持首页和播放器插件。插件入口是 `index.js`，脚本在独立 Worker 中运行，只能通过 `plugin` 和 `bili` 两个对象访问宿主能力。冻结协议见 [PROTOCOL.md](../docs/PROTOCOL.md)。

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
  "sdk_versions": ">=2.0.0"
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
| `sdk_versions` | 可选的 SDK 版本范围，例如 `>=2.0.0` |
| `settings` | 可选配置声明，最多 32 项，需要 `storage` 权限 |
| `icon` | 可选的插件图标路径，必须指向包内 `assets/` 下的图片 |

插件图片放在插件的 `assets/` 目录中。清单里的 `icon` 使用相对路径，例如
`"icon": "assets/icon.svg"`。打包命令会把图片写入 `.bplugin` 的 `assets` 字段，市场会直接读取插件包中的图标。

`preview` 会在插件详情中显示。API Level 1 没有任意资源读取接口，其他 `assets` 内容无法通过 SDK 在插件代码中访问。

权限白名单：

| 权限 | 能力 |
| --- | --- |
| `ui.view` | 打开独立 HTML/CSS/JS 界面并与插件通信 |
| `home.read` | 读取首页推荐卡片，订阅列表变化 |
| `home.ui` | 添加首页按钮、展示视频列表和恢复原列表 |
| `video.open` | 从首页推荐打开指定 BV 号的点播视频 |
| `player.read` | 读取播放器状态、事件、统计和媒体信息 |
| `player.control` | 播放、暂停、跳转、倍速、音量、静音、循环、镜像和画中画 |
| `video.read` | 读取视频标题和时长 |
| `danmaku.control` | 显示或隐藏播放器弹幕层 |
| `ui` | 播放器按钮、菜单、数字输入框和提示 |
| `hotkey` | 注册有限范围的快捷键 |
| `storage` | 读写插件声明配置 |
| `data` | 使用插件私有 JSON 数据空间 |

主题、全局 CSS、客户端 DOM、侧栏入口、插件依赖和跨插件服务没有对应权限或 API。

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

## 自定义界面

声明 `ui.view` 和 `sdk_versions: ">=2.0.0"`。首页插件另需 `home.ui`。播放器插件会打开居中的独立面板，首页插件会占用推荐内容区。每个插件同时只能打开一个界面。

在插件的 assets 目录创建 view.html、view.css 和 view.js，编码使用 UTF-8，每个文件最多 128 KiB。HTML 是 body 内的片段。宿主自动加载样式和脚本，使用 document.documentElement.dataset.theme 获取 light 或 dark。页面可以操作自身 DOM。图片支持 data URL 和 HTTPS 的 hdslb.com 子域名。无需外部服务器。

在 index.js 中打开并更新界面。

```js
plugin.onLoad(async () => {
  const release = await bili.ui.openView({title: '计数器', data: 0}, async event => {
    if (event.closed) return release()
    if (typeof event.message === 'number') await bili.ui.updateView(event.message + 1)
  })
})
```

view.html 中放置一个 `<button id="counter"></button>`。在 view.css 中写入样式，在 view.js 中处理点击。

```js
const button = document.querySelector('#counter')
view.onUpdate(value => {
  button.textContent = String(value)
  button.onclick = () => view.send(value)
})
```

初始化、数据更新和主题变化都会触发 onUpdate。通过 view.close() 关闭，或在 Worker 中调用返回的清理函数。页面发往 Worker 的消息使用 JSON，每条最多 16 KiB 字符，每秒最多 100 条。页面没有直接调用播放器和存储的权限，业务操作由 index.js 处理。

[推荐回溯源码](../examples/recommend-rewind/) 展示完整的首页插件。

## 首页推荐

清单声明任一首页权限后，插件在主窗口运行，不能混用播放器专属权限。设置 `sdk_versions` 为 `>=2.0.0`。首页的 `ui` 权限仅支持提示。

- `await bili.home.getRecommendations()` 获取当前推荐页的普通视频卡片，最多 500 条。离开推荐页时返回空数组。
- `await bili.home.onRefresh(fn)` 在首次加载和列表变化时传入非空快照。滚动追加也会触发，插件自行识别刷新、去重和保存记录。
- `await bili.home.addButton(options, fn)` 由插件指定位置、标签和图标。旧版字符串参数仍显示文字按钮。
- `await bili.home.showRecommendations(items, {title, actions, closeLabel, style, closeOnRefresh}, fn)` 临时显示列表。操作按钮回传 `{action}`，卡片回传 `{bvid}`，关闭回传 `{closed:true}`。可用 `await bili.home.restore()` 恢复原列表。
- `await bili.video.open(bvid)` 在客户端播放器中打开视频。

订阅、按钮和列表均返回异步清理函数。完整示例见[推荐回溯](../examples/recommend-rewind/index.js)。

### 首页界面配置

```js
const remove = await bili.home.addButton({
  label: '查看列表',
  position: 'above-refresh',
  icon: 'M4 5h16 M4 12h16 M4 19h16',
  iconOnly: true
}, async () => {
  const items = await bili.home.getRecommendations()
  await bili.home.showRecommendations(items, {
    title: '视频列表',
    style: {layout: 'list', fields: ['author', 'duration'], gap: 12, radius: 6},
    closeOnRefresh: true
  }, event => {
    if (event.bvid) return bili.video.open(event.bvid)
  })
})
```

按钮位置支持 `above-refresh`（默认）、`below-refresh` 和 `header`。图标使用 24 × 24 坐标系的 SVG 路径字符串，以 M 开头，最长 1024 字符。标签用作无障碍名称。可通过 `tooltip` 指定悬停提示，默认使用标签。点击按钮时优先播放图标动画，纯文字按钮则对按钮自身播放。省略 animation 时无动画。旧版字符串预设仅保留按钮功能。

```js
const animation = {
  keyframes: [
    { scale: 1, opacity: 1 },
    { scale: 0.8, opacity: 0.6, offset: 0.4 },
    { scale: 1, opacity: 1 }
  ],
  duration: 300,
  easing: 'ease-out'
}
```

将 animation 传给 `bili.home.addButton({label, animation}, fn)`。插件提供 2 到 32 帧，每帧可组合 rotate（带 deg 的角度，绝对值不超过 36000）、scale（0 到 3）和 opacity（0 到 1）。offset 可选，按非递减顺序取 0 到 1。duration 为 1 到 10000 毫秒，easing 默认 linear。连续点击不会叠加动画，移除按钮会取消动画。

| style 字段 | 可选值 |
| --- | --- |
| layout | native 复用客户端网格（默认），grid 自适应网格，list 单列图文 |
| fields | views、danmaku、duration、author、pubdate 的子集，默认全部显示 |
| gap | grid 和 list 的间距，0 到 48 像素 |
| minWidth | grid 的最小列宽或 list 的封面宽度上限，140 到 480 像素 |
| lines | 标题行数，1 到 4 |
| radius | 封面圆角，0 到 32 像素 |
| hover | 是否启用封面悬停缩放，默认开启 |

`closeOnRefresh` 默认开启，点击客户端刷新按钮会关闭列表并回传 `{closed:true}`。同一插件再次展示列表时，应调用上一次返回的清理函数释放回调。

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


发布在线插件前，提升版本号并打包，在仓库根目录执行 `node sdk/cli.cjs index <包目录>`。将生成的 `index.json` 和对应的 `.bplugin` 一起提交到[市场仓库](https://github.com/IncrFunc/BetterBili-Plugins)的 `packages/`。索引按文件原始字节计算 SHA-256，请勿在上传时转换插件包的换行符。
