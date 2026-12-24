# 示例插件

示例均单独打包，按需安装。

## recommend-rewind

界面位于 assets/view.html、assets/view.css 和 assets/view.js。需要 BetterBili 2.0.0 或更高版本。刷新后点击「回溯」查看最近三批历史推荐。

```powershell
node sdk/cli.cjs check examples/recommend-rewind
node sdk/cli.cjs pack examples/recommend-rewind packages
```

## quick-replay

回退指定秒数，默认 5 秒。插件会添加播放窗口按钮和 `Alt+R` 快捷键，并在市场配置中提供 1 到 60 秒的数字设置。

```powershell
node sdk\cli.cjs check examples\quick-replay
node sdk\cli.cjs pack examples\quick-replay packages
```

## speed-plus

在播放器倍速菜单中提供 `0.5`、`1`、`1.5`、`2`、`4` 和自定义档位。自定义倍速支持 `0.01` 到 `16`，切换视频或重开播放器时恢复上次选择的倍速，自定义输入值单独保存。

```powershell
node sdk\cli.cjs check examples\speed-plus
node sdk\cli.cjs pack examples\speed-plus packages
```

生成的文件位于 `packages/`，不会嵌入 `BetterBili.Core.dll`。在插件市场中导入对应 `.bplugin` 后再安装即可。
