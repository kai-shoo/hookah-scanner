const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const {once} = require('node:events')
const fs = require('node:fs')
const {createServer} = require('node:http')
const os = require('node:os')
const path = require('node:path')
const QRCode = require('qrcode')
const readers = require('../atlas/files.json').vendor.filter(file=>file.endsWith('.wasm'))

const types = {
  '.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript',
  '.json':'application/json','.webmanifest':'application/manifest+json','.wasm':'application/wasm',
  '.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2','.txt':'text/plain'
}

function previewServer(temp){
  const dir = path.join(temp,'preview')
  execFileSync(process.execPath,[path.join(__dirname,'preview.mjs'),dir],{cwd:path.dirname(__dirname)})
  // Only serve the isolated preview, under a Pages-style prefix. Keep the
  // Telegram SDK out of both the initial HTML and the service worker cache.
  const files = new Map()
  for(const name of fs.readdirSync(dir,{recursive:true})){
    const ext = path.extname(name)
    if(!types[ext]) continue
    let body = fs.readFileSync(path.join(dir,name))
    // The standalone scanner attaches an SDK load listener to the node. Leave
    // a non-executable placeholder while testing the normal hosted PWA path.
    if(ext==='.html') body = body.toString().replace('<script src="https://telegram.org/js/telegram-web-app.js" async></script>',
      '<script type="application/json" src="telegram-placeholder"></script>')
    files.set('/demo/'+name.split(path.sep).join('/'),{body,type:types[ext]})
  }
  return createServer((req,res)=>{
    const url = req.url.split('?')[0]
    const file = files.get(url==='/demo/' ? '/demo/index.html' : url)
    if(!file) return res.writeHead(404).end()
    res.writeHead(200,{'Content-Type':file.type,'Cache-Control':'no-cache'}).end(file.body)
  })
}

async function stop(server){
  if(!server?.listening) return
  const closed = once(server,'close')
  server.close()
  server.closeAllConnections()
  await closed
}

const button = (root,name)=>root.getByRole('button',{name,exact:true})
const heading = (page,name)=>page.getByRole('heading',{name,exact:true}).waitFor()
const grapefruit = page=>page.getByRole('link',{name:'SONA · Pink Grapefruit',exact:true})
const note = 'Терпкая цедра'
const updated = 'Терпкая цедра и помело'

async function journal(page,offline){
  await button(page,'Фильтры').click()
  const filters = page.getByRole('dialog',{name:'Фильтры'})
  for(const name of ['Цитрусовый','Исключить','Холодок']) await button(filters,name).click()
  await filters.getByRole('button',{name:/Показать/}).click()
  await heading(page,'Каталог')
  assert.equal(await page.locator('[data-result="lime-ice"],[data-result="forest-night"]').count(),0)
  await grapefruit(page).click()
  for(const name of ['Pink Grapefruit','Основные аккорды','Пирамида вкуса']) await heading(page,name)
  if(offline){
    await button(page,'Моя оценка · 4').waitFor()
    assert.equal(await page.locator('.private-text').innerText(),note)
  }
  await button(page,offline ? 'Изменить' : 'Оценить').click()
  const form = page.getByRole('dialog',{name:'Моё впечатление'})
  const score = offline ? 5 : 4
  await form.getByRole('radio',{name:score+' из 5'}).check()
  await form.getByLabel('Личная заметка').fill(offline ? updated : note)
  await button(form,'Сохранить').click()
  await form.waitFor({state:'hidden'})
  await page.getByRole('link',{name:'Моя полка',exact:true}).click()
  await heading(page,'Моя полка')
  await page.reload()
  await page.getByRole('link',{name:'Пробовал 1'}).click()
  await grapefruit(page).click()
  await button(page,'Моя оценка · '+score).waitFor()
  assert.equal(await page.locator('.private-text').innerText(),offline ? updated : note)
  if(offline){
    await button(page,'Новое впечатление').click()
    const add=page.getByRole('dialog',{name:'Новое впечатление'})
    await add.getByLabel('Личная заметка').fill('Новая запись без подключения')
    await button(add,'Сохранить').click()
    await page.getByRole('link',{name:'Дневник',exact:true}).click()
    await heading(page,'Дневник')
    await page.reload()
    await page.getByText('Новая запись без подключения',{exact:true}).waitFor()
    assert.equal(await page.locator('.log-row').count(),2)
    assert.equal(await page.locator('.log-row').last().locator('.private-text').innerText(),updated)
  }
}

