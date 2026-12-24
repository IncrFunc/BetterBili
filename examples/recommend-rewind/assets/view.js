const $ = selector => document.querySelector(selector)
$('#older').onclick = () => view.send('older')
$('#newer').onclick = () => view.send('newer')
$('#latest').onclick = () => view.close()
const compact = n => n >= 10000 ? Number((n / 10000).toFixed(1)) + '万' : String(n)
function duration(seconds) {
  const parts = [Math.floor(seconds / 60) % 60, Math.floor(seconds % 60)]
  if (seconds >= 3600) parts.unshift(Math.floor(seconds / 3600))
  return parts.map(n => String(n).padStart(2,'0')).join(':')
}
function card(item) {
  const node = $('#video').content.firstElementChild.cloneNode(true)
  const set = (selector, text) => { node.querySelector(selector).textContent = text }
  node.dataset.bvid = item.bvid
  node.onclick = () => view.send(item.bvid)
  const img = node.querySelector('img')
  img.onerror = () => img.remove()
  if (item.cover) img.src = item.cover
  else img.remove()
  set('h3',item.title)
  set('.author',item.author)
  if (item.pubdate) {
    const date = new Date(item.pubdate * 1000)
    set('.date','· ' + (date.getMonth()+1) + '-' + date.getDate())
  }
  if (item.views) set('.views','▷ ' + compact(item.views))
  if (item.danmaku) set('.danmaku','▤ ' + compact(item.danmaku))
  if (item.duration) set('.duration',duration(item.duration))
  return node
}
let current
view.onUpdate(({items,index,count}) => {
  if (current === index) return
  current = index
  $('#count').textContent = (index + 1) + ' / ' + count
  $('#older').disabled = index === count - 1
  $('#newer').disabled = index === 0
  $('main').replaceChildren(...items.map(card))
  window.scrollTo(0,0)
})
