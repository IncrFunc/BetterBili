'use strict'
// Framework host orchestration embedded in BetterBili.Core.dll.
const platform=require('../platform/manager.cjs')
const sidebarModule=require('../adapters/sidebar.cjs')
const nativeRoute=require('../adapters/router.cjs')

const theme=require('../adapters/theme.cjs')
const playerAdapter=require('../adapters/player.cjs')
const runtime=require('../sdk/runtime.cjs')
const client=require('../sdk/client.cjs')
const worker=require('../sdk/worker.cjs')
const controls=require('../sdk/controls.cjs')

function runtimeCode(){
  const modules=[client,worker,controls,playerAdapter].join(',')
  return '(target,nativePlayer)=>('+runtime+')(target,'+modules+',nativePlayer)'
}
function application(community,force){
  const list=[]
  for(const pkg of community){
    const data={...pkg,key:pkg.sha256+JSON.stringify(pkg.config)}
    list.push('JSON.parse('+JSON.stringify(JSON.stringify(data))+')')
  }
  return 'window.__betterBiliRuntime.apply(['+list.join(',')+'],'+JSON.stringify(force||null)+')'
}
function marketCode(html,initial){
  const script=html.match(/<script id="market-vue">([\s\S]*?)<\/script>/)?.[1]
  const css=html.match(/<style>([\s\S]*?)<\/style>/)?.[1]
  if(!script||!css)throw Error('插件市场组件资源不完整')
  return '(()=>{'+script+'\n('+sidebarModule+')('+JSON.stringify(css)+','+initial+','+theme+',Market.mount)})()'
}
function start(options={}){
  const {electron,core,resources}=options
  const argv=Array.isArray(options.argv)?options.argv:[]
  if(argv.includes('--betterbili-off'))return false
  if(!electron||typeof electron!=='object')throw Error('需要 Electron 主进程环境')
  const log=typeof options.log==='function'?options.log:()=>{}
  const path=require('path')
  const root=options.root||path.join(path.dirname(path.resolve(process.execPath)),'BetterBili')
  const html=resources?.text?.('market.html')||core?.resource?.('market.html')
  if(!html)throw Error('缺少插件市场资源 market.html')
  const render=runtimeCode()
  const target='https://bilipc.bilibili.com/player.html'
  const store=platform(root,core)
  const documents=new Map(),attached=new WeakSet()
  const playerPage=page=>!page.isDestroyed()&&page.getURL().split(/[?#]/)[0]===target
  const execute=(page,code)=>page.executeJavaScriptInIsolatedWorld(1228,[{code}])
  function note(scope,error){
    const message=String(error?.message||error)
    try{store.log(scope,message)}catch{}
    log(scope+': '+message)
  }
  function activePlugins(){
    try{return store.active()}catch(error){note('SDK',error);return []}
  }
  async function syncDocuments(force,except){
    let code=null
    for(const [page,token] of documents){
      if(page===except)continue
      if(!token.matches(page)){documents.delete(page);continue}
      if(code===null)code=application(activePlugins(),force)
      try{await execute(page,code)}catch(error){note('播放器插件',error)}
    }
  }
  async function startPlayer(page){
    const token={matches:playerPage}
    documents.set(page,token)
    const nativePlayer=typeof core?.playerAnalyze==='function'
    const active=activePlugins()
    const enabled=active.map(pkg=>pkg.manifest.slug)
    const initial=application(active,null)
    await execute(page,'('+render+')('+JSON.stringify(target)+','+nativePlayer+');'+initial)
    log('播放器已就绪，已启用插件: '+(enabled.length?enabled.join(', '):'无'))
    async function receive(reply){
      if(documents.get(page)!==token||!token.matches(page))return
      const message=await execute(page,'window.__betterBiliRuntime.next('+(reply?JSON.stringify(reply):'')+')')
      if(!message||documents.get(page)!==token||!token.matches(page))return
      let response
      try{
        if(message.type==='playerAnalyze'&&Number.isSafeInteger(message.request)){
          response={request:message.request,result:core.playerAnalyze(JSON.stringify(message.value))}
        }else if(message.type==='data'&&Number.isSafeInteger(message.request)){
          response={request:message.request,result:store.data(message)}
        }else if(message.type==='appInfo'&&Number.isSafeInteger(message.request)){
          response={request:message.request,result:store.info()}
        }else{
          const result=store.report(message)
          if(result?.reload)await syncDocuments(message.slug)
          else if(message.type==='config')await syncDocuments(null,page)
        }
      }catch(error){
        note(message.type||'插件消息',error)
        if(Number.isSafeInteger(message.request))response={request:message.request,error:String(error?.message||error).slice(0,240)}
      }
      receive(response).catch(error=>note('插件消息',error))
    }
    await receive()
  }
  const main='https://bilipc.bilibili.com/index.html'
  let home,session=0
  const mainPage=page=>!page.isDestroyed()&&page.getURL().split(/[?#]/)[0]===main
  const isolated=(page,code)=>page.executeJavaScriptInIsolatedWorld(1227,[{code}])
  async function connect(page){
    home=page
    const current=++session
    try { await page.executeJavaScript('('+nativeRoute+')()') }
    catch(error) { note('市场路由',error) }
    if(current!==session||!mainPage(page))return
    const init=marketCode(html,argv.includes('--betterbili-open'))
    await isolated(page,init)
    if(current!==session||!mainPage(page))return
    log('主页插件入口已注入')
    async function handle(response){
      if(session!==current||!mainPage(page))return
      const event=await isolated(page,'window.betterBiliNext('+JSON.stringify(response)+')')
      if(!event||session!==current||!mainPage(page))return
      let reply
      try{
        let value
        if(event.payload?.action==='openExternal'){
          const url=event.payload.url
          if(url!=='https://github.com/IncrFunc/BetterBili')throw Error('不支持的链接')
          if(!electron.shell||typeof electron.shell.openExternal!=='function')throw Error('当前环境无法打开链接')
          await electron.shell.openExternal(url)
          value=store.snapshot()
        }else{
          if(event.payload)store.change(event.payload)
          value=store.snapshot()
        }
        if(event.payload&&event.payload.action!=='openExternal'){
          if(!['import','template','pack','developer'].includes(event.payload.action))
            await syncDocuments(event.payload.action==='reload'?event.payload.slug:null)
        }
        reply={value}
      }catch(error){reply={error:error.message}}
      handle(reply).catch(error=>note('市场',error))
    }
    await handle(null)
  }
  function maybeInject(page){
    if(mainPage(page)){connect(page).catch(error=>note('插件市场',error));return true}
    if(playerPage(page)){startPlayer(page).catch(error=>note('播放器插件',error));return true}
    return false
  }
  function attachPage(page){
    if(!page||attached.has(page))return
    attached.add(page)
    page.on('before-input-event',(event,input)=>{
      if(input.type!=='keyDown'||input.isAutoRepeat||!input.control||!input.shift||input.code!=='KeyM')return
      if(!home||home.isDestroyed()||!page.getURL().startsWith('https://bilipc.bilibili.com/'))return
      event.preventDefault()
      const window=electron.BrowserWindow.fromWebContents(home)
      if(window?.isMinimized())window.restore()
      window?.show()
      window?.focus()
      isolated(home,"window.dispatchEvent(new Event('betterbili-open'))").catch(()=>{})
    })
    page.once('destroyed',()=>documents.delete(page))
    page.on('dom-ready',()=>{maybeInject(page)})
  }
  electron.app.on('web-contents-created',(_,page)=>attachPage(page))
  function attachExisting(){
    if(!electron.webContents||typeof electron.webContents.getAllWebContents!=='function')return
    try{
      for(const page of electron.webContents.getAllWebContents()){
        attachPage(page)
        let loading=true
        try{loading=typeof page.isLoading==='function'&&page.isLoading()}catch{}
        if(!loading)maybeInject(page)
      }
    }catch(error){note('页面扫描',error)}
  }
  if(electron.app&&typeof electron.app.whenReady==='function'){
    Promise.resolve(electron.app.whenReady()).then(attachExisting,error=>note('就绪等待',error))
  }else attachExisting()
  return true
}
module.exports={start,runtimeCode,application,marketCode}
