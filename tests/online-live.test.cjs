'use strict'
// Optional smoke test against the public catalog. Isolated installation directory,
// no Bilibili process and no execution of downloaded plugins.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const vm=require('node:vm')
const {setTimeout:delay}=require('node:timers/promises')

async function test(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'betterbili-market-live-'))
  try{
    const addon={exports:{}}
    process.dlopen(addon,path.resolve(__dirname,'../release/BetterBili.Core.dll'))
    const core=addon.exports
    const entry={exports:{}}
    vm.runInThisContext('(function(module){'+core.resource('framework/bootstrap.cjs')+'})')(entry)
    let finished=false, failure, id=0
    const page={
      getURL:()=> 'https://bilipc.bilibili.com/index.html',
      isDestroyed:()=>false,once(){},on(){},executeJavaScript:async()=>true,
      async executeJavaScriptInIsolatedWorld(world,[{code}]){
        const prefix='window.betterBiliNext('
        if(!code.startsWith(prefix))return
        const reply=JSON.parse(code.slice(prefix.length,-1))
        if(!reply)return {id:++id}
        if(reply.error)throw Error(reply.error)
        const state=reply.value
        if(state.marketStatus==='checking'||state.coreUpdate?.status==='checking'){
          await delay(250)
          return {id:++id,payload:{action:'marketStatus'}}
        }
        assert.equal(state.marketStatus,'online')
        assert.equal(state.coreUpdate.status,'ready')
        assert.equal(state.coreUpdate.current,core.version())
        for(const slug of ['quick-replay','speed-plus']){
          if(state.installed[slug])continue
          const card=state.catalog.find(p=>p.slug===slug)
          assert(card?.online&&card.compatible,slug)
          return {id:++id,payload:{action:'install',slug,hash:card.hash,online:true}}
        }
        finished=true
        return null
      }
    }
    const electron={app:{on(){}},webContents:{getAllWebContents:()=>[page]}}
    entry.exports(core,{root,vm,require,electron,argv:[],log:msg=>{
      if(msg.includes('市场:'))failure=msg
    }})
    const deadline=Date.now()+100000
    while(!finished&&!failure&&Date.now()<deadline)await delay(100)
    assert(finished,failure||'Live market timed out')
    const state=core.stateLoad(path.join(root,'plugin-state.json')).data
    assert.deepEqual(Object.keys(state.plugins).sort(),['quick-replay','speed-plus'])
    console.log('PASS live DLL: public index, both downloads, validation and isolated installation')
  }finally{fs.rmSync(root,{recursive:true,force:true})}
}
test().catch(error=>{console.error(error);process.exitCode=1})
