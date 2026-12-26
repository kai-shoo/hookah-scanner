const {test, expect} = require('@playwright/test')
const {samples} = require('../atlas/samples.mjs')

test.use({serviceWorkers:'block',hasTouch:true})

test('Telegram side insets keep both carousel buttons and favorite independently tappable',async({page})=>{
  await page.route('https://telegram.org/**',r=>r.fulfill({contentType:'text/javascript',body:`
    window.Telegram={WebApp:{
      platform:'ios',safeAreaInset:{left:35},
      onEvent(name,fn){if(name==='safeAreaChanged') window.safeAreaChanged=fn}
    }}
  `}))
  await page.goto('/')
  const hero=page.locator('.hero')
  await expect(hero).toBeVisible()
  await page.evaluate(()=>document.fonts.ready)
  for(const width of [320,360,390,1280]){
    await page.setViewportSize({width,height:844})
    for(const left of [35,0]){
      await page.evaluate(inset=>{
        window.Telegram.WebApp.safeAreaInset.left=inset
        window.safeAreaChanged()
      },left)
      const gap=await hero.evaluate(el=>el.querySelector('.switcher').getBoundingClientRect().left
        -el.querySelector('.actions').getBoundingClientRect().right)
      expect(gap,`${width}px, left inset ${left}px`).toBeGreaterThan(0)
    }
  }
  await page.setViewportSize({width:320,height:568})
  await page.evaluate(()=>{
    window.Telegram.WebApp.safeAreaInset.left=35
    window.safeAreaChanged()
  })
  const title=hero.locator('h1'),first=await title.innerText()
  await hero.getByRole('button',{name:'Предыдущий вкус'}).tap()
  await expect(title).not.toHaveText(first)
  await hero.getByRole('button',{name:'Следующий вкус'}).tap()
  await expect(title).toHaveText(first)
  await hero.locator('.favorite').tap()
  await expect(hero.locator('.favorite')).toHaveAttribute('aria-pressed','true')
})

test('long editorial lines wrap within the flavor page without crushing the brand',async({page})=>{
  await page.route('https://telegram.org/**',r=>r.abort())
  const flavors=[samples[0].brand,'НеповторимыйВосточныйАроматСамоцветов'].map((brand,i)=>({
    ...samples[i],brand,line:'SuperNovaXperienceNewEditionSpecials2026'
  }))
  await page.route('**/atlas/samples.mjs',r=>r.fulfill({
    contentType:'text/javascript',body:'export const samples='+JSON.stringify(flavors)
  }))
  for(const flavor of flavors){
    await page.goto('/#flavor/'+flavor.id)
    const maker=page.locator('.bio-line .maker')
    await expect(maker).toHaveText(flavor.brand)
    await page.evaluate(()=>document.fonts.ready)
    for(const width of [320,360,390,1280]){
      await page.setViewportSize({width,height:844})
      const layout=await maker.evaluate(el=>{
        const bio=el.closest('.bio'),page=document.querySelector('#content')
        return {
          overflow:document.documentElement.scrollWidth-innerWidth,
          right:bio.getBoundingClientRect().right-page.getBoundingClientRect().right,
          lines:el.offsetHeight/parseFloat(getComputedStyle(el).lineHeight)
        }
      })
      expect(layout.overflow).toBe(0)
      expect(layout.right).toBeLessThanOrEqual(0)
      expect(layout.lines).toBeLessThan(flavor.brand.length<10?2:5)
    }
  }
})
