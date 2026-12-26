const {test, expect} = require('@playwright/test')
const {samples} = require('../atlas/samples.mjs')

test.use({serviceWorkers:'block'})

test('independent editions on one origin never attach a personal impression to a reused local id',async({page,context,baseURL})=>{
  const {art,...first}=samples[0]
  const cherry={...first,id:'local-1'}
  const editions={north:cherry,south:cherry}
  await context.route('https://telegram.org/**',r=>r.abort())
  // Serve two real copies of the shell from one origin, each with its own relative modules.
  await context.route(/\/(north|south)\//,async route=>{
    const [,site,file]=new URL(route.request().url()).pathname.match(/^\/(north|south)\/(.*)$/)
    if(file==='atlas/edition.json'){
      return route.fulfill({json:{format:'sloy-atlas',version:1,flavors:[editions[site]]}})
    }
    const response=await route.fetch({url:new URL(file||'index.html',baseURL).href})
    if(file && file!=='index.html') return route.fulfill({response})
    const body=(await response.text()).replace('<head>','<head><meta name="atlas-source" content="edition">')
    return route.fulfill({response,body})
  })

  const open=async(tab,path,flavor)=>{
    await tab.goto(path+'#flavor/local-1')
    await expect(tab.locator('.bio h1')).toHaveText(flavor.name)
  }
  const save=async(tab,body)=>{
    await tab.getByRole('button',{name:'Оценить',exact:true}).click()
    await tab.getByLabel('Личная заметка').fill(body)
    await tab.getByRole('button',{name:'Сохранить',exact:true}).click()
    await expect(tab.locator('.private-text')).toHaveText(body)
  }

  await open(page,'/north/',cherry)
  const other=await context.newPage()
  await open(other,'/north/index.html',cherry)
  await save(page,'Моя запись о вишне')
  await expect(other.locator('.private-text')).toHaveText('Моя запись о вишне')
  await open(other,'/south/',cherry)
  await expect(other.locator('.private-text')).toHaveCount(0)
  await save(other,'Другой выпуск')
  await open(other,'/north/',cherry)
  await expect(other.locator('.private-text')).toHaveText('Моя запись о вишне')

  editions.north={...cherry,name:'Грейпфрут'}
  await other.reload()
  await expect(other.locator('.bio h1')).toHaveText('Грейпфрут')
  await expect(other.locator('.private-text')).toHaveCount(0)
  await save(other,'Больше цитрусов')
  editions.north={...cherry,description:'Новое описание'}
  await other.reload()
  await expect(other.locator('.private-text')).toHaveText('Моя запись о вишне')
  await other.getByRole('button',{name:'Удалить впечатление'}).click()
  await other.getByRole('dialog').getByRole('button',{name:'Удалить',exact:true}).click()
  await expect(page.locator('.private-text')).toHaveCount(0)
  await open(page,'/south/',cherry)
  await expect(page.locator('.private-text')).toHaveText('Другой выпуск')
  // The text can render before the last image or font fetch completes.
  await context.unrouteAll({behavior:'wait'})
})
