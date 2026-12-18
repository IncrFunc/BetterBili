'use strict'

module.exports = function playerAdapter() {
  function activeVideo(){
    return [...document.querySelectorAll('video')].find(video=>video.clientWidth&&Number.isFinite(video.duration))
  }
  function showSpeed(video,rate){
    const container=video.closest?.('.bpx-player-container')||document
    const result=container.querySelector?.('.bpx-player-ctrl-playbackrate-result')
    if(!result)return
    const value=Number(rate.toFixed(2))
    result.textContent=Number.isInteger(value)?value.toFixed(1):String(value)
  }
  function hideDanmaku() {
    const style=document.createElement('style')
    style.textContent='.bpx-player-render-dm-wrap,.bpx-player-row-dm-wrap{visibility:hidden!important}'
    document.head.append(style)
    return style
  }
  function menu(target) {
    const base='.bpx-player-ctrl-'+target
    return {base, selector:base+'-menu', visible:base+'.bpx-state-show', activeClass:'bpx-state-active'}
  }
  return {activeVideo, showSpeed, hideDanmaku, menu}
}
