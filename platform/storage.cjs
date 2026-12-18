'use strict'

module.exports = function storage(root, core) {
  const fs=require('fs'),path=require('path'),crypto=require('crypto')
  const {check,slug,validId,maxData}=require('./rules.cjs')
  const stateFile=path.join(root,'plugin-state.json')
  function writeExclusive(file,content){
    check(!fs.existsSync(file),'文件已存在')
    if(core&&typeof core.writeFile==='function'){
      const result=core.writeFile(String(file),String(content))
      check(result?.ok,result?.error||'写入文件失败')
      return
    }
    fs.mkdirSync(path.dirname(file),{recursive:true})
    fs.writeFileSync(file,content,{flag:'wx'})
  }
  function writeAtomic(file,content){
    if(core&&typeof core.writeFile==='function'){
      const result=core.writeFile(String(file),String(content))
      check(result?.ok,result?.error||'写入文件失败')
      return
    }
    fs.mkdirSync(path.dirname(file),{recursive:true})
    const temp=file+'.'+process.pid+'.'+crypto.randomBytes(6).toString('hex')+'.tmp'
    fs.writeFileSync(temp,content,{flag:'wx'})
    fs.renameSync(temp,file)
  }
  function read(file,limit){
    if(core&&typeof core.readFile==='function'){
      const result=core.readFile(String(file),Number(limit))
      check(result?.ok,result?.error||'读取文件失败')
      return String(result.data??'').replace(/^\uFEFF/,'')
    }
    const stat=fs.lstatSync(file)
    check(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=limit,'仅支持普通文件，文件超长或为链接')
    return fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'')
  }
  function defaults(value){
    const state=value&&typeof value==='object'&&!Array.isArray(value)?value:{}
    return {developer:state.developer===true,
      plugins:state.plugins&&typeof state.plugins==='object'&&!Array.isArray(state.plugins)?state.plugins:{},
      config:state.config&&typeof state.config==='object'&&!Array.isArray(state.config)?state.config:{},
      safe_mode:state.safe_mode===true,
      failures:state.failures&&typeof state.failures==='object'&&!Array.isArray(state.failures)?state.failures:{}}
  }
  function load(){
    if(core&&typeof core.stateLoad==='function'){
      const result=core.stateLoad(stateFile)
      check(result?.ok,result?.error||'读取插件状态失败')
      return defaults(result.data)
    }
    return fs.existsSync(stateFile)?defaults(JSON.parse(read(stateFile,16777216))):defaults(null)
  }
  function save(value){
    const normalized=defaults(value),json=JSON.stringify(normalized)
    check(Buffer.byteLength(json)<=16777216,'插件存储已满')
    if(core&&typeof core.stateSave==='function'){
      const result=core.stateSave(stateFile,json)
      check(result?.ok,result?.error||'插件状态保存失败')
      return
    }
    writeAtomic(stateFile,json)
  }
  function dataDir(create){
    const dir=path.join(root,'data')
    if(!fs.existsSync(dir)){
      if(!create)return ''
      fs.mkdirSync(dir,{recursive:true})
    }
    const stat=fs.lstatSync(dir)
    check(stat.isDirectory()&&!stat.isSymbolicLink(),'插件数据目录不可用或包含链接')
    return dir
  }
  function dataFile(id){const dir=dataDir(false);return dir?path.join(dir,id+'.json'):''}
  function loadData(id){
    const file=dataFile(id)
    if(!file||!fs.existsSync(file))return {version:1,values:{}}
    const parsed=JSON.parse(read(file,maxData))
    check(parsed&&parsed.version===1&&parsed.values&&typeof parsed.values==='object'&&!Array.isArray(parsed.values),'插件数据文件损坏')
    return parsed
  }
  function saveData(id,data){
    const json=JSON.stringify(data)
    check(Buffer.byteLength(json)<=maxData,'插件数据空间已满')
    writeAtomic(path.join(dataDir(true),id+'.json'),json)
  }
  function data(message){
    const state=load(),id=slug(message.slug),plugin=state.plugins[id]
    check(plugin&&plugin.enabled&&message.hash===plugin.sha256,'插件未启用或摘要不匹配')
    check(plugin.manifest.permissions.includes('data'),'缺少权限 data')
    const op=message.op,key=message.args?.[0]
    if(op==='dataKeys')return Object.keys(loadData(id).values).sort()
    if(op==='dataSize'){
      const current=loadData(id),json=JSON.stringify(current)
      return {bytes:Buffer.byteLength(json),keys:Object.keys(current.values).length,limit:maxData}
    }
    if(op==='dataClear'){
      if(dataFile(id))saveData(id,{version:1,values:{}})
      return true
    }
    check(validId(key),'数据键名无效')
    const current=loadData(id)
    if(op==='dataGet')return Object.hasOwn(current.values,key)?{found:true,value:current.values[key]}:{found:false,value:null}
    if(op==='dataSet'){
      const value=message.args?.[1],json=JSON.stringify(value)
      check(json!==undefined&&Buffer.byteLength(json)<=1048576,'数据值需要可序列化且不超过 1 MiB')
      current.values[key]=JSON.parse(json)
      saveData(id,current)
      return true
    }
    if(op==='dataRemove'){
      if(!Object.hasOwn(current.values,key))return false
      delete current.values[key]
      saveData(id,current)
      return true
    }
    throw Error('未知数据操作')
  }
  return { read, writeExclusive, writeAtomic, load, save, dataFile, data }
}
