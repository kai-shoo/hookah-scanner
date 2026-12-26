const {test,before,after} = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const {chromium,expect} = require('@playwright/test')

const atlas = path.join(process.env.SCAN_DIST || path.resolve(__dirname,'..'),'atlas')
const root = 'http://localhost/atlas/'
const empty = {average:null,count:0,csrf:'test-token',mine:null,reviews:[],page:1,nextPage:null}
const personal = {rating:4,body:'Только для меня',notes:['Лайм']}
const original = {status:'pending',nickname:'Саша',body:'Открытая часть',notes:['Манго'],rating:3,version:'first'}
let browser
before(async()=>{ browser=await chromium.launch() })
after(async()=>{ await browser?.close() })

async function fixture(t,api,width=320){
  const page = await browser.newPage({viewport:{width,height:700}})
  t.after(()=>page.close())
  page.setDefaultTimeout(5000)
  await page.route('**/*',async route=>{
    const url = new URL(route.request().url())
    if(url.href === root) return route.fulfill({contentType:'text/html',body:
      '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="atlas/reviews.css"><section id="reviews"></section>'})
    if(url.href === root+'atlas/reviews.mjs') return route.fulfill({contentType:'text/javascript',path:path.join(atlas,'reviews.mjs')})
    if(url.href === root+'atlas/reviews.css') return route.fulfill({contentType:'text/css',path:path.join(atlas,'reviews.css')})
    if(url.origin === new URL(root).origin && url.pathname === '/atlas/reviews') return api(route,url)
    return route.abort()
  })
  await page.goto(root)
  await page.evaluate(async entry=>{
    const {mountReviews} = await import('./atlas/reviews.mjs')
    window.updates = []
    window.load = id=>mountReviews(document.querySelector('#reviews'),{
      flavor:{id,notes:{top:['Лайм'],heart:['Базилик'],finish:['Лайм']}},entry,
      onRatings:summary=>updates.push(summary)
    })
    window.initial = window.load('local-42')
  },personal)
  return page
}

test('sharing personal notes requires copying, previewing, then explicit submission',async t=>{
  const writes = []
  const page = await fixture(t,(route,url)=>{
    const request = route.request()
    if(request.method()==='GET') return route.fulfill({json:empty})
    const data = request.postDataJSON()
    writes.push({method:request.method(),token:request.headers()['x-csrf-token'],version:request.headers()['x-review-version'],data})
    return route.fulfill({json:{...empty,mine:{...data,status:'pending',version:'first'}}})
  })
  const click = name=>page.getByRole('button',{name,exact:true}).click()
  await click('Написать отзыв')
  await expect(page.locator('textarea')).toHaveValue('')
  await click('Перенести с полки')
  await expect(page.locator('textarea')).toHaveValue(personal.body)
  await page.getByLabel('Псевдоним',{exact:true}).fill('Лиса')
  await click('Предпросмотр')
  await expect(page.getByText(personal.body,{exact:true})).toBeVisible()
  assert.deepEqual(writes,[])
  await click('Отправить на модерацию')
  await expect(page.getByText('На модерации',{exact:true})).toBeVisible()
  assert.deepEqual(writes,[{method:'PUT',token:empty.csrf,version:undefined,data:{...personal,nickname:'Лиса',flavor:'local-42'}}])
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320)
})

