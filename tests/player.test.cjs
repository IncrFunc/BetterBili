'use strict'
// Run with Node 22+, Playwright and Edge. All requests are served in memory.
const fs=require('node:fs')
const path=require('node:path')
const {chromium}=require('playwright')

async function exercise(runtime,base64){
  const check=(ok,label)=>{if(!ok)throw Error(label)}
  const reject=async(fn,pattern)=>{
    try{await fn()}catch(e){if(pattern.test(e.message))return;throw e}
    throw Error('Expected rejection '+pattern)
  }
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  async function until(fn,label){
    for(let i=0;i<150;i++){
      if(fn())return
      await delay(20)
    }
    throw Error('Timeout '+label)
  }
  runtime(location.origin+location.pathname)
  const api=window.__betterBiliRuntime
  const fixture=(slug,permissions)=>({
    manifest:{slug,permissions},config:{},key:slug,
    register(plugin,bili){this.player=bili.player;plugin.onLoad(()=>{})}
  })
  const reader=fixture('reader',['player.read'])
  const controller=fixture('controller',['player.control'])
  api.apply([reader,controller])
  const r=reader.player,c=controller.player
  await reject(()=>r.getState(),/点播/)
  await reject(()=>r.setVolume(.5),/权限/)
  await reject(()=>c.getState(),/权限/)
  await reject(()=>c.getStats(),/权限/)
  await reject(()=>c.getCompletionRate(),/权限/)
  await reject(()=>c.on('timeupdate',()=>{}),/权限/)
  await reject(()=>r.on('invalid',()=>{}),/未知/)
  const v=document.createElement('video')
  document.body.append(v)
  const events=[]
  for(const name of ['videoChanged','loadedmetadata','playing','pause','timeupdate','seeked','volumechange']){
    await r.on(name,state=>events.push({name,state}))
  }
  v.src='data:video/webm;base64,'+base64
  await until(()=>v.readyState>=3&&events.some(e=>e.name==='videoChanged'),'metadata')
  const first=await r.getState()
  await reject(()=>r.getStats(),/宿主未提供/)
  check(first.width===160&&first.height===90&&first.duration===8&&first.paused,'initial state')
  check((await r.getResolution()).width===160,'resolution')
  check(events.some(e=>e.name==='loadedmetadata'),'metadata alias')
  const ranges=await r.getBuffered()
  check(ranges.length>0&&ranges[0].start===0&&ranges[0].end>0,'buffered')
  await c.setMuted(true)
  await c.setVolume(.375)
  check(await r.isMuted()&&await r.getVolume()===.375,'volume independent of mute')
  check(await c.toggleMute()===false&&!v.muted,'toggle')
  for(const x of [NaN,Infinity,-.1,1.1,'1',null])await reject(()=>c.setVolume(x),/音量/)
  await reject(()=>c.setMuted(1),/布尔/)
  await reject(()=>c.seekBy(NaN),/跳转/)
  check(v.volume===.375,'invalid volume unchanged')
  await c.seekBy(100)
  await until(()=>!v.seeking,'seek end')
  check(v.currentTime===8,'end clamp')
  await c.seekBy(-100)
  await until(()=>!v.seeking,'seek start')
  check(v.currentTime===0,'start clamp')
  await c.seekBy(2)
  await until(()=>!v.seeking&&events.some(e=>e.name==='seeked'&&e.state.time===2),'seek event')
  await c.setMuted(true)
  await c.play()
  await until(()=>v.currentTime>2.4,'playback')
  check(await r.isPlaying()&&!(await r.isPaused()),'playing')
  const count=()=>events.filter(e=>e.name==='timeupdate').length
  const before=count()
  for(let n=0;n<50;n++)v.dispatchEvent(new Event('timeupdate'))
  await Promise.resolve()
  check(count()-before<=1,'throttle')
  await c.pause()
  await until(()=>events.some(e=>e.name==='pause'),'pause event')
  check(await r.isPaused()&&!(await r.isPlaying()),'paused')
  check(events.some(e=>e.name==='playing')&&events.some(e=>e.name==='timeupdate'&&e.state.time>2),'progress')
  let hits=0
  const off=await r.on('volumechange',()=>hits++)
  await off()
  const external={manifest:{slug:'probe',permissions:['player.read']},config:{},key:'probe',
    source:`plugin.onLoad(async()=>{
      await bili.player.on('volumechange',state=>plugin.log('volume',state.volume))
      await plugin.log('ready')
    })`}
  api.apply([reader,controller,external])
  async function report(){
    while(true){
      const message=await Promise.race([api.next(),delay(6000).then(()=>{throw Error('Worker timeout')})])
      if(message?.type!=='startup')return message
    }
  }
  check((await report()).value==='ready','worker started')
  await c.setVolume(.625)
  check((await report()).value==='volume 0.625','worker state payload')
  check(hits===0,'unsubscribe')
  const final=events.length
  api.apply([])
  v.dispatchEvent(new Event('volumechange'))
  await delay(30)
  check(events.length===final,'dispose')
  const panel=fixture('custom-panel',['ui.view'])
  const denied=fixture('denied',[])
  panel.register=denied.register=function(plugin,bili){this.ui=bili.ui;plugin.onLoad(()=>{})}
  panel.view={html:'<p id="value"></p>',css:'body{color:red}',js:
    'view.onUpdate(data=>{document.querySelector("#value").textContent=data;view.send(data)})'}
  api.apply([panel,denied])
  const values=[]
  await reject(()=>denied.ui.openView({title:'denied'},()=>{}),/权限/)
  const release=await panel.ui.openView({title:'demo',data:'first'},e=>values.push(e.message))
  await until(()=>values[0]==='first','dialog ready')
  await panel.ui.updateView('second')
  await until(()=>values[1]==='second','dialog update')
  check(document.querySelector('dialog[open] iframe').sandbox.value==='allow-scripts','isolated panel')
  await release()
  check(!document.querySelector('dialog'),'dialog closed')
  await reject(()=>panel.ui.updateView('late'),/未打开/)
  api.apply([])
  return 'PASS video playback, volume, mute, seek, resolution, buffer, permissions, events, Worker, cleanup'
}

async function main(){
  const media=fs.readFileSync(path.join(__dirname,'fixtures/silent.webm'),'base64')
  const browser=await chromium.launch({channel:'msedge',headless:true})
  try{
    const page=await browser.newPage()
    await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'}))
    await page.goto('https://player.test/')
    console.log(await page.evaluate(`(${exercise})(${require('../framework/loader.cjs').runtimeCode()},${JSON.stringify(media)})`))
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})
