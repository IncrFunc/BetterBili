'use strict'
const assert=require('node:assert/strict')
const crypto=require('node:crypto')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const {spawnSync}=require('node:child_process')

const root=path.resolve(__dirname,'..')
const updater=path.join(root,'native','bin','BetterBili.Updater.exe')
const fixtureSource=path.join(__dirname,'updater-host.cpp')
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'betterbili-updater-'))
const fixture=path.join(temp,'FixtureHost.exe')

function digest(bytes){return crypto.createHash('sha256').update(bytes).digest('hex')}
function status(file){
  return JSON.parse(fs.readFileSync(file,'utf8'))
}

try{
  const gpp=spawnSync('g++',['-std=c++20','-O2','-static','-municode',fixtureSource,'-o',fixture],{encoding:'utf8'})
  assert.equal(gpp.status,0,gpp.stderr)
  const target=path.join(temp,'BetterBili.Core.dll')
  const staged=path.join(temp,'BetterBili.Core.3.0.0.dll')
  const ack=path.join(temp,'ack-0123456789abcdef0123456789abcdef.json')
  const state=path.join(temp,'update-status.json')
  const marker=path.join(temp,'launches.txt')
  const oldBytes=Buffer.from('old-core-fixture')
  const newBytes=Buffer.from('new-core-fixture')
  const token='0123456789abcdef0123456789abcdef'

  function prepare(stagedBytes=newBytes){
    fs.writeFileSync(target,oldBytes)
    fs.writeFileSync(staged,stagedBytes)
    for(const file of [ack,state,marker])fs.rmSync(file,{force:true})
  }
  function run(mode,expectedSha=digest(newBytes),timeout=5000){
    const result=spawnSync(updater,[
      '--target',target,'--staged',staged,'--host',fixture,'--ack',ack,'--status',state,
      '--original-sha',digest(oldBytes),'--sha256',expectedSha,'--version','3.0.0','--token',token,
      '--timeout-ms',String(timeout),'--stable-ms','150'
    ],{encoding:'utf8',windowsHide:true,timeout:10000,env:{...process.env,FIXTURE_MODE:mode,FIXTURE_MARKER:marker}})
    return result
  }

  prepare()
  let result=run('healthy')
  assert.equal(result.status,0,result.stderr)
  assert.deepEqual(fs.readFileSync(target),newBytes)
  assert.equal(status(state).status,'success')
  assert.equal(fs.readFileSync(marker,'utf8'),'new\n')
  assert(!fs.existsSync(ack))
  assert.equal(fs.readdirSync(temp).some(name=>name.endsWith('.bak')),false)

  prepare()
  result=run('crash',digest(newBytes),800)
  assert.equal(result.status,2,result.stderr)
  assert.deepEqual(fs.readFileSync(target),oldBytes)
  assert.equal(status(state).status,'rolled-back')
  assert.equal(fs.readFileSync(marker,'utf8'),'new\nold\n')
  assert(!fs.existsSync(ack))
  assert.equal(fs.readdirSync(temp).some(name=>name.endsWith('.bak')),false)

  prepare(Buffer.from('tampered'))
  result=run('healthy',digest(newBytes))
  assert.equal(result.status,1,result.stderr)
  assert.deepEqual(fs.readFileSync(target),oldBytes)
  assert.equal(status(state).message,'download-hash-mismatch')
  assert.equal(fs.readFileSync(marker,'utf8'),'old\n')
  assert(!fs.existsSync(staged))

  console.log('PASS updater: verified replacement, startup confirmation, rollback and hash rejection')
}finally{
  fs.rmSync(temp,{recursive:true,force:true})
}