test('moderation refresh, editing and confirmed deletion stay independent from the private shelf',async t=>{
  const writes = []
  let current = {...original}
  const page = await fixture(t,route=>{
    const req = route.request()
    if(req.method()==='PUT'){
      writes.push([req.headers()['x-review-version'],req.postDataJSON()])
      current = {...req.postDataJSON(),status:'pending',version:'edited'}
    }
    if(req.method()==='DELETE'){
      writes.push([req.method(),req.headers()['x-csrf-token'],req.headers()['x-review-version']])
      current = null
    }
    if(current?.status==='published') return route.fulfill({json:{...empty,count:1,average:3,reviews:[current],mine:current}})
    return route.fulfill({json:{...empty,mine:current}})
  })
  const click = name=>page.getByRole('button',{name,exact:true}).click()
  await expect(page.getByText('На модерации')).toBeVisible()
  current.status = 'published'
  current.version = 'published'
  await click('Обновить отзывы')
  await expect(page.getByText('Опубликован',{exact:true})).toBeVisible()
  assert.deepEqual(await page.evaluate(()=>updates.at(-1)),{average:3,count:1})
  await click('Редактировать')
  await expect(page.locator('textarea')).toHaveValue('Открытая часть')
  await page.locator('textarea').fill('Изменил оценку')
  await page.getByRole('radio',{name:'3 из 5'}).press('ArrowRight')
  await click('Предпросмотр')
  await expect(page.getByText(/До повторной проверки/)).toBeVisible()
  await click('Отправить на модерацию')
  await expect(page.getByText('На модерации')).toBeVisible()
  assert.deepEqual(writes,[['published',{flavor:'local-42',nickname:'Саша',rating:4,body:'Изменил оценку',notes:['Манго']}]])
  await click('Удалить отзыв')
  await click('Отмена')
  assert.equal(writes.length,1)
  await click('Удалить отзыв')
  await click('Подтвердить удаление')
  await expect(page.getByText('Написать отзыв')).toBeVisible()
  assert.deepEqual(writes.at(-1),['DELETE',empty.csrf,'edited'])
  assert.deepEqual(await page.evaluate(()=>updates.at(-1)),{average:null,count:0})
})

test('a stale edit shows both versions and only sends the draft again after explicit review',async t=>{
  const writes = []
  const latest = {...original,body:'Из другой вкладки',version:'second',status:'published'}
  const page = await fixture(t,route=>{
    const req = route.request()
    if(req.method()==='GET'){
      if(!writes.length) return route.fulfill({json:{...empty,mine:original}})
      return route.fulfill({json:{...empty,csrf:'fresh-token',count:1,average:3,reviews:[latest],mine:latest}})
    }
    writes.push([req.headers()['x-review-version'],req.headers()['x-csrf-token'],req.postDataJSON()])
    if(writes.length===1) return route.fulfill({status:409,json:{error:'Отзыв изменён'}})
    return route.fulfill({json:{...empty,mine:{...original,...req.postDataJSON(),version:'third'}}})
  })
  const click = name=>page.getByRole('button',{name,exact:true}).click()
  await click('Редактировать')
  await page.locator('textarea').fill('Мой черновик')
  await click('Предпросмотр')
  await click('Отправить на модерацию')
  const panel = page.locator('.community-panel')
  await expect(panel.getByText('Из другой вкладки')).toBeVisible()
  await expect(panel.getByText('Мой черновик')).toBeVisible()
  await expect(panel.getByText('Отправить на модерацию')).toHaveCount(0)
  await expect(page.locator('[data-review-draft]')).toBeVisible()
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320)
  assert.deepEqual(await page.evaluate(()=>updates.at(-1)),{average:3,count:1})
  await click('Вернуться к черновику')
  await expect(page.locator('textarea')).toHaveValue('Мой черновик')
  await expect(page.getByRole('checkbox',{name:'Манго'})).toBeChecked()
  await click('Предпросмотр')
  await expect(page.getByText(/До повторной проверки/)).toBeVisible()
  assert.equal(writes.length,1)
  await click('Отправить на модерацию')
  await expect(page.getByText('На модерации')).toBeVisible()
  const data = {flavor:'local-42',nickname:'Саша',rating:3,body:'Мой черновик',notes:['Манго']}
  assert.deepEqual(writes,[['first',empty.csrf,data],['second','fresh-token',data]])
})

