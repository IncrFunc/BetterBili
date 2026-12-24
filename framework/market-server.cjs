'use strict'
// Loopback server used by standalone market tests and local diagnostics.
function serve(store,html,open){
  const http=require('http')
  const base='/'+require('crypto').randomBytes(24).toString('hex')+'/'
  let host
  const server=http.createServer(async(request,response)=>{
    response.setHeader('Cache-Control','no-store')
    response.setHeader('Referrer-Policy','no-referrer')
    response.setHeader('X-Content-Type-Options','nosniff')
    response.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'")
    const send=(status,value)=>{
      response.writeHead(status,{'Content-Type':'application/json; charset=utf-8'})
      response.end(JSON.stringify(value))
    }
    if(request.headers.host!==host||!request.url.startsWith(base))return send(404,{})
    const route=request.url.slice(base.length)
    if(!route&&request.method==='GET'){
      response.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
      return response.end(html)
    }
    try{
      if(route==='state'&&request.method==='GET')return send(200,store.snapshot())
      if(request.method!=='POST'||request.headers.origin!=='http://'+host)return send(403,{})
      if(route!=='change'||request.headers['content-type']!=='application/json')return send(400,{})
      let body=''
      request.setEncoding('utf8')
      for await(const chunk of request){
        body+=chunk
        if(body.length>9000000)return send(413,{})
      }
      await store.marketChange(JSON.parse(body))
      send(200,store.snapshot())
    }catch(error){send(400,{error:error.message})}
  })
  server.listen(0,'127.0.0.1',()=>{
    host='127.0.0.1:'+server.address().port
    open('http://'+host+base,server)
  })
  return server
}
module.exports={serve}
