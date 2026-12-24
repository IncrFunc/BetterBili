'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { compile } = require('@vue/compiler-dom')
const { buildSync } = require('esbuild')
const read = name => fs.readFileSync(path.join(__dirname, name), 'utf8').replaceAll('\r\n','\n')
const license = read('../node_modules/vue/LICENSE')

function bundle(contents) {
  const result = buildSync({
    stdin: {contents, resolveDir: __dirname}, write:false, bundle:true,
    format:'iife', globalName:'Market', minify:true, target:'chrome100',
    define:{'process.env.NODE_ENV':'"production"', __VUE_OPTIONS_API__:'false',
      __VUE_PROD_DEVTOOLS__:'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__:'false'}
  })
  return result.outputFiles[0].text
}

// Bundle only the VNode helper used by the host route, independent of client asset names.
function routeModule() {
  const helper = bundle("import { h } from 'vue'; import route from '../adapters/router.cjs'; export const install = () => route(h)")
  return 'module.exports = function nativeRoute(){\n'+helper+'return Market.install()\n}\n'
}

async function standalone(payload){
  if(payload?.action==='openExternal'){
    if(!/^https:\/\/github\.com\/IncrFunc\/BetterBili\/releases\/download\/v?\d+\.\d+\.\d+\/BetterBili\.Core\.dll$/.test(payload.url)&&
       payload.url!=='https://github.com/IncrFunc/BetterBili'&&!/^https:\/\/github\.com\/IncrFunc\/BetterBili\/releases\/tag\/v?[0-9]+\.[0-9]+\.[0-9]+$/.test(payload.url))throw Error('不支持的链接')
    window.open(payload.url,'_blank','noopener')
    return
  }
  const response=await fetch(payload?'change':'state',payload?{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)
  }:{})
  const json=await response.json()
  if(!response.ok)throw Error(json.error||'请求失败')
  return json
}

function buildMarket() {
  const {code} = compile(read('index.html'), {mode:'module', prefixIdentifiers:true})
  const js = bundle(code.replace('export function render','function render')+'\n'+read('app.js'))
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'+
    '<title>BetterBili</title><!--'+license+'--><style>'+read('style.css')+'</style></head>'+
    '<body><div id="market"></div><script id="market-vue">'+js+'</script>'+
    '<script>Market.mount(document.getElementById("market"),'+standalone+')</script></body></html>\n'
}
module.exports = buildMarket
module.exports.routeModule = routeModule
