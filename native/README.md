# BetterBili.Core 1.0.2

`BetterBili.Core.dll` 是 Windows x64 的 C++20 原生核心，版本 `1.0.2`，SDK `1.0.2`，ABI `2`。它不内嵌 QuickJS 或 WebView2。插件脚本由客户端 Electron 的 Chromium/V8 执行，Core 负责原生校验、状态、播放计算和内嵌框架资源。

## 发布产物

- `release/BetterBili.Core.dll` 是唯一发布文件。
- `artifacts/BetterBili.Core.dll.sha256` 保存发布文件校验值。
- `native/bin/` 保存构建中间产物和 `BetterBili.TestHost.exe`。
- `release/` 会在每次构建后清理为只包含 Core DLL。

Core 内嵌 20 项资源，详见 [资源清单](../docs/resource-manifest.json)。资源不包含示例插件、`.bplugin`、主题插件、自定义插件页面或外部桥接脚本。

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

`buildInfo()` 返回 `{version, sdkVersion, abi, clientVersion, resourceCount}`。`resourceNames()` 当前返回 20 项名称。`verifyResources()` 会重新计算每项内嵌资源的 SHA-256。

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

1. 运行 `gen-resources.cjs`，生成资源头文件、版本信息和 `docs/resource-manifest.json`。
2. 编译 `core.cpp`、`player.cpp`、`package.cpp`、`state.cpp`、`resources.cpp`、`napi_addon.cpp`、`json.cpp` 和 `util.cpp`。
3. 生成 DLL 和 `BetterBili.TestHost.exe`。
4. 清理 `release/`，复制唯一 DLL，并写入 SHA-256。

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
