'use strict'

// Per-plugin bindings. Presentation only: history and storage belong to the plugin.
module.exports=function homeAdapter(invoke){
  const buttons=new Map(),listeners=new Set()
  let feed=null,panel=null,scheduled=false,loading=false,dirty=false,disposed=false
  const css='font:inherit;color:var(--text1,#333);background:var(--bg1,#fff);'
  const label=text=>typeof text==='string'&&text.trim()&&text.length<=32
  function button(text,fn){
    if(!label(text))throw Error('按钮名称无效')
    const node=document.createElement('button')
    node.type='button'
    node.textContent=text
    node.style.cssText=css+'cursor:pointer;border:1px solid var(--line_regular,#9995);border-radius:9px;padding:6px 12px;margin-left:10px;white-space:nowrap;-webkit-app-region:no-drag'
    node.onclick=fn
    return node
  }
  function restore(){
    if(!panel)return
    panel.remove()
    panel=null
    onRefreshClose=null
    feed?.removeAttribute('data-bb-replaced')
  }
  const groupSelector='.fixed_buttons--wrapper-btns'
  const tipTrigger='.fixed-button-tip--trigger'
  const refreshSelector=groupSelector+' button[title="刷新页面"]:not([data-bb-home-button])'
  function findRefresh(){
    // FixedButtonTip uses the refresh SVG instead of a title in the hot-updated client.
    return document.querySelector(groupSelector+' '+tipTrigger+' button > svg.pe_none')?.closest('button')||
      document.querySelector(refreshSelector)
  }
  // Match FixedButtonTip's body-level VDropdown, including its hover delay.
  const tips=new WeakMap()
  function mountTip(node,enabled){
    tips.get(node)?.()
    if(!enabled){
      node.title=node.dataset.bbTooltip
      return
    }
    node.removeAttribute('title')
    const popup=document.createElement('div')
    popup.dataset.bbTip=''
    popup.className='vui_dropdown vui_dropdown-is-left'
    popup.style.cssText='position:fixed;pointer-events:none;z-index:970;width:max-content;opacity:0;transition:opacity .3s'
    const tip=document.createElement('div')
    tip.className='vui_dropdown-content fixed-button-tip'
    tip.setAttribute('role','tooltip')
    const text=document.createElement('div')
    text.className='fixed-button-tip--text'
    text.textContent=node.dataset.bbTooltip
    const arrow=document.createElement('i')
    arrow.className='fixed-button-tip--arrow'
    text.append(arrow)
    tip.append(text)
    popup.append(tip)
    let delay,cleanup
    function place(){
      const rect=node.getBoundingClientRect()
      popup.style.left=Math.round(rect.left-popup.offsetWidth-10)+'px'
      popup.style.top=Math.round(rect.top+(rect.height-popup.offsetHeight)/2)+'px'
    }
    function hide(){
      clearTimeout(delay)
      delay=setTimeout(()=>{
        popup.style.opacity='0'
        cleanup=setTimeout(()=>popup.remove(),300)
      },100)
    }
    function show(){
      clearTimeout(delay)
      clearTimeout(cleanup)
      if(!popup.isConnected)document.body.append(popup)
      place()
      popup.style.opacity='1'
    }
    function focus(){if(node.matches(':focus-visible'))show()}
    node.addEventListener('mouseenter',show)
    node.addEventListener('mouseleave',hide)
    node.addEventListener('focus',focus)
    node.addEventListener('blur',hide)
    tips.set(node,()=>{
      clearTimeout(delay)
      clearTimeout(cleanup)
      popup.remove()
      node.removeEventListener('mouseenter',show)
      node.removeEventListener('mouseleave',hide)
      node.removeEventListener('focus',focus)
      node.removeEventListener('blur',hide)
      tips.delete(node)
    })
  }
  const headerSelector='.app_header--left'
  let refresh=null,header=null,onRefreshClose=null
  function handleRefresh(){
    onRefreshClose?.()
  }
  function mount(node,position,index){
    if(!feed){detach(node);return}
    if(position==='header'&&header){
      if(node.parentElement!==header){
        node.className=''
        node.style.cssText=css+'cursor:pointer;display:inline-flex;align-items:center;gap:5px;padding:6px 10px;border:0;border-radius:8px;margin-left:8px;-webkit-app-region:no-drag'
        mountTip(node,false)
        header.append(node)
      }
      return
    }
    if(refresh&&position!=='header'){
      const before=position==='above-refresh'
      const group=refresh.closest(groupSelector)
      let anchor=refresh
      while(anchor.parentElement!==group)anchor=anchor.parentElement
      const useTip=!!refresh.closest(tipTrigger)
      if(node.parentElement===group&&node.hasAttribute('title')!==useTip&&
        !!(node.compareDocumentPosition(refresh)&Node.DOCUMENT_POSITION_FOLLOWING)===before)return
      node.className=refresh.className
      node.classList.remove('rotate-z-720')
      node.style.cssText='-webkit-app-region:no-drag'
      mountTip(node,useTip)
      if(before)anchor.before(node)
      else anchor.after(node)
      return
    }
    if(node.parentElement!==document.body){
      node.className=''
      node.style.cssText=css+'position:fixed;right:20px;width:44px;height:44px;border:1px solid var(--graph_bg_thick,#0001);border-radius:8px;box-shadow:0 0 30px #0001;cursor:pointer;font-size:12px;z-index:970'
      mountTip(node,false)
      document.body.append(node)
    }
    node.style.bottom=(130+50*index)+'px'
  }
  function sync(){
    const current=document.querySelector('.home_recommends')
    if(current!==feed){
      onRefreshClose?.()
      restore()
      feed=current
      if(feed)schedule()
    }
    const next=feed&&findRefresh()
    if(next!==refresh){
      refresh?.removeEventListener('click',handleRefresh)
      refresh=next
      refresh?.addEventListener('click',handleRefresh)
    }
    header=feed&&(document.querySelector(headerSelector+' .flex_start.flex_inline')||document.querySelector(headerSelector))
    let index=0
    for(const [node,position] of buttons)mount(node,position,index++)
  }
  async function read(){
    if(!feed)return []
    return invoke('read')
  }
  let timer
  function schedule(){
    if(scheduled||!listeners.size||disposed)return
    scheduled=true
    timer=setTimeout(async()=>{
      scheduled=false
      if(loading){dirty=true;return}
      if(!feed||disposed)return
      const current=feed
      loading=true
      try{
        const items=await read()
        if(!disposed&&feed===current&&items.length){
          for(const notify of listeners)notify(items)
        }
      }catch(error){console.warn('BetterBili 首页读取失败',error.message)}
      finally{loading=false;if(dirty){dirty=false;schedule()}}
    },80)
  }
  const observer=new MutationObserver(records=>{
    const changed=selector=>records.some(record=>Array.from(record.addedNodes).some(node=>
      node.matches?.(selector)||node.querySelector?.(selector)))
    if(!feed&&!changed('.home_recommends'))return
    if(!feed?.isConnected||((buttons.size||panel)&&(
      [...buttons.keys()].some(node=>!node.isConnected)||!header&&changed(headerSelector)||refresh&&!refresh.isConnected||
      !refresh&&(changed(refreshSelector+','+tipTrigger+',svg.pe_none')||records.some(r=>r.target.matches?.(refreshSelector))))))sync()
    if(!feed||!listeners.size)return
    for(const record of records){
      if(!feed.contains(record.target))continue
      if(record.target.closest?.('.app_home--video-item')||record.target.matches?.('.app_home--video')||
        [...record.addedNodes,...record.removedNodes].some(n=>n.matches?.('.app_home--video,.app_home--video-item')||n.querySelector?.('.app_home--video'))){
        schedule()
        break
      }
    }
  })
  observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['href','title','src','srcset','data-src']})
  sync()
  const animations=new WeakMap()
  function detach(node){
    tips.get(node)?.()
    animations.get(node)?.cancel()
    animations.delete(node)
    node.remove()
  }
  function animationSpec(spec){
    // Legacy names are accepted without replaying hardcoded presets.
    if(spec===undefined||spec==='none'||spec==='rotate'||spec==='rotate-reverse')return null
    const range=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max
    const invalid=()=>{throw Error('按钮关键帧动画无效')}
    if(!spec||typeof spec!=='object'||Array.isArray(spec))invalid()
    const {keyframes,duration,easing='linear'}=spec
    if(!Array.isArray(keyframes)||keyframes.length<2||keyframes.length>32||
       !range(duration,1,10000)||typeof easing!=='string'||easing.length>100)invalid()
    // Let Chromium parse easing once, before registering the button.
    const timing=new KeyframeEffect(null,[],{duration,easing}).getTiming()
    let previous=0
    const frames=keyframes.map(frame=>{
      if(!frame||typeof frame!=='object'||Array.isArray(frame)||
        Object.keys(frame).some(key=>!['rotate','scale','opacity','offset'].includes(key)))invalid()
      const {rotate,scale,opacity,offset}=frame
      const result={}
      if(rotate!==undefined){
        if(typeof rotate!=='string'||!/^[-+]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)deg$/.test(rotate)||
          !range(parseFloat(rotate),-36000,36000))invalid()
        result.rotate=rotate
      }
      if(scale!==undefined){
        if(!range(scale,0,3))invalid()
        result.scale=String(scale)
      }
      if(opacity!==undefined){
        if(!range(opacity,0,1))invalid()
        result.opacity=opacity
      }
      if(!Object.keys(result).length)invalid()
      if(offset!==undefined){
        if(!range(offset,previous,1))invalid()
        result.offset=previous=offset
      }
      return result
    })
    return {frames,timing:{duration,easing:timing.easing}}
  }
  function addButton(options,fn){
    if(buttons.size>=6)throw Error('首页按钮过多')
    const {label:text,position='above-refresh',icon,iconOnly=false,tooltip=text,animation}=
      typeof options==='string'?{label:options}:options||{}
    if(!['above-refresh','below-refresh','header'].includes(position))throw Error('按钮位置无效')
    if(typeof iconOnly!=='boolean'||(iconOnly&&!icon))throw Error('按钮图标缺失')
    if(!label(tooltip))throw Error('按钮提示无效')
    const spec=animationSpec(animation)
    const node=button(text,()=>{
      if(spec&&animations.get(node)?.playState!=='running'){
        const target=node.querySelector('svg')||node
        const effect=target.animate(spec.frames,spec.timing)
        animations.set(node,effect)
        effect.onfinish=()=>{if(animations.get(node)===effect)animations.delete(node)}
      }
      fn()
    })
    node.dataset.bbTooltip=tooltip
    node.title=tooltip
    node.setAttribute('aria-label',text)
    node.dataset.bbHomeButton=position
    if(icon!==undefined){
      if(typeof icon!=='string'||icon.length>1024||!/^M[0-9MmLlHhVvCcSsQqTtAaZz., +\-]+$/.test(icon))
        throw Error('按钮图标需要 SVG 路径')
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
      const path=document.createElementNS(svg.namespaceURI,'path')
      svg.setAttribute('viewBox','0 0 24 24')
      svg.setAttribute('aria-hidden','true')
      svg.style.cssText='display:block;margin:auto;pointer-events:none;width:22px;height:22px'
      for(const [key,value] of Object.entries({d:icon,fill:'none',stroke:'currentColor',
        'stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round'}))path.setAttribute(key,value)
      svg.append(path)
      if(iconOnly)node.textContent=''
      node.prepend(svg)
    }
    buttons.set(node,position)
    sync()
    return ()=>{buttons.delete(node);detach(node);sync()}
  }
  function onRefresh(fn){
    listeners.add(fn)
    schedule()
    return ()=>listeners.delete(fn)
  }
  function show({items,title,actions=[],closeLabel='关闭',closeOnRefresh=true,style={}},fire){
    const available=['views','duration','danmaku','author','pubdate']
    const {layout='native',fields=available,gap=16,minWidth=224,radius,lines=2,hover=true}=style||{}
    const valid=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max
    if(!style||typeof style!=='object'||Array.isArray(style)||!['native','grid','list'].includes(layout)||
       !Array.isArray(fields)||fields.length>available.length||fields.some(key=>!available.includes(key))||
       !valid(gap,0,48)||!valid(minWidth,140,480)||!valid(lines,1,4)||
       (radius!==undefined&&!valid(radius,0,32))||typeof hover!=='boolean'||typeof closeOnRefresh!=='boolean')
      throw Error('推荐列表样式无效')
    const visible=new Set(fields)
    const native=layout==='native',list=layout==='list'
    if(!feed?.isConnected)throw Error('请先回到首页推荐')
    if(!Array.isArray(items)||items.length>500||!label(title)||!Array.isArray(actions)||actions.length>6)
      throw Error('推荐列表参数无效')
    if(!panel&&feed.hasAttribute('data-bb-replaced'))throw Error('其他插件正在展示内容')
    const section=document.createElement('section')
    const close=()=>{if(panel===section){restore();fire({closed:true})}}
    section.className='betterbili-home-view v_scroller i_page_content min_h_100 page_scroller u_select_none'
    section.style.cssText=css+'height:100%;overflow:auto;box-sizing:border-box'
    const sheet=document.createElement('style')
    sheet.textContent='.home_recommends[data-bb-replaced]{display:none!important}'
    const wrapper=document.createElement('div')
    wrapper.className='i_wrapper scroll-content'
    const bar=document.createElement('div')
    bar.style.cssText=css+'display:flex;align-items:center;padding:16px 0;position:sticky;top:0;z-index:4;font-size:14px'
    const heading=document.createElement('strong')
    heading.textContent=title
    heading.style.marginRight='auto'
    bar.append(heading)
    for(const action of actions){
      if(!label(action.id))throw Error('操作标识无效')
      const control=button(action.label,()=>fire({action:action.id}))
      control.disabled=!!action.disabled
      if(control.disabled)control.style.opacity='.45'
      bar.append(control)
    }
    bar.append(button(closeLabel,close))
    const grid=document.createElement('div')
    grid.dataset.layout=layout
    if(native)grid.className='app_home--video row gutter_md'
    else{
      grid.style.display='grid'
      grid.style.gap=gap+'px'
      grid.style.gridTemplateColumns=list?'minmax(0,1fr)':'repeat(auto-fill,minmax(min(100%,'+minWidth+'px),1fr))'
      grid.style.paddingBottom='32px'
    }
    function element(parent,cls,text,tag='div'){
      const node=document.createElement(tag)
      node.className=cls
      if(text!=null)node.textContent=text
      parent.append(node)
      return node
    }
    function stat(parent,kind,value){
      const row=element(parent,'bili-video-card__stats--item')
      const icon=element(row,'bili-video-card__stats--icon')
      icon.style.cssText='display:inline-grid;place-items:center'
      const glyph=element(icon,'',kind==='play'?'▶':'≡','span')
      glyph.style.cssText='border:1px solid;border-radius:3px;font-size:9px;line-height:10px;width:14px;text-align:center'
      element(row,'bili-video-card__stats--text',value>=10000?Number((value/10000).toFixed(1))+'万':value,'span')
    }
    for(const item of items){
      if(!/^BV[a-zA-Z0-9]{10}$/.test(item?.bvid))throw Error('视频编号无效')
      const cell=element(grid,native?'app_home--video-item col_3 col_sm_1_5 mb_x40':'')
      const showField=key=>visible.has(key)&&item[key]
      const card=element(cell,'bili-video-card',null,'button')
      card.type='button'
      card.dataset.bvid=item.bvid
      card.style.cssText='font:inherit;text-align:left;border:0;padding:0;background:none;color:inherit;cursor:pointer;min-width:0;width:100%;display:block'
      if(list){
        card.style.display='grid'
        card.style.gridTemplateColumns='min(35%,'+minWidth+'px) minmax(0,1fr)'
        card.style.gap=gap+'px'
        card.style.alignItems='center'
      }
      const cover=element(card,'bili-video-card__image'+(hover?' bili-video-card__image_hover-scale':''))
      cover.style.cssText='aspect-ratio:16/9;overflow:hidden;background:var(--graph_bg_regular)'
      if(radius!==undefined)cover.style.borderRadius=radius+'px'
      if(/^https:\/\/[\w.-]+\.hdslb\.com\//i.test(item.cover)){
        const image=document.createElement('img')
        image.loading='lazy'
        image.alt=''
        image.referrerPolicy='no-referrer'
        image.style.cssText='width:100%;height:100%;object-fit:cover;display:block'
        image.src=item.cover
        cover.append(image)
      }
      if(showField('views')||showField('duration')||showField('danmaku')){
        const stats=element(element(cover,'bili-video-card__mask'),'bili-video-card__stats')
        const left=element(stats,'bili-video-card__stats--left')
        if(showField('views'))stat(left,'play',item.views)
        if(showField('danmaku'))stat(left,'danmaku',item.danmaku)
        if(showField('duration')>0){
          const seconds=Math.floor(item.duration)
          const parts=[Math.floor(seconds/60)%60,seconds%60]
          if(seconds>=3600)parts.unshift(Math.floor(seconds/3600))
          element(stats,'bili-video-card__stats__duration',parts.map(v=>String(v).padStart(2,'0')).join(':'))
        }
      }
      const info=element(element(card,'bili-video-card__info'),'bili-video-card__info--right')
      const text=element(info,'bili-video-card__info--tit',item.title,'h3')
      text.title=item.title
      text.style.margin='0'
      text.style.webkitLineClamp=String(lines)
      text.style.height='calc('+lines+' * var(--title-line-height,22px))'
      if(!native||lines!==2)info.parentElement.style.minHeight='0'
      const meta=element(info,'bili-video-card__info--bottom')
      if(!showField('author')&&!showField('pubdate'))meta.style.display='none'
      meta.style.justifyContent='flex-start'
      if(showField('author')){
        const up=element(meta,'','UP','span')
        up.style.cssText='font-size:10px;line-height:11px;border:1px solid;border-radius:3px;margin-right:4px;padding:0 1px'
        const author=element(meta,'bili-video-card__info--author',item.author,'span')
        author.style.flex='0 1 auto'
      }
      if(showField('pubdate')>0){
        const date=new Date(item.pubdate*1000)
        if(Number.isFinite(date.getTime())){
          const dateLabel=element(meta,'','· '+(date.getMonth()+1)+'-'+date.getDate(),'span')
          dateLabel.style.cssText='margin-left:4px;white-space:nowrap'
        }
      }
      card.onclick=()=>fire({bvid:item.bvid})
    }
    wrapper.append(bar,grid)
    section.append(sheet,wrapper)
    if(panel)panel.replaceWith(section)
    else feed.after(section)
    feed.setAttribute('data-bb-replaced','')
    panel=section
    onRefreshClose=closeOnRefresh?close:null
    return ()=>{if(section===panel)restore()}
  }
  function mountView(frame,close){
    if(!feed?.isConnected||feed.hasAttribute('data-bb-replaced'))throw Error('首页内容区不可用')
    const section=document.createElement('section')
    section.className='betterbili-home-view i_page_content'
    section.style.cssText='height:100%;min-height:0;overflow:hidden'
    const sheet=document.createElement('style')
    sheet.textContent='.home_recommends[data-bb-replaced]{display:none!important}'
    section.append(sheet,frame)
    feed.after(section)
    feed.setAttribute('data-bb-replaced','')
    panel=section
    onRefreshClose=close
    return ()=>{if(panel===section)restore()}
  }
  return {mountView,read,onRefresh,addButton,show,restore,dispose(){
    disposed=true
    clearTimeout(timer)
    refresh?.removeEventListener('click',handleRefresh)
    observer.disconnect()
    restore()
    for(const node of buttons.keys())detach(node)
    listeners.clear()
    buttons.clear()
  }}
}
