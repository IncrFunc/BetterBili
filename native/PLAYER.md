# Core 1.0.1 播放器计算接口

适用于时长已知的点播媒体。Core 保留 ABI 2，SDK 为 1.0.1。宿主获取媒体数据并执行播放操作，C++ 负责时间区间计算。接口不保留窗口状态，不访问播放器或系统音量。

## N-API

```js
const stats = core.playerAnalyze(JSON.stringify({
  time: 20, duration: 80, speed: 2, seekBy: -5,
  buffered: [{start: 10, end: 35}, {start: 40, end: 60}],
  played: [{start: 0, end: 10}, {start: 5, end: 15}]
}))
```

| 字段 | 示例值 | 含义 |
|---|---:|---|
| progress | 0.25 | 当前进度比例 |
| remainingSeconds | 60 | 剩余媒体秒数 |
| remainingAtSpeed | 30 | 按当前速度预计剩余秒数，不含暂停及缓冲 |
| bufferedSeconds | 45 | 缓冲区间合并后的总秒数 |
| bufferedAhead | 15 | 当前位置到下一个缓冲断点的媒体秒数 |
| playedSeconds | 15 | 实际播放区间去重后的媒体秒数，不等于观看耗时 |
| playedFraction | 0.1875 | 已播范围占比 |
| seekTarget | 15 | 限制在视频范围内的目标秒数，只在传入 seekBy 时返回 |

时间单位为秒。time 必须在 0 到 duration 之间，duration 和 speed 必须为正数。speed 默认为 1。buffered 和 played 默认空数组，各最多 4096 项，越界区间裁剪到视频范围，反向区间报错。输入 JSON 最大 512 KiB。无效输入抛出 TypeError。

## C 接口与自测

SDK 的 `bili.player.getStats()` 和五个统计查询使用同一计算接口，详见 [SDK](../sdk/README.md)。执行 `node tests/native.test.cjs` 可验证发布 DLL 的原生计算接口，执行 `node tests/player.test.cjs` 可在浏览器中验证播放器运行时、Worker 和播放控制。

见 [core.h](core.h) 的 `bb_player_analyze` 和 `bb_player_seek_by`。结果写入调用方传入的结构或数值，失败时保持原值。无共享会话数据，可分别处理不同视频。

在根目录运行 `node tests/native.test.cjs` 检查原生接口。安装 Playwright 和 Edge 后运行 `node tests/player.test.cjs`，以无声 WebM 的真实播放数据检查播放事件、跳转、音量和 Worker 清理。
