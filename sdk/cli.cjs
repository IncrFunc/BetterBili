'use strict'
const fs=require('fs'),path=require('path')
const root=path.resolve(__dirname,'..')
const api=require('../platform/manager.cjs')(root)
function check(pkg){
  if(!/\bplugin\s*\.\s*onLoad\s*\(/.test(pkg.source))throw Error('入口需要调用 plugin.onLoad')
  return pkg
}
function init(id){
  const dest=path.join(root,'plugins_dev',api.slug(id))
  fs.mkdirSync(path.dirname(dest),{recursive:true})
  fs.mkdirSync(dest)
  const manifest={manifest_version:1,slug:id,name:id,version:'1.0.0',author:'本地开发者',
    category:'社区插件',description:'本地开发的 BetterBili 播放器插件。',help:'请在 index.js 中实现播放器功能。',
    entry:'index.js',permissions:['player.control','ui'],api_level:1,sdk_versions:'>=2.0.0'}
  const source='plugin.onLoad(async () => {\n  await bili.ui.toast("播放器插件已加载")\n})\n'
  fs.writeFileSync(path.join(dest,'manifest.json'),JSON.stringify(manifest,null,2)+'\n')
  fs.writeFileSync(path.join(dest,'index.js'),source)
  return dest
}
function publish(pkg,dir){
  fs.mkdirSync(dir,{recursive:true})
  const out=path.join(dir,pkg.manifest.slug+'-'+pkg.manifest.version+'.bplugin')
  const content=JSON.stringify(pkg,null,2)+'\n'
  if(!fs.existsSync(out))fs.writeFileSync(out,content,{flag:'wx'})
  else if(fs.readFileSync(out,'utf8')!==content)throw Error('同版本包已存在，请先提升版本号')
  return out
}
function index(dir){
  const entries=fs.readdirSync(dir).filter(file=>file.endsWith('.bplugin')).sort().map(file=>{
    const full=path.join(dir,file),stat=fs.lstatSync(full)
    if(!stat.isFile()||stat.size>8388608)throw Error('仅支持 8 MiB 以内的普通插件包')
    const bytes=fs.readFileSync(full),pkg=check(api.unpack(bytes.toString('utf8').replace(/^\uFEFF/,'')))
    if(file!==pkg.manifest.slug+'-'+pkg.manifest.version+'.bplugin')throw Error('包名与清单不一致')
    const icon=pkg.assets?.[pkg.manifest.icon]
    const iconAsset=icon&&Buffer.byteLength(icon.data)<=32768?icon:undefined
    return {...pkg.manifest,file,iconAsset,sha256:require('crypto').createHash('sha256').update(bytes).digest('hex')}
  })
  const out=path.join(dir,'index.json')
  const json=JSON.stringify({format:1,plugins:entries},null,2)+'\n'
  if(entries.length>100||Buffer.byteLength(json)>1048576)throw Error('市场索引最多 100 项、1 MiB')
  fs.writeFileSync(out,json)
  return out
}
const [command,input,destination]=process.argv.slice(2)
try{
  const dir=path.resolve(destination||path.join(root,'packages'))
  if(command==='init')console.log(init(input))
  else if(command==='index')console.log(index(path.resolve(input||dir)))
  else if(['check','pack','import'].includes(command)&&input){
    const pkg=check(command==='import'?api.unpack(api.read(input,8388608)):api.folder(input))
    console.log(pkg.manifest.slug,pkg.manifest.version,pkg.sha256)
    if(command!=='check')console.log(publish(pkg,dir))
  }else{
    console.log('node sdk/cli.cjs init <slug> | check <目录> | pack <目录> [输出目录] | import <文件.bplugin> [输出目录] | index [包目录]')
    if(command)process.exitCode=1
  }
}catch(error){console.error(error.message);process.exitCode=1}
