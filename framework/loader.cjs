'use strict'
// Framework host orchestration embedded in BetterBili.Core.dll.
const {storage}=require('./catalog.cjs')
const platform=require('./platform.cjs')
const sidebarModule=require('./sidebar.cjs')

function runtimeCode(read){
  const source=typeof read==='function'?read:name=>require('../sdk/'+name+'.cjs')
  const pieces=['client','worker','controls','runtime'].map(name=>{
    const value=source(name)
    if(typeof value==='function')return value.toString()
    const module={exports:{}}
    Function('module','exports',String(value)+'\nreturn module.exports')(module,module.exports)
    if(typeof module.exports!=='function')throw Error('SDK 资源不是可执行函数: '+name)
    return module.exports.toString()
  })
  return '(target,nativePlayer)=>('+pieces[3]+')(target,'+pieces.slice(0,3).join(',')+',nativePlayer)'
}
function application(community,force){
  const list=[]
  for(const pkg of community){
    const data={...pkg,key:pkg.sha256+JSON.stringify(pkg.config)}
    list.push('JSON.parse('+JSON.stringify(JSON.stringify(data))+')')
  }
  return 'window.__betterBiliRuntime.apply(['+list.join(',')+'],'+JSON.stringify(force||null)+')'
}
function attach(electron,argv,render,target,storageFactory,html,sidebar,platformFactory,applicationFactory,options){
  options=options||{}
  if(argv.includes('--betterbili-off'))return false
  const log=typeof options.log==='function'?options.log:function(){}
  const root=options.root||require('path').join(require('path').dirname(require('path').resolve(process.execPath)),'BetterBili')
  const core=options.core&&typeof options.core==='object'?options.core:null
  if(core){
    globalThis.__betterBiliCore=core
    if(!html&&typeof core.resource==='function')html=core.resource('market.html')||''
  }
  if(!html)throw Error('缺少插件市场资源 market.html')
  let installed={},store
  try{store=storageFactory(root,null,null,platformFactory)}
  catch(error){log('初始化存储失败: '+String(error?.message||error));return false}
  try{installed=store.snapshot().installed}
  catch(error){log('读取插件状态失败: '+String(error?.message||error));return false}
  const documents=new Map(),attached=new WeakSet()
  const playerPage=page=>!page.isDestroyed()&&page.getURL().split(/[?#]/)[0]===target
  const execute=(page,code)=>page.executeJavaScriptInIsolatedWorld(1228,[{code}])
  function note(scope,error){
    const message=String(error?.message||error)
    try{store.ext.log(scope,message)}catch{}
    log(scope+': '+message)
  }
  function updateCode(force){
    let community=[]
    try{community=store.ext.active()}catch(error){note('SDK',error)}
    return applicationFactory(community,force)
  }
  async function syncDocuments(force,except){
    let code=null
    for(const [page,token] of documents){
      if(page===except)continue
      if(!token.matches(page)){documents.delete(page);continue}
      if(code===null)code=updateCode(force)
      try{await execute(page,code)}catch(error){note('播放器插件',error)}
    }
  }
  async function start(page){
    const token={matches:playerPage}
    documents.set(page,token)
    const nativePlayer=typeof core?.playerAnalyze==='function'
    await execute(page,'('+render+')('+JSON.stringify(target)+','+nativePlayer+');'+updateCode(null))
    const enabled=Object.keys(installed).filter(id=>installed[id])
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
          response={request:message.request,result:store.ext.data(message)}
        }else if(message.type==='appInfo'&&Number.isSafeInteger(message.request)){
          response={request:message.request,result:store.ext.info()}
        }else{
          const result=store.ext.report(message)
          if(result?.changed)installed=store.snapshot().installed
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
    const init='('+sidebar+')('+JSON.stringify(html)+','+argv.includes('--betterbili-open')+')'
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
          value=event.payload?store.change(event.payload):store.snapshot()
        }
        if(event.payload&&event.payload.action!=='openExternal'){
          installed=value.installed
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
    if(playerPage(page)){start(page).catch(error=>note('播放器插件',error));return true}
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
function start(options){
  const opts=options||{},core=opts.core||null
  if(!opts.electron||typeof opts.electron!=='object')throw Error('需要 Electron 主进程环境')
  const readSdk=name=>{
    if(opts.resources&&typeof opts.resources.text==='function')return opts.resources.text('sdk/'+name+'.cjs')
    if(core&&typeof core.resource==='function')return core.resource('sdk/'+name+'.cjs')
    return require('../sdk/'+name+'.cjs').toString()
  }
  const html=opts.resources&&typeof opts.resources.text==='function'
    ?opts.resources.text('market.html')
    :(core&&typeof core.resource==='function'?core.resource('market.html'):'')
  return attach(opts.electron,Array.isArray(opts.argv)?opts.argv:[],runtimeCode(readSdk),'https://bilipc.bilibili.com/player.html',
    storage,html,sidebarModule.toString(),platform,application,{core,root:opts.root,log:opts.log})
}
module.exports={start,attach,runtimeCode,application}
