'use strict'

module.exports = function manager(root, core) {
  const fs=require('fs'),path=require('path')
  const {check,slug,permissions,apiLevel,maxPackage}=require('./rules.cjs')
  const {read,writeExclusive,writeAtomic,load,save,dataFile,data}=require('./storage.cjs')(root,core)
  const {config,normalizeSettings,normalizeConfigValues,validateNativeConfig}=require('./config.cjs')(core)
  const {pack,folder,unpack,imageDataUrl,newer,compatibility,clientVersion,sdkVersion}=
    require('./package.cjs')(core,read,normalizeSettings)
  const {report}=require('./recovery.cjs')(load,save,config,log)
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
  function info(){
    return {version:typeof core?.version==='function'?core.version():'1.0.2',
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
        description:'本地开发的 BetterBili 播放器插件。',help:'请在 index.js 中实现插件功能。',entry:'index.js',permissions:['player.control','ui'],api_level:1,sdk_versions:'>=1.0.2'}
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
  return {slug,pack,folder,unpack,read,snapshot,active,change,report,data,info,log,
    setSafeModeOverride(value){safeModeOverride=value===true},apiLevel,clientVersion}
}
