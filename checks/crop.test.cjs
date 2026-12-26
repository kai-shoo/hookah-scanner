const {test,before,after} = require('node:test')
const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {chromium,expect} = require('@playwright/test')
const QRCode = require('qrcode')

let browser, temp, dist = process.env.SCAN_DIST
before(async()=>{
  if(!dist){
    temp = fs.mkdtempSync(path.join(os.tmpdir(),'hookah-crop-'))
    dist = path.join(temp,'dist')
    execFileSync(process.execPath,['scripts/preview.mjs',dist])
  }
  browser = await chromium.launch()
})
after(async()=>{
  try {
    await browser?.close()
  } finally {
    if(temp) fs.rmSync(temp,{recursive:true,force:true})
  }
})

async function mount(t,width=390){
  const page = await browser.newPage({viewport:{width,height:720},hasTouch:true})
  t.after(()=>page.close())
  page.setDefaultTimeout(4000)
  const origin = 'http://localhost'
  await page.route('**/*',route=>{
    const url = new URL(route.request().url())
    if(url.origin !== origin) return route.abort()
    return route.fulfill({path:path.join(dist,url.pathname)})
  })
  await page.goto(origin+'/scanner.html')
  await page.evaluate(()=>{
    const container = document.createElement('div')
    document.querySelector('main').prepend(container)
    window.results = []
    window.cancelled = 0
    window.editor = ScanCrop.create({container,onResult:file=>results.push(file),onCancel:()=>cancelled++})
    document.querySelector('#photo').focus()
    window.photo = async (w=600,h=400)=>{
      const source = document.createElement('canvas')
      source.width = w
      source.height = h
      const ctx = source.getContext('2d')
      ctx.fillStyle = 'red'
      ctx.fillRect(0,0,w,h/2)
      ctx.fillStyle = 'blue'
      ctx.fillRect(0,h/2,w,h/2)
      return new File([await new Promise(resolve=>source.toBlob(resolve))],'test.png',{type:'image/png'})
    }
  })
  return page
}

test('rotated source selection stays pixel accurate across layout changes and restores focus',async t=>{
  const page = await mount(t)
  await page.evaluate(async()=>editor.open(await photo()))
  const panel = page.locator('.scan-crop')
  const frame = panel.locator('.crop-frame')
  await expect(frame).toBeFocused()
  await frame.press('ArrowRight')
  await frame.press('Shift+ArrowUp')
  await page.setViewportSize({width:980,height:740})
  await panel.getByRole('button',{name:/Повернуть/}).click()
  await panel.getByText('Распознать область').click()
  await page.waitForFunction(()=>results.length)
  assert.deepEqual(await page.evaluate(async()=>{
    const bitmap = await createImageBitmap(results[0])
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.drawImage(bitmap,0,0)
    const pixel = x=>[...ctx.getImageData(x,0,1,1).data]
    return [results[0] instanceof File,results[0].type,bitmap.width,bitmap.height,pixel(149),pixel(150)]
  }),[true,'image/png',310,480,[0,0,255,255],[255,0,0,255]])
  await expect(page.locator('#photo')).toBeFocused()
})

test('real QR survives export and scanner decoding',async t=>{
  const page = await mount(t)
  const qr = await QRCode.toDataURL('cropped QR',{width:400,margin:8})
  await page.evaluate(async url=>{
    const data = await (await fetch(url)).blob()
    await editor.open(new File([data],'qr.png',{type:data.type}))
  },qr)
  await page.getByText('Распознать область').click()
  await page.waitForFunction(()=>results.length)
  await page.locator('input[type=file]').evaluate(input=>{
    const data = new DataTransfer()
    data.items.add(results[0])
    input.files = data.files
    input.dispatchEvent(new Event('change',{bubbles:true}))
  })
  const result = page.locator('dialog pre')
  await expect(result).toBeVisible()
  await expect(result).toHaveText('cropped QR')
})

