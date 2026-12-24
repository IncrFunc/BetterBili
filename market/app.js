import {createApp, watch, ref, shallowRef, computed, onMounted, onBeforeUnmount, nextTick} from 'vue'

const permissionNames={
  'ui.view':'显示插件自定义界面','home.read':'读取首页推荐','home.ui':'添加首页按钮和列表','video.open':'打开视频',
  'player.read':'读取播放状态','player.control':'控制播放','video.read':'读取视频信息',
  'danmaku.control':'控制弹幕显示',ui:'添加播放器控件',hotkey:'注册快捷键',
  storage:'保存插件设置',data:'保存插件数据'
}
const feedback={
  template:'模板已创建',pack:'已重新打包',import:'已导入，请在列表中确认安装',settings:'设置已保存',
  reload:'已重新加载',update:'已更新并启用',install:'已安装并启用',enable:'已启用',disable:'已停用',uninstall:'已卸载'
}

export function mount(root,request,back){
  const app=createApp({
    name:'BetterBiliMarket', render,
    setup(){
      const dialog=ref(), file=ref(), data=shallowRef(null), plugin=shallowRef(null)
      const owned=ref(false), query=ref(''), mode=ref(''), settings=ref({}), slug=ref('')
      const toast=ref(''), error=ref(''), loading=ref('正在读取插件…')
      let timer, poll, disposed=false, revision=0
      const busy=ref(false), progress=ref('')
      const coreUpdate=computed(()=>data.value?.coreUpdate)
      const coreFile=ref(), verification=ref('')
      let verificationId=0
      watch(()=>coreUpdate.value?.url+'#'+coreUpdate.value?.digest,()=>{
        verificationId++
        verification.value=''
      })
      async function verifyCore(event){
        const file=event.target.files[0], release=coreUpdate.value
        event.target.value=''
        if(!file||!release?.digest)return
        const id=++verificationId
        verification.value='正在校验…'
        try{
          let valid=false
          if(file.size===release.size){
            const bytes=await crypto.subtle.digest('SHA-256',await file.arrayBuffer())
            valid=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')===release.digest
          }
          if(id===verificationId)verification.value=valid?'校验通过，与发布文件一致。':'文件与发布版本不一致，请重新下载。'
        }catch{
          if(id===verificationId)verification.value='无法读取或校验文件，请重试。'
        }
      }
      const checking=computed(()=>data.value?.marketStatus==='checking'||coreUpdate.value?.status==='checking')
      const checkLabel=computed(()=>checking.value?'检查中…':'检查更新')
      const coreStatus=computed(()=>{
        const update=coreUpdate.value
        if(!update?.current || checking.value)return ''
        if(update.status==='offline')return 'Core 更新检查失败'
        if(update.ready)return 'v'+update.latest+' 已下载，待重启'
        if(update.url)return '发现新版本 v'+update.latest
        return update.status==='ready'?'Core 已是最新版本':''
      })
      const coreLastText=computed(()=>{
        const last=coreUpdate.value?.last
        if(!last)return ''
        if(last.status==='success')return 'Core 已更新到 v'+last.version+'。'
        if(last.status==='rolled-back')return '更新失败，已恢复原版本并重新启动客户端。'
        if(last.status==='rollback-failed')return '更新失败，自动回滚未完成，请重新安装 Core。'
        if(last.status==='failed')return '更新未完成，当前 Core 保持不变。'
        return '上次 Core 更新尚未完成。'
      })
      const updates=computed(()=>data.value?.catalog.filter(p=>p.online&&p.update&&p.compatible)||[])
      const automatic=computed(()=>updates.value.filter(p=>!p.addedPermissions.length))
      const marketNotice=computed(()=>({
        offline:'无法连接市场，当前仅显示本地插件',
        cached:'刷新失败，正在使用缓存列表',memory:'已连接，列表未能缓存'
      })[data.value?.marketStatus]||'')
      const installed=p=>Object.hasOwn(data.value.installed,p.slug)
      const initial=p=>Array.from(p.name)[0]||'P'
      const art=p=>'art tone-'+initial(p).codePointAt(0)%3
      const inputType=t=>({boolean:'checkbox',color:'color',number:'number'})[t]||'text'
      const cards=computed(()=>{
        const term=query.value.trim().toLowerCase()
        return data.value.catalog.filter(p=>(!owned.value||installed(p))&&
          [p.name,p.description,p.help,p.author].join(' ').toLowerCase().includes(term))
      })
      const configurable=computed(()=>plugin.value?.canConfigure&&installed(plugin.value)&&plugin.value.settingsSchema?.length)
      const title=computed(()=>({
        tools:'管理插件',confirm:'卸载 '+plugin.value?.name,permission:'确认新增能力'
      })[mode.value]||plugin.value?.name)
      const subtitle=computed(()=>({
        tools:'导入本地插件，或处理运行异常。',confirm:'卸载后，插件将不再出现在播放器中。',
        permission:plugin.value?.name+' 的新版本需要额外授权。'
      })[mode.value]||plugin.value?.author+' · 版本 '+plugin.value?.version)
      const intro=computed(()=>({
        confirm:'确定卸载这个插件吗？插件设置和私有数据会被一起删除。',
        permission:'只有确认后，插件才能使用下面新增的能力。'
      })[mode.value]||plugin.value?.help||plugin.value?.description)
      const permissions=computed(()=>mode.value==='confirm'?[]:
        (mode.value==='permission'?plugin.value.addedPermissions:plugin.value.permissions)||[])

      function notify(message){
        if(disposed)return
        clearTimeout(timer)
        toast.value=message
        timer=setTimeout(()=>{toast.value=''},2800)
      }
      function tab(mine){owned.value=mine;query.value=''}
      async function open(view,p=null){
        if(!data.value||busy.value)return
        error.value=''
        plugin.value=p
        mode.value=view
        settings.value={...p?.settings}
        await nextTick()
        if(!disposed&&!dialog.value.open)dialog.value.showModal()
      }
      function close(){dialog.value.close()}
      function closed(){
        if(dialog.value?.open)return
        mode.value=''
        plugin.value=null
      }
      function github(){return openLink('https://github.com/IncrFunc/BetterBili')}
      async function openLink(url){
        try{await request({action:'openExternal',url})}
        catch(e){notify(e.message)}
      }
      async function change(action,p=plugin.value){
        if(busy.value||disposed)return
        if(action==='update'&&p?.addedPermissions?.length)return open('permission',p)
        const confirmed=action==='update-confirm'
        if(confirmed)action='update'
        const payload={action,slug:p?.slug,hash:p?.hash,online:p?.online}
        busy.value=true
        revision++
        if(p?.online&&['install','update'].includes(action))progress.value=(action==='update'?'正在更新 ':'正在安装 ')+p.name
        error.value=''
        try{
          if(action==='developer')payload.value=!data.value.developer
          if(action==='safeMode')payload.value=!data.value.safeMode
          if(action==='template')payload.slug=slug.value.trim()
          if(action==='settings')payload.value={...settings.value}
          if(confirmed)payload.value={approvePermissions:true}
          if(action==='import'){
            const selected=file.value.files[0]
            if(!selected||selected.size>8388608)throw Error('请选择一个 8 MiB 以内的插件包')
            payload.value=await selected.text()
            if(disposed)return
          }
          const result=await request(action==='scan'?undefined:payload)
          if(disposed)return
          accept(result)
          if(['import','template'].includes(action))tab(false)
          if(['developer','scan','safeMode','clearFailures'].includes(action))return
          if(dialog.value.open)close()
          notify(action==='update'&&p.online?'已更新':feedback[action]||'操作完成')
        }catch(e){
          if(dialog.value?.open)error.value=e.message
          else notify(e.message)
        }finally{busy.value=false;progress.value='';schedule()}
      }
      function schedule(){
        clearTimeout(poll)
        if(!disposed&&checking.value)poll=setTimeout(()=>refresh('marketStatus'),650)
      }
      function accept(result){
        if(result.catalog)data.value=result
        schedule()
      }
      async function updateAll(){
        if(busy.value||!automatic.value.length)return
        busy.value=true
        revision++
        const list=automatic.value.slice()
        let done=0
        try{
          for(const p of list){
            if(disposed)return
            progress.value='正在更新 '+p.name+' ('+(done+1)+'/'+list.length+')'
            const result=await request({action:'update',online:true,slug:p.slug,hash:p.hash})
            if(disposed)return
            accept(result)
            done++
          }
          notify('已更新 '+done+' 个插件'+(updates.value.length?'，其余更新需逐个确认':''))
        }catch(e){notify('已更新 '+done+' 个插件。'+e.message)}
        finally{busy.value=false;progress.value='';schedule()}
      }
      async function refresh(action){
        const manual=action==='refreshOnline'&&mode.value==='tools'
        if(busy.value||disposed||(dialog.value?.open&&!manual&&action!=='marketStatus'))return
        const current=++revision
        if(action==='refreshOnline')data.value={...data.value,marketStatus:'checking'}
        try{
          const result=await request(typeof action==='string'?{action}:undefined)
          if(!disposed&&current===revision)accept(result)
        }catch{
          if(disposed||current!==revision)return
          loading.value='暂时无法读取插件，请稍后再试。'
          if(data.value){
            data.value={...data.value,marketStatus:'offline',coreUpdate:{...coreUpdate.value,status:'offline'}}
            notify(loading.value)
          }
        }
      }
      async function downloadCoreUpdate(){
        if(busy.value||disposed)return
        busy.value=true
        revision++
        progress.value='正在下载 Core 更新…'
        try{
          const result=await request({action:'downloadCoreUpdate'})
          if(disposed)return
          accept(result)
          notify('更新已下载并校验，重启客户端后安装。')
        }catch(e){
          if(disposed)return
          data.value={...data.value,coreUpdate:{...coreUpdate.value,status:'download-failed',error:e.message}}
          notify(e.message)
        }finally{busy.value=false;progress.value='';schedule()}
      }
      async function installCoreUpdate(){
        if(busy.value||disposed)return
        busy.value=true
        revision++
        progress.value='正在重启客户端…'
        try{await request({action:'installCoreUpdate'})}
        catch(e){
          if(disposed)return
          busy.value=false
          progress.value=''
          notify(e.message)
        }
      }
      async function dismissCoreUpdate(){
        if(busy.value||disposed)return
        try{
          const result=await request({action:'dismissCoreUpdate'})
          if(!disposed)accept(result)
        }catch(e){notify(e.message)}
      }
      function escape(event){
        if(event.key==='Escape'&&!dialog.value.open&&!query.value)back?.()
      }
      onMounted(()=>{
        window.addEventListener('focus',refresh)
        root.addEventListener('keydown',escape)
        refresh()
      })
      onBeforeUnmount(()=>{
        disposed=true
        clearTimeout(poll)
        clearTimeout(timer)
        window.removeEventListener('focus',refresh)
        root.removeEventListener('keydown',escape)
        if(dialog.value.open)close()
      })
      return {busy,progress,marketNotice,checkLabel,checking,coreUpdate,coreStatus,coreLastText,downloadCoreUpdate,installCoreUpdate,dismissCoreUpdate,coreFile,verification,verifyCore,openLink,updates,automatic,updateAll,refresh,dialog,file,data,plugin,owned,query,mode,settings,slug,toast,error,loading,
        installed,initial,art,inputType,cards,configurable,title,subtitle,intro,permissions,permissionNames,
        tab,open,close,closed,github,change,embedded:!!back,back}
    }
  })
  app.mount(root)
  return ()=>app.unmount()
}
