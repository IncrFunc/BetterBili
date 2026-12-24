'use strict'
// A sandboxed document creates a dedicated worker. Only the worker sees plugin source.
module.exports=function workerHost(source,config,client,call,onError,onReady){
  function runner(){
    let worker
    addEventListener('message',e=>{
      if(e.source!==parent)return
      if(!worker&&e.data?.start){
        const url=URL.createObjectURL(new Blob([e.data.start],{type:'text/javascript'}))
        worker=new Worker(url)
        URL.revokeObjectURL(url)
        worker.onmessage=msg=>parent.postMessage(msg.data,'*')
        worker.onerror=err=>parent.postMessage({type:'error',message:String(err?.message||'Worker 错误').slice(0,240)},'*')
      }else if(worker)worker.postMessage(e.data)
    })
  }
  function bootstrap(client,config,register){
    const replies=new Map()
    let seq=0,stopping=false,cleaned=false
    const send=value=>postMessage(value)
    const messageOf=err=>String(err?.message||err).slice(0,240)
    const fail=err=>{if(!stopping)send({type:'error',message:messageOf(err)})}
    function rejectPending(message){
      for(const item of replies.values())item.reject(Error(message))
      replies.clear()
    }
    function call(op,args){
      if(stopping&&op!=='log')return Promise.reject(Error('插件已停止'))
      return new Promise((resolve,reject)=>{
        const id=++seq
        replies.set(id,{resolve,reject})
        send({type:'call',op,args,id})
      })
    }
    const sdk=client(call,config)
    const onUnhandled=event=>{
      if(stopping)return
      event.preventDefault?.()
      fail(event.reason)
    }
    function cleanup(){
      if(cleaned)return
      cleaned=true
      removeEventListener('unhandledrejection',onUnhandled)
      removeEventListener('message',onMessage)
      rejectPending('插件已停止')
    }
    async function stop(){
      if(stopping)return
      stopping=true
      rejectPending('插件已停止')
      let error=''
      try{await sdk.stop()}catch(err){error=messageOf(err)}
      send(error?{type:'stopped',error}:{type:'stopped'})
      cleanup()
    }
    async function onMessage(event){
      const m=event.data
      if(!m||typeof m!=='object')return
      if(m.type==='reply'){
        const item=replies.get(m.id)
        if(!item)return
        replies.delete(m.id)
        if(m.error)item.reject(Error(String(m.error)))
        else item.resolve(m.value)
      }else if(m.type==='event'){
        if(stopping)return
        try{await sdk.fire(m.id,m.value)}catch(err){fail(err)}
      }else if(m.type==='stop')await stop()
    }
    addEventListener('unhandledrejection',onUnhandled)
    addEventListener('message',onMessage)
    try{
      register(sdk.plugin,sdk.bili)
      sdk.start().then(()=>{if(!stopping)send({type:'ready'})},err=>{if(!stopping)fail(err)})
    }catch(err){fail(err)}
  }
  const frame=document.createElement('iframe')
  frame.hidden=true
  frame.sandbox='allow-scripts'
  frame.referrerPolicy='no-referrer'
  frame.srcdoc=`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; worker-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'"><script>(${runner})()</script>`
  let stopped=false,removed=false,limit=0,reset=Date.now(),kill,startup,settleStop,stopPromise
  const send=data=>{
    if(removed)return
    try{frame.contentWindow?.postMessage(data,'*')}catch{}
  }
  function remove(){
    if(removed)return
    removed=true
    clearTimeout(kill)
    clearTimeout(startup)
    window.removeEventListener('message',receive)
    frame.remove()
  }
  function settleStopResult(error){
    const pending=settleStop
    settleStop=null
    if(!pending)return
    if(error)pending.reject(Error(String(error)))
    else pending.resolve()
  }
  function fail(message){
    if(stopped)return
    stopped=true
    send({type:'stop'})
    remove()
    onError(String(message).slice(0,240))
  }
  startup=setTimeout(()=>fail('插件启动超时'),6000)
  async function receive(e){
    if(e.source!==frame.contentWindow||e.origin!=='null'||!e.data)return
    const msg=e.data
    if(stopped){
      if(msg.type==='stopped'){
        remove()
        settleStopResult(msg.error||null)
      }else if(msg.type==='call'&&Number.isSafeInteger(msg.id)){
        if(msg.op==='log')send({type:'reply',id:msg.id})
        else send({type:'reply',id:msg.id,error:'插件已停止'})
      }
      return
    }
    if(Date.now()-reset>1000){limit=0;reset=Date.now()}
    if(++limit>100)return fail('插件调用过于频繁，已停止')
    if(msg.type==='error')return fail(msg.message)
    if(msg.type==='ready'){clearTimeout(startup);onReady?.();return}
    if(msg.type!=='call'||!Number.isSafeInteger(msg.id)||!Array.isArray(msg.args)||typeof msg.op!=='string')return
    try{
      const limit=['homeShow','dataSet','viewOpen','viewUpdate'].includes(msg.op)?1100000:10000
      if(JSON.stringify(msg.args).length>limit)throw Error('请求过长')
      const value=await call(msg.op,msg.args)
      send({type:'reply',id:msg.id,value})
    }catch(err){send({type:'reply',id:msg.id,error:String(err?.message||err).slice(0,240)})}
  }
  window.addEventListener('message',receive)
  frame.addEventListener('load',()=>{
    if(!stopped)send({start:'"use strict";('+bootstrap+')('+client+','+JSON.stringify(config)+',function(plugin,bili){\n'+source+'\n})'})
  },{once:true})
  document.body.append(frame)
  return {fire:(id,value)=>send({type:'event',id,value}),stop(){
    if(stopPromise)return stopPromise
    if(stopped||removed)return Promise.resolve()
    stopped=true
    clearTimeout(startup)
    stopPromise=new Promise((resolve,reject)=>{settleStop={resolve,reject}})
    send({type:'stop'})
    kill=setTimeout(()=>{remove();settleStopResult('插件停止超时')},200)
    return stopPromise
  }}
}
