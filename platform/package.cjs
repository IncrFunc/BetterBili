'use strict'

module.exports = function packages(core, read, normalizeSettings) {
  const fs=require('fs'),path=require('path'),crypto=require('crypto')
  const {check,slug,text,permissions,apiLevel,maxConfig}=require('./rules.cjs')
  const manifestKeys=new Set(['manifest_version','slug','name','version','author','description','help','category',
    'entry','permissions','api_level','client_versions','sdk_versions','settings','preview','icon'])
  const packageKeys=new Set(['manifest','source','assets','sha256'])
  const maxAssets=64,maxAssetBytes=5242880,maxSingleAssetBytes=2097152
  const clientVersion=typeof core?.clientVersion==='function'?core.clientVersion():'2.0.0'
  const sdkVersion=typeof core?.sdkVersion==='function'?core.sdkVersion():'2.0.0'
  const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex')
  function validAssetPath(value){
    return typeof value==='string'&&value.length>=8&&value.length<=120&&value.startsWith('assets/')&&
      !value.endsWith('/')&&!value.includes('\\')&&!value.includes('//')&&
      value.slice(7).split('/').every(segment=>segment&&segment!=='.'&&segment!=='..'&&/^[A-Za-z0-9_.-]+$/.test(segment))
  }
  function imageType(value){
    const extension=path.extname(value).toLowerCase()
    return ({'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml'})[extension]||''
  }
  function normalizeAssets(value){
    if(value===undefined)return {}
    check(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length<=maxAssets,'插件资源格式无效或超过 64 项')
    const out={}
    let total=0
    for(const name of Object.keys(value).sort()){
      const item=value[name]
      check(validAssetPath(name),'插件资源路径无效')
      check(item&&typeof item==='object'&&!Array.isArray(item)&&
        Object.keys(item).every(key=>key==='encoding'||key==='data')&&
        typeof item.encoding==='string'&&typeof item.data==='string','插件资源条目无效')
      let size
      if(item.encoding==='utf8')size=Buffer.byteLength(item.data,'utf8')
      else if(item.encoding==='base64'){
        check(item.data&&item.data.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(item.data),'插件资源不是有效 Base64')
        const padding=item.data.endsWith('==')?2:item.data.endsWith('=')?1:0
        size=item.data.length/4*3-padding
      }else check(false,'插件资源编码仅支持 utf8 或 base64')
      check(size<=maxSingleAssetBytes,'单个插件资源超过 2 MiB')
      total+=size
      check(total<=maxAssetBytes,'插件资源总计超过 5 MiB')
      out[name]={encoding:item.encoding,data:item.data}
    }
    return out
  }
  function imageDataUrl(name,assets){
    const asset=assets?.[name],type=imageType(name)
    if(!asset||!type)return null
    const data=asset.encoding==='base64'?asset.data:Buffer.from(asset.data,'utf8').toString('base64')
    return 'data:'+type+';base64,'+data
  }
  function parseVersion(value){
    if(typeof value!=='string'||!/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(value))return null
    return value.split('.').map(Number)
  }
  function compareVersion(a,b){
    for(let i=0;i<3;i++)if(a[i]!==b[i])return a[i]-b[i]
    return 0
  }
  function validRange(range){
    if(typeof range!=='string'||!range.trim()||range.length>80)return false
    const tokens=range.trim().split(/\s+/)
    if(tokens.length===1&&tokens[0]==='*')return true
    return tokens.every(token=>{
      const match=/^(>=|<=|>|<|=|\^|~)?(.+)$/.exec(token)
      return match&&parseVersion(match[2])
    })
  }
  function satisfies(version,range){
    if(range==='*')return true
    const current=parseVersion(version)
    if(!current||!validRange(range))return false
    return range.trim().split(/\s+/).every(token=>{
      const match=/^(>=|<=|>|<|=|\^|~)?(.+)$/.exec(token)
      const op=match[1]||'=',target=parseVersion(match[2]),cmp=compareVersion(current,target)
      if(op==='>=')return cmp>=0
      if(op==='<=')return cmp<=0
      if(op==='>')return cmp>0
      if(op==='<')return cmp<0
      if(op==='=')return cmp===0
      if(op==='~')return cmp>=0&&current[0]===target[0]&&current[1]===target[1]
      if(target[0]>0)return cmp>=0&&current[0]===target[0]
      if(target[1]>0)return cmp>=0&&current[0]===0&&current[1]===target[1]
      return cmp>=0&&current[0]===0&&current[1]===0&&current[2]===target[2]
    })
  }
  function stable(value){
    if(Array.isArray(value))return value.map(stable)
    if(value&&typeof value==='object'){
      const out={}
      for(const key of Object.keys(value).sort())out[key]=stable(value[key])
      return out
    }
    return value
  }
  function normalizeManifest(manifest,assets){
    check(manifest?.manifest_version===1&&manifest.entry==='index.js','需要 manifest_version 1 和 index.js')
    check(typeof manifest==='object'&&!Array.isArray(manifest)&&Object.keys(manifest).every(key=>manifestKeys.has(key)),
      'manifest 包含协议 1 未冻结的字段')
    check(manifest.category===undefined||manifest.category==='社区插件','category 在协议 1 中固定为社区插件')
    check(typeof manifest.version==='string'&&/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(manifest.version),'版本号应为 x.y.z')
    check(Array.isArray(manifest.permissions)&&manifest.permissions.length<=permissions.length&&manifest.permissions.every(item=>permissions.includes(item)),'包含未知权限')
    if(manifest.permissions.some(p=>p.startsWith('home.')||p==='video.open'))
      check(manifest.permissions.every(p=>['home.read','home.ui','video.open','ui.view','data','storage','ui'].includes(p)),'首页和播放器权限不能混用')
    const info={manifest_version:1,slug:slug(manifest.slug),name:text(manifest.name,48),version:manifest.version,
      author:text(manifest.author,60),description:text(manifest.description,180),help:text(manifest.help||manifest.description,480),
      category:'社区插件',entry:'index.js',permissions:[...new Set(manifest.permissions)].sort()}
    if(manifest.api_level!==undefined){check(manifest.api_level===1,'当前版本只支持 API Level 1');info.api_level=1}
    if(manifest.client_versions!==undefined){check(validRange(manifest.client_versions),'client_versions 版本范围无效');info.client_versions=manifest.client_versions}
    if(manifest.sdk_versions!==undefined){check(validRange(manifest.sdk_versions),'sdk_versions 版本范围无效');info.sdk_versions=manifest.sdk_versions}
    const settings=normalizeSettings(manifest)
    if(settings.length){
      check(info.permissions.includes('storage'),'settings 声明需要 storage 权限')
      info.settings=settings
    }
    for(const key of ['preview','icon']){
      if(manifest[key]===undefined)continue
      const value=manifest[key]
      check(validAssetPath(value)&&imageType(value)&&Object.hasOwn(assets,value),key+' 必须引用 assets 下的图片资源')
      info[key]=value
    }
    return info
  }
  function canonicalJson(info,source,assets){
    let manifest='{"manifest_version":1,"slug":'+JSON.stringify(info.slug)+',"name":'+JSON.stringify(info.name)+
      ',"version":'+JSON.stringify(info.version)+',"author":'+JSON.stringify(info.author)+
      ',"description":'+JSON.stringify(info.description)+',"help":'+JSON.stringify(info.help)+
      ',"category":"社区插件","entry":"index.js","permissions":'+JSON.stringify(info.permissions)
    for(const key of ['api_level','client_versions','sdk_versions','settings','preview','icon'])if(info[key]!==undefined)manifest+=','+JSON.stringify(key)+':'+JSON.stringify(stable(info[key]))
    manifest+='}'
    let canonical='{"manifest":'+manifest+',"source":'+JSON.stringify(source)
    if(Object.keys(assets).length)canonical+=',"assets":'+JSON.stringify(stable(assets))
    return canonical+'}'
  }
  function viewFiles(assets){
    const files={}
    for(const type of ['html','css','js']){
      const name='assets/view.'+type,asset=assets?.[name]
      check(asset,'缺少界面资源 '+name)
      const bytes=Buffer.from(asset.data,asset.encoding)
      check(bytes.length<=131072,'界面文件不能超过 128 KiB')
      files[type]=new TextDecoder('utf-8',{fatal:true}).decode(bytes)
    }
    new (require('vm').Script)(files.js,{filename:'assets/view.js'})
    return files
  }
  function pack(manifest,source,assets){
    check(typeof source==='string'&&source.trim()&&Buffer.byteLength(source)<=131072,'入口为空或大于 128 KiB')
    new (require('vm').Script)('"use strict";\n'+source,{filename:'index.js'})
    const normalized=normalizeAssets(assets),info=normalizeManifest(manifest,normalized)
    if(info.permissions.includes('ui.view'))viewFiles(normalized)
    const pkg={manifest:info,source,sha256:digest(canonicalJson(info,source,normalized))}
    if(Object.keys(normalized).length)pkg.assets=normalized
    return pkg
  }
  function folderAssets(dir){
    const base=path.join(dir,'assets')
    if(!fs.existsSync(base))return {}
    check(fs.lstatSync(base).isDirectory()&&!fs.lstatSync(base).isSymbolicLink(),'插件 assets 目录不可用或为链接')
    const out={}
    let count=0
    function walk(current){
      for(const item of fs.readdirSync(current,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
        const file=path.join(current,item.name),stat=fs.lstatSync(file)
        check(!stat.isSymbolicLink(),'插件资源不能是链接')
        if(stat.isDirectory())walk(file)
        else{
          check(stat.isFile(),'插件资源只能是普通文件')
          count++
          check(count<=maxAssets,'插件资源超过 64 项')
          check(stat.size<=maxSingleAssetBytes,'单个插件资源超过 2 MiB')
          const name=path.relative(dir,file).split(path.sep).join('/')
          out[name]={encoding:'base64',data:fs.readFileSync(file).toString('base64')}
        }
      }
    }
    walk(base)
    return out
  }
  function folder(dir){
    check(fs.lstatSync(dir).isDirectory(),'不支持链接目录')
    return pack(JSON.parse(read(path.join(dir,'manifest.json'),maxConfig)),read(path.join(dir,'index.js'),131072),folderAssets(dir))
  }
  function unpack(raw){
    const parsed=JSON.parse(raw)
    check(parsed&&typeof parsed==='object'&&!Array.isArray(parsed),'插件包格式无效')
    check(Object.keys(parsed).every(key=>packageKeys.has(key))&&typeof parsed.sha256==='string','插件包包含协议 1 未冻结的字段')
    const pkg=pack(parsed.manifest,parsed.source,parsed.assets)
    check(pkg.sha256===parsed.sha256,'包内容与 SHA-256 不一致，请重新打包')
    if(core&&typeof core.validatePackage==='function'){
      const result=core.validatePackage(raw,pkg.sha256)
      check(result?.ok,result?.error||'包校验失败')
    }
    return pkg
  }
  function newer(version,old){
    const a=parseVersion(version),b=parseVersion(old)
    return !!(a&&b&&compareVersion(a,b)>0)
  }
  function compatibility(manifest){
    const reasons=[]
    if((manifest.api_level||1)>apiLevel)reasons.push('需要 API Level '+manifest.api_level)
    if(manifest.client_versions&&!satisfies(clientVersion,manifest.client_versions))reasons.push('客户端版本 '+clientVersion+' 不满足 '+manifest.client_versions)
    if(manifest.sdk_versions&&!satisfies(sdkVersion,manifest.sdk_versions))reasons.push('SDK 版本 '+sdkVersion+' 不满足 '+manifest.sdk_versions)
    return {ok:!reasons.length,reasons}
  }
  return { normalizeManifest, normalizeAssets, viewFiles, pack, folder, unpack, imageDataUrl, newer, compatibility, clientVersion, sdkVersion }
}
