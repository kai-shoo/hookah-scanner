const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const {once} = require('node:events')
const fs = require('node:fs')
const {createServer} = require('node:http')
const os = require('node:os')
const path = require('node:path')

function previewServer(dist,temp){
  // Use preview's exact public file list, even if SCAN_DIST contains extra files.
  const manifest = path.join(temp,'manifest')
  execFileSync(process.execPath,[path.join(__dirname,'preview.mjs'),manifest],{cwd:path.dirname(__dirname)})
  const types = {'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.wasm':'application/wasm'}
  const files = new Map()
  function collect(dir){
    const expected = fs.readdirSync(path.join(manifest,dir)).sort()
    assert.deepEqual(fs.readdirSync(path.join(dist,dir)).sort(),expected,'Expected a standalone preview build')
    for(const entry of expected){
      const name = path.join(dir,entry)
      const source = path.join(dist,name)
      const stat = fs.lstatSync(source)
      if(fs.statSync(path.join(manifest,name)).isDirectory()){
        assert(stat.isDirectory(),source)
        collect(name)
      } else {
        assert(stat.isFile(),source)
        const type = types[path.extname(name)]
        if(type) files.set('/'+name.split(path.sep).join('/'),{type,body:fs.readFileSync(source)})
      }
    }
  }
  collect('')
  return createServer((req,res)=>{
    const url = req.url.split('?')[0]
    const file = files.get(url==='/' ? '/index.html' : url)
    if(!file) return res.writeHead(404).end()
    res.writeHead(200,{'Content-Type':file.type}).end(file.body)
  })
}

async function visibleFocus(page){
  const focus = page.locator(':focus-visible')
  assert(await focus.isVisible(),'Expected visible keyboard focus')
  assert(await focus.evaluate(el=>{
    const style = getComputedStyle(el)
    return parseFloat(style.outlineWidth)>0 && style.outlineStyle!=='none' &&
      style.outlineColor!=='rgba(0, 0, 0, 0)'
  }),'Missing focus outline: '+await focus.innerText())
}

async function tabTo(page,target){
  await target.waitFor()
  for(let i=0;i<30;i++){
    await page.keyboard.press('Tab')
    if(await target.evaluate(el=>el===document.activeElement)){
      await visibleFocus(page)
      return
    }
  }
  throw Error('Cannot reach '+target+' by Tab')
}

async function checkDialogFocus(page,dialog,close){
  await tabTo(page,close)
  await page.keyboard.press('Shift+Tab')
  await visibleFocus(page)
  assert(await dialog.locator('#copy:focus').isVisible())
  await page.keyboard.press('Tab')
  assert(await close.evaluate(el=>el===document.activeElement))
  // Firefox reports body as active between the last control and the dialog.
  for(let i=0;i<12;i++){
    await page.keyboard.press('Tab')
    assert(await page.evaluate(()=>document.activeElement===document.body || !!document.activeElement.closest('dialog:modal')),
      'Tab reached the background while the dialog was open')
    if(await dialog.locator('pre:focus').isVisible()) break
  }
  assert(await dialog.locator('pre:focus').isVisible(),'Tab did not return to the result')
}