async function mixes(page,base,offline){
  await page.goto(base+'#mixes')
  await heading(page,'Миксы')
  await page.locator('.mix-card').first().click()
  await button(page,'Подобрать замену').click()
  await page.getByRole('combobox',{name:'Что заменить'}).selectOption({index:1})
  await page.locator('[data-pick="pink-grapefruit"]').click()
  const delta=page.locator('.mix-delta').first()
  assert.deepEqual(await delta.locator('span:not(.mix-track),b').allTextContents(),['Холодок','59','28'])
  await button(page,'Применить замену').click()
  await button(page,'Сравнить с исходным').click()
  await button(page,'Вернуть исходный состав').click()
  assert.deepEqual(await page.locator('.mix-parts strong').allTextContents(),['Cherry Tonic','Lime Ice'])
  await button(page,'Заменить Lime Ice').click()
  const dialog=page.getByRole('dialog',{name:'Заменить вкус'})
  await button(dialog,'Контраст').click()
  await dialog.locator('[data-pick]').first().click()
  await button(page,'Поровну').click()
  await button(page,'Сохранить микс').click()
  const name=offline?'Версия без сети':'Версия с сетью'
  await page.getByLabel('Название',{exact:true}).fill(name)
  await page.getByLabel('Личная заметка',{exact:true}).fill('Вишня')
  await button(page,'Сохранить').click()
  await heading(page,name)
  await page.reload()
  await heading(page,name)
  assert.deepEqual(await page.locator('.mix-readonly').allTextContents(),['50%','50%'])
  await page.getByRole('link',{name:'Мои миксы',exact:true}).click()
  await heading(page,'Миксы')
  assert.equal(await page.locator('.mix-card').count(),offline?2:1)
}

async function scan(page,text){
  await button(page,'Сравнить').click()
  const buffer = await QRCode.toBuffer(text,{width:512})
  await page.locator('input[type=file]').setInputFiles({name:'code.png',mimeType:'image/png',buffer})
  const dialog = page.getByRole('dialog')
  await dialog.waitFor()
  assert.equal(await dialog.locator('pre').textContent(),text)
  const report = await dialog.locator('#report').innerText()
  for(const engine of ['Medium','ZXing','Very High','Turbo 8']) assert(report.includes(engine+' · QR'),text+'\n'+report)
}

async function checkCamera(page,scanner,frame){
  // Never open a hardware camera. The outer window must own the stream
  // because the next page removes the reader frame.
  await page.addInitScript(()=>{
    if(window!==top) navigator.mediaDevices.getUserMedia=async()=>{throw Error('Unexpected camera request in frame')}
  })
  await page.evaluate(()=>{
    window.cameraRequests=0
    navigator.mediaDevices.getUserMedia=async()=>{
      window.cameraRequests++
      const canvas=document.createElement('canvas')
      const ctx=canvas.getContext('2d')
      const stream=canvas.captureStream(10)
      const [track]=stream.getVideoTracks()
      window.videoTrack=track
      function draw(){
        if(track.readyState!=='live') return
        ctx.fillStyle='white'
        ctx.fillRect(0,0,canvas.width,canvas.height)
        requestAnimationFrame(draw)
      }
      draw()
      return stream
    }
  })
  await scanner.click()
  await button(frame,'Включить камеру').click()
  await button(frame,'Пауза').click()
  const state=()=>page.evaluate(()=>[window.cameraRequests,window.videoTrack.readyState,window.videoTrack.enabled])
  assert.deepEqual(await state(),[1,'live',false])
  await page.locator('.brand').click()
  await button(page,'Сканировать ещё').click()
  await button(frame,'Пауза').waitFor()
  assert.deepEqual(await state(),[1,'live',true])
  await frame.locator('#start').click()
  assert.deepEqual((await state()).slice(0,2),[1,'ended'])
}

