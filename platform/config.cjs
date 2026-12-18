'use strict'

module.exports = function createConfig(core) {
  const {check,maxConfig,validId,text}=require('./rules.cjs')
  function configText(value,max,message='配置文本无效或过长'){
    check(typeof value==='string'&&value.length<=max&&!value.includes('\0'),message)
    return value
  }
  function validateNativeConfig(manifest,value){
    if(core&&typeof core.validateConfig==='function'){
      const result=core.validateConfig(JSON.stringify(value),JSON.stringify(manifest))
      check(result?.ok,result?.error||'配置未通过原生校验')
    }
  }
  function finiteNumber(value){
    return typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=1e9&&(value===0||Math.abs(value)>=.0001)
  }
  function validColor(value){return typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value)}
  function normalizeSettings(manifest){
    if(!Object.hasOwn(manifest,'settings'))return []
    check(Array.isArray(manifest.settings)&&manifest.settings.length<=32,'配置声明格式无效或超过 32 项')
    const keys=new Set(),out=[]
    for(const item of manifest.settings){
      check(item&&typeof item==='object'&&!Array.isArray(item)&&
        Object.keys(item).every(key=>['key','type','label','description','placeholder','default','min','max','step','options'].includes(key))&&
        validId(item.key)&&!keys.has(item.key),'配置声明 key 无效或重复')
      keys.add(item.key)
      check(['string','textarea','number','boolean','select','color'].includes(item.type),'配置声明类型不支持')
      text(item.label,48)
      const field={key:item.key,type:item.type,label:item.label}
      if(item.description!==undefined)field.description=text(item.description,180)
      if(item.placeholder!==undefined){
        check(item.type==='string'||item.type==='textarea','只有文本配置支持 placeholder')
        field.placeholder=configText(item.placeholder,80)
      }
      if(item.type!=='number')check(item.min===undefined&&item.max===undefined&&item.step===undefined,'只有数字配置支持 min、max 和 step')
      if(item.type!=='select')check(item.options===undefined,'只有选项配置支持 options')
      if(item.type==='number'){
        let min=-1e9,max=1e9
        if(item.min!==undefined){check(finiteNumber(item.min),'配置 min 无效');field.min=item.min;min=item.min}
        if(item.max!==undefined){check(finiteNumber(item.max),'配置 max 无效');field.max=item.max;max=item.max}
        check(min<max,'配置 min 必须小于 max')
        if(item.step!==undefined){check(finiteNumber(item.step)&&item.step>0,'配置 step 必须大于 0');field.step=item.step}
        if(item.default!==undefined){check(finiteNumber(item.default)&&item.default>=min&&item.default<=max,'配置数字默认值无效');field.default=item.default}
      }else if(item.type==='boolean'){
        if(item.default!==undefined){check(typeof item.default==='boolean','配置默认值需要布尔值');field.default=item.default}
      }else if(item.type==='color'){
        if(item.default!==undefined){check(validColor(item.default),'配置颜色默认值应为 #RRGGBB');field.default=item.default}
      }else if(item.type==='select'){
        check(Array.isArray(item.options)&&item.options.length>0&&item.options.length<=32,'配置选项应为 1 到 32 项')
        const values=new Set(),options=[]
        for(const option of item.options){
          check(option&&typeof option==='object'&&!Array.isArray(option)&&
            Object.keys(option).every(key=>key==='value'||key==='label')&&typeof option.value==='string'&&
            option.value&&!values.has(option.value),'配置选项 value 为空或重复')
          configText(option.value,80)
          text(option.label,48)
          values.add(option.value)
          options.push({value:option.value,label:option.label})
        }
        field.options=options
        if(item.default!==undefined){check(typeof item.default==='string'&&values.has(item.default),'配置默认选项不存在');field.default=item.default}
      }else if(item.default!==undefined){
        field.default=configText(item.default,item.type==='textarea'?4096:1024,'配置文本默认值无效')
      }
      out.push(field)
    }
    return out
  }
  function settingValid(field,value){
    try{validateSetting(field,value);return true}catch{return false}
  }
  function normalizeConfigValues(schema,saved){
    const input=saved&&typeof saved==='object'&&!Array.isArray(saved)?saved:{},out={}
    for(const field of schema||[]){
      if(Object.hasOwn(input,field.key)&&settingValid(field,input[field.key]))out[field.key]=input[field.key]
      else if(field.default!==undefined)out[field.key]=field.default
    }
    return out
  }
  function validateSetting(field,value){
    if(field.type==='number'){
      check(finiteNumber(value),'配置数字无效')
      if(field.min!==undefined)check(value>=field.min,'配置数字小于最小值')
      if(field.max!==undefined)check(value<=field.max,'配置数字大于最大值')
    }else if(field.type==='boolean')check(typeof value==='boolean','配置需要布尔值')
    else if(field.type==='color')check(validColor(value),'配置颜色应为 #RRGGBB')
    else if(field.type==='select')check(typeof value==='string'&&field.options.some(option=>option.value===value),'配置选项不在可选范围')
    else configText(value,field.type==='textarea'?8192:2048,'配置文本无效或过长')
  }
  function validateSettings(manifest,value){
    check(value&&typeof value==='object'&&!Array.isArray(value),'配置必须是 JSON 对象')
    const schema=manifest.settings||[],declared=new Set(schema.map(field=>field.key))
    for(const key of Object.keys(value))check(declared.has(key),'配置包含未声明字段 '+key)
    for(const field of schema)if(Object.hasOwn(value,field.key))validateSetting(field,value[field.key])
  }
  function config(state,id,value,manifest){
    check(value&&typeof value==='object'&&!Array.isArray(value)&&Buffer.byteLength(JSON.stringify(value))<=maxConfig,'配置必须是 8 KiB 以内的 JSON 对象')
    validateSettings(manifest||{},value)
    const next=normalizeConfigValues(manifest?.settings||[],value)
    check(Buffer.byteLength(JSON.stringify(next))<=maxConfig,'合并默认值后的配置超过 8 KiB')
    validateNativeConfig(manifest||{},next)
    state.config[id]=next
  }
  return { config, normalizeSettings, normalizeConfigValues, validateNativeConfig }
}
