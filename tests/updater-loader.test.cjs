'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')

async function wait(check){
  for(let index=0;index<100;index++){
    if(check())return
    await new Promise(resolve=>setTimeout(resolve,10))
  }
  throw Error('timed out')
}

async function main(){
  const addon={exports:{}}
  process.dlopen(addon,path.resolve(__dirname,'../release/BetterBili.Core.dll'))
  const core=addon.exports
  const loader=require('../framework/loader.cjs')
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'betterbili-updater-loader-'))
  try{
    const token='0123456789abcdef0123456789abcdef'
    const ack=path.join(root,'updates','ack-'+token+'.json')
    process.env.BETTERBILI_UPDATE_TOKEN=token
    process.env.BETTERBILI_UPDATE_ACK=ack
    process.env.BETTERBILI_UPDATE_VERSION='2.0.0'
    const noPages={app:{on(){},whenReady:async()=>{}},webContents:{getAllWebContents:()=>[]}}
    loader.start({electron:noPages,core,root,platform:{},launchUpdater(){},quit(){}})
    assert.deepEqual(JSON.parse(fs.readFileSync(ack,'utf8')),{token,version:'2.0.0',pid:process.pid})
    assert.equal(process.env.BETTERBILI_UPDATE_TOKEN,undefined)

    const handlers={},events=[{type:'market-request',id:1,payload:{action:'installCoreUpdate'}},null]
    const page={
      getURL:()=> 'https://bilipc.bilibili.com/index.html',isDestroyed:()=>false,
      on(name,fn){(handlers[name]??=[]).push(fn)},once(name,fn){handlers[name]=[fn]},
      executeJavaScript:async()=>true,
      executeJavaScriptInIsolatedWorld(world,[{code}]){
        if(world===1227&&code.startsWith('window.betterBiliNext('))return Promise.resolve(events.length?events.shift():null)
        return Promise.resolve()
      }
    }
    const launched=[],changes=[]
    const store={
      active:()=>[],snapshot:()=>({catalog:[],coreUpdate:{current:'2.0.0'},marketStatus:'online',installed:{}}),
      refreshOnline:async()=>{},marketChange:async value=>{changes.push(value)},log(){},
      prepareCoreUpdate:host=>({executable:'updater.exe',args:['--host',host],cwd:root,token})
    }
    let created,quits=0
    const electron={app:{on(name,fn){if(name==='web-contents-created')created=fn},quit(){quits++}},
      webContents:{getAllWebContents:()=>[]}}
    loader.start({electron,core,root,platform:store,launchUpdater:async plan=>{launched.push(plan)},quit:()=>{quits++}})
    created(null,page)
    handlers['dom-ready'][0]()
    await wait(()=>quits===1)
    assert.equal(launched.length,1)
    assert.deepEqual(launched[0].args,['--host',process.execPath])
    assert.equal(changes.length,0)
    console.log('PASS updater loader: startup confirmation, helper launch and client quit')
  }finally{
    delete process.env.BETTERBILI_UPDATE_TOKEN
    delete process.env.BETTERBILI_UPDATE_ACK
    delete process.env.BETTERBILI_UPDATE_VERSION
    fs.rmSync(root,{recursive:true,force:true})
  }
}
main().catch(error=>{console.error(error);process.exitCode=1})
