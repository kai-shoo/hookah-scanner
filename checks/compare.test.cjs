const {test,before,after} = require('node:test')
const assert = require('node:assert/strict')
const {existsSync} = require('node:fs')
const path = require('node:path')
const {chromium,expect} = require('@playwright/test')

const atlas = path.join(process.env.SCAN_DIST || path.resolve(__dirname,'..'),'atlas')
const root = 'http://localhost/site/'
const pear = {
  id:'pear',brand:'Лес',name:'Груша',strength:2,
  accords:[{name:'Сладкий',intensity:70,color:'#fa99b4'},{name:'Терпкий',intensity:45,color:'#bb8bb5'}],
  notes:{top:['Жёлтая слива'],heart:['Груша'],finish:['Ваниль','Жёлтая слива']}
}
const tea = {
  id:'tea',brand:'Сад',name:'Чай',strength:4,
  accords:[{name:'Травяной',intensity:100,color:'#6fb576'},{name:'сладкий',intensity:35,color:'#fa99b4'}],
  notes:{top:['Чай'],heart:['желтая слива'],finish:[]}
}
const coffee = {
  id:'coffee',brand:'Зёрна',name:'Эспрессо',strength:5,
  accords:[{name:'Кофейный',intensity:89,color:'#aa765a'}],
  notes:{top:[],heart:['Какао'],finish:[]}
}
let browser
before(async()=>{ browser=await chromium.launch() })
after(async()=>{ await browser?.close() })

async function fixture(t,{width=320,flavors=[pear,coffee,tea],right}={}){
  const page = await browser.newPage({viewport:{width,height:740}})
  t.after(()=>page.close())
  page.setDefaultTimeout(3000)
  await page.route('**/*',route=>{
    const url = route.request().url()
    if(url===root) return route.fulfill({contentType:'text/html',body:
      '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="atlas/main.css"><link rel="stylesheet" href="atlas/compare.css"><main class="wrap"></main>'})
    const file = url.slice((root+'atlas/').length)
    if(!url.startsWith(root+'atlas/') || !/^(?:main\.css|compare\.css|(?:compare|ui|taste|journal)\.mjs|onest-(?:latin|cyrillic)\.woff2)$/.test(file)) return route.abort()
    const asset = path.join(atlas,file)
    if(!existsSync(asset)) return route.fulfill({status:404})
    return route.fulfill({path:asset,contentType:file.endsWith('.mjs')?'text/javascript':undefined})
  })
  await page.goto(root)
  await page.evaluate(async({flavors,right})=>{
    const {comparison} = await import('./atlas/compare.mjs')
    window.events = []
    function show(left,right){
      document.querySelector('main').replaceChildren(comparison(left,right,flavors,{
        onChoose(flavor){
          events.push(['choose',flavors.indexOf(flavor)])
          show(left,flavor)
        },
        onSwap(){ events.push('swap'); show(right,left) },
        onClose(){ events.push('close') }
      }))
    }
    show(flavors[0],flavors[right])
    await document.fonts.ready
  },{flavors,right})
  return page
}

test('choose a second flavor by brand, name or note, cancel a replacement, then swap explicitly',async t=>{
  const page = await fixture(t)
  const input = page.getByRole('searchbox',{name:'Второй вкус'})
  const button = name=>page.getByRole('button',{name})
  await expect(page.getByRole('heading',{name:'Похожие вкусы'})).toBeVisible()
  await expect(button(/Груша/)).toHaveCount(0)
  await input.fill(' чАй   желтая   сад ')
  await expect(button(/Чай/)).toBeVisible()
  await expect(button(/Эспрессо/)).toHaveCount(0)
  await input.fill('Груша')
  await expect(page.getByText('Совпадений нет')).toBeVisible()
  await input.fill('слива')
  await input.press('Tab')
  await expect(button(/Чай/)).toBeFocused()
  await page.keyboard.press('Enter')
  const links = ()=>page.getByRole('link').evaluateAll(nodes=>nodes.map(a=>a.hash))
  assert.deepEqual(await links(),['#flavor/pear','#flavor/tea'])
  const change = button('Сменить второй вкус')
  await change.click()
  await expect(input).toBeFocused()
  await input.press('Escape')
  await expect(change).toBeFocused()
  assert.deepEqual(await links(),['#flavor/pear','#flavor/tea'])
  await change.click()
  await input.fill('зерна какао')
  await button(/Эспрессо/).click()
  assert.deepEqual(await links(),['#flavor/pear','#flavor/coffee'])
  await button('Поменять местами').click()
  assert.deepEqual(await links(),['#flavor/coffee','#flavor/pear'])
  await button('Назад').click()
  assert.deepEqual(await page.evaluate(()=>events),[['choose',2],['choose',1],'swap','close'])
})

