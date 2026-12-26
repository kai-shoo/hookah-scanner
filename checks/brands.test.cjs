const {test}=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path')
const {chromium,expect}=require('@playwright/test')

const atlas=path.resolve(process.env.SCAN_DIST || path.join(__dirname,'..'),'atlas')
const {samples}=require(path.join(atlas,'samples.mjs'))
const {art}=require(path.join(atlas,'ui.mjs'))
const {brandDirectory,brandContext}=require(path.join(atlas,'brands.mjs'))

function directory(flavors=samples,options={}){
  const links=[]
  const html=brandDirectory(flavors,options,state=>{
    links.push(state)
    return '#catalog?'+new URLSearchParams(state)
  })
  return {html,links,brands:links.filter(s=>!s.line).map(s=>s.brands[0])}
}

test('browse an alphabetical directory with exact brand and line links, including shared line names',()=>{
  const {html,links,brands}=directory()
  assert.deepEqual(brands,['DIP','LOOM','MORO','NOMA','SONA'])
  assert.deepEqual(links.filter(s=>s.brands[0]==='MORO'),[
    {brands:['MORO']},{brands:['MORO'],line:'Fresh'},{brands:['MORO'],line:'Original'}
  ])
  assert.deepEqual(links.filter(s=>s.line==='Fresh').map(s=>s.brands[0]),['MORO','NOMA'])
  assert.match(html,/5 брендов/)
  assert.match(html,/4 вкуса · 2 линейки/)
  assert.match(html,/atlas\/cherry.webp/)
  assert.doesNotMatch(html,/data-action="more"/)
})

test('normalize only search terms and match words within one brand and one product line',()=>{
  const flavors=[['Лён','Лёгкая'],['Лен','Легкая'],['Лён','Легкая'],['Лён','Ночь'],['Другой','Лёгкая']]
    .map(([brand,line],i)=>({...samples[i],brand,line}))
  const find=q=>directory(flavors,{q})
  const {brands,links,html}=find(' ЛЕГ    лён ')
  assert.deepEqual(brands.sort(),['Лен','Лён'])
  assert.deepEqual(links.filter(s=>s.brands[0]==='Лён' && s.line).map(s=>s.line).sort(),['Легкая','Лёгкая'])
  assert.match(html,/href="#brands"/)
  assert.deepEqual(find('НОЧЬ лег').brands,[])
  assert.deepEqual(find('Cherry Tonic').brands,[])
  assert.match(find('ничего').html,/href="#brands"/)
})

test('a search by line previews a matching flavor and labels totals for the whole brand',()=>{
  const {html,links}=directory(samples,{q:'fresh moro'})
  assert.deepEqual(links,[{brands:['MORO']},{brands:['MORO'],line:'Fresh'}])
  assert.ok(html.includes(art(samples.find(f=>f.id==='mint-frost'))))
  assert.match(html,/Всего 4 вкуса · 2 линейки/)
})

test('page through distinct brands after search, and skip missing labels without dropping ungrouped flavors',()=>{
  const flavors=Array.from({length:27},(_,i)=>({...samples[1],id:'f'+i,brand:'Дом '+(27-i),line:''}))
  flavors.push({...samples[0],brand:'Дом 1',line:null},{...samples[1],brand:'Дом 1',line:'   '},
    {...samples[0],brand:' '},{...samples[1],brand:'Другой'})
  const {html,brands,links}=directory(flavors,{q:'дом',limit:24})
  assert.equal(links.length,24)
  assert.equal(brands[0],'Дом 1')
  assert.equal(brands.at(-1),'Дом 24')
  assert.match(html,/3 вкуса/)
  assert.match(html,/data-action="more"[^>]*>Показать ещё 3/)
  const all=directory(flavors,{limit:48})
  assert.equal(all.brands.length,28)
  assert.doesNotMatch(all.html,/data-action="more"/)
  assert.equal(brandContext(flavors,{brands:['Дом 1']},()=>''),'')
  assert.deepEqual(directory([]).links,[])
})

test('the line switcher keeps other filters, shows full totals and never mixes brands',()=>{
  const links=[]
  const context=state=>brandContext(samples,state,next=>{
    links.push(next)
    return '#catalog?'+new URLSearchParams(next)
  })
  for(const brands of [[],['NOMA','MORO'],['Unknown']]) assert.equal(context({brands}),'')
  const state=Object.freeze({brands:['MORO'],line:'Fresh',q:'чай',notes:['Мята'],stage:'finish',sort:'strength'})
  const html=context(state)
  assert.deepEqual(links,['','Fresh','Original'].map(line=>({...state,line})))
  assert.match(html,/без учёта .*фильтров/i)
  assert.match(html,/data-line="Fresh"[^>]*aria-current="true"/)
  assert.match(html,/Original[^<]*<small>3<\/small>/)
  assert.doesNotMatch(context({brands:['MORO'],line:''}),/без учёта .*фильтров/i)
})

test('brand and line links wrap at 320px, work from a keyboard and treat editorial labels as text',async t=>{
  const browser=await chromium.launch()
  t.after(()=>browser.close())
  const page=await browser.newPage()
  const root='http://127.0.0.1/demo/'
  const brand='Дом & "<em>Ёж</em>" '+ 'Ж'.repeat(90)
  const line='A&B = <i>№1</i> '+ 'Й'.repeat(110)
  const flavors=[...samples,{...samples[1],id:'first',brand,line}]
  const context=brandContext(flavors,{brands:[brand],line},s=>'#catalog?'+new URLSearchParams(s))
  const unexpected=[]
  await page.route('**/*',route=>{
    const url=route.request().url()
    if(url===root) return route.fulfill({contentType:'text/html',body:
      '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="atlas/main.css"><link rel="stylesheet" href="atlas/brands.css">'+
      '<main id="content" class="wrap">'+directory(flavors).html+context+'</main>'})
    const file=url.slice((root+'atlas/').length)
    if(url.startsWith(root+'atlas/') && /^(?:(?:main|brands)\.css|onest-(?:latin|cyrillic)\.woff2|(?:cherry|tins2?|notes|rare)\.webp)$/.test(file))
      return route.fulfill({path:path.join(atlas,file)})
    unexpected.push(url)
    return route.abort()
  })
  await page.goto(root)
  await page.evaluate(()=>document.fonts.ready)
  await expect(page.getByRole('heading',{level:1})).toHaveText('Бренды')
  await expect(page.getByRole('button',{name:'Назад'})).toHaveAttribute('data-action','back')
  await expect(page.locator('em,i')).toHaveCount(0)
  const maker=page.locator('[data-maker]').filter({hasText:brand})
  const match=page.locator('article [data-line]').filter({hasText:line})
  await expect(maker).toHaveAttribute('data-maker',brand)
  await expect(match).toHaveAttribute('data-line',line)
  for(const width of [320,375,720,980,1280]){
    await page.setViewportSize({width,height:720})
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
    assert.ok(await page.locator('a').evaluateAll(nodes=>nodes.every(a=>a.scrollWidth<=a.clientWidth+1)))
  }
  await match.press('Enter')
  assert.equal(page.url(),root+'#catalog?'+new URLSearchParams({brands:brand,line}))
  await maker.press('Enter')
  assert.equal(page.url(),root+'#catalog?'+new URLSearchParams({brands:brand}))
  assert.deepEqual(unexpected,[])
})
