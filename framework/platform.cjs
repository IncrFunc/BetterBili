'use strict'
// Embedded with BetterBili.Core. Package contents are data and never Node modules.
module.exports=function platform(root){
  const fs=require('fs'),path=require('path'),crypto=require('crypto')
  const core=globalThis.__betterBiliCore
  const stateFile=path.join(root,'plugin-state.json')
  const reserved=new Set(['constructor','prototype','con','prn','aux','nul',...Array.from({length:10},(_,i)=>'com'+i),...Array.from({length:10},(_,i)=>'lpt'+i)])
  const permissions=['player.read','player.control','video.read','danmaku.control','ui','hotkey','storage','data']
  const manifestKeys=new Set(['manifest_version','slug','name','version','author','description','help','category',
    'entry','permissions','api_level','client_versions','sdk_versions','settings','preview','icon'])
  const packageKeys=new Set(['manifest','source','assets','sha256'])
  const apiLevel=1,maxPackage=8388608,maxConfig=8192,maxData=5242880
  const maxAssets=64,maxAssetBytes=5242880,maxSingleAssetBytes=2097152
  const clientVersion=typeof core?.clientVersion==='function'?core.clientVersion():'1.0.1'
  const sdkVersion=typeof core?.sdkVersion==='function'?core.sdkVersion():'1.0.1'
  function check(ok,message){if(!ok)throw Error(message)}
  function slug(id){
    check(typeof id==='string'&&/^[a-z][a-z0-9-]{1,47}$/.test(id)&&!reserved.has(id),'插件标识无效或已保留')
    return id
  }
  const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex')
  function text(value,max){
    check(typeof value==='string'&&value.trim()&&value.length<=max&&!/[<>\x00-\x1f]/.test(value),'插件信息格式错误或过长')
    return value
  }
  function configText(value,max,message='配置文本无效或过长'){
    check(typeof value==='string'&&value.length<=max&&!value.includes('\0'),message)
    return value
  }
  function validateNativeConfig(manifest,value){
    if(core&&typeof core.validateConfig==='function'){
      const result=core.validateConfig(JSON.stringify(value),JSON.stringify(manifest))
      check(result?.ok,result?.error||'配置未通过原生校验')
    }
  }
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
  function validId(value,max=48){return typeof value==='string'&&value.length<=max&&/^[a-zA-Z][A-Za-z0-9_-]*$/.test(value)}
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
  function finiteNumber(value){
    return typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=1e9&&(value===0||Math.abs(value)>=.0001)
  }
  function validColor(value){return typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value)}
  function normalizeSettings(manifest){
    if(!Object.hasOwn(manifest,'settings'))return []
    check(Array.isArray(manifest.settings)&&manifest.settings.length<=32,'配置声明格式无效或超过 32 项')
    const keys=new Set(),out=[]
    for(const item of manifest.settings){
      check(item&&typeof item==='object'&&!Array.isArray(item)&&
        Object.keys(item).every(key=>['key','type','label','description','placeholder','default','min','max','step','options'].includes(key))&&
        validId(item.key)&&!keys.has(item.key),'配置声明 key 无效或重复')
      keys.add(item.key)
      check(['string','textarea','number','boolean','select','color'].includes(item.type),'配置声明类型不支持')
      text(item.label,48)
      const field={key:item.key,type:item.type,label:item.label}
      if(item.description!==undefined)field.description=text(item.description,180)
      if(item.placeholder!==undefined){
        check(item.type==='string'||item.type==='textarea','只有文本配置支持 placeholder')
        field.placeholder=configText(item.placeholder,80)
      }
      if(item.type!=='number')check(item.min===undefined&&item.max===undefined&&item.step===undefined,'只有数字配置支持 min、max 和 step')
      if(item.type!=='select')check(item.options===undefined,'只有选项配置支持 options')
      if(item.type==='number'){
        let min=-1e9,max=1e9
        if(item.min!==undefined){check(finiteNumber(item.min),'配置 min 无效');field.min=item.min;min=item.min}
        if(item.max!==undefined){check(finiteNumber(item.max),'配置 max 无效');field.max=item.max;max=item.max}
        check(min<max,'配置 min 必须小于 max')
        if(item.step!==undefined){check(finiteNumber(item.step)&&item.step>0,'配置 step 必须大于 0');field.step=item.step}
        if(item.default!==undefined){check(finiteNumber(item.default)&&item.default>=min&&item.default<=max,'配置数字默认值无效');field.default=item.default}
      }else if(item.type==='boolean'){
        if(item.default!==undefined){check(typeof item.default==='boolean','配置默认值需要布尔值');field.default=item.default}
      }else if(item.type==='color'){
        if(item.default!==undefined){check(validColor(item.default),'配置颜色默认值应为 #RRGGBB');field.default=item.default}
      }else if(item.type==='select'){
        check(Array.isArray(item.options)&&item.options.length>0&&item.options.length<=32,'配置选项应为 1 到 32 项')
        const values=new Set(),options=[]
        for(const option of item.options){
          check(option&&typeof option==='object'&&!Array.isArray(option)&&
            Object.keys(option).every(key=>key==='value'||key==='label')&&typeof option.value==='string'&&
            option.value&&!values.has(option.value),'配置选项 value 为空或重复')
          configText(option.value,80)
          text(option.label,48)
          values.add(option.value)
          options.push({value:option.value,label:option.label})
        }
        field.options=options
        if(item.default!==undefined){check(typeof item.default==='string'&&values.has(item.default),'配置默认选项不存在');field.default=item.default}
      }else if(item.default!==undefined){
        field.default=configText(item.default,item.type==='textarea'?4096:1024,'配置文本默认值无效')
      }
      out.push(field)
    }
    return out
  }
  function normalizeManifest(manifest,source,assets){
    check(manifest?.manifest_version===1&&manifest.entry==='index.js','需要 manifest_version 1 和 index.js')
    check(typeof manifest==='object'&&!Array.isArray(manifest)&&Object.keys(manifest).every(key=>manifestKeys.has(key)),
      'manifest 包含协议 1 未冻结的字段')
    check(manifest.category===undefined||manifest.category==='社区插件','category 在协议 1 中固定为社区插件')
    check(typeof manifest.version==='string'&&/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(manifest.version),'版本号应为 x.y.z')
    check(Array.isArray(manifest.permissions)&&manifest.permissions.length<=permissions.length&&manifest.permissions.every(item=>permissions.includes(item)),'包含未知权限')
    check(typeof source==='string'&&source.trim()&&Buffer.byteLength(source)<=131072,'入口为空或大于 128 KiB')
    new (require('vm').Script)('"use strict";\n'+source,{filename:'index.js'})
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
  function pack(manifest,source,assets){
    const normalized=normalizeAssets(assets),info=normalizeManifest(manifest,source,normalized)
    const pkg={manifest:info,source,sha256:digest(canonicalJson(info,source,normalized))}
    if(Object.keys(normalized).length)pkg.assets=normalized
    return pkg
  }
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
  const logs=[]
  function log(id,message){
    logs.push(new Date().toLocaleTimeString()+'  '+id+'  '+String(message).slice(0,240))
    if(logs.length>80)logs.shift()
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
  function settingValid(field,value){
    try{validateSetting(field,value);return true}catch{return false}
  }
  function normalizeConfigValues(schema,saved){
    const input=saved&&typeof saved==='object'&&!Array.isArray(saved)?saved:{},out={}
    for(const field of schema||[]){
      if(Object.hasOwn(input,field.key)&&settingValid(field,input[field.key]))out[field.key]=input[field.key]
      else if(field.default!==undefined)out[field.key]=field.default
    }
    return out
  }
  function validateSetting(field,value){
    if(field.type==='number'){
      check(finiteNumber(value),'配置数字无效')
      if(field.min!==undefined)check(value>=field.min,'配置数字小于最小值')
      if(field.max!==undefined)check(value<=field.max,'配置数字大于最大值')
    }else if(field.type==='boolean')check(typeof value==='boolean','配置需要布尔值')
    else if(field.type==='color')check(validColor(value),'配置颜色应为 #RRGGBB')
    else if(field.type==='select')check(typeof value==='string'&&field.options.some(option=>option.value===value),'配置选项不在可选范围')
    else configText(value,field.type==='textarea'?8192:2048,'配置文本无效或过长')
  }
  function validateSettings(manifest,value){
    check(value&&typeof value==='object'&&!Array.isArray(value),'配置必须是 JSON 对象')
    const schema=manifest.settings||[],declared=new Set(schema.map(field=>field.key))
    for(const key of Object.keys(value))check(declared.has(key),'配置包含未声明字段 '+key)
    for(const field of schema)if(Object.hasOwn(value,field.key))validateSetting(field,value[field.key])
  }
  function config(state,id,value,manifest){
    check(value&&typeof value==='object'&&!Array.isArray(value)&&Buffer.byteLength(JSON.stringify(value))<=maxConfig,'配置必须是 8 KiB 以内的 JSON 对象')
    validateSettings(manifest||{},value)
    const next=normalizeConfigValues(manifest?.settings||[],value)
    check(Buffer.byteLength(JSON.stringify(next))<=maxConfig,'合并默认值后的配置超过 8 KiB')
    validateNativeConfig(manifest||{},next)
    state.config[id]=next
  }
  function scan(state){
    const found=new Map(),errors=[]
    for(const type of state.developer?['packages','plugins_dev']:['packages']){
      const base=path.join(root,type)
      if(!fs.existsSync(base))continue
      check(fs.lstatSync(base).isDirectory(),'目录不可用 '+type)
      for(const item of fs.readdirSync(base,{withFileTypes:true}).slice(0,100)){
        const dev=type==='plugins_dev'
        if(dev?!item.isDirectory():!item.name.endsWith('.bplugin'))continue
        try{
          const file=path.join(base,item.name),pkg=dev?folder(file):unpack(read(file,maxPackage)),id=pkg.manifest.slug
          if(dev)check(id===item.name,'开发目录名必须等于 slug')
          if(dev||!found.has(id)||newer(pkg.manifest.version,found.get(id).manifest.version))found.set(id,{...pkg,dev})
        }catch(error){errors.push(item.name+' · '+error.message.slice(0,160))}
      }
    }
    return {found,errors}
  }
  function analyze(state){
    const active=[],issues={}
    for(const [id,item] of Object.entries(state.plugins)){
      if(!item.enabled||(item.dev&&!state.developer))continue
      const compatibilityResult=compatibility(item.manifest)
      if(!compatibilityResult.ok){issues[id]=compatibilityResult.reasons.join('，');continue}
      const nextConfig=normalizeConfigValues(item.manifest.settings||[],state.config[id])
      validateNativeConfig(item.manifest,nextConfig)
      active.push({...item,config:nextConfig})
    }
    active.sort((a,b)=>a.manifest.slug.localeCompare(b.manifest.slug))
    return {active,issues}
  }
  let safeModeOverride=false
  function snapshot(){
    const state=load(),{found,errors}=scan(state),installed={}
    for(const [id,item] of Object.entries(state.plugins)){
      installed[id]=item.enabled
      const next=found.get(id)
      if(!next||newer(item.manifest.version,next.manifest.version)||(item.dev&&!state.developer))found.set(id,item)
    }
    const analysis=analyze(state)
    const catalog=Array.from(found,([id,pkg])=>{
      const old=state.plugins[id],compat=compatibility(pkg.manifest),schema=pkg.manifest.settings||[]
      const card={...pkg.manifest,external:true,dev:pkg.dev,hash:pkg.sha256,update:!!old&&(old.sha256!==pkg.sha256||old.dev!==pkg.dev),
        current:old?.manifest.version,currentDev:old?.dev,canConfigure:old?.manifest.permissions.includes('storage'),
        addedPermissions:old?pkg.manifest.permissions.filter(permission=>!old.manifest.permissions.includes(permission)):[],
        settings:normalizeConfigValues(schema,state.config[id]||{}),settingsSchema:schema,compatible:compat.ok,
        compatibility:compat.reasons,issue:analysis.issues[id]||compat.reasons.join('，'),failure:state.failures[id],
        quarantined:old?.quarantined===true}
      const iconUrl=pkg.manifest.icon&&imageDataUrl(pkg.manifest.icon,pkg.assets)
      if(iconUrl)card.iconUrl=iconUrl
      const previewUrl=pkg.manifest.preview&&imageDataUrl(pkg.manifest.preview,pkg.assets)
      if(previewUrl)card.previewUrl=previewUrl
      return card
    })
    return {catalog,installed,developer:state.developer,logs:logs.slice(-30),errors,
      safeMode:safeModeOverride||state.safe_mode,safeModePersisted:state.safe_mode,failures:state.failures,
      apiLevel,clientVersion,permissions:[...permissions]}
  }
  function active(){
    const state=load()
    return safeModeOverride||state.safe_mode?[]:analyze(state).active
  }
  function checkInstallable(pkg){
    const compat=compatibility(pkg.manifest)
    check(compat.ok,'插件不兼容: '+compat.reasons.join('，'))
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
  function info(){
    return {version:typeof core?.version==='function'?core.version():'1.0.1',
      sdkVersion,
      apiLevel,clientVersion,permissions:[...permissions]}
  }
  function change({action,slug:id,hash,value}){
    const state=load()
    function dir(name){
      const dest=path.join(root,name)
      if(!fs.existsSync(dest))fs.mkdirSync(dest)
      check(fs.lstatSync(dest).isDirectory(),'不支持链接目录')
      return dest
    }
    if(action==='safeMode'){
      state.safe_mode=value===true
      safeModeOverride=false
      save(state);log('安全模式',state.safe_mode?'开启':'关闭');return
    }
    if(action==='clearFailures'){
      state.failures={};state.safe_mode=false
      for(const plugin of Object.values(state.plugins)){delete plugin.quarantined;delete plugin.failure}
      save(state);log('故障记录','已清除');return
    }
    if(action==='import'||action==='pack'){
      let pkg
      if(action==='import'){
        check(typeof value==='string'&&Buffer.byteLength(value)<=maxPackage,'包文件过大')
        pkg=unpack(value)
      }else{
        const source=scan(state).found.get(slug(id))
        check(source?.dev&&source.sha256===hash,'开发目录内容已变化，请刷新')
        pkg=pack(source.manifest,source.source,source.assets)
      }
      const file=pkg.manifest.slug+'-'+pkg.manifest.version+'.bplugin',out=path.join(dir('packages'),file)
      if(fs.existsSync(out)){
        if(unpack(read(out,maxPackage)).sha256!==pkg.sha256){
          check(action==='import','同版本包内容不同，请提升版本号')
          writeAtomic(out,JSON.stringify(pkg,null,2)+'\n')
        }
      }else writeExclusive(out,JSON.stringify(pkg,null,2)+'\n')
      log(file,'已保存到 packages')
      return
    }
    if(action==='template'){
      check(state.developer,'请先开启开发者模式')
      const sample={manifest_version:1,slug:id,name:id,version:'1.0.0',author:'本地开发者',category:'社区插件',
        description:'本地开发的 BetterBili 播放器插件。',help:'请在 index.js 中实现插件功能。',entry:'index.js',permissions:['player.control','ui'],api_level:1,sdk_versions:'>=1.0.1'}
      const source='plugin.onLoad(async () => {\n  await bili.ui.toast("播放器插件已加载")\n})\n'
      const dest=path.join(dir('plugins_dev'),slug(id))
      fs.mkdirSync(dest)
      writeExclusive(path.join(dest,'manifest.json'),JSON.stringify(sample,null,2))
      writeExclusive(path.join(dest,'index.js'),source)
      log(id,'已创建 plugins_dev/'+id)
      return
    }
    if(action==='developer'){
      state.developer=value===true
      if(!state.developer)for(const plugin of Object.values(state.plugins))if(plugin.dev)plugin.enabled=false
    }else{
      slug(id)
      const old=state.plugins[id]
      if(action==='install'||action==='update'||action==='reload'){
        const pkg=scan(state).found.get(id)
        check(pkg&&pkg.sha256===hash,'插件已变化，请刷新后确认')
        if(action==='install')check(!old,'插件已安装')
        if(action==='update')check(old&&(pkg.dev||(old.dev&&!state.developer)||newer(pkg.manifest.version,old.manifest.version)||
          (pkg.manifest.version===old.manifest.version&&pkg.sha256!==old.sha256)),'没有可用更新')
        if(action==='reload')check(old&&pkg.dev&&old.dev&&JSON.stringify(old.manifest.permissions)===JSON.stringify(pkg.manifest.permissions),'权限变化，请使用更新并重新确认')
        if(action==='update'){
          const added=pkg.manifest.permissions.filter(permission=>!old.manifest.permissions.includes(permission))
          check(!added.length||(value&&value.approvePermissions===true),'插件新增权限需要确认: '+added.join('，'))
        }
        checkInstallable(pkg)
        const {assets, ...installedPackage}=pkg
        state.plugins[id]={...installedPackage,enabled:true}
        state.config[id]=normalizeConfigValues(pkg.manifest.settings||[],state.config[id])
        validateNativeConfig(pkg.manifest,state.config[id])
        delete state.plugins[id].quarantined;delete state.plugins[id].failure;delete state.failures[id]
      }else{
        check(old,'插件未安装')
        if(action==='enable'){
          check(!old.dev||state.developer,'请先开启开发者模式')
          checkInstallable(old)
          old.enabled=true;delete old.quarantined;delete old.failure;delete state.failures[id]
        }else if(action==='disable')old.enabled=false
        else if(action==='uninstall'){
          delete state.plugins[id];delete state.failures[id];delete state.config[id]
          const file=dataFile(id)
          if(file&&fs.existsSync(file))fs.rmSync(file,{force:true})
        }
        else if(action==='settings'){
          check(old.manifest.permissions.includes('storage'),'未授权配置')
          config(state,id,value,old.manifest)
        }else throw Error('未知操作')
      }
    }
    save(state)
    log(id||'开发者模式',action)
  }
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
  return {slug,pack,folder,unpack,read,snapshot,active,change,report,data,info,log,
    setSafeModeOverride(value){safeModeOverride=value===true},apiLevel,clientVersion}
}
