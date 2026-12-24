const { player, ui } = bili
const presets = [0.5, 1, 1.5, 2, 4]
const target = 'playbackrate'
const min = 0.01
const max = 16
const step = 0.01

let selected = 1
let savedCustom = 1.25
let editor = false
let videoEpoch = 0
let slowClock = null

function options() {
  const isCustom = !presets.includes(selected)
  return [
    ...presets.map(rate => ({
      id: String(rate),
      label: rate + '×',
      selected: rate === selected
    })),
    {
      id: 'custom',
      label: isCustom ? '自定 ' + Number(selected.toFixed(2)) + '×' : '自定倍速',
      selected: isCustom
    }
  ]
}

async function refresh(rate) {
  if (rate === selected) return
  selected = rate
  await ui.updateMenu(target, options())
}

function stopSlowClock() {
  if (slowClock) clearInterval(slowClock.timer)
  slowClock = null
}

async function useSlowClock(rate) {
  const token = await player.holdClock(rate)
  const state = { last: performance.now(), busy: false }
  slowClock = state
  state.timer = setInterval(async () => {
    if (state.busy) return
    state.busy = true
    const now = performance.now()
    const delta = (now - state.last) * rate / 1000
    state.last = now
    try {
      const active = await player.stepClock(token, delta)
      if (!active && slowClock === state) stopSlowClock()
    } finally {
      state.busy = false
    }
  }, Math.min(500, Math.round(12 / rate)))
}

async function choose(id) {
  if (editor) return
  const epoch = videoEpoch
  let rate = Number(id)
  if (id === 'custom') {
    editor = true
    try {
      rate = await ui.numberInput({
        title: '自定义倍速',
        min,
        max,
        step,
        value: presets.includes(selected) ? savedCustom : Number(selected.toFixed(2)),
        hint: '支持 0.01 到 16，最多两位小数',
        notice: { below: 0.07, text: '极慢速会使用平滑步进播放' }
      })
    } finally {
      editor = false
    }
  }
  if (epoch !== videoEpoch || rate === null) return
  if (!Number.isFinite(rate) || rate < min || rate > max || +rate.toFixed(2) !== rate) return
  await enqueue(async () => {
    if (epoch !== videoEpoch) return
    await applyRate(rate)
    preferred = rate
    await plugin.setConfig('rate', rate)
    if (id === 'custom') await plugin.setConfig('custom', rate)
  })
}

// A client reset or temporary acceleration can change selected, never preferred.
let preferred = 1
let pending = Promise.resolve()
let firstPlay = true
let retry
function enqueue(task) {
  pending = pending.then(task).catch(error => ui.toast('倍速设置失败：' + error.message))
  return pending
}

async function applyRate(rate) {
  try {
    await player.setSpeed(rate)
    stopSlowClock()
  } catch (error) {
    if (rate >= 0.07 || !String(error).includes('NotSupportedError')) throw error
    stopSlowClock()
    await useSlowClock(rate)
  }
  await refresh(rate)
}

function restore() {
  const epoch = videoEpoch
  return enqueue(async () => {
    let actual
    try { actual = await player.getSpeed() }
    catch { return } // The player may not have mounted yet.
    if (epoch !== videoEpoch) return
    if (actual !== preferred) await applyRate(preferred)
    else await refresh(actual)
  })
}

function startVideo() {
  clearTimeout(retry)
  // Some players initialize their own speed after metadata or first play.
  retry = setTimeout(restore, 450)
  return restore()
}

plugin.onConfig(config => {
  const value = Number(config.custom)
  if (Number.isFinite(value) && value >= min && value <= max) savedCustom = value
})

plugin.onLoad(async () => {
  const rate = Number(plugin.getConfig('rate', 1))
  if (Number.isFinite(rate) && rate >= min && rate <= max) preferred = rate
  await ui.menu({ target, columns: 3, options: options() }, choose)
  await player.on('ratechange', state => refresh(state.speed))
  await player.on('play', () => {
    if (slowClock) slowClock.last = performance.now()
    if (!firstPlay) return
    firstPlay = false
    return startVideo()
  })
  await player.on('videoChanged', () => {
    videoEpoch++
    firstPlay = true
    return startVideo()
  })
  await startVideo()
})

plugin.onUnload(() => {
  clearTimeout(retry)
  stopSlowClock()
})
