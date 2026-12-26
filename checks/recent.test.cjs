const {test,before} = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const {pathToFileURL} = require('node:url')
const {chromium,expect} = require('@playwright/test')

const atlas = path.join(process.env.SCAN_DIST || path.resolve(__dirname,'..'),'atlas')
const flavor = {id:'local-42',name:'Вишня',brand:'Сад',accords:[{color:'#c33a65'}]}
const review = {flavor:flavor.id,nickname:'Лиса',rating:4,body:'Кислая',notes:['Вишня'],date:'2026-03-15T12:15:00Z'}
let recent
before(async()=>{ ({recent}=await import(pathToFileURL(path.join(atlas,'recent.mjs')))) })

test('no home section for an empty or malformed feed, private drafts or missing flavors',()=>{
  for(const rows of [null,undefined,{},[],[null,{}],[{...review,status:'pending'}]]){
    assert.equal(recent(rows,[flavor]),'')
  }
  for(const bad of [{nickname:''},{body:[]},{notes:[{}]},{rating:0},{rating:5.5},{rating:'4'},{date:'invalid'},{date:'1'}]){
    assert.equal(recent([{...review,...bad}],[flavor]),'')
  }
  for(const list of [null,{},[],[null], [{...flavor,id:'local-8'}]]) assert.equal(recent([review],list),'')
  for(const id of ['sample','local-0','local-042','local-42" onclick="alert(1)']){
    assert.equal(recent([{...review,flavor:id}],[{...flavor,id}]),'')
  }
})

test('keep up to six matching publications in server order, including ratings without text',()=>{
  const rows = Array.from({length:7},(_,i)=>({...review,nickname:'Автор '+i,body:'',notes:[]}))
  const html = recent([{...review,flavor:'local-1'},...rows],[flavor])
  assert.deepEqual([...new Set(html.match(/Автор \d/g))],rows.slice(0,6).map(r=>r.nickname))
  assert.equal(html.match(/href="#flavor\/local-42\?reviews=1"/g)?.length,6)
})

test('safe text and keyboard-accessible review links fit a 320px screen and a desktop grid',async t=>{
  const browser = await chromium.launch()
  t.after(()=>browser.close())
  const page = await browser.newPage({viewport:{width:320,height:700}})
  const root = 'http://localhost/atlas/'
  const unsafe = {...review,nickname:'<i>Лиса</i>',body:'<img src=x onerror=alert()>',notes:['<em>Мята</em>']}
  const long = {...review,nickname:'я'.repeat(32),body:'а'.repeat(1000),notes:['ж'.repeat(60)]}
  const product = {...flavor,brand:'<script>Сад</script>',name:'Вишня <b>яркая</b>'}
  const html = recent([unsafe,long,long,long,long,long],[product])
  const unexpected = []
  await page.route('**/*',route=>{
    const url = route.request().url()
    if(url===root) return route.fulfill({contentType:'text/html',body:
      '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="main.css"><link rel="stylesheet" href="recent.css"><main class="wrap">'+html+'</main>'})
    const file = url.slice(root.length)
    if(url.startsWith(root) && /^(?:main\.css|recent\.css|onest-(?:latin|cyrillic)\.woff2)$/.test(file)){
      return route.fulfill({path:path.join(atlas,file)})
    }
    unexpected.push(url)
    return route.abort()
  })
  await page.goto(root)
  await page.evaluate(()=>document.fonts.ready)
  const feed = page.getByRole('region',{name:'Недавние отзывы'})
  await expect(feed.getByRole('heading',{name:'Недавние отзывы'})).toBeVisible()
  await expect(feed.locator('img,script,em,b,i')).toHaveCount(0)
  for(const text of [unsafe.nickname,unsafe.body,unsafe.notes[0],product.name,product.brand]) await expect(feed).toContainText(text)
  const links = feed.getByRole('link',{name:/Вишня/})
  await expect(links).toHaveCount(6)
  await expect(links.first()).toHaveAttribute('href','#flavor/local-42?reviews=1')
  await expect(feed.locator('time').first()).toHaveAttribute('datetime',review.date)
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320)
  await links.first().focus()
  for(const [key,indices] of [['Tab',[1,2,3,4,5]],['Shift+Tab',[4,3,2,1,0]]]){
    for(const index of indices){
      await page.keyboard.press(key)
      await expect(links.nth(index)).toBeFocused()
      await expect(links.nth(index)).toBeInViewport({ratio:0.95})
    }
  }
  await page.setViewportSize({width:1280,height:800})
  await expect(links.first()).toBeInViewport()
  await expect(links.last()).toBeInViewport()
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),1280)
  assert.deepEqual(unexpected,[])
})
