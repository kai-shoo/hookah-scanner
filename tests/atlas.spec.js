const {test, expect} = require('@playwright/test')

test.beforeEach(async ({page}) => {
  await page.route('https://telegram.org/**', route => route.fulfill({body: ''}))
  await page.goto('/')
})

test('the first screen discovers flavors, includes and excludes accords and opens a pyramid', async ({page}) => {
  await expect(page.getByRole('heading', {name:'Cherry Tonic', exact:true})).toBeVisible()
  await page.getByRole('button', {name:'Фильтры',exact:true}).first().click()
  const filters = page.getByRole('dialog', {name:'Фильтры'})
  await filters.getByRole('button', {name:'Цитрусовый',exact:true}).click()
  await filters.getByRole('button', {name:'Исключить',exact:true}).click()
  await filters.getByRole('button', {name:'Холодок',exact:true}).click()
  await filters.getByRole('button', {name:/Показать/}).click()
  const rows = page.locator('[data-result]')
  await expect(rows.first()).toBeVisible()
  await expect(page.locator('[data-result="lime-ice"]')).toHaveCount(0)
  await page.locator('[data-result="pink-grapefruit"] a').first().click()
  await expect(page.getByRole('heading',{name:'Основные аккорды'})).toBeVisible()
  await expect(page.getByRole('heading',{name:'Пирамида вкуса'})).toBeVisible()
  await expect(page.getByText('Послевкусие',{exact:true})).toBeVisible()
  await page.goBack()
  await expect(page.locator('[data-result="pink-grapefruit"]')).toBeVisible()
  await expect(page.locator('[data-result="lime-ice"]')).toHaveCount(0)
})

test('the embedded reader accepts a valid package only from its own frame and returns to discovery', async ({page})=>{
  await page.getByRole('link',{name:'Сканер',exact:true}).click()
  const reader=page.frameLocator('#reader')
  const field=reader.getByLabel('Номер EAN-13 или GTIN-14')
  await expect(field).toBeVisible()
  await expect(reader.locator('#modes')).toBeHidden()
  await page.evaluate(()=>{
    const source=document.querySelector('#reader').contentWindow
    const data={kind:'atlas-scan',gtin:'02000000000015'}
    for(const override of [{source:window},{origin:'https://example.invalid'},{data:{...data,gtin:'02000000000016'}},{data:{...data,gtin:'https://example.invalid'}}])
      window.dispatchEvent(new MessageEvent('message',{source,origin:location.origin,data,...override}))
  })
  await expect(page).toHaveURL(/#scan$/)
  await field.fill('2000000000016')
  await field.press('Enter')
  await expect(field).toHaveAttribute('aria-invalid','true')
  await page.getByRole('button',{name:/Подставить пример/}).click()
  await expect(field).toHaveValue('2000000000015')
  await field.press('Enter')
  await expect(page).toHaveURL(/#flavor\/cherry-tonic$/)
  await expect(page.getByRole('heading',{name:'Cherry Tonic',exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Назад',exact:true}).click()
  await expect(page.locator('.hero')).toBeVisible()
})

test('real photo, non-product QR, an unknown GS1 code and standalone lookup',async ({page})=>{
  const QRCode=require('qrcode')
  const path=require('node:path')
  await page.goto('/#scan')
  const reader=page.frameLocator('#reader')
  await expect(page.locator('#reader')).toBeVisible()
  const file=reader.locator('input[type=file]')
  await file.setInputFiles({name:'qr.png',mimeType:'image/png',buffer:await QRCode.toBuffer('2000000000015',{width:464})})
  await expect(reader.locator('dialog pre')).toHaveText('2000000000015')
  await expect(page).toHaveURL(/#scan$/)
  await reader.getByRole('button',{name:'Закрыть',exact:true}).click()
  await file.setInputFiles(path.join(__dirname,'..','checks','fixtures','gs1.png'))
  await expect(page.getByRole('heading',{name:'Код не найден'})).toBeVisible()
  await expect(page).toHaveURL(/#package\/09506000134352$/)
  await page.goto('/scanner.html')
  await page.getByLabel('Номер EAN-13 или GTIN-14').fill('02000000000015')
  await page.getByRole('button',{name:'Ввести',exact:true}).click()
  await page.getByRole('link',{name:/Найти вкус по коду/}).click()
  await expect(page).toHaveURL(/#flavor\/cherry-tonic$/)
})

test.describe('embedded scanner startup',()=>{
  test.use({serviceWorkers:'block'})
  test('a slow scanner stays below its loading state until the controls accept files',async({page})=>{
    const gate=Promise.withResolvers()
    const blocked=Promise.withResolvers()
    await page.route(/\/app\.js\?v=\d+$/,async route=>{
      blocked.resolve()
      await gate.promise
      await route.continue()
    })
    await page.getByRole('link',{name:'Сканер',exact:true}).click()
    await blocked.promise
    try{
      await expect(page.getByText('Открываем сканер…')).toBeVisible({timeout:1500})
      await expect(page.locator('#reader')).toHaveAttribute('inert','')
      await expect(page.getByRole('button',{name:/Подставить пример/})).toBeDisabled()
    }finally{gate.resolve()}
    await expect(page.locator('#reader')).not.toHaveAttribute('inert','')
    await expect(page.getByText('Открываем сканер…')).toBeHidden()
    const reader=page.frameLocator('#reader')
    const QRCode=require('qrcode')
    await reader.locator('input[type=file]').setInputFiles({name:'qr.png',mimeType:'image/png',buffer:await QRCode.toBuffer('ready',{width:464})})
    await expect(reader.locator('dialog pre')).toHaveText('ready')
  })

  test('a failed reader script can be retried without leaving the screen',async({page})=>{
    await page.route(/\/app\.js\?v=\d+$/,route=>route.abort(),{times:1})
    await page.getByRole('link',{name:'Сканер',exact:true}).click()
    await page.getByRole('button',{name:'Повторить запуск'}).click({timeout:6000})
    await expect(page.getByRole('button',{name:/Подставить пример/})).toBeEnabled()
    await page.getByRole('button',{name:/Подставить пример/}).click()
    const reader=page.frameLocator('#reader')
    await expect(reader.getByLabel('Номер EAN-13 или GTIN-14')).toHaveValue('2000000000015')
  })
})
