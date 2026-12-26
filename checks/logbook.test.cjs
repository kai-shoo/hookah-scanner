const {test,before} = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const {pathToFileURL} = require('node:url')
const {chromium,expect} = require('@playwright/test')

const atlas = path.join(process.env.SCAN_DIST || path.resolve(__dirname,'..'),'atlas')
const plumId = 'plum" data-injected="1'
const flavors = [
  {id:'tea',name:'Белый чай',brand:'Сад',art:1},
  {id:'pear',name:'Груша',brand:'Сад',art:0},
  {id:plumId,name:'Слива',brand:'Сад',art:6},
  {id:'ice',name:'Лёд',brand:'Лес',art:2}
]
const entries = {
  tea:{tried:true,tastedOn:'2026-03-01',rating:5,notes:['Лимон'],body:'Лёгкая кислинка',past:[
    {tastedOn:'2026-03-01',rating:3,notes:['Мёд'],body:'Сладкий'},
    {tastedOn:'2026-03-01',rating:0,notes:['Мята'],body:'Зелёный'},
    {tastedOn:'2025-12-01',rating:4,notes:[],body:''},
    {tastedOn:'',rating:1,notes:[],body:'Первая проба'}
  ]},
  pear:{tried:true,tastedOn:'2026-03-12',past:[{tastedOn:'2026-02-28',rating:0,body:'',notes:[]}]},
  [plumId]:{tried:true,updatedAt:Date.UTC(2026,11,15)},
  ice:{tried:false,favorite:true,past:[{tastedOn:'2026-06-01'}]},
  missing:{tried:true,tastedOn:'2026-12-25'}
}
let timeline
before(async()=>{ ({timeline}=await import(pathToFileURL(path.join(atlas,'logbook.mjs')))) })

test('combine visible tastings by date, keeping source order on ties and original deletion indices',()=>{
  const saved = structuredClone(entries)
  const rows = timeline(flavors,entries)
  assert.deepEqual(rows.map(r=>[r.flavor.id,r.index,r.tastedOn]),[
    ['pear',-1,'2026-03-12'],['tea',-1,'2026-03-01'],['tea',0,'2026-03-01'],['tea',1,'2026-03-01'],
    ['pear',0,'2026-02-28'],['tea',2,'2025-12-01'],['tea',3,''],[plumId,-1,'']
  ])
  for(const row of rows) assert.equal(row.entry,entries[row.flavor.id])
  assert.deepEqual(entries,saved)
  assert.deepEqual(timeline([],{tea:entries.tea}),[])
  const invalid = {tea:{tried:true,tastedOn:'2026-02-29'}}
  assert.equal(timeline(flavors,invalid)[0].tastedOn,'')
})

test('match all words within one tasting, folding case and ё, without searching beyond the body limit',()=>{
  const matching = q=>timeline(flavors,entries,q).map(r=>r.index)
  assert.deepEqual(matching(' чай   сад МЕД слаД '),[0])
  assert.deepEqual(matching('ЗЕЛЕНЫЙ'),[1])
  assert.deepEqual(matching('мёд лимон'),[])
  assert.deepEqual(matching('первая мята'),[])
  const long = {tea:{tried:true,body:'Я'.repeat(1000)+'тайна'}}
  assert.deepEqual(timeline(flavors,long,'тайна'),[])
})

async function openLogbook(t,editable=false){
  const browser = await chromium.launch()
  t.after(()=>browser.close())
  const page = await browser.newPage({viewport:{width:320,height:740},timezoneId:'America/Los_Angeles',hasTouch:true})
  page.setDefaultTimeout(3000)
  const root = 'http://localhost/site/', unexpected = []
  await page.route('**/*',route=>{
    const url = route.request().url()
    if(url===root) return route.fulfill({contentType:'text/html',body:
      '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="atlas/main.css"><link rel="stylesheet" href="atlas/logbook.css">'+
      '<header id="top"><div class="top-line"></div></header><main id="content" class="wrap"></main><nav id="tabs"></nav>'})
    const file = url.slice((root+'atlas/').length)
    if(url.startsWith(root+'atlas/') && /^(?:(?:main|logbook)\.css|(?:logbook|journal|taste|ui)\.mjs|onest-(?:latin|cyrillic)\.woff2|(?:cherry|tins|notes)\.webp)$/.test(file)){
      return route.fulfill({path:path.join(atlas,file),contentType:file.endsWith('.mjs')?'text/javascript':undefined})
    }
    unexpected.push(url)
    return route.abort()
  })
  await page.goto(root)
  const unsafe = '<img src=x onerror=alert()>'
  await page.evaluate(async({flavors,entries,plumId,unsafe,editable})=>{
    const {logbook} = await import('./atlas/logbook.mjs')
    entries[plumId].body = unsafe+'я'.repeat(1000)
    entries[plumId].notes = ['<b>Слива</b>','Ю'.repeat(60)]
    window.events = []
    window.show = (query='',all=entries)=>document.querySelector('main').replaceChildren(logbook(flavors,all,{
      query,onBack:()=>events.push('back'),onQuery:q=>events.push(['search',q]),
      onEdit:editable?(f,i,e)=>events.push(['edit',flavors.indexOf(f),i,e===entries[f.id]]):undefined,
      onRemove:(f,i,e)=>events.push([flavors.indexOf(f),i,e===entries[f.id]])
    }))
    show()
    await document.fonts.ready
  },{flavors,entries,plumId,unsafe,editable})
  const main = page.getByRole('main')
  const button = name=>main.getByRole('button',{name,exact:true})
  t.after(()=>assert.deepEqual(unexpected,[]))
  return {page,main,button,unsafe}
}

