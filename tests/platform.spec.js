const {test, expect} = require('@playwright/test')
const {createServer} = require('node:http')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const {once} = require('node:events')
const QRCode = require('qrcode')

test.use({serviceWorkers:'allow',launchOptions:{args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']}})

const source = path=>readFileSync(join(__dirname,'..',path),'utf8')
const urlsInCache = page=>page.evaluate(async()=>{
  const keys = await caches.keys()
  return (await Promise.all(keys.map(async key=>
    (await (await caches.open(key)).keys()).map(request=>request.url)))).flat().sort()
})
async function controlled(page){
  await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true)
}

// A real origin under a prefix, with deliberately bad entries alongside public assets.
async function fixture(page,run){
  const paths = []
  const release = {revision:'initial',missing:false}
  const server = createServer((request,response)=>{
    paths.push(request.url)
    const send = (type,body)=>{
      response.setHeader('content-type',type)
      response.end(body)
    }
    const route = request.url.slice('/demo/'.length)
    if(route==='atlas/platform.mjs') return send('text/javascript',source(route))
    if(route==='sw.js'){
      const code = source(route).replace(/^const revision = .+$/m,'const revision = '+JSON.stringify(release.revision))
      return send('text/javascript',code)
    }
    if(route==='atlas/files.json') return send('application/json',JSON.stringify({
      shell:['index.html','atlas/files.json','atlas/platform.mjs','atlas/../private','../secret.js',
        '/atlas/reviews','catalog/db.sqlite3','atlas/data.json','https://outside.invalid/secret.js'],
      scanner:['app.js','scanner.html','history.css'],
      vendor:['vendor/zxing.js','vendor/zxing_reader.wasm','vendor/tapirscan/wasm/medium.wasm','vendor/../private.js']
    }))
    if(route==='vendor/zxing.js'||route==='app.js') return send('text/javascript','// public')
    if(route==='vendor/zxing_reader.wasm'){
      response.setHeader('cache-control','private, no-store')
      return send('application/wasm','private')
    }
    // A generic server can return a successful HTML login page in place of a missing binary.
    if(route==='vendor/tapirscan/wasm/medium.wasm') return send('text/html','<h1>Login</h1>')
    if(route==='history.css'){
      if(release.missing) response.statusCode=404
      return send('text/css','/* '+release.revision+' */')
    }
    if(route==='scanner.html') return send('text/html','<h1>Reader</h1>')
    if(!['','index.html','local','launcher','telegram'].includes(route)) return send('text/plain','private')
    const extra = {
      local:'<meta name="atlas-source" content="local">',
      launcher:'<script type="application/json" src="telegram-disabled"></script>',
      telegram:'<script src="https://telegram.org/js/telegram-web-app.js" async></script>'
    }[route]||''
    send('text/html',`<!doctype html>${extra}<h1>Atlas</h1>
      <script type="module">
        import {startPlatform} from './atlas/platform.mjs'
        window.backCount=0
        window.changes=0
        window.platform=startPlatform({onBack:()=>backCount++,onChange:()=>changes++})
      </script>`)
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  try {
    page.setDefaultTimeout(5000)
    await run('http://127.0.0.1:'+server.address().port+'/demo/',paths,release)
  } finally {
    server.close()
    server.closeAllConnections()
  }
}

test('subpath SW caches only the public shell and requested readers, never tokens or private responses',async({page,context})=>{
  await fixture(page,async(base,paths)=>{
    await page.goto(base+'local')
    await page.evaluate(async()=>{
      await caches.open('other-app')
      await caches.open('sloy:'+encodeURIComponent(location.origin+'/other/')+':v1')
      await caches.open('sloy:'+encodeURIComponent(location.origin+'/demo/')+':old')
    })
    await page.goto(base)
    await controlled(page)
    const expected = ['index.html','atlas/files.json','atlas/platform.mjs','app.js','scanner.html','history.css']
    expect(await urlsInCache(page)).toEqual(expected.map(path=>base+path).sort())
    expect(paths.some(path=>/private|secret|catalog|vendor|reviews|data\.json/.test(path))).toBe(false)
    const names = await page.evaluate(()=>caches.keys())
    expect(names).toHaveLength(3)
    expect(names).toContain('other-app')
    expect(names.every(name=>!name.endsWith(':old'))).toBe(true)

    await page.evaluate(async()=>{
      for(const path of ['atlas/data.json','atlas/reviews','vendor/unlisted.js',
        'atlas/platform.mjs?tgWebAppData=secret','vendor/zxing_reader.wasm',
        'vendor/tapirscan/wasm/medium.wasm','vendor/zxing.js']){
        await (await fetch(path)).text()
      }
    })
    await expect.poll(()=>urlsInCache(page)).toEqual([...expected,'vendor/zxing.js'].map(path=>base+path).sort())

    await context.setOffline(true)
    await page.reload()
    await expect(page.getByRole('heading')).toHaveText('Atlas')
    const available = await page.evaluate(async()=>{
      const read = async path=>fetch(path).then(r=>r.text()).catch(()=>null)
      return Promise.all(['app.js?v=8','vendor/zxing.js','atlas/data.json','vendor/unlisted.js'].map(read))
    })
    expect(available).toEqual(['// public','// public',null,null])
    await page.goto(base+'scanner.html?atlas')
    await expect(page.getByRole('heading')).toHaveText('Reader')
  })
})

test('a failed update leaves the last complete shell intact; a healthy update waits for old clients',async({page,context})=>{
  await fixture(page,async(base,paths,release)=>{
    await page.goto(base)
    await controlled(page)
    const update = ()=>page.evaluate(async()=>{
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
    release.revision='incomplete'
    release.missing=true
    expect(await update()).toBe('redundant')
    expect(await page.evaluate(()=>fetch('history.css').then(r=>r.text()))).toContain('initial')
    expect(await page.evaluate(()=>caches.keys())).toHaveLength(1)
    release.revision='replacement'
    release.missing=false
    expect(await update()).toBe('installed')
    expect(await page.evaluate(()=>fetch('history.css').then(r=>r.text()))).toContain('initial')
    const observer = await context.newPage()
    await observer.goto(new URL('/outside',base).href)
    await page.close()
    await expect.poll(()=>observer.evaluate(()=>caches.keys())).toEqual([
      'sloy:'+encodeURIComponent(base)+':replacement'
    ])
    await context.setOffline(true)
    await observer.goto(base)
    expect(await observer.evaluate(()=>fetch('history.css').then(r=>r.text()))).toContain('replacement')
  })
})

test('no SW on the local editor or offline launcher, and no SDK required to browse',async({page})=>{
  await fixture(page,async base=>{
    await page.addInitScript(()=>{
      window.registered = false
      navigator.serviceWorker.register = ()=>{ window.registered=true; return Promise.resolve() }
    })
    for(const mode of ['local','launcher']){
      await page.goto(base+mode)
      expect(await page.evaluate(()=>[platform.telegram(),platform.canInstall(),registered])).toEqual([false,false,false])
    }
  })
})

test('installation uses the browser prompt once, only on request, and tolerates dismissal',async({page})=>{
  await fixture(page,async base=>{
    await page.goto(base)
    expect(await page.evaluate(async()=>{
      let prompts=0
      function request(outcome){
        const event = new Event('beforeinstallprompt',{cancelable:true})
        event.prompt = async()=>{ prompts++; return {outcome} }
        window.dispatchEvent(event)
        return event.defaultPrevented && platform.canInstall()
      }
      const ready = request('accepted')
      const atStart = prompts
      const installed = await platform.install()
      const repeated = await platform.install()
      request('dismissed')
      const dismissed = await platform.install()
      request('accepted')
      window.dispatchEvent(new Event('appinstalled'))
      return [ready,atStart,installed,repeated,dismissed,prompts,platform.canInstall(),changes>0]
    })).toEqual([true,0,true,false,false,2,false,true])
  })
})

test('async Telegram bridge follows current navigation and insets without reading user data',async({page})=>{
  await fixture(page,async base=>{
    let release
    const delayed = new Promise(resolve=>{ release=resolve })
    await page.route('https://telegram.org/**',async route=>{
      await delayed
      await route.fulfill({contentType:'text/javascript',body:`
        window.calls=[]
        window.handlers={}
        window.Telegram={WebApp:{
          platform:'ios',
          get initData(){throw Error('must not inspect the token')},
          ready(){calls.push('ready')},expand(){calls.push('expand')},
          safeAreaInset:{top:21,bottom:13}, contentSafeAreaInset:{top:8,bottom:2},
          onEvent(type,fn){handlers[type]=fn},
          BackButton:{onClick(fn){handlers.back=fn},show(){calls.push('show')},hide(){calls.push('hide')}},
          HapticFeedback:{selectionChanged(){calls.push('selection')}}
        }}
      `})
    })
    try {
      await page.goto(base+'telegram',{waitUntil:'domcontentloaded'})
      await page.evaluate(()=>platform.setBack(true))
    } finally { release() }
    await page.waitForLoadState()
    const result = await page.evaluate(()=>{
      const inset = key=>document.documentElement.style.getPropertyValue('--tg-'+key)
      const before = [inset('top'),inset('bottom')]
      handlers.back()
      platform.haptic()
      platform.setBack(false)
      handlers.back()
      Telegram.WebApp.contentSafeAreaInset.top = 15
      handlers.contentSafeAreaChanged()
      return [platform.telegram(),calls,backCount,before,inset('top')]
    })
    expect(result).toEqual([true,['ready','expand','show','selection','hide'],1,['29px','15px'],'36px'])
  })
})

test('ordinary browsers keep web mode and clients with partial SDK support still open',async({page})=>{
  await fixture(page,async base=>{
    await page.addInitScript(()=>{
      window.calls = []
      window.Telegram={WebApp:{
        platform:location.pathname.endsWith('/local')?'unknown':'android',
        ready(){calls.push('ready')},
        expand(){calls.push('expand')},
        BackButton:{show(){throw Error('not supported')},onClick(){throw Error('not supported')}}
      }}
    })
    await page.goto(base+'local')
    expect(await page.evaluate(()=>[platform.telegram(),calls])).toEqual([false,[]])
    await page.goto(base)
    expect(await page.evaluate(()=>{
      platform.setBack(true)
      platform.haptic()
      return [platform.telegram(),calls]
    })).toEqual([true,['ready','expand']])
  })
})

test('the installed distribution works offline on the home, catalog and shelf routes',async({page,context,baseURL})=>{
  await page.route('https://telegram.org/**',route=>route.abort())
  await page.goto('/')
  await expect(page.getByRole('heading',{name:'Cherry Tonic',exact:true})).toBeVisible()
  await controlled(page)
  const files = JSON.parse(source('atlas/files.json'))
  const expected = [...files.shell,...files.scanner].map(name=>new URL(name,baseURL).href).sort()
  expect(await urlsInCache(page)).toEqual(expected)
  await context.setOffline(true)
  for(const [route,title] of [['','Cherry Tonic'],['#catalog','Каталог'],['#shelf','Моя полка']]){
    await page.goto('/'+route)
    await page.reload()
    await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible()
  }
  await page.goto('/#flavor/cherry-tonic')
  await page.getByRole('button',{name:'Оценить',exact:true}).click()
  await page.locator('#tasting .stars label').nth(3).click()
  await page.getByLabel('Личная заметка').fill('Запись без интернета')
  await page.getByRole('button',{name:'Сохранить',exact:true}).click()
  await page.reload()
  await expect(page.locator('.private-text')).toHaveText('Запись без интернета')
  await page.goto('/#shelf')
  await expect(page.locator('[data-result="cherry-tonic"]')).toContainText('Пробовал')
})

test('the installed distribution reads a real QR offline with all four previously used engines',async({page,context})=>{
  await context.route('https://telegram.org/**',route=>route.abort())
  await page.goto('/')
  await controlled(page)
  expect((await urlsInCache(page)).some(url=>url.includes('/vendor/'))).toBe(false)
  const text = 'atlas-offline-reader'
  const buffer = await QRCode.toBuffer(text,{width:512})
  for(const offline of [false,true]){
    await context.setOffline(offline)
    await page.goto('/scanner.html?atlas')
    await page.getByRole('button',{name:'Сравнить',exact:true}).click()
    await page.locator('input[type=file]').setInputFiles({name:'code.png',mimeType:'image/png',buffer})
    await expect(page.locator('dialog pre')).toHaveText(text,{timeout:15000})
    for(const engine of ['Medium','ZXing','Very High','Turbo 8']){
      await expect(page.locator('#report')).toContainText(engine+' · QR')
    }
    await expect.poll(async()=>(await urlsInCache(page)).filter(url=>url.endsWith('.wasm')).length).toBe(4)
    await page.goto('/')
  }
})

test('Telegram direct links, safe margins, sharing without launch data and native back work together',async({page})=>{
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.addInitScript(()=>Object.defineProperty(navigator,'share',{value:undefined}))
  await page.route('https://telegram.org/**',r=>r.fulfill({contentType:'text/javascript',body:`
    window.launchFragment=location.hash
    window.didShow=false
    window.Telegram={WebApp:{
      platform:'ios',
      get initDataUnsafe(){throw Error('must not inspect user data')},
      ready(){}, expand(){},
      safeAreaInset:{left:21,top:7},contentSafeAreaInset:{left:4,bottom:13},
      BackButton:{onClick(handler){window.backFromTG=handler},show(){window.didShow=true},hide(){window.didShow=false}}
    }}
  `}))
  await page.goto('/?tgWebAppStartParam=flavor_lime-ice#tgWebAppData=opaque')
  await expect(page.getByRole('heading',{name:'Lime Ice',exact:true})).toBeVisible()
  expect(await page.evaluate(()=>[launchFragment,didShow])).toEqual(['#tgWebAppData=opaque',true])
  expect((await page.locator('#content').boundingBox()).x).toBeGreaterThanOrEqual(25)
  await page.getByRole('button',{name:'Поделиться',exact:true}).click()
  expect(await page.locator('#address').inputValue()).toBe(new URL('/#flavor/lime-ice',page.url()).href)
  await page.evaluate(()=>window.backFromTG())
  await expect(page.locator('#sheet')).toBeHidden()
  await page.evaluate(()=>window.backFromTG())
  await expect(page.locator('.hero')).toBeVisible()
  expect(await page.evaluate(()=>didShow)).toBe(false)
  expect(errors).toEqual([])
})

test('links cannot override a chosen app screen or select a non-route target',async({page})=>{
  await page.route('https://telegram.org/**',r=>r.abort())
  await page.goto('/?tgWebAppStartParam=scan#shelf')
  await expect(page.getByRole('heading',{name:'Моя полка',exact:true})).toBeVisible()
  await page.goto('/?tgWebAppStartParam=flavor_cherry-tonic%3Freviews%3D1')
  await expect(page.locator('.hero')).toBeVisible()
  await page.goto('/?tgWebAppStartParam=catalog')
  await expect(page.getByRole('heading',{name:'Каталог',exact:true})).toBeVisible()
})

test('Telegram installation follows the native shortcut status and waits for a deliberate tap',async({page})=>{
  await page.route('https://telegram.org/**',r=>r.fulfill({contentType:'text/javascript',body:`
    window.pins=0
    window.handlers={}
    window.Telegram={WebApp:{
      platform:'android',isVersionAtLeast:v=>v==='8.0',
      checkHomeScreenStatus(callback){callback('missed')},
      addToHomeScreen(){window.pins++},
      onEvent(name,fn){window.handlers[name]=fn}
    }}
  `}))
  await page.goto('/?tgWebAppStartParam=profile')
  const button=page.getByRole('button',{name:'На главный экран'})
  await expect(button).toBeVisible()
  expect(await page.evaluate(()=>window.pins)).toBe(0)
  await button.click()
  expect(await page.evaluate(()=>window.pins)).toBe(1)
  await page.evaluate(()=>window.handlers.homeScreenAdded())
  await expect(button).toBeHidden()
  await page.getByRole('link',{name:'Моя полка',exact:true}).click()
  await page.getByRole('link',{name:'Профиль',exact:true}).click()
  await expect(button).toBeHidden()
})

test('a configured Telegram app shares a comparison without any launch or shelf data',async({page})=>{
  await page.addInitScript(()=>Object.defineProperty(navigator,'share',{value:undefined}))
  await page.route('https://telegram.org/**',r=>r.fulfill({contentType:'text/javascript',body:`
    window.invites=[]
    window.Telegram={WebApp:{
      platform:'ios',
      get initData(){throw Error('must not inspect launch data')},
      openTelegramLink(url){window.invites.push(url)}
    }}
  `}))
  await page.goto('/?ref=personal&tgWebAppStartParam=pair_cherry-tonic_lime-ice#tgWebAppData=never-share')
  await expect(page.getByRole('heading',{name:'Сравнение вкусов'})).toBeVisible()
  await page.evaluate(()=>{
    document.querySelector('meta[name="telegram-main-app"]').content='AtlasExampleBot'
  })
  await page.getByRole('button',{name:'Поделиться сравнением'}).click()
  await expect(page.locator('#address')).toHaveValue('https://t.me/AtlasExampleBot?startapp=pair_cherry-tonic_lime-ice')
  expect(await page.evaluate(()=>window.invites)).toEqual([])
  await page.getByRole('button',{name:'Поделиться в Telegram'}).click()
  const sent=await page.evaluate(()=>window.invites)
  expect(sent).toHaveLength(1)
  const url=new URL(sent[0])
  expect(url.origin+url.pathname).toBe('https://t.me/share/url')
  expect([...url.searchParams]).toEqual([['url','https://t.me/AtlasExampleBot?startapp=pair_cherry-tonic_lime-ice']])
  await page.getByRole('button',{name:'Закрыть',exact:true}).click()
  await page.getByRole('button',{name:'Поменять местами',exact:true}).click()
  await page.getByRole('button',{name:'Поделиться сравнением'}).click()
  await expect(page.locator('#address')).toHaveValue(/pair_lime-ice_cherry-tonic$/)
})

test('unconfigured sharing keeps an ordinary comparison link with no query or remote action on loopback',async({page,baseURL})=>{
  await page.route('https://telegram.org/**',r=>r.abort())
  await page.addInitScript(()=>Object.defineProperty(navigator,'share',{value:undefined}))
  await page.goto('/?launch=private#compare/cherry-tonic/ruby')
  await page.getByRole('button',{name:'Поделиться сравнением'}).click()
  await expect(page.locator('#address')).toHaveValue(baseURL+'/#compare/cherry-tonic/ruby')
  await expect(page.getByRole('button',{name:'Поделиться в Telegram'})).toHaveCount(0)
})
