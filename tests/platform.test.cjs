'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
function manifest(slug,extra={}){
  return {manifest_version:1,slug,name:slug,version:'1.0.0',author:'Test',description:'Player plugin',
    help:'Player plugin',entry:'index.js',permissions:['player.read','player.control','ui','storage'],api_level:1,...extra}
}
function install(api,root,pkg){
  const dir=path.join(root,'packages')
  fs.mkdirSync(dir,{recursive:true})
  fs.writeFileSync(path.join(dir,pkg.manifest.slug+'-'+pkg.manifest.version+'.bplugin'),JSON.stringify(pkg))
  api.change({action:'install',slug:pkg.manifest.slug,hash:pkg.sha256})
}
const root=fs.mkdtempSync(path.join(os.tmpdir(),'betterbili-player-platform-'))
try{
  const api=require('../platform/manager.cjs')(root)
  assert.deepEqual(api.info(),{version:'2.0.0',sdkVersion:'2.0.0',apiLevel:1,clientVersion:'2.0.0',
    permissions:['player.read','player.control','video.read','danmaku.control','ui','hotkey','storage','data','home.read','home.ui','video.open','ui.view']})
  assert.throws(()=>api.pack(manifest('theme-attempt',{permissions:['theme.global']}),'plugin.onLoad(()=>{})'),/未知权限/)
  const settings=manifest('settings-demo',{settings:[
    {key:'seconds',type:'number',label:'秒数',min:1,max:60,step:1,default:5},
    {key:'enabled',type:'boolean',label:'启用',default:true},
    {key:'mode',type:'select',label:'模式',options:[{value:'a',label:'A'},{value:'b',label:'B'}],default:'a'},
    {key:'color',type:'color',label:'颜色',default:'#ff6699'},
    {key:'title',type:'string',label:'标题',default:'播放器'}
  ]})
  const pkg=api.pack(settings,'plugin.onLoad(()=>{})')
  assert.match(pkg.sha256,/^[0-9a-f]{64}$/)
  assert.equal(api.unpack(JSON.stringify(pkg)).sha256,pkg.sha256)
  assert.throws(()=>api.unpack(JSON.stringify({...pkg,sha256:'0'.repeat(64)})),/SHA-256/)
  assert.throws(()=>api.unpack(JSON.stringify({...pkg,extra:true})),/未冻结/)
  assert.throws(()=>api.pack({...settings,capabilities:['player.extra']},'plugin.onLoad(()=>{})'),/未冻结/)
  assert.throws(()=>api.pack({...settings,category:'其他分类'},'plugin.onLoad(()=>{})'),/固定为社区插件/)
  assert.throws(()=>api.pack({...settings,sdk_versions:'not-a-version'},'plugin.onLoad(()=>{})'),/sdk_versions/)
  assert.throws(()=>api.pack({...settings,settings:[{key:'x',type:'number',label:'X',min:5,max:1,default:2}]},'plugin.onLoad(()=>{})'),/min/)
  install(api,root,pkg)
  assert.deepEqual(api.active()[0].config,{seconds:5,enabled:true,mode:'a',color:'#ff6699',title:'播放器'})
  api.change({action:'settings',slug:'settings-demo',hash:pkg.sha256,value:{seconds:12,enabled:false,mode:'b',color:'#123456',title:'新标题'}})
  assert.equal(api.active()[0].config.seconds,12)
  assert.throws(()=>api.change({action:'settings',slug:'settings-demo',hash:pkg.sha256,value:{seconds:99}}),/最大值/)
  assert.throws(()=>api.change({action:'settings',slug:'settings-demo',hash:pkg.sha256,value:{mode:'bad'}}),/选项/)
  assert.throws(()=>api.change({action:'settings',slug:'settings-demo',hash:pkg.sha256,value:{unknown:'bad'}}),/未声明/)
  api.change({action:'uninstall',slug:'settings-demo',hash:pkg.sha256})
  api.change({action:'install',slug:'settings-demo',hash:pkg.sha256})
  assert.equal(api.active()[0].config.seconds,5,'卸载后不应保留旧配置')

  const migrationOld=api.pack(manifest('migration-demo',{settings:[
    {key:'value',type:'number',label:'Value',min:1,max:20,default:5}
  ]}),'plugin.onLoad(()=>{})')
  install(api,root,migrationOld)
  api.change({action:'settings',slug:'migration-demo',hash:migrationOld.sha256,value:{value:15}})
  const migrationNew=api.pack(manifest('migration-demo',{version:'1.1.0',settings:[
    {key:'value',type:'boolean',label:'Value',default:false}
  ]}),'plugin.onLoad(()=>{})')
  fs.writeFileSync(path.join(root,'packages','migration-demo-1.1.0.bplugin'),JSON.stringify(migrationNew))
  api.change({action:'update',slug:'migration-demo',hash:migrationNew.sha256})
  assert.deepEqual(api.active().find(item=>item.manifest.slug==='migration-demo').config,{value:false})

  const permissionOld=api.pack(manifest('permission-demo',{permissions:['player.read']}),'plugin.onLoad(()=>{})')
  install(api,root,permissionOld)
  const permissionNew=api.pack(manifest('permission-demo',{version:'1.1.0',permissions:['player.read','data']}),'plugin.onLoad(()=>{})')
  fs.writeFileSync(path.join(root,'packages','permission-demo-1.1.0.bplugin'),JSON.stringify(permissionNew))
  assert.throws(()=>api.change({action:'update',slug:'permission-demo',hash:permissionNew.sha256}),/新增权限/)
  api.change({action:'update',slug:'permission-demo',hash:permissionNew.sha256,value:{approvePermissions:true}})
  assert.equal(api.snapshot().installed['permission-demo'],true)

  const sdkPkg=api.pack(manifest('sdk-range',{sdk_versions:'>=1.0.1'}),'plugin.onLoad(()=>{})')
  assert.equal(sdkPkg.manifest.sdk_versions,'>=1.0.1')
  assert.equal(api.unpack(JSON.stringify(sdkPkg)).sha256,sdkPkg.sha256)
  const futurePkg=api.pack(manifest('future-sdk',{sdk_versions:'>=3.0.0'}),'plugin.onLoad(()=>{})')
  api.change({action:'import',value:JSON.stringify(futurePkg)})
  const futureCard=api.snapshot().catalog.find(item=>item.slug==='future-sdk')
  assert.equal(futureCard.compatible,false)
  assert(futureCard.compatibility.some(reason=>reason.includes('SDK 版本')))

  const iconSvg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>'
  const iconManifest=manifest('icon-demo',{icon:'assets/icon.svg',preview:'assets/icon.svg'})
  const iconPkg=api.pack(iconManifest,'plugin.onLoad(()=>{})',{
    'assets/icon.svg':{encoding:'utf8',data:iconSvg}
  })
  assert.equal(iconPkg.manifest.icon,'assets/icon.svg')
  assert.equal(api.unpack(JSON.stringify(iconPkg)).sha256,iconPkg.sha256)
  assert.throws(()=>api.pack(iconManifest,'plugin.onLoad(()=>{})',{}),/icon|preview/)
  assert.throws(()=>api.pack({...iconManifest,icon:'assets/icon.js',preview:undefined},'plugin.onLoad(()=>{})',{
    'assets/icon.js':{encoding:'utf8',data:'alert(1)'}
  }),/icon/)
  api.change({action:'import',value:JSON.stringify(iconPkg)})
  api.change({action:'install',slug:'icon-demo',hash:iconPkg.sha256})
  let iconCard=api.snapshot().catalog.find(item=>item.slug==='icon-demo')
  assert.match(iconCard.iconUrl,/^data:image\/svg\+xml;base64,/)
  assert.match(iconCard.previewUrl,/^data:image\/svg\+xml;base64,/)
  const iconPkg2=api.pack(iconManifest,'plugin.onLoad(()=>{})',{
    'assets/icon.svg':{encoding:'utf8',data:iconSvg.replace('M8 5v14l11-7z','M9 5v14l10-7z')}
  })
  api.change({action:'import',value:JSON.stringify(iconPkg2)})
  iconCard=api.snapshot().catalog.find(item=>item.slug==='icon-demo')
  assert.equal(iconCard.update,true)
  assert.notEqual(iconCard.iconUrl,undefined)
  api.change({action:'update',slug:'icon-demo',hash:iconPkg2.sha256})
  assert.equal(api.snapshot().installed['icon-demo'],true)

  const dataPkg=api.pack(manifest('data-demo',{permissions:['data']}),'plugin.onLoad(()=>{})')
  install(api,root,dataPkg)
  const message=(op,args=[])=>({slug:'data-demo',hash:dataPkg.sha256,op,args})
  assert.equal(api.data(message('dataSet',['last',{time:42}])),true)
  assert.deepEqual(api.data(message('dataGet',['last'])),{found:true,value:{time:42}})
  assert.deepEqual(api.data(message('dataKeys')),['last'])
  assert.equal(api.data(message('dataRemove',['last'])),true)
  assert.throws(()=>api.data(message('dataSet',['huge','x'.repeat(1048577)])),/1 MiB/)
  api.data(message('dataSet',['secret','old-secret']))
  api.change({action:'uninstall',slug:'data-demo',hash:dataPkg.sha256})
  const dataAgain=api.pack(manifest('data-demo',{version:'2.0.0',permissions:['data']}),'plugin.onLoad(()=>{})')
  install(api,root,dataAgain)
  assert.deepEqual(api.data({slug:'data-demo',hash:dataAgain.sha256,op:'dataGet',args:['secret']}),{found:false,value:null})
  const noData=api.pack(manifest('no-data',{permissions:['player.read']}),'plugin.onLoad(()=>{})')
  install(api,root,noData)
  assert.throws(()=>api.data({slug:'no-data',hash:noData.sha256,op:'dataKeys'}),/缺少权限/)

  api.change({action:'clearFailures'})
  for(let index=0;index<3;index++){
    const item=api.pack(manifest('failure-'+index,{permissions:['player.read']}),'plugin.onLoad(()=>{})')
    install(api,root,item)
    assert.equal(api.report({slug:item.manifest.slug,hash:item.sha256,type:'failure',value:{message:'播放器异常'}}).reload,true)
    assert.equal(api.report({slug:item.manifest.slug,hash:item.sha256,type:'failure',value:{message:'播放器异常'}}).quarantined,true)
  }
  assert.equal(api.snapshot().safeMode,true)
  assert.deepEqual(api.active(),[])
  api.change({action:'clearFailures'})
  assert.equal(api.snapshot().safeMode,false)
  assert(!Object.keys(api.snapshot().failures).length)
  const packagesDir=path.join(root,'packages')
  for(let i=0;i<100;i++)fs.writeFileSync(path.join(packagesDir,'000-'+i+'.txt'),'')
  const last=api.pack(manifest('zzz-visible'),'plugin.onLoad(()=>{})')
  fs.writeFileSync(path.join(packagesDir,'zzz-visible.bplugin'),JSON.stringify(last))
  assert(api.snapshot().catalog.some(item=>item.slug==='zzz-visible'))
  console.log('PASS player platform: package, settings, data, compatibility, quarantine and safe mode')
}finally{fs.rmSync(root,{recursive:true,force:true})}
