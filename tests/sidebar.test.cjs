'use strict'
const assert = require('node:assert/strict')
const { chromium } = require('playwright')

async function main() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 760 } })
    await page.route('https://bilipc.bilibili.com/index.html', route => route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><body style="margin:0">
        <aside class="app_sidebar" style="position:fixed;left:0;top:0;width:72px;height:100vh;z-index:2">
          <ul class="app_sidebar--pages-wrap" style="list-style:none;padding:0;margin:0">
            <li class="pages-item other"><button class="router-link">首页</button></li>
          </ul>
          <ul class="app_sidebar--settings" style="list-style:none;padding:0;margin:8px 0 0">
            <li class="settings-item space"><button class="avatar">头像</button></li>
            <li class="settings-item"><button id="native-settings">设置</button></li>
            <li class="settings-item more"><button id="native-more">更多</button></li>
          </ul>
        </aside>
        <div class="app_header" style="position:fixed;left:72px;top:0;right:0;height:56px;background:#fff;z-index:2">
          <div class="app_header--right-search"><input value="保留搜索"></div>
          <button class="theme-toggle">切换主题</button>
        </div>
        <div class="app_layout--content" style="position:fixed;left:72px;top:56px;right:0;bottom:0">
          <div id="app" class="app_container" style="position:relative;width:100%;height:100%"></div>
        </div>
        <canvas class="theme-transition-canvas" style="position:fixed;inset:0;z-index:9000;pointer-events:none"></canvas>
      </body>`
    }))
    page.setDefaultTimeout(5000)
    const errors=[]
    page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())})
    page.on('pageerror',error=>errors.push(error.message))
    await page.goto('https://bilipc.bilibili.com/index.html#/page/home')
    await page.addScriptTag({path:require.resolve('vue/dist/vue.global.prod.js')})
    await page.addScriptTag({path:require.resolve('vue-router/dist/vue-router.global.prod.js')})
    await page.evaluate(async()=>{
      const {createRouter,createWebHashHistory,RouterView}=VueRouter
      const {createApp,h,KeepAlive}=Vue
      const children=['home','settings','space','more'].map(path=>({
        name:path,path,component:{render:()=>h('div',{class:path+'-page '+(path==='home'?'home_recommends':'app_'+path),style:path==='home'?{opacity:1,transition:'all 0.17s ease-in-out'}:{}},
          path==='home'?[h('nav',{class:'home-category'},'热门 影视')]:path)}
      }))
      const layout={render:()=>h(RouterView,null,{
        default:({Component})=>h(KeepAlive,null,{default:()=>Component})
      })}
      const router=createRouter({history:createWebHashHistory(),routes:[
        {name:'Page',path:'/page',component:layout,children}
      ]})
      createApp({render:()=>h(RouterView)}).use(router).mount('#app')
      await router.isReady()
      for(const [selector,name] of [['.avatar','space'],['#native-settings','settings'],['#native-more','more']]){
        document.querySelector(selector).onclick=()=>router.push({name})
      }
      document.querySelector('.theme-toggle').onclick=()=>document.documentElement.classList.toggle('bili_dark')
      // Keep a test-only reference for assertions inside the closed shadow tree.
      window.entrances=[]
      const attach=Element.prototype.attachShadow
      Element.prototype.attachShadow=function(options){
        const root=attach.call(this,options)
        if(this.matches('.betterbili-native-page'))window.marketRoot=root
        root.addEventListener('transitionrun',event=>{
          if(event.propertyName==='opacity')entrances.push(getComputedStyle(event.target).transitionDuration)
        })
        return root
      }
    })
    const build=require('../market/build.cjs')
    const module={exports:{}}
    require('node:vm').runInThisContext('(function(module){'+build.routeModule()+'})')(module)
    await page.evaluate('('+module.exports+')()')
    await page.evaluate(require('../framework/loader.cjs').marketCode(build(),false))
    const entry=page.locator('#betterbili-market-nav button')
    const host=page.locator('.betterbili-native-page')
    const search=page.locator('.app_header--right-search input')
    await page.locator('.theme-toggle').click()
    await page.evaluate(()=>{
      window.samples=[]
      function sample(){
        const node=document.querySelector('.betterbili-native-page')
        if(node)samples.push([getComputedStyle(node).backgroundColor,
          getComputedStyle(marketRoot.querySelector('.market-root')).backgroundColor])
        if(!samples.length)requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    })
    await page.emulateMedia({reducedMotion:'no-preference'})
    await entry.click()
    await host.waitFor()
    await page.waitForFunction(()=>samples.length && entrances.length===1)
    assert.deepEqual(await page.evaluate(()=>entrances.slice()),['0.17s'])
    await page.waitForFunction(()=>marketRoot.querySelector('.market-root').getAnimations().length===0)
    assert.equal(await page.evaluate(()=>getComputedStyle(marketRoot.querySelector('main')).transform),'none')
    assert.deepEqual(await page.evaluate(()=>samples[0]),['rgb(18, 19, 22)','rgb(18, 19, 22)'])
    assert.equal(await page.locator('iframe,.home-category').count(),0)
    assert.equal(await search.inputValue(),'保留搜索')
    assert.equal(await search.isVisible(),true)
    assert.equal(await host.evaluate(el=>el.shadowRoot),null)
    assert.match(page.url(),/#\/page\/betterbili$/)
    assert.equal(await page.evaluate(()=>marketRoot.querySelector('#cards').textContent.trim()),'正在读取插件…')
    await page.evaluate(()=>{
      window.calls=[]
      async function respond(){
        let response=null
        while(true){
          const msg=await window.betterBiliNext(response)
          if(!msg)return
          calls.push(msg.payload?.action||'read')
          response={value:{catalog:[],installed:{},logs:[],errors:[]}}
        }
      }
      respond()
    })
    await page.waitForFunction(()=>marketRoot.querySelector('.blank'))
    await page.evaluate(()=>marketRoot.querySelector('#github').click())
    await page.waitForFunction(()=>calls.includes('openExternal'))
    for(const theme of ['light','dark']){
      await page.locator('.theme-toggle').click()
      await page.waitForFunction(value=>marketRoot.host.dataset.theme===value,theme)
      assert.equal(await host.evaluate(el=>getComputedStyle(el).colorScheme),theme)
    }
    assert.equal(await page.evaluate(()=>entrances.length),1)
    await page.evaluate(()=>marketRoot.querySelector('#back').click())
    await page.locator('.home-category').waitFor()
    for(const [selector,name] of [['#native-settings','settings'],['.avatar','space'],['#native-more','more']]){
      await entry.click()
      await host.waitFor()
      await page.waitForFunction(()=>marketRoot.querySelector('.blank'))
      if(name==='settings'){
        await page.waitForFunction(()=>entrances.length===2)
      }else if(name==='space'){
        const timing=await page.evaluate(()=>marketRoot.querySelector('.market-root').getAnimations()[0]?.effect.getTiming())
        assert.equal(timing?.duration,700)
        await page.emulateMedia({reducedMotion:'reduce'})
      }else{
        assert.equal(await page.evaluate(()=>marketRoot.querySelector('.market-root').getAnimations().length),0)
      }
      assert.equal(await host.count(),1)
      assert.equal(await host.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(18, 19, 22)')
      await page.locator(selector).click()
      await page.locator('.'+name+'-page').waitFor()
      if(name==='settings'){
        await page.evaluate(async()=>{
          const node=document.querySelector('.app_settings')
          node.style.opacity='0'
          void node.offsetWidth
          const started=new Promise(resolve=>node.addEventListener('transitionrun',()=>resolve(),{once:true}))
          node.style.transition='all .7s ease-in-out'
          node.style.opacity='1'
          await started
        })
      }
      assert.equal(await host.count(),0)
      assert.equal(await page.evaluate(()=>marketRoot.querySelector('.market-root').childElementCount),0)
      assert.equal(await search.inputValue(),'保留搜索')
    }
    assert.deepEqual(errors,[])
    console.log('PASS Vue market: native router, dark first frame, search, navigation, KeepAlive, cleanup')
  } finally {
    await browser.close()
  }
}
main().catch(error=>{console.error(error);process.exitCode=1})
