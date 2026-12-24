'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require('playwright')

async function main() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 720, height: 480 } })
    const video = fs.readFileSync(path.resolve(__dirname, 'fixtures/silent.webm'), 'base64')
    await page.route('**/*', route => route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><body>
        <video muted style="width:160px" src="data:video/webm;base64,${video}"></video>
        <div id="player"></div></body>`
    }))
    await page.goto('https://bilipc.bilibili.com/player.html')
    await page.waitForFunction(() => Number.isFinite(document.querySelector('video').duration))

    const loader = require('../framework/loader.cjs')
    const platform = require('../platform/manager.cjs')(path.resolve(__dirname, '..'))
    const pkg = platform.folder(path.resolve(__dirname, '../examples/speed-plus'))
    assert.equal(platform.unpack(fs.readFileSync(path.resolve(__dirname, '../packages/speed-plus-1.0.1.bplugin'), 'utf8')).sha256,pkg.sha256)
    page.setDefaultTimeout(5000)
    const embeddedRuntime = loader.runtimeCode()
    await page.evaluate(
      `(${embeddedRuntime})(location.href);` +
      loader.application([{ ...pkg, config: { custom: 1.25 } }])
    )

    // Bilibili creates the player controls after plugins start.
    await page.evaluate(() => {
      document.querySelector('#player').innerHTML =
        '<div class="bpx-player-container"><div class="bpx-player-ctrl-playbackrate">' +
        '<div class="bpx-player-ctrl-playbackrate-result">1.0</div>' +
        '<ul class="bpx-player-ctrl-playbackrate-menu"><li data-value="1">1.0</li></ul>' +
        '</div></div>'
      document.querySelector('.bpx-player-ctrl-playbackrate')
        .dispatchEvent(new Event('pointerover', { bubbles: true }))
    })
    const items = page.locator('.bpx-player-ctrl-playbackrate-menu li')
    await page.waitForFunction(() => document.querySelectorAll('.bpx-player-ctrl-playbackrate-menu li').length === 6)
    assert.deepEqual(await items.allTextContents(), ['0.5×', '1×', '1.5×', '2×', '4×', '自定倍速'])

    await page.locator('li[data-value="2"]').click()
    await page.waitForFunction(() => document.querySelector('video').playbackRate === 2)
    assert.equal(await page.locator('.bpx-player-ctrl-playbackrate-result').innerText(), '2.0')

    async function nextRate() {
      return page.evaluate(async () => {
        for (;;) {
          const message = await window.__betterBiliRuntime.next()
          if (message.type === 'config') return message.value
          if (message.type === 'failure') throw Error(JSON.stringify(message.value))
        }
      })
    }
    const preset = await nextRate()
    assert.equal(preset.rate, 2)
    const switchVideo = async rate => {
      await page.locator('video').evaluate(node => {
        node.playbackRate = 1
        node.load()
      })
      await page.waitForFunction(speed => document.querySelector('video').playbackRate === speed,rate)
    }
    await switchVideo(2)
    const custom = page.locator('li[data-value="custom"]')
    await custom.click()
    const input = page.locator('dialog.bb-number-dialog input')
    for (const invalid of ['0.009', '16.01', '1.333']) {
      await input.fill(invalid)
      await input.press('Enter')
      assert.equal(await input.isVisible(), true)
      assert.equal(await page.locator('video').evaluate(node => node.playbackRate), 2)
    }
    await input.fill('1.75')
    await input.press('Enter')
    await page.locator('dialog.bb-number-dialog').waitFor({ state: 'detached' })
    await page.waitForFunction(() => document.querySelector('video').playbackRate === 1.75)
    await page.locator('li[data-value="custom"]', { hasText: '自定 1.75×' }).waitFor()

    assert.equal((await nextRate()).rate,1.75)
    const saved = await nextRate()
    assert.deepEqual(saved,{custom:1.75,rate:1.75})
    await switchVideo(1.75)
    await page.evaluate(() => window.__betterBiliRuntime.apply([]))
    await page.locator('video').evaluate(node => { node.playbackRate = 1 })
    await page.evaluate(loader.application([{ ...pkg, config: saved }]))
    await page.waitForFunction(() => document.querySelector('video').playbackRate === 1.75)
    await page.locator('li[data-value="custom"]').click()
    await input.fill('0.01')
    await input.press('Enter')
    await page.locator('dialog.bb-number-dialog').waitFor({ state: 'detached' })
    await page.waitForFunction(() => document.querySelector('video').playbackRate === 0)
    assert.equal(await page.locator('.bpx-player-ctrl-playbackrate-result').innerText(), '0.01')
    await page.locator('video').evaluate(node => node.play())
    const start = await page.locator('video').evaluate(node => node.currentTime)
    await page.waitForTimeout(1250)
    const delta = await page.locator('video').evaluate(node => node.currentTime) - start
    assert(delta > 0.002 && delta < 0.04, '0.01x clock advanced by ' + delta)

    await page.evaluate(() => window.__betterBiliRuntime.apply([]))
    await page.waitForFunction(() => document.querySelector('video').playbackRate === 1.75)
    assert.equal(await page.locator('.bpx-player-ctrl-playbackrate-result').innerText(), '1.75')
    console.log('PASS speed-plus: speed persistence, new video, worker restart, presets, custom 0.01-16, clock fallback and cleanup')
  } finally {
    await browser.close()
  }
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
