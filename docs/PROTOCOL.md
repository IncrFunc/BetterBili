# BetterBili 插件协议 1

本文档是 BetterBili 2.0.0 的冻结协议。插件包、宿主和 SDK 必须使用同一组版本边界。

| 边界 | 冻结值 |
| --- | --- |
| `.bplugin` 协议 | `manifest_version: 1` |
| 插件 API | `API Level 1` |
| Core ABI | `2` |
| Core 版本 | `2.0.0` |
| SDK 版本 | `2.0.0` |

Core 和 SDK 的补丁版本不改变协议。包结构、清单语义、权限或运行时消息需要变化时，必须提升对应边界版本。

## 包结构

`.bplugin` 是 UTF-8 JSON 文件。顶层只允许以下字段。

| 字段 | 必需 | 类型 | 说明 |
| --- | --- | --- | --- |
| `manifest` | 是 | object | 插件清单 |
| `source` | 是 | string | `index.js` 源码，最大 128 KiB |
| `assets` | 否 | object | 包内图片和独立界面资源 |
| `sha256` | 是 | string | 规范化包内容的 SHA-256 |

整个包最大 8 MiB。`sha256` 根据规范化后的 `manifest`、`source` 和 `assets` 计算。

## 清单

`manifest` 只允许以下字段。

| 字段 | 必需 | 说明 |
| --- | --- | --- |
| `manifest_version` | 是 | 固定为 `1` |
| `slug` | 是 | 插件唯一标识，使用小写字母、数字和连字符 |
| `name` | 是 | 插件名称，最多 48 个字符 |
| `version` | 是 | 插件版本，格式为 `x.y.z` |
| `author` | 是 | 作者，最多 60 个字符 |
| `description` | 是 | 简介，最多 180 个字符 |
| `help` | 否 | 详细说明，最多 480 个字符，缺省时使用简介 |
| `category` | 否 | 协议 1 中固定为 `社区插件` |
| `entry` | 是 | 固定为 `index.js` |
| `permissions` | 是 | 权限名称数组 |
| `api_level` | 否 | 缺省为 `1`，协议 1 只允许 `1` |
| `client_versions` | 否 | BetterBili 客户端版本范围 |
| `sdk_versions` | 否 | SDK 版本范围 |
| `settings` | 否 | 插件配置表单声明 |
| `preview` | 否 | `assets/` 下的图片路径 |
| `icon` | 否 | `assets/` 下的图片路径 |

版本范围使用空格分隔的条件，支持 `*`、`=`、`>`、`>=`、`<`、`<=`、`^` 和 `~`。市场安装前必须同时检查 API Level、客户端版本、SDK 版本和插件兼容性。

协议 1 不接受未列出的清单字段。旧版原型中的 `capabilities`、`requires`、`load_after`、`load_before`、`provides` 和 `requires_services` 没有进入冻结协议，使用这些字段的包会被拒绝。

## 权限

声明任一首页权限的插件在主窗口运行，需设置 `sdk_versions` 为 `>=2.0.0` 或兼容范围。首页权限与播放器专属权限不能混用。首页可使用 `ui.view`（须同时有 `home.ui`）、 `storage`、`data` 和 `ui`（仅提示）。

| 权限 | 开放能力 |
| --- | --- |
| `ui.view` | 打开独立 HTML/CSS/JS 界面并与插件通信 |
| `home.read` | 读取首页推荐卡片，订阅列表变化 |
| `home.ui` | 添加首页按钮、展示视频列表和恢复原列表 |
| `video.open` | 从首页推荐打开指定 BV 号的点播视频 |
| `player.read` | 读取播放状态、事件、统计、缓冲和分辨率 |
| `player.control` | 播放、暂停、跳转、倍速、音量、循环、镜像、画中画和时钟控制 |
| `video.read` | 读取视频标题和时长 |
| `danmaku.control` | 控制弹幕显示 |
| `ui` | 注册按钮、菜单、数字输入框和提示 |
| `hotkey` | 注册受支持范围的快捷键 |
| `storage` | 使用清单声明的插件配置 |
| `data` | 使用插件私有数据空间 |

`settings` 非空时，清单必须声明 `storage`。

## 配置

`settings` 最多包含 32 项。每项只允许 `key`、`type`、`label`、`description`、`placeholder`、`default`、`min`、`max`、`step` 和 `options`。

协议 1 支持以下类型。

- `string`
- `textarea`
- `number`
- `boolean`
- `select`
- `color`

`number` 支持 `min`、`max` 和 `step`。`select` 支持最多 32 个 `value` 和 `label` 选项。`color` 使用 `#RRGGBB`。

配置只接受 `settings` 中声明的字段。插件更新、重新安装或启用时，旧配置会按新清单重新校验。类型、范围或选项已经不合法的值会恢复为新清单的默认值。卸载插件会同时删除配置和私有数据，重新安装后不会继承旧数据。

## 资源

`assets` 最多包含 64 项，每项路径必须以 `assets/` 开头。声明 `ui.view` 后必须包含 `assets/view.html`、`assets/view.css`、`assets/view.js` 三个 UTF-8 文件，每个最大 128 KiB。其他单个资源最大 2 MiB，资源总计最大 5 MiB。

每个资源使用以下结构。

```json
{
  "encoding": "base64",
  "data": "..."
}
```

`encoding` 支持 `utf8` 和 `base64`。`icon` 和 `preview` 只能引用 `.png`、`.jpg`、`.jpeg`、`.webp` 或 `.svg` 文件。

API Level 1 会在插件市场中显示 `icon` 和 `preview`。插件代码没有任意资源读取接口，其他资源目前只作为包内容保存，不能通过 SDK 访问。

## 运行时

插件源码在独立 Worker 中执行。插件只能通过 SDK 暴露的 `plugin` 和 `bili` 对象访问宿主。

宿主启动插件时检查清单权限。插件调用宿主操作时，消息必须携带插件 `slug`、包摘要、操作名称和参数。异步请求使用请求编号关联响应。播放事件、菜单回调、快捷键回调和配置更新使用同一套消息通道。

插件停用、更新或卸载时，宿主必须清理该插件注册的事件、菜单、按钮、快捷键、循环区间、镜像状态和播放时钟。

插件更新如果增加权限，安装状态不会直接切换。市场必须先展示新增能力，用户确认后才允许更新。权限没有增加的更新可以正常完成。

## 演进规则

- 可选的展示字段可以随 SDK 补丁版本增加，旧包保持有效。
- 需要新增插件调用能力时，先增加 SDK 方法，再由插件通过 `sdk_versions` 声明最低版本。
- 改变已有字段、权限或消息语义时提升 API Level。
- 改变 DLL 导出或宿主二进制调用时提升 ABI。
- 改变包顶层结构、清单字段集合或规范化摘要算法时提升 `manifest_version`。

协议 1 的正式字段集合由 `native/package.cpp` 和 `platform/package.cjs` 同时校验。配置与通用字段规则见 `platform/config.cjs` 和 `platform/rules.cjs`。新增或删除字段时必须同步修改两处、类型声明、测试和本文档。
