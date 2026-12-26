const test = require('node:test')
const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const {once} = require('node:events')
const fs = require('node:fs')
const {createServer} = require('node:http')
const os = require('node:os')
const path = require('node:path')
const {chromium,expect} = require('@playwright/test')
const {samples} = require('../atlas/samples.mjs')

const prefix = '/hookah-scanner/'
const mime = {html:'text/html; charset=utf-8',js:'text/javascript',mjs:'text/javascript',css:'text/css',
  json:'application/json',webmanifest:'application/manifest+json',woff2:'font/woff2',
  webp:'image/webp',png:'image/png',svg:'image/svg+xml'}

function update(page){
  return page.evaluate(async()=>{
    const registration = await navigator.serviceWorker.ready
    const result = new Promise(resolve=>registration.addEventListener('updatefound',()=>{
      const worker = registration.installing
      worker.addEventListener('statechange',()=>{
        if(['installed','redundant'].includes(worker.state)) resolve(worker.state)
      })
    },{once:true}))
    await registration.update()
    return result
  })
}

test('a mixed or truncated edition leaves the installed catalog usable until a complete retry',{timeout:30000},async t=>{
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'sloy-update-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const {art,...sample} = samples[0]
  function build(name){
    const dir = path.join(root,name)
    const input = dir+'.json'
    fs.writeFileSync(input,JSON.stringify({format:'sloy-atlas',version:1,flavors:[{...sample,id:'local-1',name}]}))
    execFileSync(process.execPath,['scripts/edition.mjs',input,dir])
    return file=>fs.readFileSync(path.join(dir,file))
  }
  const first = build('Первый'), next = build('Второй')
  const manifest = 'atlas/files.json', data = 'atlas/edition.json'
  const files = JSON.parse(next(manifest))
  const demo = file=>fs.readFileSync(file)
  const allowed = new Set([...files.shell,...files.scanner,...JSON.parse(demo(manifest)).shell,'sw.js'])
  let read = first
  const server = createServer((req,res)=>{
    const uri = req.url.split('?')[0]
    if(uri==='/observe') return res.writeHead(200,{'Content-Type':'text/html'}).end()
    const file = uri.slice(prefix.length)||'index.html'
    if(!uri.startsWith(prefix)||!allowed.has(file)) return res.writeHead(404).end()
    res.writeHead(200,{'Content-Type':mime[file.split('.').at(-1)],'Cache-Control':'no-cache'}).end(read(file))
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.close();server.closeAllConnections()})
  const origin = 'http://127.0.0.1:'+server.address().port
  const browser = await chromium.launch({args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
  t.after(()=>browser.close())
  const context = await browser.newContext()
  await context.route('https://telegram.org/**',r=>r.abort())
  const observer = await context.newPage()
  await observer.goto(origin+'/observe')
  const cachesInUse = ()=>observer.evaluate(()=>caches.keys())
  const page = await context.newPage()
  await page.goto(origin+prefix)
  await expect(page.locator('.hero h1')).toHaveText('Первый')
  await page.waitForFunction(()=>navigator.serviceWorker.controller!==null)
  const old = await cachesInUse()
  assert.equal(old.length,1)

  const replace = (resource,body)=>file=>file===resource ? body : next(file)
  const incomplete = {...files,shell:files.shell.filter(file=>file!=='atlas/app.mjs')}
  for(const [problem,serve] of [
    ['truncated JSON',replace(data,next(data).subarray(0,-1))],
    ['valid JSON from the previous release',replace(data,first(data))],
    ['incomplete shell',replace(manifest,JSON.stringify(incomplete))],
    ['demo page',replace('index.html',demo('index.html'))],
    ['demo worker',replace('sw.js',demo('sw.js'))],
    ['edition worker with demo manifest and files',file=>file==='sw.js' ? next(file) : demo(file)]
  ]){
    read = serve
    assert.equal(await update(page),'redundant',problem)
    assert.deepEqual(await cachesInUse(),old,problem)
  }
  await context.setOffline(true)
  await page.close()
  const reopened = await context.newPage()
  await reopened.goto(origin+prefix)
  await expect(reopened.locator('.hero h1')).toHaveText('Первый')

  read = next
  await context.setOffline(false)
  assert.equal(await update(reopened),'installed')
  assert.deepEqual(await reopened.evaluate(()=>fetch('atlas/edition.json').then(r=>r.json())),JSON.parse(first(data)))
  await reopened.close()
  await expect.poll(cachesInUse).not.toContain(old[0])
  await context.setOffline(true)
  await observer.goto(origin+prefix)
  await expect(observer.locator('.hero h1')).toHaveText('Второй')
})
