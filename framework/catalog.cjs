'use strict'
// BetterBili is a pure plugin framework. All plugins come from external
// .bplugin packages or developer directories managed by platform.cjs.
const catalog=[]

function storage(root,catalogOrPlatform,validate,platform){
  const factory=platform||(typeof validate==='function'?validate:null)||(typeof catalogOrPlatform==='function'?catalogOrPlatform:null)
  const ext=typeof factory==='function'?factory(root,[]):null
  function snapshot(){
    if(ext)return ext.snapshot()
    return {catalog:[],installed:{},developer:false,logs:[],errors:[]}
  }
  function change(request){
    if(!ext)throw Error('插件管理器不可用')
    ext.change(request)
    return snapshot()
  }
  return {snapshot,change,local:snapshot,ext}
}

module.exports={catalog,storage}