async function checkTabOrder(page,main,count){
  const controls = main.locator('article :is(a,button)')
  await expect(controls).toHaveCount(count)
  await controls.first().focus()
  for(let i=1;i<count;i++){
    await page.keyboard.press('Tab')
    await expect(controls.nth(i)).toBeFocused()
    assert.ok(await controls.nth(i).evaluate(el=>{
      const {top,bottom} = el.getBoundingClientRect()
      return top>=document.querySelector('#top').getBoundingClientRect().bottom
        && bottom<=document.querySelector('#tabs').getBoundingClientRect().top
    }),'Focus must stay clear of both fixed bars, step '+i)
  }
}

test('calendar months, safe text and journal controls work offline in a narrow and wide layout',async t=>{
  const {page,main,button,unsafe} = await openLogbook(t)
  await expect(button('Изменить запись')).toHaveCount(0)
  await expect(main.getByRole('heading',{level:1})).toHaveText('Дневник')
  await expect(main.getByRole('heading',{level:2})).toHaveText(['Март 2026','Февраль 2026','Декабрь 2025','Без даты'])
  await expect(main.locator('time')).toHaveCount(6)
  await expect(main.locator('time').nth(1)).toHaveText('1 марта')
  await expect(main.getByText('В профиле',{exact:true})).toHaveCount(2)
  await expect(main.getByRole('searchbox')).toHaveCount(0)
  await expect(main.locator('img[src=x],b:has-text("Слива"),[data-injected]')).toHaveCount(0)
  await expect(main).toContainText('<b>Слива</b>')
  assert.equal((await main.getByText(unsafe).textContent()).length,1000)
  await expect(main).toContainText('Моя оценка')
  await expect(main.locator('.star.mine')).toHaveCount(4)
  await checkTabOrder(page,main,16)
  for(const width of [320,1280]){
    await page.setViewportSize({width,height:800})
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
  }
  await button('Удалить запись').nth(1).press('Enter')
  await page.evaluate(()=>show('зеленый'))
  await expect(main.getByText('В профиле',{exact:true})).toHaveCount(0)
  await button('Удалить запись').click()
  await expect(main.getByRole('link',{name:/Белый чай/})).toHaveAttribute('href','#flavor/tea')
  await button('Сбросить поиск').click()
  await page.evaluate(()=>show('нет совпадений'))
  await expect(main.getByRole('heading',{name:'Совпадений нет'})).toBeVisible()
  await button('Сбросить поиск').click()
  await page.evaluate(()=>show('',{}))
  await expect(main.locator('a[href="#catalog"]')).toBeVisible()
  await button('Назад').click()
  assert.deepEqual(await page.evaluate(()=>events),[[0,-1,true],[0,1,true],['search',''],['search',''],'back'])
})

test('edit the original tasting by keyboard or touch, even after sorting and filtering',async t=>{
  const {page,main,button} = await openLogbook(t,true)
  const rows = main.locator('li.log-row')
  const edit = button('Изменить запись')
  const remove = button('Удалить запись')
  await expect(edit).toHaveCount(8)
  assert.deepEqual(await rows.evaluateAll(items=>items.map(r=>[r.dataset.flavor,r.dataset.index])),
    timeline(flavors,entries).map(r=>[r.flavor.id,String(r.index)]))
  await expect(edit.nth(1)).toHaveAccessibleDescription(/Белый чай 1 марта/)
  await checkTabOrder(page,main,24)
  await rows.nth(1).getByRole('link').focus()
  await page.keyboard.press('Tab')
  await expect(edit.nth(1)).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await expect(remove.nth(1)).toBeFocused()
  for(const width of [320,701,981,1280]){
    await page.setViewportSize({width,height:800})
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
    assert.ok(await rows.evaluateAll(items=>items.every(row=>{
      const [edit,remove] = [...row.querySelectorAll('button')].map(b=>b.getBoundingClientRect())
      return [edit,remove].every(b=>b.width>=44 && b.height>=44)
        && row.querySelector('a').getBoundingClientRect().right<=edit.left
        && edit.right<=remove.left && edit.top===remove.top
    })))
  }
  await page.setViewportSize({width:320,height:568})
  await page.evaluate(()=>show('зеленый'))
  await expect(rows).toHaveAttribute('data-index','1')
  await expect(edit).toHaveAccessibleDescription(/Белый чай 1 марта/)
  await edit.tap()
  await remove.tap()
  assert.deepEqual(await page.evaluate(()=>events),[['edit',0,-1,true],['edit',0,1,true],[0,1,true]])
})
