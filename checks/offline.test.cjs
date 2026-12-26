const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const {execFileSync,spawn,spawnSync} = require('node:child_process')
const {once} = require('node:events')

function fixture(t){
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'hookah-offline-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const src = path.join(root,'source')
  const out = path.join(root,'offline build')
  const script = name=>path.resolve(__dirname,'../scripts',name)
  execFileSync(process.execPath,[script('preview.mjs'),src],{cwd:path.dirname(__dirname)})
  const git = (...args)=>execFileSync('git',args,{cwd:src})
  git('init','-q')
  git('add','-f','.')
  git('-c','user.name=Test','-c','user.email=test@example.org','-c','commit.gpgSign=false','commit','-qm','fixture')
  const run = ()=>spawnSync(process.execPath,[script('offline.mjs'),out],{cwd:src,encoding:'utf8'})
  function build(){
    const result = run()
    assert.equal(result.status,0,result.stderr)
    return result.stdout
  }
  return {root,src,out,run,build}
}

const disabled = '<script type="application/json" src="telegram-disabled"></script>'
const selector = `$('script[src*="telegram"]')`
const subscribe = ".addEventListener('load',initTelegram)"
const variants = {
  direct: selector+subscribe,
  guarded: selector+'?'+subscribe,
  spaced: selector+' '+subscribe,
  commented: selector+' /* SDK */ '+subscribe,
  variable: `{ const sdk = ${selector}; sdk?${subscribe} }`
}

function setListener(src,variant){
  const app = path.join(src,'app.js')
  const original = fs.readFileSync(app,'utf8').replace(variants.guarded,variants.direct)
  assert.ok(original.includes(variants.direct))
  const edited = Buffer.from(original.replace(variants.direct,variants[variant])+'\n// local edit')
  fs.writeFileSync(app,edited)
  return edited
}

for(const variant of Object.keys(variants)){
  test('offline disables the SDK and preserves app.js byte for byte: '+variant,t=>{
    const {src,out,build,run} = fixture(t)
    const edited = setListener(src,variant)
    fs.writeFileSync(path.join(src,'vendor/private.js'),'private')
    build()
    assert.deepEqual(fs.readFileSync(path.join(src,'app.js')),edited)
    assert.deepEqual(fs.readFileSync(path.join(out,'app.js')),edited)
    const html = fs.readFileSync(path.join(out,'scanner.html'),'utf8')
    assert.doesNotMatch(html,/telegram\.org|telegram-web-app/i)
    assert.ok(html.includes(disabled))
    assert.ok(fs.readFileSync(path.join(src,'index.html'),'utf8').includes('telegram.org'))
    assert.equal(fs.existsSync(path.join(out,'vendor/private.js')),false)
    assert.equal(run().status,1)
  })
}

test('offline replaces the SDK with trailing whitespace after async',t=>{
  const {src,out,build} = fixture(t)
  const index = path.join(src,'index.html')
  const original = fs.readFileSync(index,'utf8')
  const edited = original.replace('async></script>','async ></script>')
  assert.notEqual(edited,original)
  fs.writeFileSync(index,edited)
  build()
  assert.equal(fs.readFileSync(path.join(out,'index.html'),'utf8'),edited.replace(/<script [^>]*telegram\.org[^>]*><\/script>/,disabled))
})

async function launch(t,root,out){
  const server = spawn('python3',['-I',path.join(out,'serve-offline.py')],{cwd:root})
  t.after(()=>server.kill())
  const [chunk] = await Promise.race([
    once(server.stdout,'data'),
    once(server,'exit').then(()=>{ throw Error('Launcher exited: '+server.stderr.read()) })
  ])
  const url = chunk.toString().trim()
  assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\/$/)
  const get = (requestPath,method='GET')=>new Promise((resolve,reject)=>{
    http.get(url,{method,path:requestPath},response=>{
      const chunks = []
      response.on('data',chunk=>chunks.push(chunk))
      response.on('end',()=>resolve({status:response.statusCode,type:response.headers['content-type'],body:Buffer.concat(chunks)}))
    }).on('error',reject)
  })
  return {url,get}
}

test('standalone launcher serves only verified public assets on loopback',{timeout:15000},async t=>{
  const {root,src,out,build} = fixture(t)
  assert.match(build(),/\(clean\)/)
  fs.renameSync(src,path.join(root,'moved'))
  fs.writeFileSync(path.join(out,'extra.js'),'private')
  const {get} = await launch(t,root,out)
  assert.deepEqual((await get('/')).body,fs.readFileSync(path.join(out,'index.html')))
  assert.match((await get('/app.js?v=5')).type,/javascript/)
  const wasm = await get('/vendor/zxing_reader.wasm')
  assert.equal(wasm.type,'application/wasm')
  assert.deepEqual(wasm.body,fs.readFileSync(path.join(out,'vendor/zxing_reader.wasm')))
  assert.equal((await get('/style.css','HEAD')).body.length,0)
  for(const name of ['/vendor/','/extra.js','/serve-offline.py','/../moved/app.js','/%2e%2e/moved/app.js','/.git/config','/vendor/../app.js']){
    assert.equal((await get(name)).status,404,name)
  }
  fs.writeFileSync(path.join(out,'app.js'),'private')
  assert.notEqual((await get('/app.js')).body.toString(),'private')
})

test('launcher rejects modified assets and links before listening',t=>{
  const {root,src,out,build} = fixture(t)
  build()
  for(const file of ['app.js','vendor']){
    const asset = path.join(out,file)
    fs.renameSync(asset,asset+'.saved')
    fs.symlinkSync(path.join(src,file),asset)
    const run = ()=>spawnSync('python3',['-I',path.join(out,'serve-offline.py')],{cwd:root,timeout:3000,encoding:'utf8'})
    assert.equal(run().status,1)
    fs.unlinkSync(asset)
    if(file==='app.js'){
      fs.writeFileSync(asset,'private')
      assert.equal(run().status,1)
      fs.unlinkSync(asset)
    }
    fs.renameSync(asset+'.saved',asset)
  }
})

if(process.env.SCAN_OFFLINE_BROWSER==='1') for(const variant of Object.keys(variants)){
  test('offline QR comparison makes no external or Telegram requests: '+variant,{timeout:60000},async t=>{
    const {chromium,expect} = require('@playwright/test')
    const QRCode = require('qrcode')
    const {root,src,out,build} = fixture(t)
    setListener(src,variant)
    build()
    const {url} = await launch(t,root,out)
    const browser = await chromium.launch({args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
    t.after(()=>browser.close())
    const context = await browser.newContext({serviceWorkers:'block'})
    const unexpected = []
    await context.route('**/*',route=>{
      const target = route.request().url()
      if(target.startsWith(url) && !target.includes('telegram-disabled')) return route.continue()
      unexpected.push(target)
      return route.abort()
    })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror',error=>errors.push(error.message))
    await page.goto(url+'scanner.html')
    assert.deepEqual(errors,[])
    await page.getByRole('button',{name:'Сравнить'}).click()
    const text = 'offline-42'
    const buffer = await QRCode.toBuffer(text,{width:512})
    await page.locator('input[type=file]').setInputFiles({name:'code.png',mimeType:'image/png',buffer})
    await expect(page.locator('dialog pre')).toHaveText(text,{timeout:15000})
    for(const engine of ['Medium','ZXing','Very High','Turbo 8']){
      await expect(page.locator('#report')).toContainText(engine+' · QR')
    }
    assert.deepEqual(errors,[])
    assert.deepEqual(unexpected,[])
  })
}
