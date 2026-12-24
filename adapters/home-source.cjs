'use strict'

// Read only the rendered recommendation cards. Never pass a client object to a plugin.
module.exports=async function homeSource(operation,bvid){
  if(location.origin+location.pathname!=='https://bilipc.bilibili.com/index.html')return []
  const router=document.querySelector('#app')?.__vue_app__?.config.globalProperties.$router
  const route=router?.currentRoute.value
  const feed=document.querySelector('.home_recommends')
  const onHome=route?.name==='HomeRecommends'||/^#\/page\/home\/recommends(?:[/?]|$)/.test(location.hash)
  if(!onHome||!feed){
    if(operation==='open')throw Error('请先回到首页推荐')
    return []
  }
  if(operation==='open'){
    if(typeof bvid!=='string'||!/^BV[a-zA-Z0-9]{10}$/.test(bvid))throw Error('视频编号无效')
    if(!window.biliBridgePc?.callNative)throw Error('当前客户端无法打开视频')
    await window.biliBridgePc.callNative('window/openPlayerWindow',{type:'ugc',bvid})
    return true
  }
  if(operation!=='read')throw Error('未知首页操作')
  const page=route?.matched?.find(item=>item.name==='HomeRecommends')?.instances?.default
  function coverUrl(value){
    if(typeof value!=='string'||!value.trim())return ''
    try{
      const url=new URL(value,'https://bilipc.bilibili.com')
      if(!['http:','https:'].includes(url.protocol)||!url.hostname.endsWith('.hdslb.com')||
        url.username||url.password||url.port)return ''
      const clean='https://'+url.hostname+url.pathname
      return clean.length<=320?clean:''
    }catch{return ''}
  }
  function cardCover(card){
    // The first image is a bundled placeholder. VImg renders the real cover in a picture.
    for(const img of card.querySelectorAll('.bili-video-card__image picture img,.bili-video-card__image img:not(.p_center)')){
      for(const value of [img.currentSrc,img.getAttribute('src'),img.dataset.src]){
        const valid=coverUrl(value)
        if(valid)return valid
      }
    }
    for(const source of card.querySelectorAll('.bili-video-card__image [srcset]')){
      for(const candidate of source.srcset.split(',')){
        const valid=coverUrl(candidate.trim().split(/\s+/)[0])
        if(valid)return valid
      }
    }
    return ''
  }
  const result=[]
  const stack=[page?.$?.subTree]
  let visited=0
  while(stack.length&&visited++<12000&&result.length<500){
    const node=stack.pop()
    if(!node||typeof node!=='object')continue
    if(Array.isArray(node)){
      for(let i=node.length-1;i>=0;i--)stack.push(node[i])
      continue
    }
    const info=node.props?.info
    if(info?.bvid){
      if(!info.isAd&&!info.isDisliked&&info.cardType==='video'&&/^BV[a-zA-Z0-9]{10}$/.test(info.bvid)){
        result.push({
          bvid:info.bvid,title:String(info.title||'').slice(0,160),
          author:String(info.author?.name||'').slice(0,64),
          cover:coverUrl(info.cover),
          danmaku:Number.isSafeInteger(info.stats?.danmaku)?info.stats.danmaku:0,
          pubdate:Number.isSafeInteger(info.pubdate)?info.pubdate:0,
          views:Number.isSafeInteger(info.stats?.view)?info.stats.view:0,
          duration:Number.isFinite(info.duration)?Math.floor(info.duration):0
        })
      }
      continue
    }
    if(node.component?.subTree)stack.push(node.component.subTree)
    else if(Array.isArray(node.children)){
      for(let i=node.children.length-1;i>=0;i--)stack.push(node.children[i])
    }
  }
  // Some route wrappers do not expose their child instance. Read the rendered
  // title links in that case, ignoring skeletons and non-video destinations.
  const missing=new Map(result.filter(item=>!item.cover).map(item=>[item.bvid,item]))
  if(!result.length||missing.size){
    for(const card of feed.querySelectorAll('.app_home--video-item')){
      const heading=card.querySelector('.bili-video-card__info--tit')
      const href=heading?.closest('a[href]')?.getAttribute('href')
      if(!href||card.querySelector('.bili-video-card__info--icon-text')?.textContent.trim()==='广告')continue
      let url
      try{url=new URL(href,location.href)}catch{continue}
      if(!['www.bilibili.com','bilibili.com','bilipc.bilibili.com'].includes(url.hostname))continue
      const bvid=url.pathname.match(/^\/video\/(BV[a-zA-Z0-9]{10})\/?$/)?.[1]
      if(!bvid)continue
      const cover=cardCover(card)
      if(missing.size){
        const item=missing.get(bvid)
        if(item&&cover)item.cover=cover
        continue
      }
      result.push({bvid,title:(heading.title||heading.textContent).trim().slice(0,160),
        author:(card.querySelector('.bili-video-card__info--author')?.textContent||'').trim().slice(0,64),
        cover,
        views:0,duration:0})
      if(result.length>=500)break
    }
  }
  return result
}
