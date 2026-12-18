'use strict'

module.exports = function recovery(load, save, config, log) {
  const {slug}=require('./rules.cjs')
  function report({slug:id,hash,type,value}){
    const state=load(),plugin=state.plugins[slug(id)]
    if(!plugin?.enabled||hash!==plugin.sha256)return {reload:false}
    if(type==='log')log(id,value)
    if(type==='config'&&plugin.manifest.permissions.includes('storage')){
      config(state,id,value,plugin.manifest);save(state)
    }
    if(type==='startup'&&state.failures[id]){
      delete state.failures[id];delete plugin.quarantined;delete plugin.failure
      save(state);return {reload:false,changed:true}
    }
    if(type==='failure'){
      const detail=typeof value==='string'?{message:value}:value||{}
      const message=String(detail.message||'插件启动失败').slice(0,240),previous=state.failures[id]||{count:0}
      state.failures[id]={count:(previous.count||0)+1,message,stage:String(detail.stage||'startup').slice(0,24),at:new Date().toISOString()}
      log(id,'失败 · '+message)
      if(state.failures[id].count>=2){
        plugin.enabled=false;plugin.quarantined=true;plugin.failure=message
        if(Object.values(state.plugins).filter(item=>item.quarantined).length>=3)state.safe_mode=true
      }
      save(state)
      return {reload:true,changed:true,quarantined:plugin.quarantined===true,safeMode:state.safe_mode}
    }
    return {reload:false}
  }
  return { report }
}