async function check(context,base,offline){
  const mode = offline ? 'offline' : 'online'
  const page = await context.newPage()
  await page.goto(base)
  await heading(page,'Cherry Tonic')
  assert(await page.evaluate(()=>!!navigator.serviceWorker && !!window.caches),'Service workers or Cache API unavailable')
  await page.waitForFunction(url=>navigator.serviceWorker.controller?.scriptURL===url,base+'sw.js')
  const cached = await page.evaluate(async files=>{
    const hits = await Promise.all(files.map(file=>caches.match(file)))
    return files.filter((_,i)=>hits[i])
  },readers)
  assert.deepEqual(cached,offline ? readers : [],mode+' reader cache before opening the scanner')
  await journal(page,offline)
  console.log(mode+' home, include/exclude filters, card, rating and shelf note after reload passed')
  await mixes(page,base,offline)
  console.log(mode+' shelf substitution, profile comparison, restore, contrast, private mix and reload passed')

  const scanner = page.getByRole('link',{name:/^(Сканер|Сканировать упаковку)$/})
  const frame = page.frameLocator('iframe[title="Сканер упаковки"]')
  await checkCamera(page,scanner,frame)
  console.log(mode+' paused and resumed across reader frames with one video request')
  await frame.getByLabel('Номер EAN-13 или GTIN-14').fill('2000000000015')
  await button(frame,'Ввести').click()
  await heading(page,'Cherry Tonic')
  assert.equal(new URL(page.url()).hash,'#flavor/cherry-tonic')
  await scanner.click()
  await page.getByRole('link',{name:'Все режимы'}).click()
  await page.waitForURL(base+'scanner.html')
  // Use different QR payloads to rule out replaying a previous result.
  await scan(page,'atlas-standalone-'+mode)
  await page.waitForFunction(async files=>(await Promise.all(files.map(file=>caches.match(file)))).every(Boolean),readers)
  console.log(mode+' embedded GTIN lookup and standalone QR × 4 passed')
  await page.close()
}

async function main(){
  const engine = process.env.SCAN_BROWSER ?? 'firefox'
  assert(['firefox','webkit'].includes(engine),'Set SCAN_BROWSER to firefox or webkit')
  assert.equal(readers.length,4,'Expected four WASM readers in the public manifest')
  const launcher = require(process.env.SCAN_PLAYWRIGHT_PATH || 'playwright-core')[engine]
  const temp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'atlas-'+engine+'-'))
  let server,browser
  const errors = []
  try {
    server = previewServer(temp)
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    const origin = 'http://127.0.0.1:'+server.address().port
    browser = await launcher.launch(engine==='webkit' ? {executablePath:process.env.SCAN_WEBKIT_PATH} : {})
    console.log(engine,browser.version())
    const mobile = engine==='webkit' ? {isMobile:true,hasTouch:true,viewport:{width:390,height:844}} : {}
    const context = await browser.newContext({serviceWorkers:'allow',...mobile})
    context.setDefaultTimeout(15000)
    context.on('weberror',event=>errors.push(event.error().message))
    context.on('response',response=>{
      if(response.status()>=400) errors.push(response.status()+' '+response.url())
    })
    await context.route(url=>url.origin!==origin,route=>{
      errors.push('Unexpected request: '+route.request().url())
      return route.abort()
    })
    await check(context,origin+'/demo/',false)
    // Close all connections and open a fresh tab. The browser's page and
    // worker requests must both work without a running HTTP server.
    await stop(server)
    await check(context,origin+'/demo/',true)
    assert.deepEqual(errors,[])
  } finally {
    if(errors.length) console.error(errors)
    try {
      await Promise.all([stop(server),browser?.close()])
    } finally {
      fs.rmSync(temp,{recursive:true,force:true})
    }
  }
}

main().catch(error=>{
  console.error(error)
  process.exitCode = 1
})