test('mobile layout, pointer capture, touch resizing, reset and keyboard cancellation',async t=>{
  const page = await mount(t,320)
  await page.evaluate(async()=>editor.open(await photo()))
  const panel = page.locator('.scan-crop')
  const frame = panel.locator('.crop-frame')
  const status = panel.getByRole('status')
  const stage = panel.locator('.crop-stage')
  await stage.scrollIntoViewIfNeeded()
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320)
  const {x,y,width,height} = await stage.boundingBox()
  assert.ok(x>=20 && x+width<=300 && Math.abs(width/height-1.5)<0.001)
  await page.mouse.move(x+width/2,y+height/2)
  await page.mouse.down()
  await page.mouse.move(1,1)
  await page.mouse.up()
  await expect(status).toHaveText('480 × 320 пикс. · X 0 · Y 0')
  const cdp = await page.context().newCDPSession(page)
  const touch = (type,touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints})
  await touch('touchStart',[{x:x+width*.8,y:y+height*.8}])
  await touch('touchMove',[{x:x+width*.5,y:y+height*.5}])
  await touch('touchEnd',[])
  await expect(status).toHaveText('300 × 200 пикс. · X 0 · Y 0')
  await panel.locator('[data-corner=nw]').press('ArrowRight')
  await expect(status).toHaveText('299 × 200 пикс. · X 1 · Y 0')
  // Shrink past the opposite corner. Even at minimum size the centre
  // must still drag the frame, without grabbing a resize handle.
  await page.mouse.move(x+width/2,y+height/2)
  await page.mouse.down()
  await page.mouse.move(x,y)
  await page.mouse.up()
  await expect(status).toHaveText('24 × 24 пикс. · X 1 · Y 0')
  const small = await frame.boundingBox()
  await page.mouse.move(small.x+small.width/2,small.y+small.height/2)
  await page.mouse.down()
  await page.mouse.move(x+width+10,y+height+10)
  await page.mouse.up()
  await expect(status).toHaveText('24 × 24 пикс. · X 576 · Y 376')
  await panel.getByText('Сбросить').click()
  await expect(status).toHaveText('480 × 320 пикс. · X 60 · Y 40')
  await frame.press('Escape')
  await expect(panel).toBeHidden()
  await expect(page.locator('#photo')).toBeFocused()
  assert.equal(await page.evaluate(()=>cancelled),1)
})

test('EXIF orientation 6 is applied once before explicit clockwise rotation',async t=>{
  const page = await mount(t)
  await page.evaluate(async()=>{
    const bitmap = await createImageBitmap(await photo())
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.canvas.width = bitmap.width
    ctx.canvas.height = bitmap.height
    ctx.drawImage(bitmap,0,0)
    const jpeg = await new Promise(resolve=>ctx.canvas.toBlob(resolve,'image/jpeg'))
    // APP1 Exif, little-endian TIFF, IFD0 containing Orientation = 6.
    const exif = new Uint8Array([255,225,0,34,69,120,105,102,0,0,73,73,42,0,8,0,0,0,
      1,0,18,1,3,0,1,0,0,0,6,0,0,0,0,0,0,0])
    await editor.open(new File([jpeg.slice(0,2),exif,jpeg.slice(2)],'cam.jpg',{type:'image/jpeg'}))
  })
  const panel = page.locator('.scan-crop')
  await expect(panel.getByRole('status')).toHaveText('320 × 480 пикс. · X 40 · Y 60')
  await panel.getByText(/Повернуть/).click()
  await panel.getByText('Распознать область').click()
  await page.waitForFunction(()=>results.length)
  assert.deepEqual(await page.evaluate(async()=>{
    const bitmap = await createImageBitmap(results[0])
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.canvas.height = bitmap.height
    ctx.drawImage(bitmap,0,0)
    const blue = y=>ctx.getImageData(0,y,1,1).data[2]>240
    return [bitmap.width,bitmap.height,blue(0),blue(319)]
  }),[480,320,true,false])
})

