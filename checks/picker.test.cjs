const {test,before} = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const {pathToFileURL} = require('node:url')
const {chromium,expect} = require('@playwright/test')

const atlas = path.join(process.env.SCAN_DIST || path.resolve(__dirname,'..'),'atlas')
const load = name=>import(pathToFileURL(path.join(atlas,name+'.mjs')))
let samples,selectPyramid,cleanPyramid
before(async()=>{
  ;({samples}=await load('samples'))
  ;({selectPyramid,cleanPyramid}=await load('picker'))
})

test('match a note at each requested stage, including skipped stages and an impossible progression',()=>{
  const ids = selection=>selectPyramid(samples,selection).map(f=>f.id)
  assert.deepEqual(ids({top:' ВИШНЯ '}),['cherry-tonic'])
  assert.deepEqual(ids({heart:'Вишня'}),['raspberry-jam'])
  assert.deepEqual(ids({finish:'Вишня'}),['ruby'])
  assert.deepEqual(ids({finish:'мята',top:'ЛАЙМ'}),['cherry-tonic','lime-ice'])
  assert.deepEqual(ids({finish:'Мята',top:'Лайм',heart:'тоник'}),['cherry-tonic'])
  assert.deepEqual(ids({top:'Вишня',heart:'Манго',finish:'Мята'}),[])
  assert.deepEqual(ids({finish:'Вишневая КОСТОЧКА'}),['cherry-tonic'])
  assert.deepEqual(ids({finish:'косточка'}),[])
  const partial = {notes:{heart:['Мёд','МЕД']}}
  const items = Object.freeze([{},partial])
  assert.deepEqual(selectPyramid(items,{}),items)
  assert.deepEqual(selectPyramid(items,{heart:'мед'}),[partial])
  assert.deepEqual(selectPyramid(items,{heart:'мед',finish:'мед'}),[])
})

test('retain only canonical public stage labels without discarding conflicting choices',()=>{
  const raw = Object.freeze({top:' ЧЕРНАЯ смородина ',heart:'ВИШНЯ',finish:'ТОНИК',q:'личное',notes:['Мята']})
  assert.deepEqual(cleanPyramid(samples,raw),{top:'Чёрная смородина',heart:'Вишня'})
  assert.deepEqual(cleanPyramid(samples,{top:'ла',heart:['Тоник'],finish:'<b>Мята</b>'}),{})
  assert.deepEqual(cleanPyramid(samples,Object.create({top:'Вишня'})),{})
  assert.deepEqual(cleanPyramid(samples,null),{})
  assert.deepEqual(cleanPyramid([],{top:'Вишня'}),{})
})

async function fixture(t,{width=320,flavors=samples,selection={},limit}={}){
  const browser = await chromium.launch()
  t.after(()=>browser.close())
  const page = await browser.newPage({viewport:{width,height:740}})
  page.setDefaultTimeout(3000)
  const root = 'http://localhost/site/', unexpected = []
  page.on('pageerror',error=>unexpected.push(error.message))
  await page.route('**/*',route=>{
    const url = route.request().url()
    if(url===root) return route.fulfill({contentType:'text/html',body:
      '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="atlas/main.css"><link rel="stylesheet" href="atlas/picker.css">'+
      '<header id="top"><div class="top-line"></div></header><main id="content" class="wrap"></main><nav id="tabs"></nav>'})
    const file = url.slice((root+'atlas/').length)
    if(url.startsWith(root+'atlas/') && /^(?:(?:main|picker)\.css|(?:picker|ui|taste|journal)\.mjs|onest-(?:latin|cyrillic)\.woff2|(?:cherry|tins2?|notes|berries|rare|nuance|aromas|herbs)\.webp)$/.test(file)){
      return route.fulfill({path:path.join(atlas,file),contentType:file.endsWith('.mjs')?'text/javascript':undefined})
    }
    unexpected.push(url)
    return route.abort()
  })
  t.after(()=>assert.deepEqual(unexpected,[]))
  await page.goto(root)
  await page.evaluate(async({flavors,selection,limit})=>{
    const {picker} = await import('./atlas/picker.mjs')
    const {card} = await import('./atlas/ui.mjs')
    window.events = []
    window.show = (selected=selection,size=limit)=>document.querySelector('main').replaceChildren(picker(flavors,selected,{
      onChange:next=>events.push(['change',next]),onBack:()=>events.push('back'),
      onShare:next=>events.push(['share',next]),card,limit:size,onMore:n=>events.push(['more',n])
    }))
    show()
    await document.fonts.ready
  },{flavors,selection,limit})
  return page
}

