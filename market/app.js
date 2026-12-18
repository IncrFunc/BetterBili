import {createApp, ref, shallowRef, computed, onMounted, onBeforeUnmount, nextTick} from 'vue'

const permissionNames={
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
      let timer, busy=false, disposed=false, revision=0
      const installed=p=>Object.hasOwn(data.value.installed,p.slug)
      const initial=p=>Array.from(p.name)[0]||'P'
      const art=p=>'art tone-'+initial(p).codePointAt(0)%3
      const inputType=t=>({boolean:'checkbox',color:'color',number:'number'})[t]||'text'
      const cards=computed(()=>{
        const term=query.value.trim().toLowerCase()
        return data.value.catalog.filter(p=>(!owned.value||installed(p))&&
          [p.name,p.description,p.help].join(' ').toLowerCase().includes(term))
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
        if(!data.value||busy)return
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
      async function github(){
        try{await request({action:'openExternal',url:'https://github.com/IncrFunc/BetterBili'})}
        catch(e){notify(e.message)}
      }
      async function change(action,p=plugin.value){
        if(busy||disposed)return
        if(action==='update'&&p?.addedPermissions?.length)return open('permission',p)
        const confirmed=action==='update-confirm'
        if(confirmed)action='update'
        const payload={action,slug:p?.slug,hash:p?.hash}
        busy=true
        revision++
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
          data.value=result
          if(['import','template'].includes(action))tab(false)
          if(['developer','scan','safeMode','clearFailures'].includes(action))return
          close()
          notify(feedback[action]||'操作完成')
        }catch(e){
          if(dialog.value?.open)error.value=e.message
          else notify(e.message)
        }finally{busy=false}
      }
      async function refresh(){
        if(busy||dialog.value?.open)return
        const current=++revision
        try{
          const result=await request()
          if(!disposed&&current===revision)data.value=result
        }catch{loading.value='暂时无法读取插件，请稍后再试。'}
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
        clearTimeout(timer)
        window.removeEventListener('focus',refresh)
        root.removeEventListener('keydown',escape)
        if(dialog.value.open)close()
      })
      return {dialog,file,data,plugin,owned,query,mode,settings,slug,toast,error,loading,
        installed,initial,art,inputType,cards,configurable,title,subtitle,intro,permissions,permissionNames,
        tab,open,close,closed,github,change,embedded:!!back,back}
    }
  })
  app.mount(root)
  return ()=>app.unmount()
}
