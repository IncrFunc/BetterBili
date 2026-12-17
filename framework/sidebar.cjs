'use strict'
// Runs only in the client's main document. The market is mounted at body level
// so client content and theme rerenders cannot remove it.
module.exports = function sidebar(html,initial){
  if(location.origin+location.pathname!=='https://bilipc.bilibili.com/index.html')return
  const id='betterbili-market-nav'
  if(document.getElementById(id))return
  const entry=document.createElement('li')
  entry.id=id
  entry.className='pages-item'
  entry.innerHTML='<button type="button" class="router-link" aria-pressed="false" title="BetterBili 插件市场 (Ctrl + Shift + M)"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M5 4h4a3 3 0 0 1 6 0h4a1 1 0 0 1 1 1v4a3 3 0 0 0 0 6v4a1 1 0 0 1-1 1h-4a3 3 0 0 0-6 0H5a1 1 0 0 1-1-1v-4a3 3 0 0 1 0-6V5a1 1 0 0 1 1-1Z"/></svg><span class="b_text text3">插件</span></button>'
  const btn=entry.firstElementChild
  const css=document.createElement('style')
  css.textContent=`
    #betterbili-market-nav button{background:none;border:0;padding:0;cursor:pointer;margin:auto;font:inherit;line-height:1;-webkit-app-region:no-drag}
    #betterbili-market-nav svg{display:block;margin:auto}
    #betterbili-market-nav span{display:block;line-height:17px}
    #betterbili-market-nav :is(svg,span){pointer-events:none}
    html.betterbili-open .app_sidebar--pages-wrap .router-link-active:not([aria-pressed]) svg{color:var(--text2)!important}
    html.betterbili-open .app_sidebar--pages-wrap .router-link-active:not([aria-pressed]) .b_text{color:var(--text3)!important}
    #betterbili-market-nav button[aria-pressed=true] :is(span,svg){color:var(--brand_pink)!important}
    #betterbili-market-frame{display:block;position:fixed;left:0;top:0;width:0;height:0;border:0;z-index:8999;background:var(--bg1);-webkit-app-region:no-drag;visibility:hidden}
    @media(max-height:680px){.app_sidebar--pages-wrap .pages-item:not(:last-child){margin-bottom:10px!important}}
    @media(max-height:590px){.app_sidebar--pages-wrap .pages-item:not(:last-child){margin-bottom:4px!important}.app_sidebar--pages-back{margin-bottom:12px!important}}
  `
  document.head.append(css)
  let frame,previous,auto=initial,lastTheme='',loaded=false
  const root=document.documentElement
  let resizeObserver,watchedHost
  function contentHost(){
    for(const selector of ['.app_layout--content .app_container','.app_layout--content','.app_container']){
      const node=document.querySelector(selector)
      if(node)return node
    }
    return null
  }
  function watchHost(){
    if(typeof ResizeObserver!=='function')return
    const host=contentHost()
    if(host===watchedHost)return
    resizeObserver?.disconnect()
    watchedHost=host
    if(host){
      resizeObserver=resizeObserver||new ResizeObserver(()=>layout())
      resizeObserver.observe(host)
    }
  }
  function layout(){
    if(!frame)return false
    const host=contentHost()
    watchHost()
    if(!host){
      frame.style.visibility='hidden'
      return false
    }
    const rect=host.getBoundingClientRect()
    if(rect.width<1||rect.height<1){
      frame.style.visibility='hidden'
      return false
    }
    frame.style.left=rect.left+'px'
    frame.style.top=rect.top+'px'
    frame.style.width=rect.width+'px'
    frame.style.height=rect.height+'px'
    frame.style.visibility=loaded?'visible':'hidden'
    return true
  }
  function detectTheme(){
    const body=document.body
    if(root.classList.contains('bili_dark')||body?.classList.contains('bili_dark'))return 'dark'
    const explicit=[root.dataset.theme,body?.dataset.theme,root.className,body?.className]
      .filter(Boolean).join(' ').toLowerCase()
    if(/\b(?:dark|night)\b/.test(explicit))return 'dark'
    if(/\b(?:light|day)\b/.test(explicit))return 'light'
    for(const node of [document.querySelector('.app_layout'),document.querySelector('.app_container'),body]){
      if(!node)continue
      const value=getComputedStyle(node).backgroundColor
      const match=/rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?\)/.exec(value)
      if(!match||match[4]!==undefined&&Number(match[4])<.25)continue
      const luminance=.2126*Number(match[1])+.7152*Number(match[2])+.0722*Number(match[3])
      return luminance<128?'dark':'light'
    }
    return matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'
  }
  function syncTheme(){
    if(!frame?.contentWindow)return
    const theme=detectTheme()
    if(theme===lastTheme)return
    lastTheme=theme
    frame.contentWindow.postMessage({type:'betterbili-theme',theme},'*')
  }
  function close(){
    if(!frame)return
    frame.remove()
    frame=null
    loaded=false
    lastTheme=''
    btn.setAttribute('aria-pressed','false')
    root.classList.remove('betterbili-open')
    if(previous?.isConnected)previous.focus({preventScroll:true})
  }
  window.addEventListener('bb-page-opening',close)
  function open(){
    window.dispatchEvent(new Event('bb-market-opening'))
    if(frame){frame.focus();return}
    if(!document.body){auto=true;return}
    previous=document.activeElement
    frame=document.createElement('iframe')
    frame.id='betterbili-market-frame'
    frame.title='插件市场'
    frame.referrerPolicy='no-referrer'
    frame.sandbox='allow-scripts allow-popups allow-popups-to-escape-sandbox'
    frame.addEventListener('load',()=>{
      loaded=true
      layout()
      syncTheme()
    })
    const theme=detectTheme()
    frame.srcdoc=html.replace(/<html\b([^>]*)>/i,(match,attributes)=>
      '<html'+attributes.replace(/\sdata-theme(?:=(?:"[^"]*"|'[^']*'|[^\s>]+))?/i,'')+' data-theme="'+theme+'">')
    document.body.append(frame)
    loaded=false
    layout()
    btn.setAttribute('aria-pressed','true')
    root.classList.add('betterbili-open')
    frame.focus()
  }
  btn.addEventListener('click',open)
  window.addEventListener('betterbili-open',open)
  const themeObserver=new MutationObserver(syncTheme)
  themeObserver.observe(root,{attributes:true,attributeFilter:['class','style','data-theme']})
  if(document.body)themeObserver.observe(document.body,{attributes:true,attributeFilter:['class','style','data-theme']})
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change',syncTheme)
  document.addEventListener('click',()=>setTimeout(syncTheme,0),true)
  window.addEventListener('resize',layout)

  // The isolated world hands one UI event at a time to the host. No timers or polling.
  let next,ended=false
  const queue=[]
  function receive(e){
    if(!frame||e.source!==frame.contentWindow||e.origin!=='null')return
    if(e.data==='betterbili-close'){
      close()
      return
    }
    if(!e.data||e.data.type!=='market-request'||!Number.isSafeInteger(e.data.id))return
    const request={id:e.data.id,payload:e.data.payload,source:e.source}
    if(next){
      const resolve=next
      next=null
      resolve(request)
    }else if(queue.length<16)queue.push(request)
  }
  window.addEventListener('message',receive)
  window.addEventListener('pagehide',()=>{
    ended=true
    next?.(null)
    themeObserver.disconnect()
    resizeObserver?.disconnect()
  },{once:true})
  let pending
  window.betterBiliNext=async response=>{
    if(response&&pending&&frame&&pending.source===frame.contentWindow){
      pending.source.postMessage({type:'market-response',id:pending.id,...response},'*')
    }
    if(ended)return null
    pending=queue.shift()||await new Promise(resolve=>{next=resolve})
    return pending?{id:pending.id,payload:pending.payload}:null
  }
  function mount(){
    watchHost()
    layout()
    const list=document.querySelector('.app_sidebar .app_sidebar--pages-wrap')
    if(!list)return
    if(entry.parentNode!==list)list.insertBefore(entry,list.querySelector(':scope > [data-bb-entry]'))
    if(auto){
      auto=false
      open()
    }
  }
  document.addEventListener('click',e=>{
    if(!frame||entry.contains(e.target))return
    if(e.target.closest('.app_sidebar--pages-back')){
      e.preventDefault()
      e.stopPropagation()
      close()
      return
    }
    const navigation=e.target.closest('.app_sidebar .pages-item, .app_sidebar .router-link')
    if(navigation&&!e.target.closest('.settings-item'))close()
  },true)
  const ready=new MutationObserver(()=>{
    if(!entry.isConnected||auto)mount()
    else layout()
  })
  ready.observe(document.body,{childList:true,subtree:true})
  window.addEventListener('pagehide',()=>ready.disconnect(),{once:true})
  mount()
}
