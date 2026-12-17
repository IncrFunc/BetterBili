let seconds = 5

plugin.onConfig(config => {
  seconds = Number(config.seconds) || 5
})

plugin.onLoad(async () => {
  seconds = Number(plugin.getConfig('seconds', 5)) || 5
  await bili.ui.addButton(`回退 ${seconds} 秒`, () => bili.player.seekBy(-seconds))
  await bili.hotkey.register('Alt+KeyR', () => bili.player.seekBy(-seconds))
})
