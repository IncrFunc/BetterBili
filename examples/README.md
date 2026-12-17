# 示例插件

两个示例都面向 BetterBili 1.0.1，只使用播放器 SDK，不依赖 Core 内预装内容。

## quick-replay

回退指定秒数，默认 5 秒。插件会添加播放窗口按钮和 `Alt+R` 快捷键，并在市场配置中提供 1 到 60 秒的数字设置。

```powershell
node sdk\cli.cjs check examples\quick-replay
node sdk\cli.cjs pack examples\quick-replay packages
```

## speed-plus

在播放器倍速菜单中提供 `0.5`、`1`、`1.5`、`2`、`4` 和自定义档位。自定义倍速支持 `0.01` 到 `16`，输入值会保存为插件配置。

```powershell
node sdk\cli.cjs check examples\speed-plus
node sdk\cli.cjs pack examples\speed-plus packages
```

生成的文件位于 `packages/`，不会嵌入 `BetterBili.Core.dll`。在插件市场中导入对应 `.bplugin` 后再安装即可。
