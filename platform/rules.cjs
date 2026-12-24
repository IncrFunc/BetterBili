'use strict'
const reserved=new Set(['constructor','prototype','con','prn','aux','nul',...Array.from({length:10},(_,i)=>'com'+i),...Array.from({length:10},(_,i)=>'lpt'+i)])
const permissions=['player.read','player.control','video.read','danmaku.control','ui','hotkey','storage','data','home.read','home.ui','video.open','ui.view']
const apiLevel=1,maxPackage=8388608,maxConfig=8192,maxData=5242880
function check(ok,message){if(!ok)throw Error(message)}
function slug(id){
  check(typeof id==='string'&&/^[a-z][a-z0-9-]{1,47}$/.test(id)&&!reserved.has(id),'插件标识无效或已保留')
  return id
}
function text(value,max){
  check(typeof value==='string'&&value.trim()&&value.length<=max&&!/[<>\x00-\x1f]/.test(value),'插件信息格式错误或过长')
  return value
}
function validId(value,max=48){return typeof value==='string'&&value.length<=max&&/^[a-zA-Z][A-Za-z0-9_-]*$/.test(value)}
module.exports={permissions,apiLevel,maxPackage,maxConfig,maxData,check,slug,text,validId}
