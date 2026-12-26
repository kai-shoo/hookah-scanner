const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {chromium,expect} = require('@playwright/test')

const atlas = path.join(process.env.SCAN_DIST || path.resolve(__dirname,'..'),'atlas')
const empty = {like:[],avoid:[],strengths:[]}
const original = {like:['Ягодный'],avoid:['Холодок'],strengths:[2]}
const accords = [{name:'Ягодный',color:'#e45679'},{name:'Холодок',color:'#64cce5'},{name:'Кислый',color:'#b8cf4e'}]

async function fixture(t,{initial=original,options=accords,conflict=false}={}){
  const files = ['choices.mjs','choices.css','ui.mjs','taste.mjs','journal.mjs','main.css','onest-latin.woff2','onest-cyrillic.woff2']
  const root = 'http://127.0.0.1/atlas/', unexpected = []
  for(const file of files) fs.accessSync(path.join(atlas,file))
  const browser = await chromium.launch()
  t.after(()=>browser.close())
  const page = await browser.newPage({viewport:{width:320,height:568}})
  page.setDefaultTimeout(3000)
  page.on('pageerror',error=>unexpected.push(error.message))
  await page.route('**/*',route=>{
    const url = route.request().url()
    if(url===root) return route.fulfill({contentType:'text/html',body:
      '<!doctype html><html lang="ru"><meta charset="utf-8"><link rel="stylesheet" href="main.css"><link rel="stylesheet" href="choices.css">'+
      '<dialog id="sheet"><div class="sheet-inner"><header class="sheet-head"><h2>Мои предпочтения</h2><button class="round">×</button></header></div></dialog>'})
    const file = url.slice(root.length)
    if(url.startsWith(root) && files.includes(file)) return route.fulfill({
      path:path.join(atlas,file),contentType:file.endsWith('.mjs')?'text/javascript':undefined
    })
    unexpected.push(url)
    return route.abort()
  })
  t.after(()=>assert.deepEqual(unexpected,[]))
  await page.goto(root)
  await page.evaluate(async({initial,options,conflict})=>{
    const {choices} = await import('./choices.mjs')
    window.saves = []
    window.counts = []
    window.initial = initial
    window.cancelled = false
    const form = choices(options,initial,{
      count:next=>{
        counts.push(next)
        if(next.strengths.includes(5)) return 0
        return 12-next.like.length-next.avoid.length-next.strengths.length
      },
      onSave:(...args)=>{ saves.push(args); return !conflict || args[1]===true },
      onCancel:()=>{ window.cancelled=true }
    })
    document.querySelector('.sheet-inner').append(form)
    document.querySelector('dialog').showModal()
    await document.fonts.ready
  },{initial,options,conflict})
  const form = page.locator('form#preferences-form')
  const button = (name,group)=> (group?form.getByRole('group',{name:group,exact:true}):form).getByRole('button',{name,exact:true})
  return {page,form,button,status:form.getByRole('status')}
}

test('preferences stay in the form until submit, move accords between lists and allow zero matches',async t=>{
  const {page,button,status} = await fixture(t)
  const like = button('Ягодный','Интересуют')
  const avoid = button('Ягодный','Исключить')
  await expect(like).toHaveAttribute('aria-pressed','true')
  await expect(avoid).toHaveAttribute('aria-pressed','false')
  await expect(button('2','Крепость')).toHaveAttribute('aria-pressed','true')
  await expect(status).toContainText('9 вкусов')
  await avoid.press('Space')
  await expect(avoid).toBeFocused()
  await expect(like).toHaveAttribute('aria-pressed','false')
  await expect(avoid).toHaveAttribute('aria-pressed','true')
  await like.click()
  await expect(avoid).toHaveAttribute('aria-pressed','false')
  await button('Кислый','Интересуют').click()
  await button('3','Крепость').click()
  await expect(status).toContainText('7 вкусов')
  await button('5','Крепость').click()
  await expect(status).toContainText('0 вкусов')
  await expect(status).toContainText('Сбросить')
  assert.ok(await button('Сбросить').evaluate(el=>el.clientWidth>=el.scrollWidth))
  assert.deepEqual(await page.evaluate(()=>[window.initial,counts[0],saves]),[original,original,[]])
  const next = {like:['Ягодный','Кислый'],avoid:['Холодок'],strengths:[2,3,5]}
  assert.deepEqual(await page.evaluate(()=>counts.at(-1)),next)
  await button('Сохранить').click()
  assert.deepEqual(await page.evaluate(()=>saves),[[next]])
})

test('reset is reversible and a conflicting save needs explicit confirmation',async t=>{
  const {page,form,button,status} = await fixture(t,{conflict:true})
  await button('Сбросить').click()
  await expect(form.locator('[aria-pressed=true]')).toHaveCount(0)
  await expect(status).toHaveText('Без ограничений · 12 вкусов')
  await expect(form).toContainText('по вашим оценкам')
  assert.deepEqual(await page.evaluate(()=>[saves,window.initial]),[[],original])
  await button('Сохранить').press('Enter')
  await expect(form.getByRole('alert')).toContainText('Предпочтения изменены в другой вкладке')
  await expect(button('Сохранить')).toHaveCount(0)
  await form.evaluate(el=>el.requestSubmit())
  assert.deepEqual(await page.evaluate(()=>saves),[[empty]])
  await button('Заменить').click()
  assert.deepEqual(await page.evaluate(()=>saves),[[empty],[empty,true]])
})

test('cancel after a conflict keeps the other version and a new edit cancels the overwrite prompt',async t=>{
  const {page,form,button} = await fixture(t,{conflict:true})
  await button('Сбросить').click()
  await button('Сохранить').click()
  await button('1','Крепость').click()
  await expect(form.getByRole('alert')).toHaveCount(0)
  await expect(button('Заменить')).toHaveCount(0)
  await button('Сохранить').click()
  await button('Отмена').click()
  assert.deepEqual(await page.evaluate(()=>[cancelled,saves,window.initial]),[true,[[empty],[{...empty,strengths:[1]}]],original])
})

test('editorial labels stay literal and the sheet fits mobile and desktop',async t=>{
  const label = '<b>"Чай"</b> '+'Я'.repeat(60)
  const options = [...accords,{name:label,color:'red"><img src=x>'},...Array.from({length:15},(_,i)=>({name:'Аккорд '+i}))]
  const {page,form,button} = await fixture(t,{initial:empty,options})
  await expect(form.locator('b,img')).toHaveCount(0)
  await button(label,'Исключить').click()
  await expect(button(label,'Исключить')).toHaveAttribute('aria-pressed','true')
  for(const width of [320,375,1280]){
    await page.setViewportSize({width,height:width===1280?900:568})
    for(const action of ['Сохранить','Отмена','Сбросить']) await expect(button(action)).toBeInViewport({ratio:1})
    assert.ok(await form.evaluate(el=>[el,el.closest('dialog'),el.querySelector('.sheet-body'),el.querySelector('.sheet-foot')]
      .every(node=>node.scrollWidth<=node.clientWidth)))
  }
  await button('Сохранить').click()
  assert.deepEqual(await page.evaluate(()=>saves),[[{...empty,avoid:[label]}]])
})

test('switching sides clears an equivalent editorial spelling',async t=>{
  const options = [{name:'Мёд'},{name:'МЕД'}]
  const {page,button} = await fixture(t,{initial:empty,options})
  await button('Мёд','Исключить').click()
  await button('МЕД','Интересуют').click()
  await button('Сохранить').click()
  assert.deepEqual(await page.evaluate(()=>saves),[[{...empty,like:['МЕД']}]])
})
