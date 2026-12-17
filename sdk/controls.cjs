'use strict'
// Declarative controls only. No plugin HTML, scripts or arbitrary selectors.
module.exports=function controls(){
  const hosts=new Map()
  let prompt
  const valid=(ok)=>{if(!ok)throw Error('无效的控件参数')}
  const text=(value,size=32)=>typeof value==='string'&&value.trim()&&value.length<=size
  function items(list){
    valid(Array.isArray(list)&&list.length>0&&list.length<=32)
    const ids=new Set()
    for(const item of list){
      valid(text(item?.id)&&text(item.label)&&!ids.has(item.id))
      ids.add(item.id)
    }
    return list
  }
  function mount({target,columns=1,options},choose){
    valid(typeof target==='string'&&/^[a-z][a-z0-9-]{0,40}$/.test(target))
    valid(Number.isInteger(columns)&&columns>=1&&columns<=6)
    if(hosts.has(target))throw Error('该菜单已被其他插件使用')
    let list=items(options)
    const base='.bpx-player-ctrl-'+target
    const selector=base+'-menu'
    const original=new Map()
    const style=document.createElement('style')
    style.textContent=`
      ${base}.bpx-state-show ${selector}[data-betterbili]{
        display:grid!important;grid-template-columns:repeat(${columns},78px);
        width:max-content!important;height:auto!important;max-height:55vh;
        overflow-y:auto;overscroll-behavior:contain;padding:6px;gap:2px;
        background:rgba(24,25,28,.95)
      }
      ${selector}[data-betterbili]>li{display:block!important;width:auto!important;white-space:nowrap;
        cursor:pointer;text-align:center;border-radius:7px}
      ${selector}[data-betterbili]>li[data-long]{font-size:13px!important}
      ${selector}[data-betterbili]>li:focus-visible{outline:2px solid currentColor}
    `
    function render(menu){
      const sample=original.get(menu).find(el=>el.tagName==='LI')
      const children=list.map(item=>{
        const li=sample.cloneNode(false)
        li.removeAttribute('id')
        li.tabIndex=0
        li.dataset.value=item.id
        li.dataset.betterbiliOption='true'
        li.textContent=item.label
        li.toggleAttribute('data-long',item.label.length>=4)
        li.setAttribute('role','button')
        li.setAttribute('aria-label',item.label)
        li.setAttribute('aria-pressed',String(!!item.selected))
        li.classList.toggle('bpx-state-active',!!item.selected)
        li.onclick=e=>{e.stopPropagation();choose(item.id)}
        li.onkeydown=e=>{
          if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();choose(item.id)}
        }
        return li
      })
      menu.replaceChildren(...children)
      menu.dataset.betterbili=target
    }
    function prepare(menu){
      const children=[...menu.children]
      if(!children.some(child=>child.tagName==='LI'))return
      original.set(menu,children)
      render(menu)
    }
    let scheduled=false,disposed=false
    function scan(){
      for(const menu of original.keys())if(!menu.isConnected)original.delete(menu)
      for(const menu of document.querySelectorAll(base+' '+selector)){
        const ours=menu.children.length>0&&[...menu.children].every(child=>child.dataset.betterbiliOption==='true')
        if(original.has(menu)&&ours)continue
        if(original.has(menu))original.delete(menu)
        prepare(menu)
      }
    }
    function schedule(){
      if(scheduled||disposed)return
      scheduled=true
      queueMicrotask(()=>{
        scheduled=false
        if(disposed)return
        scan()
      })
    }
    const events=['pointerover','pointerdown','click','focusin','keydown']
    for(const event of events)document.addEventListener(event,schedule,true)
    document.head.append(style)
    scan()
    hosts.set(target,true)
    return {
      update(options){
        list=items(options)
        for(const menu of original.keys())if(menu.isConnected)render(menu)
      },
      dispose(){
        disposed=true
        scheduled=false
        for(const event of events)document.removeEventListener(event,schedule,true)
        style.remove()
        for(const [menu,nodes] of original){
          menu.replaceChildren(...nodes)
          delete menu.dataset.betterbili
        }
        original.clear()
        hosts.delete(target)
      }
    }
  }
  function ask(owner,{title,min,max,step,value,hint='',notice}){
    valid([min,max,step,value].every(Number.isFinite)&&min<max&&step>0&&text(title,48))
    valid(typeof hint==='string'&&hint.length<=120)
    if(notice)valid(Number.isFinite(notice.below)&&text(notice.text,120))
    if(prompt)throw Error('已有输入框打开')
    const box=document.createElement('dialog')
    box.className='bb-number-dialog'
    const style=document.createElement('style')
    style.textContent=`
    dialog.bb-number-dialog {width:260px;max-width:75vw;padding:20px;border-radius:16px;
      border:1px solid #ffffff32;background:#24242c;color:#fff;
      box-shadow:0 16px 50px #0006;font:14px/1.5 "Microsoft YaHei",sans-serif}
    dialog.bb-number-dialog::backdrop {background:#09071470}
    .bb-number-dialog label {font-weight:600;font-size:17px}
    .bb-number-dialog input {display:block;width:100%;box-sizing:border-box;background:#0003;color:inherit;
      margin:12px 0 5px;padding:8px 10px;font:20px/1.4 sans-serif;border:1px solid #ffffff38;border-radius:8px;outline-color:#ff91b6}
    .bb-number-dialog small {font-size:12px;opacity:.85}
    .bb-number-dialog footer {display:flex;justify-content:flex-end;gap:8px;margin-top:16px}
    .bb-number-dialog button {cursor:pointer;background:#ffffff18;border:0;color:inherit;padding:7px 16px;border-radius:8px;font:inherit}
    .bb-number-dialog button[type=submit] {background:#ff91b6;color:#18151e}
    `
    box.innerHTML='<form><label></label><small></small><footer><button type="button">取消</button><button type="submit">应用</button></footer></form>'
    box.append(style)
    const label=box.querySelector('label'),input=document.createElement('input')
    label.textContent=title
    Object.assign(input,{type:'number',inputMode:'decimal',required:true,min,max,step,value})
    label.append(input)
    input.oninput=()=>{box.querySelector('small').textContent=notice&&input.valueAsNumber<notice.below?notice.text:hint}
    input.oninput()
    box.onkeydown=e=>e.stopPropagation()
    const parent=document.fullscreenElement||document.body
    parent.append(box)
    return new Promise((resolve,reject)=>{
      function finish(result){
        if(prompt?.finish!==finish)return
        prompt=null
        box.remove()
        resolve(result)
      }
      prompt={owner,finish}
      box.oncancel=box.onclose=()=>finish(null)
      box.querySelector('button').onclick=()=>finish(null)
      box.querySelector('form').onsubmit=e=>{e.preventDefault();finish(input.valueAsNumber)}
      try{box.showModal();input.select()}catch(err){prompt=null;box.remove();reject(err)}
    })
  }
  return {mount,ask,cancel(owner){if(prompt?.owner===owner)prompt.finish(null)}}
}
