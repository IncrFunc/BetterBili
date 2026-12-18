'use strict'
const assert = require('node:assert/strict')
const { chromium } = require('playwright')

async function main() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  try {
    const page = await browser.newPage()
    await page.route('**/*', route => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><body></body>'
    }))
    await page.goto('https://player.test/')
    const controls = require('../sdk/controls.cjs')
    assert.doesNotMatch(controls.toString(), /bpx-/)
    await page.evaluate(`(() => {
      window.ui = (${controls})((${require('../adapters/player.cjs')})().menu)
      window.choices = []
      window.handle = ui.mount({
        target: 'playbackrate',
        columns: 3,
        options: [
          { id: '0.5', label: '0.5x' },
          { id: '1', label: '1x', selected: true },
          { id: '1.5', label: '1.5x' },
          { id: '2', label: '2x' },
          { id: '4', label: '4x' },
          { id: 'custom', label: '自定倍速' }
        ]
      }, id => choices.push(id))
    })()`)

    await page.evaluate(() => {
      document.body.innerHTML = '<div class="bpx-player-ctrl-playbackrate bpx-state-show">' +
        '<div class="bpx-player-ctrl-playbackrate-result">1.0</div>' +
        '<ul class="bpx-player-ctrl-playbackrate-menu"><li data-value="1">1x</li></ul></div>'
      document.querySelector('.bpx-player-ctrl-playbackrate')
        .dispatchEvent(new Event('pointerover', { bubbles: true }))
    })
    const menu = page.locator('.bpx-player-ctrl-playbackrate-menu')
    await page.waitForFunction(() => document.querySelectorAll('.bpx-player-ctrl-playbackrate-menu li').length === 6)
    assert.deepEqual(await menu.locator('li').allTextContents(), [
      '0.5x', '1x', '1.5x', '2x', '4x', '自定倍速'
    ])
    assert.equal(await menu.evaluate(node => getComputedStyle(node).display), 'grid')
    await menu.locator('li[data-value="2"]').click()
    assert.deepEqual(await page.evaluate(() => choices), ['2'])

    await page.evaluate(() => {
      const menu = document.querySelector('.bpx-player-ctrl-playbackrate-menu')
      const item = document.createElement('li')
      item.dataset.value = '1'
      item.textContent = '1x'
      menu.replaceChildren(item)
      menu.dispatchEvent(new Event('pointerover', { bubbles: true }))
    })
    await page.waitForFunction(() => document.querySelectorAll('.bpx-player-ctrl-playbackrate-menu li').length === 6)
    await page.evaluate(() => {
      handle.update([{ id: 'custom', label: '自定 1.25x', selected: true }])
    })
    assert.deepEqual(await menu.locator('li').allTextContents(), ['自定 1.25x'])
    await page.evaluate(() => handle.dispose())
    assert.deepEqual(await menu.locator('li').allTextContents(), ['1x'])
    assert.equal(await menu.getAttribute('data-betterbili'), null)
    console.log('PASS controls: late menu discovery, rerender recovery, update and cleanup')
  } finally {
    await browser.close()
  }
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
