# BetterBili.Core 2.0.0

`BetterBili.Core.dll` 是 Windows x64 的 C++20 原生核心，版本 `2.0.0`，SDK `2.0.0`，ABI `2`。它不内嵌 QuickJS 或 WebView2。插件脚本由客户端 Electron 的 Chromium/V8 执行，Core 负责原生校验、状态、播放计算和内嵌框架资源。

## 发布产物

- `release/BetterBili.Core.dll` 是唯一发布文件。
- `artifacts/BetterBili.Core.dll.sha256` 保存发布文件校验值。
- `native/bin/` 保存构建中间产物、`BetterBili.TestHost.exe` 和 `BetterBili.Updater.exe`。
- `release/` 会在每次构建后清理为只包含 Core DLL。

Core 内嵌 26 项资源，包括独立更新程序 `BetterBili.Updater.exe`，详见 [资源清单](../docs/resource-manifest.json)。更新程序在用户点击「重启并更新」时释放到 `BetterBili/updates/`，不随发布包单独分发。资源不包含示例插件、`.bplugin`、主题插件、自定义插件页面或外部桥接脚本。

## N-API

通过 `process.dlopen` 加载后，模块提供 18 个同步方法：

| 分组 | 方法 |
| --- | --- |
| 版本 | `abi`、`version`、`sdkVersion`、`clientVersion`、`buildInfo` |
| 资源 | `marketHtml`、`resource`、`resourceBase64`、`resourceNames`、`resourceManifest`、`verifyResources` |
| 播放器 | `playerAnalyze` |
| 插件 | `validatePackage`、`validateConfig` |
| 状态 | `stateLoad`、`stateSave` |
| 文件 | `readFile`、`writeFile` |

`buildInfo()` 返回 `{version, sdkVersion, abi, clientVersion, resourceCount}`。`resourceNames()` 当前返回 26 项名称。`verifyResources()` 会重新计算每项内嵌资源的 SHA-256。

## 独立更新程序

`updater.cpp` 编译为 `BetterBili.Updater.exe`，只负责本地替换、重启确认和回滚，不负责联网下载。Core 在下载完成后传入目标 DLL、已校验更新包、客户端程序、原始摘要、新版本摘要、随机令牌和状态文件路径。

更新程序用 Windows `ReplaceFileW` 原子替换 DLL 并保留旧文件备份。新客户端启动后，Core 写入包含更新令牌和版本的确认文件。更新程序确认令牌、版本、进程存活时间均符合要求后删除备份。替换失败、启动失败、确认超时或新进程提前退出时，恢复旧 DLL 并重新启动客户端。回滚失败时保留 `.rollback.<token>.bak` 文件，并在插件页显示恢复提示。

`validateConfig(configJson, manifestJson?)` 校验配置对象。传入规范化清单时，会同时校验声明字段、类型、范围和选项。

`playerAnalyze` 输入为 JSON 字符串，包含当前时间、总时长、倍速、缓冲区间和已播区间。输出包含 `progress`、`remainingSeconds`、`remainingAtSpeed`、`bufferedSeconds`、`bufferedAhead`、`playedSeconds`、`playedFraction` 和可选 `seekTarget`。详细规则见 [PLAYER.md](PLAYER.md)。

## C ABI

`core.h` 保留 ABI `2` 导出，包括：

- 版本查询：`bb_abi`、`bb_version`、`bb_sdk_version`、`bb_client_version`。
- 插件实例：`bb_create`、`bb_load`、`bb_emit`、`bb_emit_json`、`bb_unload`、`bb_error`、`bb_destroy`。
- 播放器计算：`bb_player_analyze`、`bb_player_seek_by`。
- 资源：`bb_market_html`、`bb_resource_manifest`、`bb_verify_resources`。
- Node 加载：`napi_register_module_v1`、`node_api_module_get_api_version_v1`。

宿主加载 DLL 后，校验 ABI 和资源完整性，再读取并执行内嵌的 `framework/bootstrap.cjs`。主窗口和播放窗口的注入由内嵌框架完成。

## 构建

需要 Windows x64、MinGW-w64 GCC/G++（C++20）、Node.js 22+ 和 PowerShell。

```powershell
& .\native\build.ps1
```

构建脚本依次执行以下步骤：

1. 编译 `updater.cpp` 为 `BetterBili.Updater.exe`。
2. 运行 `gen-resources.cjs`，把更新程序和其他框架资源写入资源头文件、版本信息和 `docs/resource-manifest.json`。
3. 编译 `core.cpp`、`player.cpp`、`package.cpp`、`state.cpp`、`resources.cpp`、`napi_addon.cpp`、`json.cpp` 和 `util.cpp`。
4. 生成 DLL 和 `BetterBili.TestHost.exe`。
5. 清理 `release/`，复制唯一 DLL，并写入 SHA-256。

## 测试

```powershell
& .\native\bin\BetterBili.TestHost.exe --self-test
node tests\native.test.cjs
node tests\player.test.cjs
```

`BetterBili.TestHost.exe` 也可以验证任意外部 `.bplugin` 包：

```powershell
& .\native\bin\BetterBili.TestHost.exe .\packages\quick-replay-1.0.0.bplugin b181ad5b4c630325afb8c70bc6af026ae06d24aee74492cc5e715f5aa8266877
```

第二个参数是规范化包内容的 SHA-256。重新打包后，应以命令输出的摘要为准。
