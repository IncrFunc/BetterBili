'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require('playwright')

async function main() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 760 } })
    await page.route('https://bilipc.bilibili.com/index.html', route => route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><body style="margin:0">
        <aside class="app_sidebar" style="position:fixed;left:0;top:0;width:72px;height:100vh;z-index:2">
          <ul class="app_sidebar--pages-wrap" style="list-style:none;padding:0;margin:0">
            <li class="pages-item other"><button class="router-link">首页</button></li>
          </ul>
        </aside>
        <div class="app_header" style="position:fixed;left:72px;top:0;right:0;height:56px;background:#fff;z-index:2">
          <button class="theme-toggle">切换主题</button>
        </div>
        <div class="app_layout--content" style="position:fixed;left:72px;top:56px;right:0;bottom:0">
          <div class="app_container" style="width:100%;height:100%">客户端内容</div>
        </div>
        <canvas class="theme-transition-canvas" style="position:fixed;inset:0;z-index:9000;pointer-events:none"></canvas>
        <script>
          document.querySelector('.theme-toggle').onclick=()=>{
            document.documentElement.classList.toggle('bili_dark')
          }
        </script></body>`
    }))
    await page.goto('https://bilipc.bilibili.com/index.html')
    const html = fs.readFileSync(path.resolve(__dirname, '../market.html'), 'utf8')
    const sidebar = require('../framework/sidebar.cjs')
    await page.evaluate(`(${sidebar})(${JSON.stringify(html)},false)`)
    await page.locator('#betterbili-market-nav button').click()
    const frame = page.locator('#betterbili-market-frame')
    await frame.waitFor()
    assert.deepEqual(await page.evaluate(() => {
      const box = node => {
        const rect = node.getBoundingClientRect()
        return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
      }
      return {
        frame: box(document.querySelector('#betterbili-market-frame')),
        host: box(document.querySelector('.app_container')),
        sidebar: document.elementFromPoint(20, 80).closest('.app_sidebar') !== null,
        header: document.elementFromPoint(90, 20).closest('.app_header') !== null
      }
    }), {
      frame: { left: 72, top: 56, width: 1028, height: 704 },
      host: { left: 72, top: 56, width: 1028, height: 704 },
      sidebar: true,
      header: true
    })

    await page.evaluate(() => {
      const content = document.querySelector('.app_layout--content')
      content.innerHTML = '<div class="app_container" style="width:100%;height:100%">重新渲染后的客户端内容</div>'
      dispatchEvent(new HashChangeEvent('hashchange'))
      dispatchEvent(new PopStateEvent('popstate'))
    })
    assert.equal(await frame.count(), 1)

    await page.locator('.theme-toggle').click()
    await page.frameLocator('#betterbili-market-frame').locator('html[data-theme=dark]').waitFor()
    assert.equal(await frame.count(), 1)
    assert.equal(await frame.evaluate(node => getComputedStyle(node).zIndex), '8999')
    assert.equal(await page.locator('.theme-transition-canvas').evaluate(node => getComputedStyle(node).zIndex), '9000')
    assert.equal(await page.frameLocator('#betterbili-market-frame').locator('body').evaluate(node => getComputedStyle(node).transitionDuration), '0s')
    await page.locator('.theme-toggle').click()
    await page.frameLocator('#betterbili-market-frame').locator('html[data-theme=light]').waitFor()
    assert.equal(await frame.count(), 1)

    await page.evaluate(() => {
      document.querySelector('.app_layout--content').style.right = '60px'
    })
    await page.waitForFunction(() =>
      Math.abs(document.querySelector('#betterbili-market-frame').getBoundingClientRect().width - 968) < 0.5
    )

    await page.frameLocator('#betterbili-market-frame').locator('#back').click()
    await frame.waitFor({ state: 'detached' })
    await page.locator('.theme-toggle').click()
    await page.locator('.app_sidebar .other button').click()
    await page.locator('#betterbili-market-nav button').click()
    await frame.waitFor()
    assert.match(await frame.getAttribute('srcdoc'), /<html[^>]*data-theme="dark"/)
    await page.frameLocator('#betterbili-market-frame').locator('html[data-theme=dark]').waitFor()
    assert.equal(await frame.evaluate(node => getComputedStyle(node).visibility), 'visible')
    console.log('PASS sidebar: market fits the client content area, keeps native navigation and survives rerender/theme changes')
  } finally {
    await browser.close()
  }
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