test('choose the finish first, change a note, explain an empty match and share only the selection',async t=>{
  const page = await fixture(t)
  const button = name=>page.getByRole('button',{name,exact:true})
  const search = page.getByRole('searchbox',{name:'Найти ноту'})
  const resultIds = ()=>page.locator('.cards [data-result]').evaluateAll(nodes=>nodes.map(el=>el.dataset.result))
  await expect(page.getByRole('heading',{level:1})).toHaveText('Поиск по пирамиде')
  await expect(button('Поделиться')).toHaveCount(0)
  await button('Послевкусие').click()
  await search.fill('мят')
  await search.press('Enter')
  await expect(button('Мята')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(button('Мята')).toBeFocused()
  await expect(button('Послевкусие')).toHaveAttribute('aria-pressed','true')
  await expect(page.getByRole('heading',{level:2})).toHaveText('3 вкуса')
  assert.deepEqual(await resultIds(),['cherry-tonic','lime-ice','watermelon-chill'])
  await button('Начало').click()
  await expect(search).toHaveValue('')
  await expect(page.getByRole('status')).toHaveText('Подходят 4 из 22')
  await expect(page.locator('[data-pick-note]').first()).toHaveAttribute('data-pick-note','Лайм')
  await expect(button('Лайм')).toHaveAccessibleDescription('2 вкуса')
  await expect(button('Ананас')).toHaveAccessibleDescription('0 вкусов')
  await button('Лайм').click()
  await expect(button('Вишня')).toHaveAccessibleDescription('1 вкус')
  await button('Вишня').click()
  assert.deepEqual(await resultIds(),['cherry-tonic'])
  await button('Сердце').click()
  await search.fill('манго')
  await button('Манго').click()
  await expect(page.getByRole('heading',{name:'Совпадений нет'})).toBeVisible()
  await expect(page.getByText(/Уберите одну/)).toBeVisible()
  assert.deepEqual(await resultIds(),[])
  await button('Убрать «Манго» в сердце').click()
  await expect(button('Сердце')).toBeFocused()
  assert.deepEqual(await resultIds(),['cherry-tonic'])
  await search.fill('черновик')
  await expect(page.getByText(/Такой ноты на этом этапе нет/)).toBeVisible()
  await button('Поделиться').click()
  await button('Сбросить всё').click()
  await expect(button('Сердце')).toBeFocused()
  await expect(search).toHaveValue('')
  await expect(button('Поделиться')).toHaveCount(0)
  assert.equal((await resultIds()).length,samples.length)
  await button('Назад').click()
  const cherry = {finish:'Мята',top:'Вишня'}
  assert.deepEqual(await page.evaluate(()=>events),[
    ['change',{finish:'Мята'}],['change',{finish:'Мята',top:'Лайм'}],['change',cherry],
    ['change',{...cherry,heart:'Манго'}],['change',cherry],['share',cherry],['change',{}],'back'
  ])
})

test('page through large result sets, restore the previous limit and reset it after a choice',async t=>{
  const flavors = Array.from({length:53},(_,i)=>({...samples[0],id:'f'+i}))
  const page = await fixture(t,{flavors,width:1280})
  const cards = page.locator('.card-main')
  const more = page.getByRole('button',{name:/Показать ещё/})
  await expect(cards).toHaveCount(24)
  await more.press('Enter')
  await expect(cards).toHaveCount(48)
  await expect(cards.nth(24)).toBeFocused()
  await page.evaluate(()=>show({},events[0][1]))
  await expect(cards).toHaveCount(48)
  await more.click()
  await expect(cards).toHaveCount(53)
  await expect(cards.nth(48)).toBeFocused()
  await expect(more).toHaveCount(0)
  await page.locator('[data-pick-note="Вишня"]').click()
  await expect(cards).toHaveCount(24)
  await expect(more).toBeVisible()
})

test('search a long list by multiple words, count each flavor once and keep editorial labels literal',async t=>{
  const label = '<b>Чай</b> '+'Я'.repeat(50)
  const names = Array.from({length:80},(_,i)=>'Нота '+i)
  const flavors = [
    {...samples[0],notes:{top:[...names,'Мёд','МЕД',label,'Жёлтая слива'],heart:[],finish:['Мёд']}},
    {...samples[1],notes:{top:['мед'],heart:[],finish:[]}}
  ]
  const page = await fixture(t,{flavors,selection:{top:'МЕД',q:'личное'}})
  const search = page.getByRole('searchbox')
  const honey = page.getByRole('button',{name:'Мёд',exact:true})
  await expect(honey).toHaveCount(1)
  await expect(honey).toHaveAccessibleDescription('2 вкуса')
  await expect(honey).toHaveAttribute('aria-pressed','true')
  await search.fill(' Сли   жел ')
  await expect(page.locator('[data-pick-note]')).toHaveCount(1)
  await search.press('Enter')
  await expect(page.getByRole('button',{name:'Жёлтая слива'})).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('.cards [data-result]')).toHaveCount(1)
  await search.fill('чай')
  await page.getByRole('button',{name:label}).click()
  await expect(page.locator('[data-pick-stage="top"]')).toContainText(label)
  await expect(page.locator('.pick-builder b')).toHaveCount(0)
  await expect(page.locator('[data-pick-note] .cutout')).toHaveCount(0)
  await page.getByRole('button',{name:'Поделиться'}).click()
  assert.deepEqual(await page.evaluate(()=>events.at(-1)),['share',{top:label}])
  for(const width of [320,375,720,980,1024,1280]){
    await page.setViewportSize({width,height:740})
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
  }
  await page.getByRole('button',{name:'Сердце'}).click()
  await expect(page.getByText('Для этого этапа пока нет нот.')).toBeVisible()
  await page.getByRole('button',{name:'Начало'}).click()
  await page.getByRole('button',{name:label,exact:true}).click()
  assert.deepEqual(await page.evaluate(()=>events.at(-1)),['change',{}])
  await expect(page.locator('.cards [data-result]')).toHaveCount(2)
})
