'use strict'

// Serialized with the runtime. The document receives only the plugin's view model.
module.exports=function createView(files,options,home,close,emit,detectTheme){
  if(!options||typeof options.title!=='string'||!options.title.trim()||options.title.length>64)
    throw Error('界面标题无效')
  const frame=document.createElement('iframe')
  frame.title=options.title
  frame.sandbox='allow-scripts'
  frame.referrerPolicy='no-referrer'
  frame.style.cssText='display:block;width:100%;height:100%;border:0;background:var(--bg1,#fff)'
  const channel=new MessageChannel()
  const port=channel.port1
  let disposed=false,connected=false,model=options.data??null,detach,timeout
  let start=Date.now(),count=0
  function bootstrap(){
    let listener,port
    window.view=Object.freeze({
      onUpdate(fn){listener=fn},
      send(message){port.postMessage({message})},
      close(){port.postMessage({closed:true})}
    })
    function connect(event){
      if(event.source!==parent||!event.ports[0]||port)return
      removeEventListener('message',connect)
      port=event.ports[0]
      port.onmessage=({data})=>{
        document.documentElement.dataset.theme=data.theme
        listener?.(data.model)
      }
      port.postMessage({ready:true})
    }
    addEventListener('message',connect)
  }
  const nonce=Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16).padStart(8,'0')).join('')
  const policy="default-src 'none'; base-uri 'none'; form-action 'none'; img-src data: https://*.hdslb.com; style-src 'unsafe-inline'; script-src 'nonce-"+nonce+"'"
  const script=source=>'<script nonce="'+nonce+'">'+source.replace(/<\/script/gi,'<\\/script')+'</script>'
  frame.srcdoc='<!doctype html><html data-theme="'+detectTheme()+'"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+policy+'">'+
    script('('+bootstrap+')()')+'<style>'+files.css+'</style><body>'+files.html+script(files.js)
  function sync(){
    if(!connected||disposed)return
    port.postMessage({theme:detectTheme(),model})
  }
  const observer=new MutationObserver(()=>{
    if(!frame.isConnected)close()
    else sync()
  })
  port.onmessage=({data})=>{
    if(disposed||!data)return
    if(Date.now()-start>1000){start=Date.now();count=0}
    if(++count>100||data.closed===true){close();return}
    if(data.ready&&!connected){connected=true;clearTimeout(timeout);sync();return}
    if(!connected||!Object.hasOwn(data,'message'))return
    try{
      const json=JSON.stringify(data.message)
      if(json.length<=16384)emit(JSON.parse(json))
    }catch{}
  }
  let loaded=false
  frame.onload=()=>{
    if(disposed)return
    if(loaded){close();return}
    loaded=true
    frame.contentWindow.postMessage(null,'*',[channel.port2])
  }
  function dispose(){
    if(disposed)return
    disposed=true
    clearTimeout(timeout)
    observer.disconnect()
    port.close()
    channel.port2.close()
    frame.onload=null
    detach?.()
    frame.remove()
  }
  try{
    if(home)detach=home.mountView(frame,close)
    else{
      const dialog=document.createElement('dialog')
      dialog.style.cssText='width:min(720px,90vw);height:min(540px,80vh);border:0;border-radius:14px;padding:0;background:var(--bg1,#fff)'
      dialog.setAttribute('aria-label',options.title)
      dialog.oncancel=close
      dialog.onclick=e=>{if(e.target===dialog)close()}
      dialog.append(frame)
      document.body.append(dialog)
      detach=()=>dialog.remove()
      dialog.showModal()
    }
    observer.observe(document.documentElement,{attributes:true,attributeFilter:['class','data-theme']})
    observer.observe(document.body,{attributes:true,attributeFilter:['class','data-theme']})
    observer.observe(frame.parentElement.parentElement,{childList:true})
    timeout=setTimeout(close,5000)
  }catch(error){dispose();throw error}
  return {dispose,update(data){model=data;sync()}}
}