async function check(page,baseURL,touch){
  const errors = []
  page.on('pageerror',error=>errors.push(error.message))
  await page.context().route('**/*',route=>{
    const url = route.request().url()
    if(new URL(url).origin===baseURL) return route.continue()
    if(url!=='https://telegram.org/js/telegram-web-app.js' || route.request().resourceType()!=='script'){
      errors.push('Unexpected request: '+url)
    }
    return route.abort()
  })
  // A headless Firefox permission prompt can remain pending indefinitely.
  await page.addInitScript(touch=>{
    navigator.mediaDevices.getUserMedia = async ()=>{ throw new DOMException('Denied','NotAllowedError') }
    if(touch) Object.defineProperty(navigator,'clipboard',{value:undefined})
  },touch)
  await page.goto(baseURL + '/scanner.html')

  async function activate(target,key='Enter'){
    if(touch) return target.tap()
    await tabTo(page,target)
    await page.keyboard.press(key)
  }

  async function photo(button,file){
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'),activate(button)])
    await chooser.setFiles(path.join(__dirname,'../checks/fixtures',file))
  }

  async function fitsScreen(step){
    const widths = await page.evaluate(()=>{
      const dialog = document.querySelector('dialog[open]')
      return {
        viewport:innerWidth,
        document:document.documentElement.scrollWidth,
        content:dialog?.scrollWidth || 0,
        dialog:dialog?.clientWidth || 0
      }
    })
    assert.equal(widths.viewport,390,step)
    assert(widths.document<=widths.viewport && widths.content<=widths.dialog,step+': '+JSON.stringify(widths))
  }

  async function dismiss(result){
    if(touch) await result.getByRole('button',{name:'Закрыть'}).tap()
    else await page.keyboard.press('Escape')
    await result.waitFor({state:'hidden'})
  }

  if(touch){
    await page.evaluate(()=>addEventListener('touchstart',()=>{ window.touchStarted=true },{once:true}))
    await fitsScreen('Startup')
  }
  const compare = page.getByRole('button',{name:'Сравнить',exact:true})
  await activate(compare,'Space')
  if(touch) assert(await page.evaluate(()=>window.touchStarted),'Expected a touchstart event')
  assert.equal(await compare.getAttribute('aria-pressed'),'true')

  const start = page.getByRole('button',{name:'Включить камеру'})
  await activate(start)
  await page.locator('#status').filter({hasText:'Разрешите доступ к камере или выберите фото.'}).waitFor()
  assert(await start.isVisible())

  if(touch) await fitsScreen('Camera denial')
  await photo(page.getByRole('button',{name:/Выбрать фото/}),'gs1.png')
  const gs1 = '010950600013435221TEST42'
  const dialog = page.getByRole('dialog',{name:'Data Matrix'})
  await dialog.waitFor()
  assert.equal(await dialog.locator('pre').textContent(),gs1)
  assert.match(await dialog.locator('#details').innerText(),/GS1 Data Matrix · AI 01 · GTIN-14 · 09506000134352/)
  const lines = (await dialog.locator('#report').innerText()).split('\n')
  assert.match(lines.pop(),/^От выбора фото до первого результата · \d+ мс$/)
  assert.deepEqual(lines.map(line=>line.replace(/ · \d+ мс$/,'')),
    ['Medium','ZXing','Very High','Turbo 8'].map(name=>name+' · Data Matrix'))

  const close = dialog.getByRole('button',{name:'Закрыть'})
  if(touch){
    await fitsScreen('GS1 result')
    const copy = dialog.locator('#copy')
    await copy.tap()
    await copy.filter({hasText:'Выделите текст вручную'}).waitFor()
    await fitsScreen('Copy fallback')
  } else await checkDialogFocus(page,dialog,close)
  await dismiss(dialog)

  const cropped = 'Hookah Scan 42'
  if(touch){
    await photo(page.getByRole('button',{name:'Выделить область на новом фото'}),'text-90.png')
    await page.getByRole('button',{name:'Повернуть 90°'}).tap()
    await fitsScreen('Crop editor')
    await page.getByRole('button',{name:'Распознать область'}).tap()
    await dialog.waitFor()
    assert.equal(await dialog.locator('pre').textContent(),cropped)
    await fitsScreen('Cropped result')
    await dismiss(dialog)
  }

  const number = page.getByLabel('Номер EAN-13 или GTIN-14')
  const submit = page.getByRole('button',{name:'Ввести',exact:true})
  const records = page.locator('#items button')
  if(touch){
    await number.tap()
    await number.fill('4006381333932')
    await submit.tap()
  } else {
    await tabTo(page,number)
    await page.keyboard.type('4006381333932')
    await page.keyboard.press('Enter')
  }
  await page.getByRole('alert').filter({hasText:'Неверная контрольная цифра'}).waitFor()
  assert.equal(await records.count(),touch ? 2 : 1)
  if(touch){
    await fitsScreen('Invalid EAN')
    await number.fill('4006381333931')
    await submit.tap()
  } else {
    await page.keyboard.press('Backspace')
    await page.keyboard.type('1')
    await page.keyboard.press('Enter')
  }
  const ean = page.getByRole('dialog',{name:'EAN-13'})
  await ean.waitFor()
  assert.equal(await ean.locator('pre').textContent(),'4006381333931')
  if(touch) await fitsScreen('Manual result')
  await dismiss(ean)
  if(!touch) assert(await number.evaluate(el=>el===document.activeElement))

  await page.reload()
  assert.equal(await records.count(),touch ? 3 : 2)
  assert.match(await records.first().innerText(),/4006381333931/)
  if(touch){
    assert(await records.filter({hasText:cropped}).isVisible())
    await fitsScreen('History')
  }
  await activate(records.filter({hasText:gs1}))
  await dialog.waitFor()
  assert.equal(await dialog.locator('pre').textContent(),gs1)
  if(touch){
    await fitsScreen('History detail')
    await dismiss(dialog)
  }
  assert.deepEqual(errors,[])
}

async function main(){
  const engine = process.env.SCAN_BROWSER ?? 'firefox'
  assert(['firefox','webkit'].includes(engine),'SCAN_BROWSER must be firefox or webkit')
  const touch = engine==='webkit'
  if(!process.env.SCAN_DIST) throw Error('Set SCAN_DIST to a preview build. See docs/firefox.md')
  const dist = fs.realpathSync(process.env.SCAN_DIST)
  assert(!/^(catalog|\.git)$/i.test(path.basename(dist)) && !fs.existsSync(path.join(dist,'.git')),
    'SCAN_DIST must point to a standalone preview build')
  const temp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'hookah-'+engine+'-'))
  let server,browser
  try {
    process.env.TMPDIR = temp
    const launcher = require(process.env.SCAN_PLAYWRIGHT_PATH || 'playwright-core')[engine]
    server = previewServer(dist,temp)
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    browser = await launcher.launch(touch ? {executablePath:process.env.SCAN_WEBKIT_PATH} : {})
    const mobile = touch ? {viewport:{width:390,height:844},isMobile:true,hasTouch:true} : {}
    const page = await browser.newPage({serviceWorkers:'block',...mobile})
    page.setDefaultTimeout(10000)
    await check(page,'http://127.0.0.1:'+server.address().port,touch)
    if(touch) console.log('WebKit '+browser.version()+' passed: offline startup, touch 390px, camera denial, GS1 × 4, copy fallback, crop, manual entry and history')
    else console.log('Firefox '+browser.version()+' passed: offline startup, keyboard, camera denial, GS1 × 4, manual entry and history')
  } finally {
    server?.close()
    server?.closeAllConnections()
    try {
      await browser?.close()
    } finally {
      fs.rmSync(temp,{recursive:true,force:true})
    }
  }
}

main().catch(error=>{
  console.error(error)
  process.exitCode = 1
})
