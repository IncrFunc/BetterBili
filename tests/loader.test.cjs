'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')

const root = path.resolve(__dirname, '..')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'betterbili-player-loader-'))

function page(url) {
  const listeners = new Map()
  const scripts = []
  const responses = []
  return {
    scripts,
    responses,
    getURL: () => url,
    isDestroyed: () => false,
    once(name, callback) {
      listeners.set(name, callback)
    },
    on() {},
    executeJavaScriptInIsolatedWorld(world, items) {
      assert([1227, 1228].includes(world), 'unexpected isolated world')
      scripts.push(...items.map(item => item.code))
      const code = items[0].code
      if (world === 1227 && code.startsWith('window.betterBiliNext(') && responses.length)
        return Promise.resolve(responses.shift())
      return Promise.resolve()
    }
  }
}

async function waitFor(check, message) {
  for (let index = 0; index < 100; index++) {
    if (check()) return
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  throw Error(message)
}

async function main() {
  try {
    const addon = { exports: {} }
    process.dlopen(addon, path.join(root, 'release', 'BetterBili.Core.dll'))
    const core = addon.exports
    globalThis.__betterBiliCore = core

    const platformFactory = require('../framework/platform.cjs')
    const platform = platformFactory(temp)
    const pkg = platform.folder(path.join(root, 'examples', 'quick-replay'))
    fs.mkdirSync(path.join(temp, 'packages'), { recursive: true })
    fs.writeFileSync(
      path.join(temp, 'packages', `${pkg.manifest.slug}-${pkg.manifest.version}.bplugin`),
      JSON.stringify(pkg)
    )
    platform.change({ action: 'install', slug: pkg.manifest.slug, hash: pkg.sha256 })

    const mainPage = page('https://bilipc.bilibili.com/index.html')
    const playerPage = page('https://bilipc.bilibili.com/player.html')
    mainPage.responses.push(
      { type: 'market-request', id: 1, payload: { action: 'openExternal', url: 'https://github.com/IncrFunc/BetterBili' } },
      null
    )
    const created = []
    const opened = []
    const electron = {
      app: {
        on(name, callback) {
          if (name === 'web-contents-created') created.push(callback)
        },
        whenReady: () => Promise.resolve()
      },
      webContents: {
        getAllWebContents: () => [mainPage, playerPage]
      },
      shell: {
        openExternal(url) {
          opened.push(url)
          return Promise.resolve()
        }
      }
    }
    const loader = require('../framework/loader.cjs')
    const { storage } = require('../framework/catalog.cjs')
    const sidebar = require('../framework/sidebar.cjs')
    const embeddedRuntime = loader.runtimeCode(name => core.resource('sdk/' + name + '.cjs'))
    assert.doesNotThrow(() => new vm.Script('(' + embeddedRuntime + ')'))

    assert.equal(loader.attach(
      electron,
      [],
      embeddedRuntime,
      'https://bilipc.bilibili.com/player.html',
      storage,
      core.marketHtml(),
      sidebar.toString(),
      platformFactory,
      loader.application,
      { core, root: temp, log() {} }
    ), true)

    await waitFor(
      () => mainPage.scripts.length &&
        playerPage.scripts.some(code => code.includes('quick-replay')),
      '页面注入未完成'
    )
    const mainCode = mainPage.scripts.filter(code => !code.startsWith('window.betterBiliNext(')).join('\n')
    const playerCode = playerPage.scripts.join('\n')
    assert.match(mainCode, /betterbili-market-nav/)
    assert.doesNotMatch(mainCode, /__betterBiliRuntime\.apply/)
    assert.doesNotMatch(mainCode, /quick-replay/)
    assert.match(playerCode, /__betterBiliRuntime\.apply/)
    assert.match(playerCode, /quick-replay/)
    assert.doesNotMatch(playerCode, /betterbili-market-nav/)
    assert.deepEqual(opened, ['https://github.com/IncrFunc/BetterBili'])

    console.log('PASS loader: market is main-window only and player plugins run only in the player')
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
