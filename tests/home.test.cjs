'use strict'
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const loader=require('../framework/loader.cjs')

async function main(){
  const browser=await chromium.launch({channel:'msedge',headless:true})
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bb-home-'))
  try{
    const addon={exports:{}}
    process.dlopen(addon,path.resolve(__dirname,'../release/BetterBili.Core.dll'))
    const core=addon.exports
    const api=require('../platform/manager.cjs')(root,core)
    const raw=fs.readFileSync(path.resolve(__dirname,'../packages/recommend-rewind-2.0.0.bplugin'),'utf8')
    const pkg=api.unpack(raw),slug=pkg.manifest.slug
    assert.equal(pkg.sha256,api.folder(path.resolve(__dirname,'../examples/recommend-rewind')).sha256)
    assert.throws(()=>api.pack({...pkg.manifest,permissions:['home.read','player.control']},pkg.source),/混用/)
    assert.throws(()=>api.pack(pkg.manifest,pkg.source),/缺少界面资源/)
    const previous=fs.readFileSync(path.resolve(__dirname,'../packages/recommend-rewind-1.0.0.bplugin'),'utf8')
    const old=api.unpack(previous)
    api.change({action:'import',value:previous})
    api.change({action:'install',slug,hash:old.sha256})
    api.change({action:'settings',slug,value:{persist:true}})
    api.data({slug,hash:old.sha256,op:'dataSet',args:['batches',[]]})
    api.change({action:'import',value:raw})
    assert.throws(()=>api.change({action:'update',slug,hash:pkg.sha256}),/新增权限/)
    api.change({action:'update',slug,hash:pkg.sha256,value:{approvePermissions:true}})
    assert.equal(api.active()[0].config.persist,true)
    assert.deepEqual(api.data({slug,hash:pkg.sha256,op:'dataGet',args:['batches']}).value,[])
    const player=api.folder(path.resolve(__dirname,'../examples/quick-replay'))
    api.change({action:'import',value:JSON.stringify(player)})
    api.change({action:'install',slug:player.manifest.slug,hash:player.sha256})
    const page=await browser.newPage()
    const errors=[]
    page.setDefaultTimeout(5000)
    page.on('pageerror',error=>errors.push(error.message))
    await page.route('**/*',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:
      '<!doctype html><header class="app_header--left"></header><div class="fixed_buttons--wrapper-btns"><button class="vui_button vui_button--active-shrink" title="刷新页面">刷新</button></div><div id="app"></div>'}))
    await page.route('https://i0.hdslb.com/**',route=>route.fulfill({
      contentType:'image/gif',body:Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64')
    }))
    await page.goto('https://bilipc.bilibili.com/index.html#/page/home/recommends')
    await page.addScriptTag({path:require.resolve('vue/dist/vue.global.prod.js')})
    await page.addScriptTag({path:require.resolve('vue-router/dist/vue-router.global.prod.js')})
    await page.evaluate(async()=>{
      const {h,createApp,ref}=Vue
      const {createRouter,createWebHashHistory,RouterView}=VueRouter
      const items=ref([])
      const Card={props:['info'],render(){return h('div',this.info.title)}}
      const Feed={render:()=>h('div',{class:'home_recommends'},[
        h('div',{class:'app_home--video'},items.value.map((info,i)=>h('div',
          {class:'app_home--video-item',key:info.bvid+'-'+i},[h(Card,{info})])))
      ])}
      window.router=createRouter({history:createWebHashHistory(),routes:[
        {name:'HomeRecommends',path:'/page/home/recommends',component:Feed},
        {name:'Space',path:'/page/space',component:{render:()=>h('div','space')}}
      ]})
      createApp(RouterView).use(router).mount('#app')
      await router.isReady()
      window.feed=ids=>{items.value=ids.map(n=>({bvid:'BV'+String(n).padStart(10,'0'),
        title:'Video '+n,author:{name:'Creator'},stats:{view:100,danmaku:17},duration:124,pubdate:1700000000,cardType:'video',isAd:n===99}))}
      window.biliBridgePc={callNative:(action,params)=>{window.opened={action,params}}}
      feed([1,2,2,99])
    })
    let marketReply,reads=0,playerCode=''
    const mainWindow={
      getURL:()=>page.url(),isDestroyed:()=>page.isClosed(),once(){},on(){},
      executeJavaScript:async code=>{
        const result=await page.evaluate(code)
        if(Array.isArray(result))reads++
        return result
      },
      async executeJavaScriptInIsolatedWorld(world,[{code}]){
        if(world===1227){
          if(code.startsWith('window.betterBiliNext'))return new Promise(resolve=>{marketReply=resolve})
          return
        }
        if(code.includes('quick-replay'))errors.push('player plugin on homepage')
        return page.evaluate(code)
      }
    }
    const playerWindow={...mainWindow,getURL:()=> 'https://bilipc.bilibili.com/player.html',
      executeJavaScriptInIsolatedWorld:async(world,[{code}])=>{playerCode+=code}}
    const electron={app:{on(){}},webContents:{getAllWebContents:()=>[mainWindow,playerWindow]}}
    loader.start({root,core,electron,log:msg=>{if(msg.includes('失败'))errors.push(msg)}})
    const view=page.frameLocator('.betterbili-home-view iframe')
    const button=text=>(['上一批','下一批','返回最新'].includes(text)?view:page).getByRole('button',{name:text,exact:true})
    const cards=view.locator('[data-bvid]')
    const wait=async check=>{
      for(let i=0;i<150;i++){
        if(check())return
        await page.waitForTimeout(20)
      }
      throw Error(JSON.stringify({reads,errors,status:api.snapshot().failures}))
    }
    await wait(()=>reads>0&&marketReply)
    assert.ok(playerCode.includes('quick-replay'), '播放器插件未加载')
    assert.ok(!playerCode.includes('recommend-rewind'), '首页插件进入了播放器')
    const data=()=>api.data({slug,hash:pkg.sha256,op:'dataGet',args:['batches']}).value
    async function feed(ids){
      const start=reads
      await page.evaluate(ids=>window.feed(ids),ids)
      await wait(()=>reads>start)
    }
    await button('回溯').waitFor()
    assert.equal(await button('回溯').innerText(),'')
    assert.equal(await button('回溯').getAttribute('title'),'回溯推荐')
    assert.equal(await button('回溯').getAttribute('class'),await button('刷新').getAttribute('class'))
    assert.equal(await button('回溯').evaluate(el=>el.style.backgroundColor),'')
    const icon=await button('回溯').locator('svg path').getAttribute('d')
    assert.ok(icon&&pkg.source.includes(icon))
    const anchored=()=>page.locator('.fixed_buttons--wrapper-btns button[data-bb-home-button] + button[title="刷新页面"]').waitFor()
    await anchored()
    await page.evaluate(()=>{
      const refresh=document.querySelector('[title="刷新页面"]')
      refresh.replaceWith(refresh.cloneNode(true))
    })
    await anchored()
    assert.equal(await page.locator('.app_header--left button').count(),0)
    await feed([1,2,2,99,3])
    await feed([1,3])
    await feed([])
    await feed([4])
    await wait(()=>data()?.length===1)
    assert.deepEqual(data()[0].map(x=>x.title),['Video 1','Video 2','Video 3'])
    await feed([5])
    await feed([6])
    await feed([7])
    await wait(()=>data()?.[0][0].title==='Video 6')
    assert.equal(data().length,3)
    await button('回溯').click()
    const rotation=await button('回溯').locator('svg').evaluate(async svg=>{
      const spin=svg.getAnimations()[0]
      const end=spin.effect.getKeyframes().at(-1).rotate
      await spin.finished
      return [end,spin.effect.getTiming().duration,spin.effect.getTiming().easing,svg.getAnimations().length]
    })
    assert.deepEqual(rotation,['-720deg',500,'ease-in-out',0])
    await cards.getByText('Video 6').waitFor()
    assert.equal(await view.locator('body').evaluate(()=>window.origin),'null')
    await page.evaluate(()=>document.documentElement.classList.add('bili_dark'))
    await view.locator('html[data-theme=dark]').waitFor()
    await page.evaluate(()=>document.documentElement.classList.remove('bili_dark'))
    await view.locator('html[data-theme=light]').waitFor()
    assert.equal(await view.locator('main .card').count(),1)
    assert.equal(await cards.locator('.duration').innerText(),'02:04')
    assert.equal(await cards.locator('.author').innerText(),'Creator')
    assert.equal(await cards.locator('h3').innerText(),'Video 6')
    await button('上一批').click()
    await cards.getByText('Video 5').waitFor()
    await button('上一批').click()
    await cards.getByText('Video 4').waitFor()
    assert(await button('上一批').isDisabled())
    await button('下一批').click()
    await cards.getByText('Video 5').click()
    await page.waitForFunction(()=>window.opened)
    assert.deepEqual(await page.evaluate(()=>window.opened),{action:'window/openPlayerWindow',params:{type:'ugc',bvid:'BV0000000005'}})
    await button('返回最新').click()
    assert.equal(await page.locator('.home_recommends').innerText(),'Video 7')
    await button('回溯').click()
    await cards.getByText('Video 6').waitFor()
    await page.evaluate(()=>router.push({name:'Space'}).then(()=>true))
    await button('回溯').waitFor({state:'detached'})
    await page.evaluate(()=>router.push({name:'HomeRecommends'}).then(()=>true))
    await button('回溯').click()
    await cards.getByText('Video 6').waitFor()
    const change=async(action,value)=>{
      const respond=marketReply
      marketReply=null
      respond({payload:{action,slug,value}})
      await wait(()=>marketReply)
    }
    await change('disable')
    await button('回溯').waitFor({state:'detached'})
    assert.equal(await page.locator('.betterbili-home-view').count(),0)
    assert(await page.locator('.home_recommends').isVisible())
    await change('enable')
    await button('回溯').click()
    await cards.getByText('Video 6').waitFor()
    await button('刷新').click()
    assert(await page.locator('.home_recommends').isVisible())
    await change('settings',{persist:false})
    await wait(()=>!data())
    // Reproduce a client that renders video links without exposing Vue card props.
    await page.evaluate(()=>{
      const body=document.querySelector('.app_home--video')
      body.innerHTML='<div class="app_home--video-item"><a href="//www.bilibili.com/video/BV0000000011"><h3 class="bili-video-card__info--tit">DOM 11</h3></a></div>'
      body.firstChild.insertAdjacentHTML('beforeend','<div class="bili-video-card__image"><div class="bili-video-card__cover"><img class="p_center" src="/placeholder.png"></div><picture class="v-img bili-video-card__cover"><source><img loading="lazy"></picture></div>')
      const record=router.currentRoute.value.matched.at(-1)
      record.instances.default=null
    })
    const start=reads
    await wait(()=>reads>start)
    await page.evaluate(()=>{
      document.querySelector('.v-img source').srcset='//i0.hdslb.com/bfs/archive/test.jpg.webp 1x'
    })
    await wait(()=>reads>start+1)
    await page.evaluate(()=>{
      const card=document.querySelector('.app_home--video-item a')
      card.href='https://www.bilibili.com/video/BV0000000012?from=home'
      card.firstChild.title='DOM 12'
    })
    await wait(()=>reads>start+2)
    await button('回溯').click()
    await cards.getByText('DOM 11').waitFor()
    await cards.locator('img').evaluate(img=>img.decode())
    assert.equal(await cards.locator('img').getAttribute('src'),'https://i0.hdslb.com/bfs/archive/test.jpg.webp')
    await change('disable')
    await button('回溯').waitFor({state:'detached'})
    await page.evaluate('window.demo=('+require('../adapters/home.cjs')+')()')
    const checks=await page.evaluate(()=>{
      const noop=()=>{}
      const items=[{bvid:'BV0000000001',title:'Demo',views:400,author:'Demo author'}]
      demo.addButton('旧接口',noop)
      demo.addButton({label:'顶栏',position:'header'},noop)
      demo.addButton({label:'下方',position:'below-refresh',icon:'M1 2L3 4'},noop)
      const animation={keyframes:[{scale:1,opacity:1},{scale:0.7,opacity:0.4,offset:0.3},{scale:1,opacity:1}],duration:870,easing:'ease-out'}
      let calls=0
      const release=demo.addButton({label:'测试',animation},()=>calls++)
      const test=document.querySelector('[aria-label="测试"]')
      test.click()
      test.click()
      const effects=test.getAnimations()
      const effect=effects[0]
      const mid=effect.effect.getKeyframes()[1]
      const animated=calls===2&&effects.length===1&&effect.effect.getTiming().duration===870&&
        mid.scale==='0.7'&&Number(mid.opacity)===0.4&&mid.offset===0.3
      release()
      if(!animated||effect.playState!=='idle')throw Error('动画播放或取消失败')
      const invalid=[
        ...[{duration:0},{easing:'invalid'},{keyframes:[{},{}]},
          {keyframes:[{scale:1},{opacity:1.1}]},{keyframes:[{scale:1},{rotate:'auto'}]},
          {keyframes:[{opacity:0,offset:1},{opacity:1,offset:0}]},
          {keyframes:[{scale:1},{background:'red'}]}].map(opts=>()=>demo.addButton({label:'bad',animation:{...animation,...opts}},noop)),
        ()=>demo.addButton({label:'bad',animation:'unknown'},noop),
        ()=>demo.addButton({label:'bad',position:'elsewhere'},noop),
        ()=>demo.addButton({label:'bad',icon:'<svg/>'},noop),
        ()=>demo.show({title:'test',items,style:{radius:-1}},noop),
        ()=>demo.show({title:'test',items,style:{layout:'unknown'}},noop)
      ].every(fn=>{try{fn();return false}catch{return true}})
      const grid=demo.show({items,title:'Grid',style:{layout:'grid',minWidth:181,gap:21,radius:12,fields:['author']}},noop)
      const el=document.querySelector('[data-layout=grid]')
      const styled=el.style.gap==='21px'&&el.style.gridTemplateColumns.includes('181px')&&
        el.querySelector('.bili-video-card__image').style.borderRadius==='12px'&&
        !el.querySelector('.bili-video-card__stats')&&!!el.querySelector('.bili-video-card__info--author')
      grid()
      demo.show({items,title:'List',closeOnRefresh:false,style:{layout:'list',fields:[],hover:false}},noop)
      return [invalid,styled]
    })
    assert.deepEqual(checks,[true,true])
    assert.equal(await page.locator('.app_header--left button').innerText(),'顶栏')
    assert.equal(await page.locator('.fixed_buttons--wrapper-btns button').first().innerText(),'旧接口')
    assert.equal(await page.locator('[title="刷新页面"] + button').innerText(),'下方')
    await button('刷新').click()
    assert(await page.locator('[data-layout=list]').isVisible())
    assert.equal(await page.locator('[data-layout=list] .bili-video-card__info--author').count(),0)
    await page.evaluate(()=>demo.dispose())
    assert.equal(await page.locator('[data-bb-home-button],.betterbili-home-view').count(),0)
    // Updated desktop builds wrap the F5 button in FixedButtonTip, without title.
    await page.evaluate(()=>{
      const group=document.querySelector('.fixed_buttons--wrapper-btns')
      group.style.cssText='position:fixed;right:24px;bottom:60px'
      group.innerHTML='<div class="vui_dropdown"><div class="fixed-button-tip--trigger"><button class="vui_button p_relative" aria-label="F5"><svg width="20" height="20" class="pe_none"></svg></button></div></div>'
    })
    await change('enable')
    await page.locator('[data-bb-home-button] + .vui_dropdown').waitFor()
    const trigger=button('回溯')
    assert.equal(await trigger.getAttribute('title'),null)
    const tooltip=page.locator('body > .vui_dropdown.vui_dropdown-is-left[data-bb-tip] .fixed-button-tip')
    await trigger.hover()
    await tooltip.waitFor()
    assert.equal(await tooltip.innerText(),'回溯推荐')
    const box=await tooltip.boundingBox()
    const bounds=await trigger.boundingBox()
    assert.ok(Math.abs(bounds.x-box.x-box.width-10)<1)
    assert.ok(Math.abs(bounds.y+bounds.height/2-box.y-box.height/2)<1)
    assert.equal(await tooltip.evaluate(n=>n.parentElement.style.transitionDuration),'0.3s')
    await button('F5').hover()
    await tooltip.waitFor({state:'detached'})
    await trigger.hover()
    await tooltip.waitFor()
    await change('disable')
    await trigger.waitFor({state:'detached'})
    assert.equal(await page.locator('[data-bb-tip]').count(),0)
    assert.deepEqual(errors,[])
    console.log('PASS homepage: Vue feed, worker, append, dedup, three batches, player opening, cleanup and persistence')
  }finally{
    await browser.close()
    fs.rmSync(root,{recursive:true,force:true})
  }
}
main().catch(e=>{console.error(e);process.exitCode=1})
