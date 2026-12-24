'use strict'
const {check,maxPackage}=require('./rules.cjs')
const crypto=require('crypto')
const path=require('path')
const base='https://raw.githubusercontent.com/IncrFunc/BetterBili-Plugins/main/packages/'
const maxIndex=1024*1024

const {requestFile}=require('./releases.cjs')

function download(file,limit){
  return requestFile(base+file,limit,file==='index.json'?8000:30000)
}

module.exports=function online(root,io,packages,fetchFile=download){
  const cache=path.join(root,'market-index.json')
  let entries=new Map(),status='idle',lastCheck=0,running
  function parse(raw){
    const index=JSON.parse(raw)
    check(index?.format===1&&Array.isArray(index.plugins)&&index.plugins.length<=100,'市场索引格式无效')
    const result=new Map(),seen=new Set()
    for(const row of index.plugins){
      const {file,sha256,iconAsset,...fields}=row
      const refs=Object.create(null)
      for(const key of ['icon','preview'])if(typeof fields[key]==='string')refs[fields[key]]=true
      const manifest=packages.normalizeManifest(fields,refs)
      check(file===manifest.slug+'-'+manifest.version+'.bplugin'&&!seen.has(file),'市场文件名无效或重复')
      check(typeof sha256==='string'&&/^[a-f0-9]{64}$/.test(sha256),'市场摘要无效')
      seen.add(file)
      const assets=manifest.icon&&iconAsset?packages.normalizeAssets({[manifest.icon]:iconAsset}):{}
      const current=result.get(manifest.slug)
      const compatible=packages.compatibility(manifest).ok
      if(!current||(compatible&&!current.compatible)||
        (compatible===current.compatible&&packages.newer(manifest.version,current.manifest.version))){
        result.set(manifest.slug,{manifest,file,sha256,assets,online:true,dev:false,compatible})
      }
    }
    return result
  }
  try{
    entries=parse(io.read(cache,maxIndex))
    status='cached'
  }catch{} // Missing or invalid caches never prevent local plugin use.

  function refresh(force=false){
    if(running)return running
    if(!force&&Date.now()-lastCheck<300000)return Promise.resolve()
    status='checking'
    running=(async()=>{
      try{
        const raw=(await fetchFile('index.json',maxIndex)).toString('utf8')
        const next=parse(raw)
        entries=next
        status='online'
        try{io.writeAtomic(cache,raw)}catch{status='memory'}
      }catch{
        status=entries.size?'cached':'offline'
      }
      lastCheck=Date.now()
    })().finally(()=>{running=null})
    return running
  }

  async function acquire(id,hash){
    const item=entries.get(id)
    check(item&&item.sha256===hash,'市场列表已变化，请刷新后重试')
    let bytes
    try{bytes=await fetchFile(item.file,maxPackage)}
    catch{throw Error('插件下载失败，请检查网络后重试')}
    check(crypto.createHash('sha256').update(bytes).digest('hex')===hash,'下载内容与市场索引不一致，请刷新后重试')
    const raw=bytes.toString('utf8').replace(/^\uFEFF/,'')
    const pkg=packages.unpack(raw)
    check(JSON.stringify(pkg.manifest)===JSON.stringify(item.manifest),'插件清单与市场索引不一致')
    const latest=entries.get(id)
    check(latest?.sha256===hash&&JSON.stringify(latest.manifest)===JSON.stringify(item.manifest),'市场列表已变化，请刷新后重试')
    return {...pkg,dev:false}
  }
  return {refresh,acquire,get entries(){return entries},get status(){return status}}
}
