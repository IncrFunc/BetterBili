'use strict'
const fs=require('fs')
const path=require('path')
const crypto=require('crypto')
const endpoint='https://api.github.com/repos/IncrFunc/BetterBili/releases/latest'
const repository='https://github.com/IncrFunc/BetterBili'
const maxCore=64*1024*1024
const allowedStatus=new Set(['waiting','installing','success','rolled-back','failed','rollback-failed'])

async function requestFile(url,limit,timeout){
  try{return await requestOnce(url,limit,timeout)}
  catch(error){
    if(!['ECONNRESET','ETIMEDOUT','EAI_AGAIN'].includes(error.code))throw error
    return requestOnce(url,limit,timeout)
  }
}

function requestOnce(url,limit,timeout){
  return new Promise((resolve,reject)=>{
    const request=require('https').get(url,{headers:{'User-Agent':'BetterBili-Market'}},response=>{
      const bytes=[]
      let size=0
      response.on('error',reject)
      if(response.statusCode!==200||Number(response.headers['content-length'])>limit){
        response.destroy()
        reject(Error('下载失败，请稍后重试'))
        return
      }
      response.on('data',chunk=>{
        size+=chunk.length
        if(size>limit)response.destroy(Error('下载内容超过大小限制'))
        else bytes.push(chunk)
      })
      response.on('end',()=>resolve(Buffer.concat(bytes)))
    })
    const timer=setTimeout(()=>request.destroy(Object.assign(Error('连接超时'),{code:'ETIMEDOUT'})),timeout)
    request.once('close',()=>clearTimeout(timer))
    request.once('error',reject)
  })
}

async function fetchRelease(){
  return JSON.parse((await requestFile(endpoint,512*1024,8000)).toString('utf8'))
}

