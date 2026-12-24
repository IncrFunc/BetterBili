'use strict'

module.exports = function manager(root, core, fetchFile, fetchLatest, fetchCore) {
  const fs=require('fs'),path=require('path')
  const crypto=require('crypto')
  const {check,slug,permissions,apiLevel,maxPackage}=require('./rules.cjs')
  const {read,writeExclusive,writeAtomic,load,save,dataFile,data}=require('./storage.cjs')(root,core)
  const {config,normalizeSettings,normalizeConfigValues,validateNativeConfig}=require('./config.cjs')(core)
  const packages=require('./package.cjs')(core,read,normalizeSettings)
  const {pack,folder,unpack,imageDataUrl,newer,compatibility,clientVersion,sdkVersion}=packages
  const online=require('./online.cjs')(root,{read,writeAtomic},packages,fetchFile)
  const {report}=require('./recovery.cjs')(load,save,config,log)
  const updates=require('./releases.cjs').releases(info().version,newer,fetchLatest,{root,fetchCore})
  function refreshOnline(force=false){
    return Promise.all([online.refresh(force),updates.refresh(force)])
  }
  const logs=[]
  function log(id,message){
    logs.push(new Date().toLocaleTimeString()+'  '+id+'  '+String(message).slice(0,240))
    if(logs.length>80)logs.shift()
  }
  function scan(state){
    const found=new Map(),errors=[]
    for(const type of state.developer?['packages','plugins_dev']:['packages']){
      const base=path.join(root,type)
      if(!fs.existsSync(base))continue
      check(fs.lstatSync(base).isDirectory(),'目录不可用 '+type)
      const dev=type==='plugins_dev'
      const entries=fs.readdirSync(base,{withFileTypes:true})
        .filter(item=>dev?item.isDirectory():item.name.endsWith('.bplugin'))
      if(entries.length>100)errors.push(type+' 只扫描前 100 个候选插件')
      for(const item of entries.slice(0,100)){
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
    for(const [id,remote] of online.entries){
      const local=found.get(id)
      if(local?.dev||state.plugins[id]?.dev)continue
      if(!local||newer(remote.manifest.version,local.manifest.version)){
        if(!local||remote.compatible)found.set(id,remote)
      }
    }
    const analysis=analyze(state)
    const catalog=Array.from(found,([id,pkg])=>{
      const old=state.plugins[id],compat=compatibility(pkg.manifest),schema=(old?.manifest||pkg.manifest).settings||[]
      const card={...pkg.manifest,external:true,online:!!pkg.online,dev:pkg.dev,hash:pkg.sha256,update:!!old&&(old.sha256!==pkg.sha256||old.dev!==pkg.dev),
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
    return {catalog,coreUpdate:updates.state,marketStatus:online.status,installed,developer:state.developer,logs:logs.slice(-30),errors,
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
  function info(){
    return {version:typeof core?.version==='function'?core.version():'2.0.0',
      sdkVersion,
      apiLevel,clientVersion,permissions:[...permissions]}
  }
  function ensureUpdatesDir(){
    const dir=path.join(root,'updates')
    fs.mkdirSync(dir,{recursive:true})
    const stat=fs.lstatSync(dir)
    check(stat.isDirectory()&&!stat.isSymbolicLink(),'更新目录不可用')
    return dir
  }
  function extractUpdater(){
    const dir=ensureUpdatesDir()
    const encoded=typeof core?.resourceBase64==='function'?core.resourceBase64('updater/BetterBili.Updater.exe'):''
    const bytes=Buffer.from(String(encoded||'').replace(/\s+/g,''),'base64')
    check(bytes.length>100000&&bytes.subarray(0,2).toString('ascii')==='MZ','Core 内嵌更新程序无效')
    const file=path.join(dir,'BetterBili.Updater.exe')
    const hash=crypto.createHash('sha256').update(bytes).digest('hex')
    let current=''
    try{current=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}catch{}
    if(current!==hash){
      const temp=file+'.'+process.pid+'.tmp'
      fs.rmSync(temp,{force:true})
      fs.writeFileSync(temp,bytes,{flag:'wx'})
      fs.renameSync(temp,file)
    }
    return file
  }
  function prepareCoreUpdate(hostPath){
    const staged=updates.stage()
    const target=path.join(root,'BetterBili.Core.dll')
    const dir=ensureUpdatesDir()
    check(typeof hostPath==='string'&&path.isAbsolute(hostPath)&&/\.exe$/i.test(hostPath),'客户端程序路径无效')
    check(fs.lstatSync(hostPath).isFile(),'客户端程序不存在')
    const stat=fs.lstatSync(target)
    check(stat.isFile()&&!stat.isSymbolicLink(),'当前 Core 文件不可用')
    const originalSha=crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex')
    const token=crypto.randomBytes(16).toString('hex')
    const updater=extractUpdater()
    const status=path.join(dir,'status.json')
    const ack=path.join(dir,'ack-'+token+'.json')
    return {
      executable:updater,cwd:dir,token,
      args:[
        '--target',target,'--staged',staged.file,'--host',hostPath,'--ack',ack,'--status',status,
        '--original-sha',originalSha,'--sha256',staged.sha256,'--version',staged.version,'--token',token,
        '--timeout-ms','30000','--stable-ms','2000'
      ]
    }
  }
  async function marketChange(payload){
    if(payload.action==='marketStatus')return
    if(payload.action==='downloadCoreUpdate'){
      await updates.download()
      return
    }
    if(payload.action==='dismissCoreUpdate'){
      updates.dismiss()
      return
    }
    if(payload.action==='refreshOnline'){
      refreshOnline(true)
      return
    }
    if(payload.online&&['install','update'].includes(payload.action)){
      const id=slug(payload.slug)
      const pkg=await online.acquire(id,payload.hash)
      const card=snapshot().catalog.find(item=>item.slug===id)
      check(card?.online&&card.hash===payload.hash,'插件状态已变化，请重新确认')
      applyChange({...payload,hash:pkg.sha256},pkg)
    }else change(payload)
  }
  function change(payload){return applyChange(payload)}
  function applyChange({action,slug:id,hash,value},downloaded){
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
        description:'本地开发的 BetterBili 播放器插件。',help:'请在 index.js 中实现插件功能。',entry:'index.js',permissions:['player.control','ui'],api_level:1,sdk_versions:'>=2.0.0'}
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
        const pkg=downloaded||scan(state).found.get(id)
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
        if(pkg.manifest.permissions.includes('ui.view'))installedPackage.view=packages.viewFiles(assets)
        state.plugins[id]={...installedPackage,enabled:downloaded&&old?old.enabled:true}
        if(downloaded&&old?.quarantined){
          state.plugins[id].quarantined=true
          state.plugins[id].failure=old.failure
        }
        state.config[id]=normalizeConfigValues(pkg.manifest.settings||[],state.config[id])
        validateNativeConfig(pkg.manifest,state.config[id])
        if(!state.plugins[id].quarantined)delete state.failures[id]
        if(downloaded){
          const file=path.join(dir('packages'),id+'-'+pkg.manifest.version+'.bplugin')
          check(!fs.existsSync(file),'本地已有同版本文件，请刷新后重试')
          const {dev,...archive}=pkg
          writeExclusive(file,JSON.stringify(archive))
          try{save(state)}catch(error){fs.rmSync(file,{force:true});throw error}
          log(id,action)
          return
        }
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
  return {slug,pack,folder,unpack,read,snapshot,active,change,marketChange,refreshOnline,prepareCoreUpdate,coreUpdate:()=>updates.state,marketStatus:()=>online.status,report,data,info,log,
    setSafeModeOverride(value){safeModeOverride=value===true},apiLevel,clientVersion}
}
