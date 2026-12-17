# BetterBili 1.0.1

BetterBili 1.0.1 是面向哔哩哔哩点播播放器的插件框架，最终运行时由一个 `BetterBili.Core.dll` 提供。

## 主要内容

- 原生 Core 使用 ABI 2，SDK 和 Core 版本均为 `1.0.1`。
- 冻结插件协议为 `manifest_version: 1` 和 `API Level 1`。
- 支持插件导入、安装、更新、启停、配置、卸载、故障隔离和安全模式。
- 支持播放控制、播放事件、统计、倍速、音量、循环、镜像、画中画、弹幕显示、快捷键和声明式控件。
- 插件在独立 Worker 中运行，只能通过 SDK 使用清单声明并获准的能力。
- 插件市场和播放器运行时都从 DLL 内嵌资源读取，不依赖外部 JavaScript 文件。
- 提供 `quick-replay` 和 `speed-plus` 两个独立示例，DLL 不预装插件。

## 1.0.1 修复

- 插件更新时重新校验旧配置，不合法值恢复默认值。
- 卸载插件时删除配置和私有数据。
- 插件更新增加权限时展示新增能力并要求重新确认。
- 原生 Core 接入配置字段、类型、范围和选项校验。
- 插件详情显示预览图。
- 清理旧协议字段、已移除页面能力和失效资源分支。
- 增加可复现的 Playwright 测试依赖和完整测试脚本。

## 发布文件

- `BetterBili.Core.dll`
- `BetterBili.Core.dll.sha256`

GitHub 自动提供标签对应的源码压缩包。

## 安装

使用现有 BetterBili installer 加载 `BetterBili.Core.dll`。安装前请从系统托盘完全退出哔哩哔哩客户端，安装完成后再启动客户端。