function releases(current,newer,fetchLatest=fetchRelease,options={}){
  const root=options.root
  const fetchCore=options.fetchCore||((url,limit)=>requestFile(url,limit,120000))
  const updatesDir=root?path.join(root,'updates'):''
  const statusFile=updatesDir?path.join(updatesDir,'status.json'):''
  const pendingFile=updatesDir?path.join(updatesDir,'pending.json'):''
  let state={current,status:'idle'},running,downloading,expires=0

  function stagedPath(version){return path.join(updatesDir,'BetterBili.Core.'+version+'.dll')}
  function atomicText(file,value){
    fs.mkdirSync(path.dirname(file),{recursive:true})
    const temp=file+'.'+process.pid+'.'+crypto.randomBytes(6).toString('hex')+'.tmp'
    fs.writeFileSync(temp,value,{flag:'wx'})
    fs.renameSync(temp,file)
  }
  function readJson(file){
    try{
      const stat=fs.lstatSync(file)
      if(!stat.isFile()||stat.isSymbolicLink()||stat.size>16384)return null
      return JSON.parse(fs.readFileSync(file,'utf8'))
    }catch{return null}
  }
  function last(){
    const value=readJson(statusFile)
    if(!value||!allowedStatus.has(value.status)||typeof value.version!=='string')return null
    return {status:value.status,version:value.version,message:typeof value.message==='string'?value.message:''}
  }
  function loadPending(){
    if(!root)return null
    const value=readJson(pendingFile)
    if(!value||typeof value.version!=='string'||!/^[0-9]+\.[0-9]+\.[0-9]+$/.test(value.version)||
      !/^[0-9a-f]{64}$/.test(value.sha256)||!Number.isSafeInteger(value.size)||value.size<=0||value.size>maxCore)return null
    try{
      const file=stagedPath(value.version),stat=fs.lstatSync(file)
      if(!stat.isFile()||stat.isSymbolicLink()||stat.size!==value.size)return null
      return {...value,file}
    }catch{return null}
  }
  function matchesPending(pending=loadPending()){
    return !!(pending&&state.latest&&pending.version===state.latest&&pending.sha256===state.digest&&pending.size===state.size)
  }
  function reconcile(){
    if(matchesPending())state={...state,ready:true,status:'downloaded'}
    else if(state.ready)state={...state,ready:false,status:'ready'}
  }
  function refresh(force=false){
    if(running)return running
    if(!force&&Date.now()<expires)return Promise.resolve()
    state={...state,status:'checking',error:''}
    running=Promise.resolve().then(fetchLatest).then(release=>{
      const tag=release.tag_name
      if(release.draft||release.prerelease||typeof tag!=='string'||!/^v?(?:0|[1-9][0-9]{0,5})(?:[.](?:0|[1-9][0-9]{0,5})){2}$/.test(tag))throw Error('无效的正式版')
      const latest=tag.replace(/^v/,'')
      state={current,latest,status:'ready'}
      if(newer(latest,current)){
        const notes=typeof release.body==='string'?release.body.trim():''
        state.notes=notes.length>12000?notes.slice(0,12000)+'…':notes
        state.url=repository+'/releases/tag/'+tag
        const name='BetterBili.Core.dll'
        const asset=Array.isArray(release.assets)&&release.assets.find(item=>item?.name===name&&item.state==='uploaded')
        if(asset&&Number.isSafeInteger(asset.size)&&asset.size>0&&asset.size<=maxCore){
          state.download=repository+'/releases/download/'+tag+'/'+name
          if(typeof asset.digest==='string'&&/^sha256:[0-9a-f]{64}$/i.test(asset.digest)){
            state.digest=asset.digest.slice(7).toLowerCase()
            state.size=asset.size
          }
        }
      }
      reconcile()
      expires=Date.now()+3600000
    }).catch(()=>{
      state={...state,status:'offline'}
      expires=Date.now()+60000
    }).finally(()=>{running=null})
    return running
  }

  function download(){
    if(downloading)return downloading
    if(!root||!state.url||!state.download||!state.digest||!state.size)return Promise.reject(Error('当前版本不支持自动更新'))
    if(matchesPending()){
      state={...state,ready:true,status:'downloaded',error:''}
      return Promise.resolve()
    }
    state={...state,status:'downloading',error:''}
    downloading=(async()=>{
      try{
        const bytes=await fetchCore(state.download,state.size)
        const data=Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes)
        if(data.length!==state.size)throw Error('更新包大小不正确，请重新下载')
        if(crypto.createHash('sha256').update(data).digest('hex')!==state.digest)throw Error('更新包校验失败，请重新下载')
        fs.mkdirSync(updatesDir,{recursive:true})
        const stat=fs.lstatSync(updatesDir)
        if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('更新目录不可用')
        const file=stagedPath(state.latest),temp=file+'.'+process.pid+'.tmp'
        fs.rmSync(temp,{force:true})
        fs.writeFileSync(temp,data,{flag:'wx'})
        fs.rmSync(file,{force:true})
        fs.renameSync(temp,file)
        atomicText(pendingFile,JSON.stringify({version:state.latest,sha256:state.digest,size:state.size})+'\n')
        state={...state,ready:true,status:'downloaded',error:''}
      }catch(error){
        state={...state,ready:false,status:'download-failed',error:error.message}
        throw error
      }
    })().finally(()=>{downloading=null})
    return downloading
  }

  function stage(){
    const pending=loadPending()
    if(!matchesPending(pending))throw Error('没有已下载的 Core 更新，请先下载更新')
    const bytes=fs.readFileSync(pending.file)
    if(bytes.length!==pending.size||crypto.createHash('sha256').update(bytes).digest('hex')!==pending.sha256)
      throw Error('已下载的更新包无效，请重新下载')
    return pending
  }
  function dismiss(){if(statusFile)fs.rmSync(statusFile,{force:true})}
  return {refresh,download,stage,dismiss,get state(){return {...state,last:last()}}}
}
module.exports={requestFile,releases,fetchRelease}
