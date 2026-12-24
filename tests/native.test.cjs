'use strict'
const assert=require('node:assert/strict')
const crypto=require('node:crypto')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const {spawnSync}=require('node:child_process')
const root=path.resolve(__dirname,'..')
const dll=path.join(root,'release','BetterBili.Core.dll')
const host=path.join(root,'native','bin','BetterBili.TestHost.exe')
assert(fs.existsSync(dll),'缺少 release/BetterBili.Core.dll')
assert(fs.existsSync(host),'缺少 BetterBili.TestHost.exe')
assert.deepEqual(fs.readdirSync(path.dirname(dll)),['BetterBili.Core.dll'],'release 只能包含 Core DLL')
assert(fs.readFileSync(dll).equals(fs.readFileSync(path.join(root,'native','bin','BetterBili.Core.dll'))),'release 与构建产物不一致')
const sha=crypto.createHash('sha256').update(fs.readFileSync(dll)).digest('hex')
assert.equal(fs.readFileSync(path.join(root,'artifacts','BetterBili.Core.dll.sha256'),'utf8').trim().split(/\s+/)[0],sha)
for(const args of [[],['--self-test']]){
  const result=spawnSync(host,args,{encoding:'utf8',windowsHide:true})
  assert.equal(result.status,0,result.stdout+result.stderr)
  assert.match(result.stdout,/PASS self-test version=2\.0\.0 abi=2 resources=verified plugins=0/)
}
const addon={exports:{}}
process.dlopen(addon,dll)
const core=addon.exports
const methods=['abi','version','sdkVersion','clientVersion','buildInfo','marketHtml','playerAnalyze','resource','resourceBase64','resourceNames','resourceManifest','verifyResources','validatePackage','validateConfig','stateLoad','stateSave','readFile','writeFile']
assert.deepEqual(Object.keys(core).sort(),[...methods].sort())
assert.deepEqual({...core.buildInfo()},{version:'2.0.0',sdkVersion:'2.0.0',abi:2,clientVersion:'2.0.0',resourceCount:26})
const updaterResource='updater/BetterBili.Updater.exe'
const expected=["adapters/home-source.cjs","adapters/home.cjs","adapters/player.cjs","adapters/router.cjs","adapters/sidebar.cjs","adapters/theme.cjs","client.version","framework/bootstrap.cjs","framework/loader.cjs","market.html","platform/config.cjs","platform/manager.cjs","platform/online.cjs","platform/package.cjs","platform/recovery.cjs","platform/releases.cjs","platform/rules.cjs","platform/storage.cjs","sdk/client.cjs","sdk/controls.cjs","sdk/index.d.ts","sdk/runtime.cjs","sdk/view.cjs","sdk/worker.cjs","updater/BetterBili.Updater.exe","version.json"]
assert.deepEqual([...core.resourceNames()].sort(),expected)
for(const name of expected){
  if(name===updaterResource){
    assert.equal(core.resourceBase64(name).replace(/\s+/g,''),fs.readFileSync(path.join(root,'native','bin','BetterBili.Updater.exe')).toString('base64'))
  }else{
    assert.equal(core.resource(name),name==='market.html'?require('../market/build.cjs')():name==='adapters/router.cjs'?require('../market/build.cjs').routeModule():fs.readFileSync(path.join(root,...name.split('/')),'utf8'),name)
  }
}
assert.equal(core.verifyResources().ok,true)
assert(!core.resourceNames().some(name=>/pages|bridge|examples|plugins|\.bplugin$/i.test(name)))
const binary=fs.readFileSync(dll)
for(const marker of ['bili.theme','theme.global','theme.page','ui.page','pages.cjs','bili.plugins','plugins.services','bridge.js']){
  assert(!binary.includes(Buffer.from(marker,'utf8')),'DLL 包含播放器范围外标记: '+marker)
}
const platform=require('../platform/manager.cjs')(root)
for(const id of ['quick-replay','speed-plus','recommend-rewind']){
  const pkg=platform.folder(path.join(root,'examples',id))
  const checked=core.validatePackage(JSON.stringify(pkg),pkg.sha256)
  assert.equal(checked.ok,true,checked.error)
  assert.equal(checked.slug,id)
}
const frozen=platform.pack({
  manifest_version:1,slug:'protocol-frozen',name:'Protocol',version:'1.0.0',author:'Test',
  description:'Frozen protocol',help:'Frozen protocol',entry:'index.js',
  permissions:['player.read'],api_level:1,sdk_versions:'>=1.0.1'
},'plugin.onLoad(()=>{})')
assert.equal(core.validatePackage(JSON.stringify(frozen),frozen.sha256).ok,true)
let rejected=core.validatePackage(JSON.stringify({
  manifest:{manifest_version:1,slug:'future',name:'Future',version:'1.0.0',author:'Test',
    description:'Future',entry:'index.js',permissions:['player.read'],api_level:2},
  source:'plugin.onLoad(()=>{})',sha256:'0'.repeat(64)
}),'0'.repeat(64))
assert.equal(rejected.ok,false)
assert.match(rejected.error,/API Level 1/)
rejected=core.validatePackage(JSON.stringify({
  manifest:{manifest_version:1,slug:'future-fields',name:'Future',version:'1.0.0',author:'Test',
    description:'Future',entry:'index.js',permissions:['player.read'],api_level:1,capabilities:['extra']},
  source:'plugin.onLoad(()=>{})',sha256:'0'.repeat(64)
}),'0'.repeat(64))
assert.equal(rejected.ok,false)
assert.match(rejected.error,/未冻结/)
const configPackage=platform.pack({
  manifest_version:1,slug:'native-config',name:'Native Config',version:'1.0.0',author:'Test',
  description:'Native config',entry:'index.js',permissions:['storage'],api_level:1,
  settings:[{key:'seconds',type:'number',label:'秒数',min:1,max:60,default:5}]
},'plugin.onLoad(()=>{})')
assert.equal(core.validateConfig('{"seconds":12}',JSON.stringify(configPackage.manifest)).ok,true)
assert.equal(core.validateConfig('{"seconds":"bad"}',JSON.stringify(configPackage.manifest)).ok,false)
assert.equal(core.validateConfig('{"unknown":1}',JSON.stringify(configPackage.manifest)).ok,false)
assert.throws(()=>platform.pack({manifest_version:1,slug:'bad-theme',name:'Bad',version:'1.0.0',author:'x',description:'x',entry:'index.js',permissions:['theme.global']},'plugin.onLoad(()=>{})'),/未知权限/)
const analyze=input=>core.playerAnalyze(JSON.stringify({time:20,duration:80,...input}))
assert.deepEqual(analyze({speed:2,seekBy:-30,buffered:[{start:10,end:35}],played:[{start:0,end:20}]}),{
  progress:.25,remainingSeconds:60,remainingAtSpeed:30,bufferedSeconds:25,bufferedAhead:15,playedSeconds:20,playedFraction:.25,seekTarget:0})
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'betterbili-player-native-'))
try{
  const stateFile=path.join(temp,'plugin-state.json')
  assert.deepEqual(core.stateLoad(stateFile).data,{developer:false,plugins:{},config:{},safe_mode:false,failures:{}})
  const state={developer:true,plugins:{demo:{enabled:true}},config:{demo:{seconds:5}},safe_mode:false,failures:{}}
  assert.equal(core.stateSave(stateFile,JSON.stringify(state)).ok,true)
  assert.deepEqual(core.stateLoad(stateFile).data,state)
  assert.equal(core.stateSave(stateFile,'{"safe_mode":"yes"}').ok,false)
  const written=path.join(temp,'value.txt')
  assert.equal(core.writeFile(written,'player-only').ok,true)
  assert.equal(core.readFile(written,100).data,'player-only')
}finally{fs.rmSync(temp,{recursive:true,force:true})}
console.log(`PASS native player Core: ABI 2, ${expected.length} resources, SHA-256 ${sha}`)
