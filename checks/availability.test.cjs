const test = require('node:test')
const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const {once} = require('node:events')
const fs = require('node:fs')
const {createServer} = require('node:http')
const os = require('node:os')
const path = require('node:path')
const {chromium,expect} = require('@playwright/test')
const QRCode = require('qrcode')

const mime = {html:'text/html; charset=utf-8', js:'text/javascript', mjs:'text/javascript', css:'text/css',
  json:'application/json', webmanifest:'application/manifest+json', woff2:'font/woff2', wasm:'application/wasm',
  webp:'image/webp', png:'image/png', svg:'image/svg+xml'}

async function site(t,{edition=false}={}){
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-availability-'))
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}))
  const dir=path.join(temp,'preview')
  const cwd=path.join(__dirname,'..')
  if(edition){
    const source=path.join(temp,'selection.json')
    const {art,...sample}=require('../atlas/samples.mjs').samples[0]
    fs.writeFileSync(source,JSON.stringify({format:'sloy-atlas',version:1,flavors:[{...sample,id:'local-1'}]}))
    execFileSync(process.execPath,['scripts/edition.mjs',source,dir],{cwd})
  } else execFileSync(process.execPath,['scripts/preview.mjs',dir],{cwd})
  const read=name=>fs.readFileSync(path.join(dir,name))
  const files=JSON.parse(read('atlas/files.json'))
  const assets=new Set(Object.values(files).flat())
  const requests=[]
  const state={fail:'vendor/zxing_reader.wasm'}
  const invalid=['vendor/zxing.js?session=private','vendor/tapirscan/dist/private.js','vendor/../private',
    'catalog/db.sqlite3','atlas/reviews','https://outside.invalid/x.js']
  const server=createServer((req,res)=>{
    const name=req.url.slice('/demo/'.length).split('?')[0]||'index.html'
    if(name.startsWith('vendor/')) requests.push({url:req.url,cookie:req.headers.cookie,referrer:req.headers.referer})
    if(!req.url.startsWith('/demo/') || !assets.has(name)) return res.writeHead(404).end()
    let body=read(name)
    if(name==='atlas/files.json') body=JSON.stringify({...files,vendor:[...files.vendor,...invalid]})
    if(name.endsWith('.html')) body=body.toString().replace(/<script src="https:\/\/telegram\.org[^>]+><\/script>/,'<script type="application/json" src="telegram-placeholder"></script>')
    if(name===state.interrupt){
      res.writeHead(200,{'Content-Type':'application/wasm','Content-Length':body.length,'Connection':'close'})
      return res.end(body.subarray(0,32))
    }
    res.writeHead(200,{'Content-Type':mime[name.split('.').at(-1)]||'text/plain',
      'Cache-Control':name===state.fail?'private, no-store':'no-cache'}).end(body)
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const stop=async()=>{
    if(!server.listening) return
    const closed=once(server,'close')
    server.close()
    server.closeAllConnections()
    await closed
  }
  t.after(stop)
  const base='http://127.0.0.1:'+server.address().port+'/demo/'
  const browser=await chromium.launch({args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
  t.after(()=>browser.close())
  const context=await browser.newContext({viewport:{width:edition?1280:320,height:640}})
  context.setDefaultTimeout(5000)
  const page=await context.newPage()
  await page.addInitScript(()=>{
    window.camera=0
    navigator.mediaDevices.getUserMedia=()=>{window.camera++; throw Error('Unexpected camera access')}
  })
  await page.goto(base+'#profile')
  await page.waitForFunction(()=>navigator.serviceWorker.controller!==null)
  return {files,page,context,base,state,requests,stop}
}

test('profile prepares the four readers on demand, retries missing files and scans with the origin shut down',async t=>{
  const {files,page,context,base,state,requests,stop}=await site(t)
  const panel=page.getByRole('region',{name:'Без интернета'})
  const prepare=panel.getByRole('button',{name:'Подготовить сканер'})
  await expect(panel).toContainText('Каталог готов')
  await expect(panel).toContainText('0 из '+files.vendor.length)
  assert.deepEqual(requests,[])
  await context.setOffline(true)
  await expect(prepare).toBeDisabled()
  await expect(panel).toContainText('нужен интернет')
  await context.setOffline(false)
  await expect(prepare).toBeEnabled()
  await page.evaluate(()=>{
    document.cookie='session=private'
    history.replaceState(null,'','?token=private#profile')
  })
  await prepare.click()
  await expect(panel).toContainText('Не удалось')
  await expect(panel).toContainText((files.vendor.length-1)+' из '+files.vendor.length)
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320)
  const failed=state.fail
  state.fail=null
  state.interrupt=failed
  await prepare.click()
  await expect(panel).toContainText('Не удалось сохранить')
  await expect(panel).toContainText((files.vendor.length-1)+' из '+files.vendor.length)
  state.interrupt=null
  await prepare.click()
  await expect(panel).toContainText('Сканер готов')
  assert.deepEqual(requests.map(r=>r.url).sort(),[...files.vendor,failed,failed].map(file=>'/demo/'+file).sort())
  assert.ok(requests.every(r=>!r.cookie&&!r.referrer))
  assert.equal(await page.evaluate(()=>window.camera),0)
  await stop()
  await page.close()
  const offline=await context.newPage()
  await offline.goto(base+'#profile')
  await expect(offline.getByRole('region',{name:'Без интернета'})).toContainText('Сканер готов')
  await offline.goto(base+'scanner.html?atlas')
  await offline.getByRole('button',{name:'Сравнить',exact:true}).click()
  const buffer=await QRCode.toBuffer('prepared-offline',{width:512})
  await offline.locator('input[type=file]').setInputFiles({name:'code.png',mimeType:'image/png',buffer})
  await expect(offline.locator('dialog pre')).toHaveText('prepared-offline',{timeout:15000})
  for(const name of ['Medium','ZXing','Very High','Turbo 8']) await expect(offline.locator('#report')).toContainText(name+' · QR')
})

test('edition checks its active cache, retains progress on remount and handles rejected writes',async t=>{
  const {files,page,context,base,state,requests}=await site(t,{edition:true})
  state.fail=null
  const panel=page.getByRole('region',{name:'Без интернета'})
  const prepare=panel.getByRole('button',{name:'Подготовить сканер'})
  await expect(panel).toContainText('Каталог готов')
  const [worker]=context.serviceWorkers()
  // Hold a real Cache.put in the worker while the same page changes route.
  await worker.evaluate(file=>{
    const put=Cache.prototype.put
    Cache.prototype.put=async function(request,response){
      if(String(request).endsWith(file)){
        Cache.prototype.put=put
        await new Promise(resolve=>{ self.finishWrite=resolve })
        throw new DOMException('Full','QuotaExceededError')
      }
      return put.call(this,request,response)
    }
  },files.vendor[1])
  await prepare.click()
  await expect(panel).toContainText('1 из '+files.vendor.length)
  await page.goto(base+'#shelf')
  await expect(panel).toHaveCount(0)
  await page.goto(base+'#profile')
  await expect(panel.getByRole('button',{name:'Загрузка…'})).toBeDisabled()
  await expect.poll(()=>worker.evaluate(()=>typeof self.finishWrite)).toBe('function')
  await worker.evaluate(()=>self.finishWrite())
  await expect(panel).toContainText('Не удалось сохранить')
  await prepare.click()
  await expect(panel).toContainText('Сканер готов')
  assert.equal(requests.length,files.vendor.length+1)
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),1280)

  // Entries belonging to another revision or scope must not count.
  await page.evaluate(async base=>{
    const [active]=await caches.keys()
    const cache=await caches.open(active)
    const waiting=await caches.open(active+'-waiting')
    for(const name of ['atlas/edition.json','scanner.html']){
      await waiting.put(base+name,await cache.match(base+name))
      await cache.delete(base+name)
    }
  },base)
  const check=panel.getByRole('button',{name:'Проверить снова'})
  await check.click()
  await expect(panel).toContainText('Каталог сохранён не полностью')
  await expect(panel).toContainText('Сканер недоступен')
  await page.evaluate(async()=>{
    const [active]=await caches.keys()
    await caches.delete(active)
  })
  await check.click()
  await expect(panel).toContainText('Не удалось проверить')
  assert.equal(requests.length,files.vendor.length+1)
})
