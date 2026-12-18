'use strict'

// Mount the Vue market in the isolated world. Only the route element is shared.
module.exports = function sidebar(css, initial, detectTheme, mountMarket) {
  if (location.origin + location.pathname !== 'https://bilipc.bilibili.com/index.html') return
  const id = 'betterbili-market-nav'
  if (document.getElementById(id)) return

  const entry = document.createElement('li')
  entry.id = id
  entry.className = 'pages-item'
  entry.innerHTML = '<button type="button" class="router-link" aria-pressed="false" title="BetterBili 插件市场 (Ctrl + Shift + M)"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M5 4h4a3 3 0 0 1 6 0h4a1 1 0 0 1 1 1v4a3 3 0 0 0 0 6v4a1 1 0 0 1-1 1h-4a3 3 0 0 0-6 0H5a1 1 0 0 1-1-1v-4a3 3 0 0 1 0-6V5a1 1 0 0 1 1-1Z"/></svg><span class="b_text text3">插件</span></button>'
  const button = entry.firstElementChild
  const title = button.title
  const style = document.createElement('style')
  style.textContent = `
    #betterbili-market-nav button{background:none;border:0;padding:0;cursor:pointer;margin:auto;font:inherit;line-height:1;-webkit-app-region:no-drag}
    #betterbili-market-nav svg{display:block;margin:auto}
    #betterbili-market-nav span{display:block;line-height:17px}
    #betterbili-market-nav :is(svg,span){pointer-events:none}
    #betterbili-market-nav button[aria-pressed=true] :is(span,svg){color:var(--brand_pink)!important}
    .betterbili-native-page{width:100%;height:100%;min-height:0;background:var(--bg1,#f7f8fb)}
    .bili_dark .betterbili-native-page,.betterbili-native-page[data-theme=dark]{background:#121316;color-scheme:dark}
    @media(max-height:680px){.app_sidebar--pages-wrap .pages-item:not(:last-child){margin-bottom:10px!important}}
    @media(max-height:590px){.app_sidebar--pages-wrap .pages-item:not(:last-child){margin-bottom:4px!important}.app_sidebar--pages-back{margin-bottom:12px!important}}
  `
  document.head.append(style)

  let host=null, unmount=null, automatic=initial
  const root=document.documentElement
  const roots=new WeakMap()
  // The client keeps its route fade helper private. Reuse the browser's
  // actual transition effect, or the inline transition left on a settled page.
  const pages='.home_recommends,.home_hots,.home_live,.bangumi_tab,.pgc_tab,.app_dynamic,.app_mine,.app_space,.app_settings,.app_selected--content'
  let fade=null, transition='', entering=null
  function rememberFade(event) {
    if(event.propertyName!=='opacity'||!event.target.matches(pages)||event.target.style.opacity!=='1')return
    const animation=event.target.getAnimations().find(item=>item.transitionProperty==='opacity')
    if(!animation?.effect)return
    fade=new KeyframeEffect(animation.effect)
    fade.target=null
    transition=event.target.style.transition
  }
  document.addEventListener('transitionrun',rememberFade,true)
  function enter(container) {
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return
    if(fade){
      const effect=new KeyframeEffect(fade)
      effect.target=container
      entering=new Animation(effect,document.timeline)
      entering.play()
    }else if(transition){
      container.style.transition='none'
      container.style.opacity='0'
      void container.offsetWidth
      container.style.transition=transition
      container.style.opacity='1'
      entering=container.getAnimations().find(item=>item.transitionProperty==='opacity')
      const animation=entering
      const reset=()=>{
        if(entering===animation)resetTransition(container)
      }
      if(animation)animation.finished.then(reset,reset)
      else reset()
    }
  }
  function resetTransition(container) {
    container?.style.removeProperty('transition')
    container?.style.removeProperty('opacity')
  }
  function syncTheme() {
    if(host) host.dataset.theme=detectTheme()
  }

  function clearMarket() {
    entering?.cancel()
    entering=null
    if(host)resetTransition(roots.get(host))
    unmount?.()
    unmount=null
    host=null
    button.setAttribute('aria-pressed','false')
    for(const task of queue.splice(0))task.reject(Error('页面已关闭'))
  }
  function syncRoute() {
    const target=document.querySelector('.betterbili-native-page[data-betterbili-page]')
    if(target===host)return
    clearMarket()
    if(!target)return
    host=target
    syncTheme()
    let container=roots.get(host)
    if(!container){
      const shadow=host.attachShadow({mode:'closed'})
      const sheet=document.createElement('style')
      sheet.textContent=css
      container=document.createElement('div')
      container.className='market-root'
      shadow.append(sheet,container)
      roots.set(host,container)
    }
    unmount=mountMarket(container,request,closeRoute)
    enter(container)
    button.title=title
    button.querySelector('span').textContent='插件'
    button.setAttribute('aria-pressed','true')
  }

  function openRoute() {
    const active=Array.from(document.querySelectorAll(pages)).find(node=>
      node.style.opacity==='1' && node.style.transition && node.style.transition!=='none' && node.getClientRects().length)
    if(active && transition!==active.style.transition){
      transition=active.style.transition
      fade=null
    }
    document.dispatchEvent(new Event('betterbili-native-open'))
  }

  function closeRoute() {
    document.dispatchEvent(new Event('betterbili-native-back'))
  }

  document.addEventListener('betterbili-native-error', () => {
    button.title = '插件页面暂时不可用，点击重试'
    button.querySelector('span').textContent = '重试'
  })
  button.addEventListener('click', openRoute)
  window.addEventListener('betterbili-open', openRoute)

  const themeObserver = new MutationObserver(syncTheme)
  themeObserver.observe(root, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] })
  if (document.body) themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] })
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', syncTheme)
  document.addEventListener('click', () => setTimeout(syncTheme, 0), true)

  // Requests stay inside this world. The host answers one request at a time.
  let next, pending, ended=false, serial=0
  const queue=[]
  function request(payload) {
    return new Promise((resolve,reject)=>{
      if(ended||!host||queue.length>=16)return reject(Error('请重新打开插件市场'))
      const task={id:++serial,payload,resolve,reject}
      if(next){
        const send=next
        next=null
        send(task)
      }else queue.push(task)
    })
  }
  window.betterBiliNext=async response=>{
    if(pending&&response){
      if(response.error)pending.reject(Error(response.error))
      else pending.resolve(response.value)
    }
    pending=null
    if(ended)return null
    pending=queue.shift()||await new Promise(resolve=>{next=resolve})
    return pending?{id:pending.id,payload:pending.payload}:null
  }
  window.addEventListener('pagehide',()=>{
    ended=true
    clearMarket()
    pending?.reject(Error('页面已关闭'))
    next?.(null)
    document.removeEventListener('transitionrun',rememberFade,true)
    themeObserver.disconnect()
  },{once:true})

  function mount() {
    const list = document.querySelector('.app_sidebar .app_sidebar--pages-wrap')
    if (!list) return
    if (entry.parentNode !== list) list.insertBefore(entry, list.querySelector(':scope > [data-bb-entry]'))
    syncRoute()
    if (automatic) {
      automatic = false
      openRoute()
    }
  }

  const observer = new MutationObserver(() => {
    if (!entry.isConnected || automatic) mount()
    else syncRoute()
  })
  observer.observe(document.body, { childList: true, subtree: true })
  window.addEventListener('pagehide', () => observer.disconnect(), { once: true })
  mount()
}
