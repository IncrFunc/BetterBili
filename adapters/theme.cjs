'use strict'

module.exports = function detectTheme() {
  const root = document.documentElement
  const body = document.body
  if (root.classList.contains('bili_dark') || body?.classList.contains('bili_dark')) return 'dark'
  const explicit = [root.dataset.theme, body?.dataset.theme, root.className, body?.className]
    .filter(Boolean).join(' ').toLowerCase()
  if (/\b(?:dark|night)\b/.test(explicit)) return 'dark'
  if (/\b(?:light|day)\b/.test(explicit)) return 'light'
  for (const node of [document.querySelector('.app_layout'), document.querySelector('.app_container'), body]) {
    if (!node) continue
    const value = getComputedStyle(node).backgroundColor
    const match = /rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?\)/.exec(value)
    if (!match || match[4] !== undefined && Number(match[4]) < .25) continue
    const luminance = .2126 * Number(match[1]) + .7152 * Number(match[2]) + .0722 * Number(match[3])
    return luminance < 128 ? 'dark' : 'light'
  }
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}
