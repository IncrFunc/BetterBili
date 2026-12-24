'use strict'
// Trusted host code. Runs in the player document's isolated world.
module.exports=function runtime(target,client,workerHost,controls,playerAdapter,nativePlayer=false,homeAdapter=null,createView=null,detectTheme=null){
  if(location.origin+location.pathname!==target||window.__betterBiliRuntime)return
  const running=new Map(),keys=new Map(),reports=[]
  const {activeVideo,showSpeed,hideDanmaku,menu}=playerAdapter()
  const ui=controls(menu)
  let deliver,closed=false,clock
  function report(plugin,type,value){
    if(!plugin.source)return
    const message={slug:plugin.manifest.slug,hash:plugin.sha256,type,value}
    if(deliver){const resolve=deliver;deliver=null;resolve(message)}
    else if(reports.length<64)reports.push(message)
  }
  const pending=new Map()
  let seq=0,seekQueue=Promise.resolve()
  function enqueue(message){
    if(deliver){const resolve=deliver;deliver=null;resolve(message)}
    else if(reports.length<64)reports.push(message)
  }
  function request(owner,message,timeout=5000){
    ensure(!closed&&pending.size<16&&reports.length<60,'请求过多')
    const id=++seq
    return new Promise((resolve,reject)=>{
      const finish=result=>{
        clearTimeout(timer)
        pending.delete(id)
        if(result&&typeof result==='object'&&Object.hasOwn(result,'__error'))reject(Error(result.__error))
        else if(result===null||result===undefined)reject(Error('宿主请求失败或已取消'))
        else resolve(result)
      }
      const timer=setTimeout(()=>finish(null),timeout)
      pending.set(id,{owner,finish})
      enqueue({...message,request:id})
    })
  }
  function analyze(owner,input){
    ensure(nativePlayer,'当前宿主未提供原生播放器统计')
    return request(owner,{type:'playerAnalyze',value:input},3000)
  }
  function next(reply){
    if(reply){
      const item=pending.get(reply.request)
      if(item)item.finish(reply.error?{__error:String(reply.error).slice(0,240)}:reply.result)
    }
    if(closed)return null
    while(reports.length){
      const message=reports.shift()
      if(message.type!=='playerAnalyze'||pending.has(message.request))return message
    }
    return new Promise(resolve=>{deliver=resolve})
  }
  function ensure(test,message){if(!test)throw Error(message)}
  function playbackSpeed(video){
    return clock?.video===video&&video.playbackRate===0?clock.nominal:video.playbackRate
  }
  function releaseClock(){
    if(!clock)return
    const {video,previous,changed}=clock
    clock=null
    video.removeEventListener('emptied',releaseClock)
    video.removeEventListener('ended',releaseClock)
    video.removeEventListener('ratechange',changed)
    if(video.playbackRate===0){
      video.playbackRate=previous
      showSpeed(video,previous)
    }
  }
  function holdClock(owner,video,nominal){
    ensure(Number.isFinite(nominal)&&nominal>0,'无效时间比例')
    ensure(!clock||clock.owner===owner,'已有插件控制播放时钟')
    releaseClock()
    const previous=video.playbackRate||1
    const changed=()=>{if(video.playbackRate!==0)releaseClock()}
    video.playbackRate=0
    clock={owner,video,previous,nominal,changed,token:++seq}
    showSpeed(video,nominal)
    video.addEventListener('emptied',releaseClock)
    video.addEventListener('ended',releaseClock)
    video.addEventListener('ratechange',changed)
    return clock.token
  }
  function video(){
    const current=activeVideo()
    ensure(current,'请先打开点播视频')
    return current
  }
  const events=new Set(['play','pause','ended','ratechange','videoChanged','loadedmetadata',
    'playing','waiting','timeupdate','seeking','seeked','volumechange','durationchange',
    'progress','canplay','resize','enterpictureinpicture','leavepictureinpicture'])
  function playing(current){
    return !current.paused&&!current.ended&&!current.seeking&&current.readyState>=3
  }
  function resolution(current){return {width:current.videoWidth,height:current.videoHeight}}
  function snapshot(current){
    return {time:current.currentTime,duration:current.duration,speed:playbackSpeed(current),volume:current.volume,
      muted:current.muted,paused:current.paused,playing:playing(current),ended:current.ended,
      seeking:current.seeking,readyState:current.readyState,...resolution(current)}
  }
  function intervals(ranges){
    return Array.from({length:ranges.length},(_,index)=>({start:ranges.start(index),end:ranges.end(index)}))
  }
  const statFields=new Map([
    ['getProgress','progress'],['getRemainingTime','remainingAtSpeed'],['getBufferedAhead','bufferedAhead'],
    ['getPlayedDuration','playedSeconds'],['getCompletionRate','playedFraction']
  ])
  function toast(message){
    const node=document.createElement('div')
    node.className='betterbili-toast'
    node.style.cssText='position:fixed;left:50%;top:12%;transform:translateX(-50%);z-index:2147483647;background:#171823dd;color:white;padding:8px 16px;border-radius:9px;pointer-events:none'
    node.textContent=String(message).slice(0,100)
    ;(document.fullscreenElement||document.body).append(node)
    setTimeout(()=>node.remove(),1400)
  }
  function keydown(event){
    if(event.ctrlKey||event.metaKey||event.shiftKey||event.isComposing||event.repeat||event.defaultPrevented)return
    const callback=keys.get((event.altKey?'Alt+':'')+event.code)
    if(!callback||event.target.isContentEditable||event.target.closest?.('input,textarea,select,[role=textbox]'))return
    event.preventDefault()
    event.stopPropagation()
    callback()
  }
  function install(plugin){
    const id=plugin.manifest.slug
    if(running.has(id))return
    const grants=new Set(plugin.manifest.permissions),clean=new Map(),menus=new Map(),actions=new Set()
    const home=homeAdapter?.((operation,bvid)=>request(id,{type:'home',slug:id,hash:plugin.sha256,operation,bvid}))
    let displayKey,view
    let sdk,disabled=false,loop,mirror,danmaku
    const log=message=>report(plugin,'log',message)
    function remove(key){
      const callback=clean.get(key)
      clean.delete(key)
      if(!callback)return
      try{callback()}catch(error){log('清理失败 · '+String(error?.message||error))}
    }
    function dispose(){
      if(disabled)return
      disabled=true
      for(const item of pending.values())if(item.owner===id)item.finish(null)
      for(const key of [...clean.keys()])remove(key)
      home?.dispose()
      ui?.cancel(id)
      if(clock?.owner===id)releaseClock()
      try{loop?.()}catch(error){log('清理失败 · '+String(error?.message||error))}
      loop=null
      try{mirror?.()}catch(error){log('清理失败 · '+String(error?.message||error))}
      mirror=null
      try{danmaku?.remove()}catch{}
      danmaku=null
      const stopping=sdk
      if(stopping)Promise.resolve().then(()=>stopping.stop()).catch(error=>log('停止失败 · '+String(error?.message||error)))
      running.delete(id)
    }
    function fail(error){
      if(disabled)return
      const message=String(error?.message||error).slice(0,240)
      report(plugin,'failure',{stage:'runtime',message})
      dispose()
    }
    function fire(key,value){
      if(disabled||!sdk)return
      Promise.resolve().then(()=>sdk.fire(key,value)).catch(error=>{
        report(plugin,'failure',{stage:'event',message:String(error?.message||error).slice(0,240)})
        dispose()
      })
    }
    function subscribe(op,name,key){
      ensure(Number.isSafeInteger(key)&&!clean.has(key)&&clean.size<24,'订阅无效或过多')
      if(op==='viewOpen'){
        ensure(createView&&plugin.view,'插件界面资源不可用')
        ensure(!view,'插件界面已打开')
        if(home)ensure(grants.has('home.ui'),'缺少权限 home.ui')
        const close=()=>{remove(key);fire(key,{closed:true})}
        view=createView(plugin.view,name,home,close,value=>fire(key,{message:value}),detectTheme)
        clean.set(key,()=>{const current=view;view=null;current?.dispose()})
      }else if(op==='homeRefresh')clean.set(key,home.onRefresh(items=>fire(key,items)))
      else if(op==='homeButton')clean.set(key,home.addButton(name,()=>fire(key)))
      else if(op==='homeShow'){
        ensure(!view,'请先关闭插件界面')
        const release=home.show(name,event=>fire(key,event))
        if(displayKey!==undefined)remove(displayKey)
        displayKey=key
        clean.set(key,release)
      }else if(op==='menu'){
        ensure(ui,'播放窗口不支持控制菜单')
        const handle=ui.mount(name,value=>fire(key,value))
        menus.set(name.target,handle)
        clean.set(key,()=>{menus.delete(name.target);handle.dispose()})
      }else if(op==='hotkey'){
        ensure(typeof name==='string'&&/^(Alt\+Key[A-Z]|Alt\+Arrow(Left|Right)|BracketLeft|BracketRight|Backslash)$/.test(name),'快捷键不支持')
        ensure(!keys.has(name),'快捷键冲突 '+name)
        if(!keys.size)window.addEventListener('keydown',keydown,true)
        keys.set(name,()=>fire(key))
        clean.set(key,()=>{keys.delete(name);if(!keys.size)window.removeEventListener('keydown',keydown,true)})
      }else if(op==='event'){
        ensure(events.has(name),'未知播放事件')
        const event=name==='videoChanged'?'loadedmetadata':name
        const frequent=event==='timeupdate'||event==='progress'
        let previous,deadline=0
        const listener=current=>{
          const currentVideo=current.target
          if(currentVideo.tagName!=='VIDEO'||currentVideo!==activeVideo())return
          if(frequent){
            const now=performance.now()
            if(previous===currentVideo&&now<deadline&&!currentVideo.paused&&!currentVideo.ended)return
            previous=currentVideo
            deadline=now+250
          }
          fire(key,snapshot(currentVideo))
        }
        document.addEventListener(event,listener,true)
        clean.set(key,()=>document.removeEventListener(event,listener,true))
      }else{
        ensure(typeof name==='string'&&name.trim()&&name.length<=20,'按钮标题应为 1 到 20 字')
        let bar=document.getElementById('betterbili-tools')
        if(!bar){
          bar=document.createElement('div')
          bar.id='betterbili-tools'
          bar.style.cssText='position:fixed;left:16px;top:58px;display:flex;gap:8px;z-index:2000;-webkit-app-region:no-drag'
          document.body.append(bar)
        }
        const button=document.createElement('button')
        button.textContent=name
        button.title=plugin.manifest.name
        button.style.cssText='cursor:pointer;font-size:13px;background:#212121bf;color:white;border:none;border-radius:6px;padding:6px 10px'
        button.onclick=()=>fire(key)
        bar.append(button)
        clean.set(key,()=>{button.remove();if(!bar.children.length)bar.remove()})
      }
    }
    const required=new Map([
      ...['event','getTime','getSpeed','getDuration','getState','getStats',...statFields.keys(),'getBuffered','getResolution',
        'isPlaying','isPaused','getVolume','isMuted'].map(op=>[op,'player.read']),
      ...['holdClock','stepClock','releaseClock','play','pause','seek','seekBy','setSpeed',
        'setVolume','setMuted','toggleMute','toggleMirror','togglePiP','setLoop','clearLoop'].map(op=>[op,'player.control']),
      ['info','video.read'],['config','storage'],['toast','ui'],['button','ui'],['menu','ui'],['updateMenu','ui'],['numberInput','ui'],
      ['viewOpen','ui.view'],['viewUpdate','ui.view'],['homeRead','home.read'],['homeRefresh','home.read'],['homeButton','home.ui'],
      ['homeShow','home.ui'],['homeRestore','home.ui'],['videoOpen','video.open'],
      ['hotkey','hotkey'],['danmaku','danmaku.control'],
      ...['dataGet','dataSet','dataRemove','dataKeys','dataClear','dataSize'].map(op=>[op,'data'])
    ])
    async function call(op,args){
      ensure(!disabled,'插件已停用')
      const [first,second]=args
      if(op==='off')return remove(first)
      if(op==='log')return log(String(first).slice(0,240))
      if(op==='appInfo')return request(id,{type:'appInfo'})
      ensure(required.has(op)&&grants.has(required.get(op)),'缺少权限 '+(required.get(op)||op))
      if(op.startsWith('home')||op==='videoOpen')ensure(home,'请在首页使用')
      if(home&&required.get(op)==='ui')ensure(op==='toast','首页请使用 home 接口')
      switch(op){
        case 'viewOpen':return subscribe(op,first,second)
        case 'viewUpdate':ensure(view,'插件界面未打开');return view.update(first)
        case 'homeRead':return home.read()
        case 'homeRefresh':case 'homeButton':case 'homeShow':return subscribe(op,first,second)
        case 'homeRestore':return home.restore()
        case 'videoOpen':
          ensure(typeof first==='string'&&/^BV[a-zA-Z0-9]{10}$/.test(first),'视频编号无效')
          return request(id,{type:'home',slug:id,hash:plugin.sha256,operation:'open',bvid:first})
        case 'config':
          ensure(first&&typeof first==='object'&&!Array.isArray(first)&&new TextEncoder().encode(JSON.stringify(first)).length<=8192,'配置超出限制')
          return report(plugin,'config',first)
        case 'dataKeys':return request(id,{type:'data',slug:id,hash:plugin.sha256,op,args:[]})
        case 'dataSize':return request(id,{type:'data',slug:id,hash:plugin.sha256,op,args:[]})
        case 'dataClear':return request(id,{type:'data',slug:id,hash:plugin.sha256,op,args:[]})
        case 'dataGet':case 'dataRemove':return request(id,{type:'data',slug:id,hash:plugin.sha256,op,args:[first]})
        case 'dataSet':return request(id,{type:'data',slug:id,hash:plugin.sha256,op,args:[first,second]})
        case 'hotkey':case 'event':case 'button':case 'menu':return subscribe(op,first,second)
        case 'updateMenu':
          ensure(menus.has(first),'菜单未注册')
          return menus.get(first).update(second)
        case 'numberInput':return ui.ask(id,first)
        case 'toast':return toast(first)
        case 'danmaku':
          danmaku?.remove()
          danmaku=first===false?hideDanmaku():null
          return
        case 'releaseClock':
          if(clock?.owner===id&&clock.token===first)releaseClock()
          return
        case 'stepClock':{
          if(clock?.owner!==id||clock.token!==first)return false
          const current=clock.video
          if(activeVideo()!==current||current.playbackRate!==0||current.ended){releaseClock();return false}
          ensure(Number.isFinite(second),'无效时间增量')
          if(!current.paused&&!current.seeking&&current.readyState>=2){
            current.currentTime=Math.max(0,Math.min(current.duration,current.currentTime+second))
            if(current.currentTime>=current.duration){releaseClock();return false}
          }
          return true
        }
        case 'clearLoop':loop?.();return
      }
      const current=video()
      if(op==='getStats'||statFields.has(op)){
        const result=await analyze(id,{time:current.currentTime,duration:current.duration,speed:playbackSpeed(current),
          buffered:intervals(current.buffered),played:intervals(current.played)})
        return op==='getStats'?result:result[statFields.get(op)]
      }
      switch(op){
        case 'getTime':return current.currentTime
        case 'getDuration':return current.duration
        case 'getSpeed':return playbackSpeed(current)
        case 'getState':return snapshot(current)
        case 'getBuffered':return intervals(current.buffered)
        case 'getResolution':return resolution(current)
        case 'isPlaying':return playing(current)
        case 'isPaused':return current.paused
        case 'getVolume':return current.volume
        case 'isMuted':return current.muted
        case 'setVolume':
          ensure(Number.isFinite(first)&&first>=0&&first<=1,'音量必须在 0 到 1 之间')
          current.volume=first
          return
        case 'setMuted':
          ensure(typeof first==='boolean','静音开关必须是布尔值')
          current.muted=first
          return
        case 'toggleMute':current.muted=!current.muted;return current.muted
        case 'seek':case 'seekBy':{
          ensure(Number.isFinite(first),'无效跳转秒数')
          if(!nativePlayer){
            current.currentTime=Math.min(current.duration,Math.max(0,op==='seek'?first:current.currentTime+first))
            return
          }
          const source=current.currentSrc,currentCheck=()=>ensure(!disabled&&activeVideo()===current&&current.currentSrc===source,'播放窗口已变化')
          const job=seekQueue.then(async()=>{
            currentCheck()
            const time=current.currentTime,{seekTarget}=await analyze(id,{time,duration:current.duration,seekBy:op==='seek'?first-time:first})
            currentCheck()
            ensure(Number.isFinite(seekTarget),'无效跳转结果')
            current.currentTime=seekTarget
          })
          seekQueue=job.catch(()=>{})
          return job
        }
        case 'info':return {title:document.title,duration:current.duration}
        case 'play':await current.play();return
        case 'pause':current.pause();return
        case 'setSpeed':
          ensure(Number.isFinite(first)&&first>0,'无效速度')
          try{if(current.playbackRate!==first)current.playbackRate=first}
          catch(error){throw Error(error.name+': '+error.message)}
          if(clock?.video===current)releaseClock()
          showSpeed(current,first)
          return
        case 'holdClock':return holdClock(id,current,first)
        case 'setLoop':{
          ensure(Number.isFinite(first)&&Number.isFinite(second)&&first>=0&&second<=current.duration&&second-first>=.5,'无效循环区间')
          loop?.()
          const tick=()=>{if(current.currentTime>=second)current.currentTime=first}
          loop=()=>{current.removeEventListener('timeupdate',tick);current.removeEventListener('emptied',loop);loop=null}
          current.addEventListener('timeupdate',tick)
          current.addEventListener('emptied',loop)
          current.currentTime=first
          return
        }
        case 'toggleMirror':{
          if(mirror){mirror();return false}
          const original=current.style.scale
          current.style.scale='-1 1'
          mirror=()=>{current.style.scale=original;current.removeEventListener('emptied',mirror);mirror=null}
          current.addEventListener('emptied',mirror)
          return true
        }
        case 'togglePiP':
          if(document.pictureInPictureElement)await document.exitPictureInPicture()
          else if(document.pictureInPictureEnabled&&!current.disablePictureInPicture)await current.requestPictureInPicture()
          else throw Error('此视频暂不支持画中画')
          return
      }
    }
    running.set(id,{dispose,key:plugin.key})
    try{
      if(plugin.source)sdk=workerHost(plugin.source,plugin.config,client,call,fail,()=>report(plugin,'startup'))
      else{
        sdk=client(call,plugin.config)
        plugin.register(sdk.plugin,sdk.bili)
        sdk.start().then(()=>report(plugin,'startup'),fail)
      }
    }catch(error){fail(error)}
  }
  function apply(list,force){
    const wanted=new Map(list.map(plugin=>[plugin.manifest.slug,plugin.key]))
    for(const [id,entry] of [...running])if(force===id||entry.key!==wanted.get(id))entry.dispose()
    for(const plugin of list)if(!running.has(plugin.manifest.slug))install(plugin)
  }
  window.__betterBiliRuntime={apply,next}
  window.addEventListener('pagehide',event=>{
    if(event.persisted)return
    closed=true
    if(deliver){const resolve=deliver;deliver=null;resolve(null)}
    apply([])
    delete window.__betterBiliRuntime
  })
}
