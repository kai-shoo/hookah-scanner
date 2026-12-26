const {test}=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path')
const {chromium,expect}=require('@playwright/test')

const atlas=path.resolve(process.env.SCAN_DIST || path.join(__dirname,'..'),'atlas')
const {intensityPanel,intensityBadge}=require(path.join(atlas,'intensity.mjs'))
const flavor=(intensity,extra={})=>({
  name:'Медовый чай',brand:'Дом',strength:2,notes:{heart:['Мёд']},
  accords:[{name:'Терпкий',intensity:99},{name:'Мёд',intensity,color:'#fcc348'}],...extra
})
const href=s=>'#catalog?'+new URLSearchParams(s)

test('intensity is only offered for one included accord',()=>{
  for(const include of [undefined,[],['Мёд','Терпкий']]){
    assert.equal(intensityPanel([flavor(50)],{include,exclude:['Холодок']},assert.fail),'')
  }
  assert.equal(intensityBadge(flavor(50),'Холодок'),'')
  assert.equal(intensityBadge({accords:[]},'Мёд'),'')
})

test('count inclusive thresholds in the filtered set before the minimum and preserve other filters in links',()=>{
  const state=Object.freeze({include:['мед'],exclude:['Холодок'],notes:['Мёд'],stage:'heart',
    q:'чай',brands:['Дом'],strengths:[2],intensity:75,sort:'name'})
  const flavors=[...[49,50,74,75,100].map(value=>flavor(value)),
    flavor(99,{strength:3}),flavor(99,{name:'Лимонад'}),flavor(99,{brand:'Сад'}),
    flavor(99,{notes:{finish:['Мёд']}}),flavor(99,{accords:[...flavor(99).accords,{name:'Холодок',intensity:99}]})]
  const links=[]
  const html=intensityPanel(flavors,state,s=>{links.push(s);return href(s)})
  assert.deepEqual(links,[0,50,75].map(intensity=>({...state,intensity})))
  assert.deepEqual([...html.matchAll(/<small>(\d+)<\/small>/g)].map(m=>Number(m[1])),[5,4,2])
  assert.match(html,/data-intensity="75"[^>]*aria-current="true"/)
  assert.match(html,/крепост/i)
  assert.match(html,/#fcc348/)
  const badge=intensityBadge(flavors[1],'МЕД')
  assert.match(badge,/Мёд/)
  assert.match(badge,/50%/)
  assert.match(badge,/#fcc348/)
  assert.doesNotMatch(badge,/99%/)
})

test('empty results keep the accord color and offer the full range',()=>{
  const html=intensityPanel([flavor(75)],{include:['Мёд'],q:'лимонад'},href)
  assert.match(html,/data-intensity="0"[^>]*aria-current="true"/)
  assert.equal(html.match(/<small>0<\/small>/g).length,3)
  assert.match(html,/#fcc348/)
})

test('long editorial labels wrap, threshold links work by keyboard and the badge shows a value out of 100',async t=>{
  const browser=await chromium.launch()
  t.after(()=>browser.close())
  const page=await browser.newPage()
  const name='Мёд & "<em>Сад</em>" '+'Ж'.repeat(90)
  const f=flavor(100,{accords:[{name,intensity:100,color:'#ffffff;background:red'}]})
  const state={include:[name],intensity:50}
  const panel=intensityPanel([f],state,href)
  const badge=intensityBadge(f,name)
  assert.doesNotMatch(panel+badge,/background:red/)
  const root='http://127.0.0.1/atlas/'
  const unexpected=[]
  await page.route('**/*',route=>{
    const url=route.request().url()
    if(url===root) return route.fulfill({contentType:'text/html',body:
      '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="main.css"><link rel="stylesheet" href="intensity.css">'+
      '<main class="wrap">'+panel+'<div class="cards"><article class="flavor">'+badge+'</article></div></main>'})
    const file=url.slice(root.length)
    if(url.startsWith(root) && /^(?:(?:main|intensity)\.css|onest-(?:latin|cyrillic)\.woff2)$/.test(file))
      return route.fulfill({path:path.join(atlas,file)})
    unexpected.push(url)
    return route.abort()
  })
  await page.goto(root)
  await page.evaluate(()=>document.fonts.ready)
  await expect(page.locator('em')).toHaveCount(0)
  await expect(page.locator('h2')).toContainText(name)
  await expect(page.locator('.intensity-badge')).toContainText(name)
  await expect(page.locator('.intensity-badge')).toContainText('100 из 100')
  await expect(page.getByRole('meter',{name:'Интенсивность · '+name})).toHaveAttribute('aria-valuenow','100')
  await expect(page.locator('a[aria-current="true"]')).toHaveCount(1)
  await expect(page.getByRole('link',{name:/Любая/})).toBeVisible()
  await expect(page.getByRole('link',{name:/От 50/})).toHaveAttribute('aria-current','true')
  for(const width of [320,375,720,980,1280]){
    await page.setViewportSize({width,height:720})
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
    assert.ok(await page.locator('a,.intensity-badge,h2').evaluateAll(nodes=>nodes.every(el=>el.scrollWidth<=el.clientWidth+1)))
    assert.ok(await page.locator('a').evaluateAll(nodes=>nodes.every(el=>el.offsetHeight>=44)))
  }
  await page.getByRole('link',{name:/От 75/}).press('Enter')
  assert.equal(page.url(),root+href({...state,intensity:75}))
  assert.deepEqual(unexpected,[])
})
