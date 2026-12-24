const {home, video, data, ui} = bili
const entry = {
  label: '回溯',
  tooltip: '回溯推荐',
  animation: {
    keyframes: [{ rotate: '0deg' }, { rotate: '-720deg' }],
    duration: 500,
    easing: 'ease-in-out'
  },
  position: 'above-refresh',
  icon: 'M3 5v5h5 M3.5 10a8.5 8.5 0 1 1 1.5 7 M12 7v5l3 2',
  iconOnly: true
}
const limit = 3
const key = 'batches'
let latest = [], history = [], cursor = -1, release
let persistent = false, saving = Promise.resolve()

function unique(items) {
  const ids = new Set()
  return items.filter(item => {
    if (!/^BV[a-zA-Z0-9]{10}$/.test(item?.bvid) || ids.has(item.bvid)) return false
    ids.add(item.bvid)
    return true
  })
}

function sameBatch(a, b) {
  return a.length === b.length && a.every((item, i) => item.bvid === b[i].bvid)
}

function persist() {
  if (!persistent) return
  const batches = history.slice()
  // Limit only the saved copy to the SDK's one MiB per value.
  while (new TextEncoder().encode(JSON.stringify(batches)).length > 1000000) {
    const longest = batches.reduce((a, b) => a.length > b.length ? a : b)
    batches[batches.indexOf(longest)] = longest.slice(0, Math.floor(longest.length * .8))
  }
  saving = saving.then(() => data.set(key, batches)).catch(() => ui.toast('未能保存回溯记录，本次仍可查看'))
}

function record(items) {
  const next = unique(items)
  if (!next.length) return
  if (latest.length && !latest.every((item, i) => item.bvid === next[i]?.bvid)) {
    // Ignore partial renders, reordering and removal of individual cards.
    const previousIds = new Set(latest.map(item => item.bvid))
    if (next.every(item => previousIds.has(item.bvid))) return
    history = [latest, ...history.filter(batch => !sameBatch(batch, latest) && !sameBatch(batch, next))].slice(0, limit)
    persist()
  }
  latest = next
}

let switching = false
async function display(index) {
  if (switching) return
  if (!history.length) return ui.toast('还没有历史推荐，刷新首页后再来看看')
  if (!history[index]) return
  switching = true
  try {
    const model = {items: history[index], index, count: history.length}
    if (release) await ui.updateView(model)
    else release = await ui.openView({title:'历史推荐', data:model}, async event => {
      if (event.closed) {
        const cleanup = release
        cursor = -1
        release = null
        await cleanup?.()
        return
      }
      const message = event.message
      if (message === 'older') return display(cursor + 1)
      if (message === 'newer') return display(cursor - 1)
      if (!history[cursor]?.some(item => item.bvid === message)) return
      try { await video.open(message) }
      catch { await ui.toast('视频暂时无法打开') }
    })
    cursor = index
  } catch { await ui.toast('请回到首页推荐后重试') }
  finally { switching = false }
}

plugin.onLoad(async () => {
  persistent = plugin.getConfig('persist', false)
  if (persistent) {
    try {
      const saved = await data.get(key, [])
      history = saved.filter(Array.isArray).slice(0, limit).map(unique).filter(batch => batch.length)
    } catch { await ui.toast('历史记录读取失败，将从本次开始记录') }
  } else await data.remove(key)
  await home.onRefresh(record)
  await home.addButton(entry, () => display(0))
})

plugin.onConfig(async ({persist: enabled}) => {
  if (enabled === persistent) return
  persistent = enabled
  if (enabled) persist()
  else { await saving; await data.remove(key) }
})
