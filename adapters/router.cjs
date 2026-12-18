'use strict'

// Installed in the client's main world. The page is a real child of the
// client's /page route, so its layout, header search, history and native
// navigation are owned by the client's Vue Router.
module.exports = async function nativeRoute(h) {
  if (location.origin + location.pathname !== 'https://bilipc.bilibili.com/index.html') return false
  if (window.__betterBiliNativeRouteInstalled) return true

  async function clientRouter() {
    const deadline = Date.now() + 15000
    while (Date.now() < deadline) {
      const container = document.querySelector('#app')
      const router = container?.__vue_app__?.config?.globalProperties?.$router
      if (router && typeof router.addRoute === 'function') return router
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    throw Error('未找到客户端路由')
  }

  const page = {
    name: 'BetterBiliPage',
    render() {
      return h('div', {
        class: 'betterbili-native-page',
        'data-betterbili-page': '',
        style: { width:'100%', height:'100%', minHeight:'0' }
      })
    }
  }

  const name = 'BetterBili'
  let router, opening = false
  async function open() {
    if (opening) return
    opening = true
    try {
      router = await clientRouter()
      if (!router.hasRoute(name)) {
        const parent = router.getRoutes().find(route => route.path === '/page')
        if (!parent?.name) throw Error('未找到客户端页面路由')
        router.addRoute(parent.name, { name, path: 'betterbili', component: page })
      }
      if (router.currentRoute.value.name !== name) await router.push({ name })
    } catch (error) {
      console.error('BetterBili 插件页面打开失败', error)
      document.dispatchEvent(new Event('betterbili-native-error'))
    } finally {
      opening = false
    }
  }
  const back = () => {
    if (router?.currentRoute.value.name === name) router.back()
  }
  document.addEventListener('betterbili-native-open', open)
  document.addEventListener('betterbili-native-back', back)
  window.__betterBiliNativeRouteInstalled = true

  // A reload restores the hash before plugins are available. Re-enter the
  // newly registered route so the native page is visible after that reload.
  if (location.hash.startsWith('#/page/betterbili')) open()
  return true
}
