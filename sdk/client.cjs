'use strict'
// Shared by embedded and standalone player plugin workers.
module.exports=function client(call,config){
  const callbacks=new Map()
  let serial=0,init,cleanup,settings
  const invoke=(name,...args)=>Promise.resolve(call(name,args))
  const validKey=key=>typeof key==='string'&&/^[a-zA-Z][\w-]{0,47}$/.test(key)
  function requireKey(key){
    if(!validKey(key))throw Error('无效设置名')
    return key
  }
  async function replaceConfig(updated){
    await invoke('config',updated)
    config=updated
    if(typeof settings==='function')await settings({...config})
  }
  function subscribe(name,key,fn){
    if(typeof fn!=='function')throw Error('缺少回调函数')
    const id=++serial
    callbacks.set(id,fn)
    return invoke(name,key,id).then(()=>()=>{callbacks.delete(id);return invoke('off',id)},
      error=>{callbacks.delete(id);throw error})
  }
  const plugin={
    onLoad(fn){init=fn},
    onUnload(fn){cleanup=fn},
    onConfig(fn){settings=fn},
    getConfig(key,fallback){return Object.hasOwn(config,key)?config[key]:fallback},
    async setConfig(key,value){
      requireKey(key)
      await replaceConfig({...config,[key]:value})
    },
    log(...args){return invoke('log',args.map(String).join(' ').slice(0,240))}
  }
  const player={on:(event,fn)=>subscribe('event',event,fn)}
  for(const name of [
    'play','pause','seek','seekBy','getTime','getDuration','getSpeed','setSpeed',
    'getState','getBuffered','getResolution','isPlaying','isPaused',
    'getStats','getProgress','getRemainingTime','getBufferedAhead','getPlayedDuration','getCompletionRate',
    'getVolume','setVolume','isMuted','setMuted','toggleMute',
    'holdClock','stepClock','releaseClock','toggleMirror','togglePiP','setLoop','clearLoop'
  ]){
    player[name]=(...args)=>invoke(name,...args)
  }
  const bili={
    player,
    home:{
      getRecommendations:()=>invoke('homeRead'),
      onRefresh:fn=>subscribe('homeRefresh',null,fn),
      addButton:(options,fn)=>subscribe('homeButton',options,fn),
      showRecommendations:(items,options,fn)=>subscribe('homeShow',{...options,items},fn),
      restore:()=>invoke('homeRestore')
    },
    video:{getInfo:()=>invoke('info'),open:bvid=>invoke('videoOpen',bvid)},
    danmaku:{setVisible:value=>invoke('danmaku',value)},
    ui:{
      openView:(options,fn)=>subscribe('viewOpen',options,fn),
      updateView:data=>invoke('viewUpdate',data),
      menu:(definition,fn)=>subscribe('menu',definition,fn),
      updateMenu:(target,options)=>invoke('updateMenu',target,options),
      numberInput:options=>invoke('numberInput',options),
      toast:value=>invoke('toast',value),
      addButton:(label,fn)=>subscribe('button',label,fn)
    },
    hotkey:{register:(key,fn)=>subscribe('hotkey',key,fn)},
    storage:{
      get(key,fallback){return Object.hasOwn(config,key)?config[key]:fallback},
      keys(){return Object.keys(config)},
      async set(key,value){requireKey(key);await replaceConfig({...config,[key]:value})},
      async remove(key){requireKey(key);const updated={...config};delete updated[key];await replaceConfig(updated)},
      async clear(){await replaceConfig({})}
    },
    data:{
      get:(key,fallback)=>invoke('dataGet',requireKey(key)).then(result=>result.found?result.value:fallback),
      set:(key,value)=>invoke('dataSet',requireKey(key),value),
      remove:key=>invoke('dataRemove',requireKey(key)),
      keys:()=>invoke('dataKeys'),
      clear:()=>invoke('dataClear'),
      size:()=>invoke('dataSize')
    },
    app:{getInfo:()=>invoke('appInfo')}
  }
  return {plugin,bili,
    async start(){
      if(typeof init!=='function')throw Error('插件未注册 onLoad')
      await init()
      await settings?.({...config})
    },
    fire:(id,value)=>callbacks.get(id)?.(value),
    async stop(){callbacks.clear();await cleanup?.()}
  }
}