test('a stale deletion is cancelled even if a replacement review exists',async t=>{
  const writes = []
  const page = await fixture(t,route=>{
    const req = route.request()
    if(req.method()==='DELETE'){
      writes.push(req.headers()['x-review-version'])
      return route.fulfill({status:409,json:{error:'Отзыв изменён'}})
    }
    const mine = writes.length ? {...original,version:'replacement',body:'Новый отзыв'} : original
    return route.fulfill({json:{...empty,mine}})
  })
  const click = name=>page.getByRole('button',{name,exact:true}).click()
  await click('Удалить отзыв')
  await click('Подтвердить удаление')
  await expect(page.getByText('Удаление отменено')).toBeVisible()
  await expect(page.getByText('Новый отзыв')).toBeVisible()
  await expect(page.getByText('Подтвердить удаление')).toHaveCount(0)
  await click('К отзывам')
  await expect(page.getByText('Удалить отзыв')).toBeVisible()
  assert.deepEqual(writes,['first'])
})

test('a failed refresh after a conflict keeps the draft without reviving a removed review',async t=>{
  let unavailable = false, writes = 0
  const page = await fixture(t,route=>{
    if(route.request().method()==='PUT'){
      writes++
      unavailable = true
      return route.fulfill({status:409,json:{error:'Отзыв изменён'}})
    }
    if(unavailable) return route.abort()
    return route.fulfill({json:{...empty,mine:writes ? null : original}})
  })
  const click = name=>page.getByRole('button',{name,exact:true}).click()
  await click('Редактировать')
  await page.locator('textarea').fill('Не восстанавливать')
  await click('Предпросмотр')
  await click('Отправить на модерацию')
  await expect(page.getByRole('alert')).toContainText('не удалось загрузить')
  await expect(page.getByText('Не восстанавливать')).toBeVisible()
  await expect(page.getByText('Отправить на модерацию')).toHaveCount(0)
  unavailable = false
  await click('Обновить отзывы')
  await expect(page.getByText(/Отзыв уже удалён/)).toBeVisible()
  await expect(page.getByText('Не восстанавливать')).toBeVisible()
  await click('Оставить удалённым')
  await expect(page.getByText('Написать отзыв')).toBeVisible()
  assert.equal(writes,1)
})

test('a manual refresh after a lost response cannot silently retarget a new draft',async t=>{
  let attempts = 0
  const page = await fixture(t,route=>{
    if(route.request().method()==='PUT'){
      attempts++
      return route.abort()
    }
    return route.fulfill({json:{...empty,mine:attempts ? original : null}})
  })
  const click = name=>page.getByRole('button',{name,exact:true}).click()
  await click('Написать отзыв')
  await click('Перенести с полки')
  await click('Предпросмотр')
  await click('Отправить на модерацию')
  await expect(page.getByRole('alert')).toContainText('Сервер не подтвердил изменение')
  await click('Обновить отзывы')
  await expect(page.getByText(original.body)).toBeVisible()
  await expect(page.getByText(personal.body)).toBeVisible()
  await expect(page.getByText('Отправить на модерацию')).toHaveCount(0)
  await click('Оставить текущий отзыв')
  await expect(page.getByText(original.body)).toBeVisible()
  await expect(page.getByText(personal.body)).toHaveCount(0)
  assert.equal(attempts,1)
})

test('a missing revision cannot turn an edit into a new submission',async t=>{
  const page = await fixture(t,route=>route.fulfill({json:{...empty,mine:{...original,version:undefined}}}))
  await expect(page.getByRole('alert')).toHaveText('Не удалось прочитать отзывы.')
  await expect(page.getByRole('button')).toHaveText('Повторить')
})

