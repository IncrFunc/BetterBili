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
  const mainScripts = []
  const responses = []
  return {
    scripts,
    mainScripts,
    responses,
    getURL: () => url,
    isDestroyed: () => false,
    once(name, callback) {
      listeners.set(name, callback)
    },
    on() {},
    executeJavaScript(code) {
      mainScripts.push(code)
      return Promise.resolve()
    },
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

    const platformFactory = require('../platform/manager.cjs')
    const platform = platformFactory(temp, core)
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
    const entry = {exports:{}}
    vm.runInThisContext('(function(module){'+core.resource('framework/bootstrap.cjs')+'\n})')(entry)
    const result = entry.exports(core, {
      electron, vm, root: temp, argv: [],
      require(id) {
        assert(require('node:module').isBuiltin(id), 'Unexpected external module: '+id)
        return require(id)
      }
    })
    assert.equal(result.ok, true)
    assert.equal(result.resources, core.resourceNames().length)

    await waitFor(
      () => mainPage.scripts.length &&
        playerPage.scripts.some(code => code.includes('quick-replay')),
      '页面注入未完成'
    )
    const mainCode = [...mainPage.mainScripts, ...mainPage.scripts.filter(code => !code.startsWith('window.betterBiliNext('))].join('\\n')
    const playerCode = playerPage.scripts.join('\n')
    for (const code of [...mainPage.scripts,...mainPage.mainScripts,...playerPage.scripts]) new vm.Script(code)
    assert.match(mainCode, /betterbili-native-page/)
    assert.match(mainCode, /betterbili-market-nav/)
    assert.doesNotMatch(mainCode, /__betterBiliRuntime\.apply/)
    assert.doesNotMatch(mainCode, /quick-replay/)
    assert.match(playerCode, /__betterBiliRuntime\.apply/)
    assert.match(playerCode, /quick-replay/)
    assert.doesNotMatch(playerCode, /betterbili-market-nav/)
    assert.deepEqual(opened, ['https://github.com/IncrFunc/BetterBili'])

    const delayed = page('https://bilipc.bilibili.com/index.html')
    delayed.executeJavaScript = async () => { throw Error('route unavailable') }
    electron.webContents.getAllWebContents = () => [delayed]
    loader.start({electron, core, root: temp})
    await waitFor(() => delayed.scripts.some(code => code.includes('betterbili-market-nav')),
      'Route failure blocked sidebar')

    console.log('PASS loader: market is main-window only and player plugins run only in the player')
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
