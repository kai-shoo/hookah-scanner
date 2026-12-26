const {test, expect} = require('@playwright/test')
const {execFileSync} = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {createServer} = require('node:http')
const {once} = require('node:events')
const {samples} = require('../atlas/samples.mjs')

test('a curated static edition installs under a prefix and reopens offline without any demo or admin data',async({page,context})=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sloy-static-'))
  const destination=path.join(dir,'site')
  const source=path.join(dir,'selection.json')
  const flavors=samples.slice(0,2).map(({art,...fields})=>({...fields,id:'local-'+(art+1)}))
  flavors[1].featuredSlot=1
  flavors[1].name='Редакторский вкус'
  const mixes=[{id:'mix-19',title:'Пример редакции',parts:flavors.map(({id},i)=>({id,percent:i?30:70}))}]
  fs.writeFileSync(source,JSON.stringify({format:'sloy-atlas',version:1,flavors,mixes}))
  const types={html:'text/html; charset=utf-8',js:'text/javascript',mjs:'text/javascript',css:'text/css',
    woff2:'font/woff2',png:'image/png',svg:'image/svg+xml',webp:'image/webp',json:'application/json',webmanifest:'application/manifest+json'}
  const requests=[]
  const allowed=new Set()
  const server=createServer((req,res)=>{
    const file=req.url.slice(6)||'index.html'
    requests.push(file)
    if(!allowed.has(file)){res.writeHead(404);res.end();return}
    const type=types[path.extname(file).slice(1)]||'application/octet-stream'
    let content=fs.readFileSync(path.join(destination,file))
    if(file==='index.html') content=content.toString().replace(/<script src="https:\/\/telegram\.org[^>]+><\/script>/,'')
    res.writeHead(200,{'content-type':type})
    res.end(content)
  })
  try {
    execFileSync(process.execPath,['scripts/edition.mjs',source,destination])
    const list=JSON.parse(fs.readFileSync(path.join(destination,'atlas/files.json')))
    for(const name of Object.values(list).flat()) allowed.add(name)
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    const url='http://127.0.0.1:'+server.address().port+'/site/'
    await page.goto(url)
    await expect(page.locator('.hero h1')).toHaveText('Редакторский вкус')
    await expect(page.getByText('Демонстрационные данные')).toHaveCount(0)
    await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true)
    await context.setOffline(true)
    await page.goto(url+'#catalog')
    await page.reload()
    await expect(page.locator('[data-result]')).toHaveCount(2)
    await page.getByRole('link',{name:/Редакторский вкус/}).click()
    await expect(page.getByRole('heading',{name:'Основные аккорды'})).toBeVisible()
    await expect(page.locator('#reviews')).toHaveCount(0)
    await page.getByRole('link',{name:/Пример редакции/}).click()
    await expect(page.locator('.mix-story h1')).toHaveText('Пример редакции')
    await page.getByRole('button',{name:'Изменить состав'}).click()
    await expect(page.locator('[data-swap]')).toHaveCount(2)
    await expect(page.locator('[data-swap]:enabled')).toHaveCount(0)
    await expect(page.locator('.mix-add')).toBeHidden()
    await page.getByRole('button',{name:'Поровну'}).click()
    await page.getByRole('button',{name:'Сохранить микс'}).click()
    await page.getByLabel('Название',{exact:true}).fill('Версия без сети')
    await page.getByRole('button',{name:'Сохранить',exact:true}).click()
    await page.reload()
    await expect(page.locator('.mix-story h1')).toHaveText('Версия без сети')
    await expect(page.locator('.mix-readonly')).toHaveText(['50%','50%'])
    expect(requests).toContain('atlas/edition.json')
    expect(requests).not.toContain('atlas/samples.mjs')
    expect(requests).not.toContain('ratings')
    expect(requests).not.toContain('recent')
    expect(requests).not.toContain('data.json')
  }finally{
    server.close()
    server.closeAllConnections()
    fs.rmSync(dir,{recursive:true,force:true})
  }
})
