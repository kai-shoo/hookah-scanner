const {test, expect} = require('@playwright/test')
const {samples} = require('../atlas/samples.mjs')
const {readFileSync} = require('node:fs')

const local=samples.slice(0,5).map((f,i)=>({...f,id:'local-'+(i+1)}))
test.use({serviceWorkers:'block'})
async function serve(page,flavors=local){
  const html=readFileSync('index.html','utf-8').replace('<head>','<head><meta name="atlas-source" content="local">')
  await page.route('https://telegram.org/**',route=>route.abort())
  await page.route('**/index.html',r=>r.fulfill({contentType:'text/html',body:html}))
  await page.route('**/data.json',r=>r.fulfill({json:{flavors}}))
  await page.route('**/ratings',r=>r.fulfill({json:{ratings:{}}}))
  await page.route('**/recent',r=>r.fulfill({json:{reviews:[]}}))
  await page.route('**/reviews?*',r=>r.fulfill({json:{csrf:'test',count:0,average:null,mine:null,reviews:[],page:1}}))
}
test('visible editorial slots take precedence and keep their order',async({page})=>{
  await serve(page,local.map((f,i)=>({...f,featuredSlot:[null,4,1,null,3][i]})))
  await page.goto('/index.html')
  const title=page.locator('.hero h1')
  await expect(title).toHaveText('Forest Night')
  for(const name of ['Mint Frost','Pink Grapefruit','Forest Night']){
    await page.getByRole('button',{name:'Следующий вкус'}).click()
    await expect(title).toHaveText(name)
  }
  await expect(page.locator('[data-result="local-1"]')).toBeVisible()
})

test('an empty editor catalog stays empty, without sample packs',async({page})=>{
  await serve(page,[])
  await page.goto('/index.html')
  await expect(page.getByRole('heading',{name:'В атласе пока нет вкусов'})).toBeVisible()
  await expect(page.locator('[data-result]')).toHaveCount(0)
  await expect(page.getByRole('link',{name:'Открыть админку'})).toBeVisible()
})

test('editing a personal impression leaves a community draft intact with no submission',async({page})=>{
  const writes=[]
  page.on('request',req=>{if(req.method()!=='GET') writes.push(req.url())})
  await serve(page)
  await page.goto('/index.html#flavor/local-1')
  await page.getByRole('button',{name:'Написать отзыв'}).click()
  const draft=page.locator('#reviews textarea')
  await draft.fill('Сохранить в черновике')
  await page.getByRole('button',{name:'Оценить',exact:true}).click()
  await page.getByLabel('Личная заметка').fill('Личное, не переносить')
  await page.getByRole('button',{name:'Сохранить',exact:true}).click()
  await expect(draft).toHaveValue('Сохранить в черновике')
  expect(writes).toEqual([])
})

test('the public feed links to reviews and does not display private drafts',async({page})=>{
  await serve(page)
  const sample={flavor:'local-1',nickname:'Наблюдатель',rating:5,body:'Кисло-сладкая ягода',notes:['Вишня'],date:'2026-12-10T18:00:00Z'}
  await page.route('**/recent',r=>r.fulfill({json:{reviews:[sample,{...sample,flavor:'local-699',body:'Скрыто'}]}}))
  await page.goto('/index.html')
  await expect(page.getByRole('heading',{name:'Недавние отзывы'})).toBeVisible()
  await expect(page.getByText('Скрыто')).toHaveCount(0)
  await page.getByRole('link',{name:/Отзывы о вкусе MORO/}).click()
  await expect(page.locator('#reviews')).toBeInViewport()
  await expect(page.locator('#reviews')).toBeFocused()
})

test('editorial art uses the notes of a photo-free profile, with text fallback for unknown notes',async({page})=>{
  await page.setViewportSize({width:320,height:568})
  const [{art, ...entry}]=local
  await serve(page,[{...entry,notes:{top:['Вишня'],heart:['Белый чай'],finish:['Можжевельник']}}])
  await page.goto('/index.html')
  await expect(page.locator('.hero-art .cutout.aromas')).toBeVisible()
  await page.getByRole('link',{name:'О вкусе'}).click()
  const opening=page.locator('.pyramid').getByRole('button',{name:'Вишня',exact:true})
  await expect(opening.locator('.cutout.aromas')).toBeVisible()
  await expect(page.locator('.pyramid [data-note="Можжевельник"]')).toHaveText('Можжевельник')
  await expect(page.locator('.pyramid [data-note="Можжевельник"] .cutout')).toHaveCount(0)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320)
  await opening.click()
  await expect(page.locator('[data-result="local-1"]')).toBeVisible()
})

test('an open review cannot retrieve a deleted private note or replace the draft with it',async({page})=>{
  await serve(page)
  await page.goto('/index.html#flavor/local-1')
  await page.locator('.bio [data-action=rate]').click()
  await page.getByLabel('Личная заметка').fill('Личное, хочу удалить')
  await page.locator('#tasting [type=submit]').click()
  await page.getByRole('button',{name:'Написать отзыв'}).click()
  const draft=page.locator('#reviews textarea')
  await draft.fill('Черновик отзыва')
  await page.locator('[data-action=remove]').click()
  await page.locator('#confirm-remove').click()
  await expect(page.locator('.private-text')).toHaveCount(0)
  const transfer=page.getByRole('button',{name:'Перенести с полки'})
  if(await transfer.isVisible()) await transfer.click()
  await expect(draft).toHaveValue('Черновик отзыва')
  await expect(page.locator('#reviews')).not.toContainText('Личное, хочу удалить')
})