test('mirrored values distinguish absent accords, and repeated notes match once across stages',async t=>{
  const page = await fixture(t,{width:1280,right:2})
  const chart = page.getByRole('table',{name:'Аккорды'})
  const row = name=>chart.getByRole('row').filter({hasText:name})
  await expect(row('Сладкий').getByRole('cell')).toHaveText(['70','35'])
  await expect(row('Травяной').getByRole('cell')).toHaveText(['—','100'])
  await expect(row('Терпкий').getByRole('cell')).toHaveText(['45','—'])
  const lengths = await row('Сладкий').locator('.compare-fill').evaluateAll(bars=>bars.map(bar=>{
    const rect=bar.getBoundingClientRect(), track=bar.parentElement.getBoundingClientRect()
    return [Math.round(rect.width/track.width*100),rect.right===track.right,rect.left===track.left]
  }))
  assert.deepEqual(lengths,[[70,true,false],[35,false,true]])
  await expect(page.locator('.compare-common')).toHaveText(/Общие ноты\s*Жёлтая слива$/)
  const notes = page.getByRole('table',{name:'Пирамида вкуса'})
  await expect(notes.getByRole('cell')).toHaveText(['Жёлтая слива','Чай','Груша','желтая слива','Ваниль Жёлтая слива','—'])
  await expect(page.locator('.strength')).toHaveText(['2/5','4/5'])
  await expect(page.locator('main')).not.toContainText('%')
})

test('pagination preserves keyboard focus and search considers candidates beyond the first page',async t=>{
  const many=Array.from({length:15},(_,i)=>({...coffee,id:'coffee-'+i,name:'Сорт '+(i+1)}))
  const page=await fixture(t,{flavors:[pear,tea,...many]})
  const more=page.getByRole('button',{name:'Показать ещё 3'})
  await more.press('Enter')
  await expect(page.getByRole('button',{name:/Сорт 13/})).toBeFocused()
  await expect(more).toHaveCount(0)
  const input=page.getByRole('searchbox')
  await input.fill('Чай')
  await input.fill('сорт 15')
  await input.press('Enter')
  await expect(page.getByRole('button',{name:/Сорт 15/})).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('link').last()).toHaveAttribute('href','#flavor/coffee-14')
})

test('long editorial labels remain literal and fit a narrow screen, even without alternatives',async t=>{
  const label = '<b>сырьё</b>'+'А'.repeat(96)
  const item = {...coffee,name:label,brand:label,line:label,notes:{top:[label],heart:[],finish:[]},
    accords:[{name:label,intensity:75,color:'red;display:none'}]}
  const page = await fixture(t,{flavors:[pear,item],right:1})
  await expect(page.getByRole('link').last()).toContainText(label)
  await expect(page.locator('main b',{hasText:'сырьё'})).toHaveCount(0)
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320)
  await expect(page.getByRole('button',{name:'Сменить второй вкус'})).toHaveCount(0)
  const single = await fixture(t,{flavors:[item],right:0})
  await expect(single.getByText('В каталоге пока один вкус')).toBeVisible()
  await expect(single.getByRole('searchbox')).toHaveCount(0)
  assert.equal(await single.evaluate(()=>document.documentElement.scrollWidth),320)
})
