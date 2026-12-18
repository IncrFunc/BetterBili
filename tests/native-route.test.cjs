'use strict'
const assert = require('node:assert/strict')
const { chromium } = require('playwright')

async function main() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  try {
    const page = await browser.newPage()
    await page.route('https://bilipc.bilibili.com/index.html', route => route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><div id="app"></div><div id="route-root"></div>
        <script>
          const routes=[{name:'Page',path:'/page'},{name:'Home',path:'/page/home'}]
          window.__router={
            routes,
            added:[],
            pushes:[],
            backs:0,
            currentRoute:{value:{name:'Home'}},
            getRoutes(){return routes},
            hasRoute(name){return routes.some(route=>route.name===name)},
            addRoute(parent,record){this.added.push({parent,record});routes.push(record);return()=>{}},
            push(target){this.pushes.push(target);this.currentRoute.value={name:target.name};return Promise.resolve()},
            back(){this.backs++}
          }
          document.querySelector('#app').__vue_app__={config:{globalProperties:{$router:window.__router}}}
        </script>`
    }))
    await page.goto('https://bilipc.bilibili.com/index.html')
    const native = require('../adapters/router.cjs')
    assert.equal(await page.evaluate(`(${native})((tag,props)=>({tag,props}))`), true)
    const result = await page.evaluate(async () => {
      const open = async () => {
        document.dispatchEvent(new Event('betterbili-native-open'))
        await new Promise(resolve => setTimeout(resolve, 0))
      }
      const parent = window.__router.routes.shift()
      let failed = false
      document.addEventListener('betterbili-native-error', () => { failed = true })
      await open()
      if (!failed) throw Error('Expected missing parent to be reported')
      window.__router.routes.unshift(parent)
      await open()
      const added = window.__router.added[0]
      const component = added.record.component
      const rendered = component.render()
      await open()
      document.dispatchEvent(new Event('betterbili-native-back'))
      return {
        parent: added.parent,
        name: added.record.name,
        path: added.record.path,
        rendered,
        pushes: window.__router.pushes,
        backs: window.__router.backs,
        installed: window.__betterBiliNativeRouteInstalled
      }
    })
    assert.equal(result.parent, 'Page')
    assert.equal(result.name, 'BetterBili')
    assert.equal(result.path, 'betterbili')
    assert.equal(result.rendered.tag,'div')
    assert.equal(result.rendered.props.class,'betterbili-native-page')
    assert.equal(result.rendered.props['data-betterbili-page'],'')
    assert.deepEqual(result.pushes, [{ name: 'BetterBili' }])
    assert.equal(result.backs, 1)
    assert.equal(result.installed, true)
    console.log('PASS native route: market page is registered as a client route and uses native navigation history')
  } finally {
    await browser.close()
  }
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