test('published text is inert, long notes fit on mobile and page navigation preserves the global count',async t=>{
  const unsafe = {nickname:'<b>Гость</b>',body:'<img src=x onerror=alert()>',rating:4,notes:['я'.repeat(60)],date:'2026-04-04T12:00:00Z'}
  const page = await fixture(t,(route,url)=>{
    const num = Number(url.searchParams.get('page')) || 1
    const reviews = num===1 ? [unsafe] : [{...unsafe,body:'Вторая страница'}]
    return route.fulfill({json:{...empty,average:4.2,count:21,reviews,page:num,nextPage:num===1?2:null}})
  })
  await expect(page.getByText(unsafe.body,{exact:true})).toBeVisible()
  await expect(page.locator('article img, article b')).toHaveCount(0)
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320)
  await page.getByRole('button',{name:'Далее'}).click()
  await expect(page.getByText('Вторая страница')).toBeVisible()
  await expect(page.getByText('21 отзыв',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Назад'}).click()
  await expect(page.getByText(unsafe.body,{exact:true})).toBeVisible()
})

test('after a failed send the preview survives a refresh, without an automatic retry',async t=>{
  let loading = true, attempts = 0
  const page = await fixture(t,route=>{
    if(loading) return route.abort()
    if(route.request().method()==='PUT'){
      attempts++
      return route.fulfill({status:422,json:{error:'Проверьте поля'}})
    }
    return route.fulfill({json:empty})
  })
  await expect(page.getByText(/не удалось загрузить/)).toBeVisible()
  loading = false
  const click = name=>page.getByRole('button',{name,exact:true}).click()
  await click('Повторить')
  await click('Написать отзыв')
  await click('Перенести с полки')
  await click('Предпросмотр')
  await click('Отправить на модерацию')
  await expect(page.getByRole('alert')).toHaveText('Проверьте поля')
  await click('Обновить отзывы')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByText(personal.body,{exact:true})).toBeVisible()
  await click('Изменить')
  await expect(page.locator('textarea')).toHaveValue(personal.body)
  assert.equal(attempts,1)
})

test('a late response cannot overwrite a different card in the same container',async t=>{
  let release, started
  const pending = new Promise(resolve=>{ started=resolve })
  const page = await fixture(t,(route,url)=>{
    if(url.searchParams.get('flavor')==='local-42'){
      started()
      return new Promise(resolve=>{
        release=()=>resolve(route.fulfill({json:{...empty,count:9,average:3}}))
      })
    }
    return route.fulfill({json:empty})
  })
  await pending
  await page.evaluate(()=>window.load('local-43'))
  release()
  await page.evaluate(()=>window.initial)
  await expect(page.getByRole('button',{name:'Написать отзыв'})).toBeEnabled()
  assert.deepEqual(await page.evaluate(()=>updates),[{average:null,count:0}])
})

test('note summary uses published votes across pages and disappears when no one selected notes',async t=>{
  const top = [{name:'Мята',count:3},{name:'Лайм',count:2},{name:'<b>лимон</b>',count:1}]
  const item = {nickname:'Гость',body:'Впечатление',rating:4,notes:[]}
  const result = {...empty,count:21,average:4,reviews:[item],noteVotes:{voters:3,top}}
  const page = await fixture(t,(route,url)=>{
    const second = url.searchParams.get('page')==='2'
    return route.fulfill({json:{...result,page:second?2:1,nextPage:second?null:2}})
  })
  const title = page.getByRole('heading',{name:'Что чувствуют другие'})
  await expect(title).toBeVisible()
  await expect(page.getByText('3 участника',{exact:true})).toBeVisible()
  await expect(page.locator('.community-votes li')).toHaveCount(3)
  await expect(page.locator('.community-votes li').first()).toContainText('Мята')
  await expect(page.locator('.community-votes li').first()).toContainText('3 из 3')
  await expect(page.locator('.community-votes b')).toHaveCount(0)
  await page.getByRole('button',{name:'Далее'}).click()
  await expect(page.getByText('Страница 2')).toBeVisible()
  await expect(page.getByText('<b>лимон</b>',{exact:true})).toBeVisible()
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320)
  result.noteVotes = {voters:0,top:[]}
  await page.getByRole('button',{name:'Обновить отзывы'}).click()
  await expect(title).toHaveCount(0)
  await expect(page.getByText('Впечатление',{exact:true})).toBeVisible()
})
