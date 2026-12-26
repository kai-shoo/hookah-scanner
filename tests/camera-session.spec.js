const {test,expect}=require('@playwright/test')
const fs=require('node:fs')
const fixture=fs.readFileSync(require.resolve('../checks/fixtures/gs1.png')).toString('base64')
const camera=page=>page.frameLocator('#reader')
const start=page=>camera(page).locator('#start')
const pause=page=>camera(page).getByRole('button',{name:'Пауза',exact:true})
const resume=page=>page.getByRole('button',{name:'Сканировать ещё',exact:true})
const off=page=>page.getByRole('button',{name:'Выключить камеру',exact:true})
const state=page=>page.evaluate(()=>window.tracks.map(t=>t.readyState==='ended'?'off':t.enabled?'on':'paused'))

test.beforeEach(async({page})=>{
  await page.route('https://telegram.org/**',r=>r.abort())
  // Keep the source in the outer window so the assertion detects a second
  // getUserMedia call even if navigation destroys the reader document.
  await page.addInitScript(data=>{
    if(window===top){
      window.tracks=[]
      window.events={}
      window.Telegram={WebApp:{platform:'ios',onEvent:(k,cb)=>events[k]=cb}}
      const image=new Image()
      image.src='data:image/png;base64,'+data
      window.grant=async()=>{
        if(window.denied) throw new DOMException('Denied','NotAllowedError')
        await image.decode()
        const c=document.createElement('canvas')
        c.width=800
        c.height=600
        const g=c.getContext('2d')
        const stream=c.captureStream(10)
        const [track]=stream.getVideoTracks()
        tracks.push(track)
        function paint(){
          if(track.readyState!=='live') return
          g.fillStyle='white'
          g.fillRect(0,0,c.width,c.height)
          if(window.showCode) g.drawImage(image,(800-image.width)/2,(600-image.height)/2)
          requestAnimationFrame(paint)
        }
        paint()
        if(window.delay) await new Promise(resolve=>window.release=resolve)
        return stream
      }
    }
    navigator.mediaDevices.getUserMedia=()=>top.grant()
  },fixture)
  await page.goto('/#scan')
  await expect(start(page)).toBeVisible()
})

test('a live package scan can resume after the reader was replaced without another permission request',async({page})=>{
  await page.setViewportSize({width:320,height:640})
  expect(await state(page)).toEqual([])
  await start(page).click()
  await expect(camera(page).locator('video')).toBeVisible()
  await page.evaluate(()=>window.showCode=true)
  await expect(page).toHaveURL(/#package\/09506000134352$/,{timeout:15000})
  await expect(page.locator('#reader')).toHaveCount(0)
  expect(await state(page)).toEqual(['paused'])
  await expect(off(page)).toBeVisible()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320)
  await page.evaluate(()=>window.showCode=false)
  await resume(page).click()
  await expect(camera(page).locator('video')).toBeVisible()
  expect(await state(page)).toEqual(['on'])
  await start(page).click()
  expect(await state(page)).toEqual(['off'])
  await expect(resume(page)).toBeHidden()
})

test('pause is explicit, bounded and can be ended at any time',async({page})=>{
  await page.clock.install()
  await start(page).click()
  await pause(page).click()
  expect(await state(page)).toEqual(['paused'])
  await resume(page).click()
  await expect(pause(page)).toBeVisible()
  expect(await state(page)).toEqual(['on'])
  await pause(page).click()
  await off(page).click()
  expect(await state(page)).toEqual(['off'])
  await expect(camera(page).locator('#status')).not.toContainText('на паузе')
  await start(page).click()
  await pause(page).click()
  await page.clock.fastForward(61000)
  expect(await state(page)).toEqual(['off','off'])
  await expect(resume(page)).toBeHidden()
  await expect(camera(page).locator('#status')).not.toContainText('на паузе')
})

test('a stopped source does not resume or request another stream on its own',async({page})=>{
  await start(page).click()
  await pause(page).click()
  await page.evaluate(()=>tracks[0].stop())
  await expect(resume(page)).toBeHidden()
  expect(await state(page)).toEqual(['off'])
  await start(page).click()
  await expect(pause(page)).toBeVisible()
  expect(await state(page)).toEqual(['off','on'])
  await pause(page).click()
  await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')))
  expect(await state(page)).toEqual(['off','off'])
})

test('Telegram suspension, visibility loss and navigating away close camera access',async({page})=>{
  await start(page).click()
  await expect(pause(page)).toBeVisible()
  await page.evaluate(()=>events.deactivated())
  await expect(start(page)).toHaveText('Включить камеру')
  expect(await state(page)).toEqual(['off'])
  await page.evaluate(()=>events.activated?.())
  await start(page).click()
  await pause(page).click()
  await page.evaluate(()=>{
    Object.defineProperty(document,'hidden',{value:true,configurable:true})
    document.dispatchEvent(new Event('visibilitychange'))
    delete document.hidden
  })
  expect(await state(page)).toEqual(['off','off'])
  await expect(resume(page)).toBeHidden()
  await start(page).click()
  await expect(pause(page)).toBeVisible()
  await page.locator('#tabs [data-route=home]').click()
  expect(await state(page)).toEqual(['off','off','off'])
})

test('a late permission grant cannot reopen a discarded reader',async({page})=>{
  await page.evaluate(()=>window.delay=true)
  await start(page).click()
  await expect.poll(()=>state(page)).toEqual(['on'])
  await page.locator('#tabs [data-route=home]').click()
  await page.evaluate(()=>window.release())
  await expect.poll(()=>state(page)).toEqual(['off'])
  await expect(resume(page)).toBeHidden()
})

test('a permission refusal does not trigger a retry or prevent manual lookup',async({page})=>{
  await page.evaluate(()=>window.denied=true)
  await start(page).click()
  await expect(camera(page).locator('#status')).toContainText('Разрешите доступ')
  await expect(resume(page)).toBeHidden()
  await page.locator('[data-action=fill-demo]').click()
  await camera(page).locator('#manual input').press('Enter')
  await expect(page).toHaveURL(/#flavor\//)
  expect(await state(page)).toEqual([])
})