test('replacement and cancellation revoke URLs and invalidate pending loads and exports',async t=>{
  const page = await mount(t)
  const state = await page.evaluate(async()=>{
    const urls = new Set()
    const create = URL.createObjectURL, revoke = URL.revokeObjectURL
    URL.createObjectURL = blob=>{
      const url = create(blob)
      urls.add(url)
      return url
    }
    URL.revokeObjectURL = url=>{ urls.delete(url); revoke(url) }
    const a = await photo(), b = await photo(300,300)
    const pending = editor.open(a)
    await Promise.all([pending,editor.open(b)])
    const callbacks = []
    HTMLCanvasElement.prototype.toBlob = callback=>callbacks.push(callback)
    const submit = document.querySelector('.crop-submit')
    submit.click()
    submit.click()
    await editor.open(a)
    callbacks[0](b)
    submit.click()
    document.querySelector('.crop-cancel').click()
    callbacks[1](a)
    const loading = editor.open(b)
    editor.clear()
    await loading
    return [callbacks.length,results.length,cancelled,urls.size]
  })
  assert.deepEqual(state,[2,0,1,0])
  await expect(page.locator('.scan-crop')).toBeHidden()
})

test('invalid inputs stay cancellable and large crops are downsampled',async t=>{
  const page = await mount(t)
  const panel = page.locator('.scan-crop')
  for(const [input,error] of [['',/Пустой/],['bad',/Не удалось/],[20*1024*1024+1,/20 МБ/]]){
    await page.evaluate(value=>editor.open(new File([typeof value==='number'?new Uint8Array(value):value],'x.png')),input)
    await expect(panel.getByRole('alert')).toHaveText(error)
    await expect(panel.getByText('Отменить')).toBeFocused()
    await expect(panel.getByText('Распознать область')).toBeHidden()
  }
  await page.evaluate(async()=>editor.open(await photo(8193,10)))
  await expect(panel.getByRole('alert')).toHaveText(/8192/)
  await page.evaluate(async()=>{
    await editor.open(await photo(3000,1500))
    const toBlob = HTMLCanvasElement.prototype.toBlob
    HTMLCanvasElement.prototype.toBlob = callback=>{
      HTMLCanvasElement.prototype.toBlob = toBlob
      callback(null)
    }
  })
  await panel.getByText('Распознать область').click()
  await expect(panel.getByRole('alert')).toHaveText(/Не удалось сохранить/)
  assert.equal(await page.evaluate(()=>results.length),0)
  await panel.getByText('Распознать область').click()
  await page.waitForFunction(()=>results.length)
  assert.deepEqual(await page.evaluate(async()=>{
    const {width,height} = await createImageBitmap(results[0])
    return [width,height]
  }),[2048,1024])
})

test('resizing the viewport during a drag keeps the pointer anchored in photo coordinates',async t=>{
  const page = await mount(t,320)
  await page.evaluate(async()=>editor.open(await photo()))
  const stage = page.locator('.crop-stage')
  const status = page.locator('.scan-crop [role=status]')
  async function moveTo(px,py){
    const rect = await stage.boundingBox()
    await page.mouse.move(rect.x+rect.width*px/600,rect.y+rect.height*py/400)
  }
  await moveTo(300,200)
  await page.mouse.down()
  await page.setViewportSize({width:600,height:720})
  await moveTo(300,200)
  await expect(status).toHaveText('480 × 320 пикс. · X 60 · Y 40')
  await moveTo(330,180)
  await page.mouse.up()
  await expect(status).toHaveText('480 × 320 пикс. · X 90 · Y 20')

  await moveTo(570,340)
  await page.mouse.down()
  await page.setViewportSize({width:320,height:720})
  await moveTo(570,340)
  await expect(status).toHaveText('480 × 320 пикс. · X 90 · Y 20')
  await moveTo(450,300)
  await page.mouse.up()
  await expect(status).toHaveText('360 × 280 пикс. · X 90 · Y 20')
})
