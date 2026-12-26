import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {once} from 'node:events'
import fs from 'node:fs'
import {createServer} from 'node:http'
import {createRequire} from 'node:module'
import os from 'node:os'
import path from 'node:path'
import {parseArgs} from 'node:util'

const require = createRequire(import.meta.url)
const QRCode = require('qrcode')
const readers = ['Medium','ZXing','Very High','Turbo 8']
const variants = {
  clean: {},
  rotated: {degrees: 33},
  lowContrast: {black: 116, white: 139},
  small: {frame: [2400,1600], width: 96},
  dark: {black: 4, white: 38},
  inverted: {black: 255, white: 0},
  blurred: {sigma: 5},
}

const eanWidths = [96,112,128,144,160,192,224,256,320,384,512]
const repeats = 3

async function sources(){
  const qr = 'hookah-scanner-test-42'
  return [
    {id:'qr',format:'QR',text:qr,png:await QRCode.toBuffer(qr,{width:512})},
    {id:'ean13',format:'EAN-13',text:'4006381333931'},
    {id:'gs1',format:'Data Matrix',text:'010950600013435221TEST42'},
    {id:'text-90',format:'Data Matrix',text:'Hookah Scan 42'},
  ].map(source=>({
    ...source,
    png:source.png ?? fs.readFileSync('checks/fixtures/'+source.id+'.png')
  }))
}

// Executed in the browser so resizing, rotation and blur use the recorded Chromium build.
async function render({png,degrees=0,frame,width,padding,black=0,white=255,sigma=0}){
  const image = new Image()
  if(png){
    image.src='data:image/png;base64,'+png
    await image.decode()
  }
  const canvas = document.createElement('canvas')
  const side = Math.ceil(Math.hypot(image.width,image.height))
  canvas.width = frame?.[0] ?? (degrees ? side : image.width)
  canvas.height = frame?.[1] ?? (degrees ? side : image.height)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0,0,canvas.width,canvas.height)
  let crop
  if(png){
    const w = width ?? image.width
    const h = Math.round(image.height*w/image.width)
    ctx.translate(Math.floor(canvas.width/2),Math.floor(canvas.height/2))
    ctx.rotate(degrees*Math.PI/180)
    ctx.imageSmoothingQuality='high'
    if(sigma) ctx.filter='blur('+sigma+'px)'
    ctx.drawImage(image,-Math.floor(w/2),-Math.floor(h/2),w,h)
    if(black!==0 || white!==255){
      const pixels = ctx.getImageData(0,0,canvas.width,canvas.height)
      const data = pixels.data
      for(let i=0;i<data.length;i+=4){
        data[i]=data[i+1]=data[i+2]=black+(white-black)*data[i]/255
      }
      ctx.putImageData(pixels,0,0)
    }
    if(padding!==undefined){
      // Copy the already rasterized frame pixels, including a white margin.
      const x = Math.floor(canvas.width/2)-Math.floor(w/2)-padding
      const y = Math.floor(canvas.height/2)-Math.floor(h/2)-padding
      const pixels = ctx.getImageData(x,y,w+2*padding,h+2*padding)
      const tile = document.createElement('canvas')
      tile.width = pixels.width
      tile.height = pixels.height
      tile.getContext('2d').putImageData(pixels,0,0)
      crop = {x,y,width:tile.width,height:tile.height,data:tile.toDataURL().split(',')[1]}
    }
  }
  return {width:canvas.width,height:canvas.height,data:canvas.toDataURL().split(',')[1],crop}
}

function outcome(expected,result){
  if(result.error) return 'error'
  if(!result.format) return expected ? 'miss' : 'rejected'
  if(!expected) return 'falsePositive'
  return expected.format===result.format && expected.text===result.text ? 'correct' : 'wrong'
}

function parseReport(report,hit,expected,compare){
  const lines = report.split('\n')
  const abstained = lines[0]==='EAN-13 не подтверждён. Переснимите крупнее или проверьте вручную.'
  if(abstained) lines.shift()
  const different = lines.at(-1)==='Результаты различаются. Проверьте код.'
  const runs = []
  const invalid = ()=>{ throw Error('Unexpected scanner report: '+report) }
  if(abstained && (compare || hit || different)) invalid()
  let votes = 0
  for(const name of compare ? readers : readers.slice(0,3)){
    const [label,format,time,...extra] = lines.shift()?.split(' · ') ?? []
    if(name!==label || extra.length) invalid()
    if(format==='недоступен' && time===undefined){
      runs.push({name,error:true,ms:null,outcome:'error'})
      continue
    }
    if(!/^\d+ мс$/.test(time)) invalid()
    const run = {name,ms:parseInt(time,10)}
    if(format!=='не найдено'){
      // All benchmark payloads are single-line. On disagreement the report
      // gives each reader's text immediately below its timing.
      run.format=format
      votes++
      if(!abstained){
        run.text=different ? lines.shift() : hit?.text
        if(!run.text || (!compare && format!==hit.format)) invalid()
      }
    }
    // On refusal the scanner withholds candidate texts, even for conflicting votes.
    runs.push({...run,outcome:abstained && run.format ? 'unknown' : outcome(expected,run)})
    if(!compare && !abstained && run.format && (format!=='EAN-13' || votes===2)) break
  }
  const first = runs.find(run=>run.format)
  const confirmed = !compare && hit?.format==='EAN-13'
  if(abstained){
    if(first?.format!=='EAN-13') invalid()
  } else {
    if(Boolean(first)!==Boolean(hit) || first?.format!==hit?.format || first?.text!==hit?.text) invalid()
    if(confirmed && votes!==2) invalid()
  }
  if(hit && !/^От выбора фото до первого результата · \d+ мс$/.test(lines.shift())) invalid()
  if(different && (!compare || !runs.some(r=>r.format && (r.text!==hit.text || r.format!==hit.format)))) invalid()
  if(lines.length!==Number(different)) invalid()
  if(compare) return {runs,different}
  const failed = runs.some(run=>run.error)
  return {
    runs,hit,confirmed,abstained,conflict:abstained && votes>1,
    outcome:outcome(expected,hit ?? {error:failed}),
    ms:failed ? null : runs.reduce((sum,run)=>sum+run.ms,0)
  }
}

async function scan(page,photo,expected,compare){
  const name = compare ? 'Сравнить' : 'Авто'
  await page.getByRole('button',{name,exact:true}).click()
  await page.locator('input[type=file]').setInputFiles(photo)
  await page.waitForFunction(()=>document.querySelector('dialog').open ||
    /^(Medium · |Не удалось|EAN-13 не подтверждён)/.test(document.querySelector('#status').textContent))
  const {hit,report} = await page.evaluate(()=>{
    const text = selector=>document.querySelector(selector).textContent
    const hit = document.querySelector('dialog').open ?
      {format:text('#result-title'),text:text('dialog pre')} : null
    return {hit,report:text(hit ? '#report' : '#status')}
  })
  if(hit) await page.locator('#close').click()
  return parseReport(report,hit,expected,compare)
}

function summarize(cases,select){
  const results = cases.map(select)
  const counts = {correct:0,wrong:0,miss:0,error:0,rejected:0,falsePositive:0}
  for(const result of results) counts[result.outcome]++
  const positives = cases.filter(item=>item.expected).length
  const times = results.map(r=>r.ms).filter(Number.isFinite).sort((a,b)=>a-b)
  const percentile = p=>times[Math.ceil(times.length*p)-1] ?? null
  return {...counts,positives,accuracy:counts.correct/positives,
    timed:times.length,p50Ms:percentile(.5),p95Ms:percentile(.95)}
}

async function scanCase(page,id,variant,{width,height,data},expected,buffer=Buffer.from(data,'base64')){
  const photo = {name:id+'.png',mimeType:'image/png',buffer}
  const compare = await scan(page,photo,expected,true)
  const auto = await scan(page,photo,expected,false)
  return {id,variant,width,height,sha256:createHash('sha256').update(buffer).digest('hex'),
    expected,compare,auto}
}

function firstStableWidth(cases,select){
  let stable = null
  for(const width of eanWidths.toReversed()){
    const trials = cases.filter(item=>item.eanWidth===width)
    if(trials.length!==repeats || !trials.every(item=>select(item).outcome==='correct')) break
    stable = width
  }
  return stable
}

function metricsFor(cases,withWidths=false){
  const stats = select=>{
    const summary = summarize(cases,select)
    if(withWidths) summary.firstStableWidthPx = firstStableWidth(cases,select)
    return summary
  }
  const auto = stats(item=>item.auto)
  auto.confirmed = cases.filter(item=>item.auto.confirmed).length
  auto.abstained = cases.filter(item=>item.auto.abstained).length
  auto.conflict = cases.filter(item=>item.auto.conflict).length
  const metrics = {auto}
  for(const [index,name] of readers.entries()){
    metrics[name]=stats(item=>item.compare.runs[index])
  }
  return metrics
}

async function measureWidths(page,source){
  const frame = variants.small.frame
  const padding = 8
  const expected = {format:source.format,text:source.text}
  const cases = []
  for(const eanWidth of eanWidths){
    const full = await page.evaluate(render,{png:source.png.toString('base64'),frame,width:eanWidth,padding})
    const {x,y,...crop} = full.crop
    for(let trial=1;trial<=repeats;trial++){
      for(const [variant,image] of Object.entries({full,crop})){
        const id = 'ean13-'+eanWidth+'-'+variant+'-'+trial
        const result = await scanCase(page,id,variant,image,expected)
        cases.push({...result,eanWidth,trial,x:variant==='crop'?x:0,y:variant==='crop'?y:0})
      }
    }
  }
  const metrics = {}
  for(const variant of ['full','crop']){
    const blank = await page.evaluate(render,{frame:variant==='full'?frame:[640,480]})
    cases.push(await scanCase(page,'blank-'+variant,variant,blank,null))
    metrics[variant] = metricsFor(cases.filter(item=>item.variant===variant),true)
  }
  return {
    eanWidths,frame,padding,repeats,
    firstStableWidthRule:'All repeats correct at this and every larger tested width for this single fixture only.',
    cases,metrics
  }
}

async function measure(page,widths){
  const inputs = await sources()
  const warmup = {name:'warmup.png',mimeType:'image/png',buffer:inputs[0].png}
  for(const compare of [true,false]){
    await scan(page,warmup,inputs[0],compare)
  }
  if(widths) return measureWidths(page,inputs.find(source=>source.id==='ean13'))
  const cases = []
  for(const source of [...inputs,null]){
    const expected = source && {format:source.format,text:source.text}
    for(const [variant,options] of Object.entries(source ? variants : {blank:{frame:[640,480]}})){
      const id = source ? source.id+'-'+variant : variant
      const image = await page.evaluate(render,{png:source?.png.toString('base64'),...options})
      cases.push(await scanCase(page,id,variant,image,expected,variant==='clean' ? source.png : undefined))
    }
  }
  return {variants,cases,metrics:metricsFor(cases)}
}

function selfTest(){
  const expected = {format:'QR',text:'0123'}
  const wrong = {format:'QR',text:'123'}
  const timing = 'От выбора фото до первого результата · 100 мс'
  const report = [
    'Medium · QR · 0 мс','123',
    'ZXing · Data Matrix · 1 мс','0123',
    'Very High · QR · 2 мс','0123',
    'Turbo 8 · недоступен',timing,'Результаты различаются. Проверьте код.'
  ].join('\n')
  const comparison = parseReport(report,wrong,expected,true)
  assert.deepEqual(comparison.runs.map(run=>run.outcome),['wrong','wrong','correct','error'])
  const auto = (hit,target)=>parseReport('Medium · не найдено · 2 мс\nZXing · QR · 3 мс\n'+timing,hit,target,false)
  assert.equal(auto(wrong,expected).outcome,'wrong')
  assert.equal(auto(expected,null).outcome,'falsePositive')
  assert.equal(auto(expected,expected).ms,5)
  const misses = readers.slice(0,3).map(name=>name+' · не найдено · 0 мс').join('\n')
  assert.equal(parseReport(misses,null,null,false).outcome,'rejected')
  assert.equal(parseReport(misses,null,expected,false).outcome,'miss')
  assert.equal(parseReport(misses.replace('не найдено · 0 мс','недоступен'),null,null,false).outcome,'error')
  assert.throws(()=>parseReport('Medium · QR',wrong,expected,false))
  const ean = {format:'EAN-13',text:'4006381333931'}
  const pair = 'Medium · EAN-13 · 2 мс\nZXing · EAN-13 · 3 мс'
  const third = '\nVery High · EAN-13 · 4 мс'
  const retry = 'EAN-13 не подтверждён. Переснимите крупнее или проверьте вручную.\n'
  const accepted = parseReport(pair+'\n'+timing,ean,ean,false)
  assert.equal(accepted.ms,5)
  assert.equal(accepted.outcome,'correct')
  assert.equal(accepted.confirmed,true)
  const conflict = parseReport(retry+pair+third,null,ean,false)
  assert.equal(conflict.hit,null)
  assert.equal(conflict.outcome,'miss')
  assert.equal(conflict.abstained,true)
  assert.equal(conflict.ms,9)
  assert.deepEqual(conflict.runs.map(r=>r.outcome),['unknown','unknown','unknown'])
  const single = retry+misses.replace('не найдено','EAN-13')
  assert.equal(parseReport(single,null,null,false).outcome,'rejected')
  const lone = parseReport(single,null,ean,false)
  assert.equal(lone.abstained,true)
  assert.equal(lone.conflict,false)
  const unavailable = parseReport(single.replace('не найдено · 0 мс','недоступен'),null,ean,false)
  assert.equal(unavailable.abstained,true)
  assert.equal(unavailable.outcome,'error')
  assert.equal(unavailable.ms,null)
  const fallback = pair.replace('EAN-13 · 3 мс','недоступен')+third
  assert.equal(parseReport(fallback+'\n'+timing,ean,ean,false).ms,null)
  assert.equal(parseReport(pair+'\n'+timing,ean,expected,false).outcome,'wrong')
  assert.throws(()=>parseReport(retry+misses,null,ean,false))
  assert.throws(()=>parseReport(retry+pair,null,ean,false))
  assert.throws(()=>parseReport(pair.split('\n')[0]+'\n'+timing,ean,ean,false))
  assert.throws(()=>parseReport(pair+third+'\n'+timing,ean,ean,false))
  const eanReport = [
    'Medium · EAN-13 · 2 мс','7006521333231',
    'ZXing · EAN-13 · 3 мс',ean.text,
    'Very High · EAN-13 · 4 мс',ean.text,
    'Turbo 8 · не найдено · 0 мс',timing,'Результаты различаются. Проверьте код.'
  ].join('\n')
  const compare = parseReport(eanReport,{format:ean.format,text:'7006521333231'},ean,true)
  assert.deepEqual(compare.runs.map(r=>r.outcome),['wrong','correct','correct','miss'])
  const mixed = [accepted,conflict].map(auto=>({expected:ean,auto,compare}))
  assert.equal(metricsFor(mixed).auto.conflict,1)
  const {confirmed,abstained,wrong:errors,accuracy} = metricsFor(mixed).auto
  assert.deepEqual([confirmed,abstained,errors,accuracy],[1,1,0,.5])
  const trials = eanWidths.flatMap(eanWidth=>Array.from({length:repeats},()=>({eanWidth,outcome:'correct'})))
  const stable = ()=>firstStableWidth(trials,item=>item)
  assert.equal(stable(),96)
  trials.find(item=>item.eanWidth===160).outcome='wrong'
  assert.equal(stable(),192)
  trials.at(-1).outcome='miss'
  assert.equal(stable(),null)
  trials.pop()
  assert.equal(stable(),null)
  console.log('Report checks passed')
}

function previewServer(dist){
  const types = {'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.wasm':'application/wasm'}
  const files = new Map()
  for(const file of fs.readdirSync(dist,{recursive:true})){
    const type = types[path.extname(file)]
    if(type) files.set('/'+file.split(path.sep).join('/'),{type,body:fs.readFileSync(path.join(dist,file))})
  }
  return createServer((req,res)=>{
    const file = files.get(req.url==='/' ? '/index.html' : req.url.split('?')[0])
    if(!file) return res.writeHead(404).end()
    res.writeHead(200,{'Content-Type':file.type}).end(file.body)
  })
}

function buildPreview(){
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'hookah-measure-'))
  try {
    const SCAN_DIST = path.join(tmp,'preview')
    const preview = execFileSync(process.execPath,['scripts/preview.mjs',SCAN_DIST],{encoding:'utf8'})
    const [,commit,state] = /^Preview ([a-f0-9]+) \((clean|dirty)\)/.exec(preview)
    const readme = fs.readFileSync('README.md','utf8')
    const versions = {
      tapirscan:/TapirScan (\d+\.\d+\.\d+)/.exec(readme)[1],
      zxingWasm:/zxing-wasm (\d+\.\d+\.\d+)/.exec(readme)[1],
      playwright:require('playwright/package.json').version,
      qrcode:require('qrcode/package.json').version,
      node:process.version
    }
    return {server:previewServer(SCAN_DIST),commit,state,versions}
  } finally {
    fs.rmSync(tmp,{recursive:true,force:true})
  }
}

async function main(){
  const {values,positionals} = parseArgs({
    options:{'ean-widths':{type:'boolean'},'self-test':{type:'boolean'}},
    allowPositionals:true
  })
  const widths = values['ean-widths']
  if(values['self-test'] && !widths && !positionals.length) return selfTest()
  const [output] = positionals
  if(!output || positionals.length!==1 || values['self-test']){
    throw Error('Usage: node scripts/measure-scans.mjs [--ean-widths] <new-report.json> | --self-test')
  }
  const {server,commit,state,versions} = buildPreview()
  // A failed launch can leave a profile and artifacts before we get a
  // browser handle. Keep Playwright's temporary files private to this CLI.
  const previous = process.env.TMPDIR
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'hookah-browser-'))
  let browser
  try {
    process.env.TMPDIR = root
    const {chromium} = require('playwright')
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    const baseURL = 'http://127.0.0.1:'+server.address().port
    browser = await chromium.launch({args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
    versions.chromium=browser.version()
    const page = await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:844}})
    page.setDefaultTimeout(30000)
    await page.context().route('**/*',route=>
      new URL(route.request().url()).origin===baseURL ? route.continue() : route.abort())
    await page.goto(baseURL + '/scanner.html')
    const report = {commit,state,versions,...await measure(page,widths)}
    fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'})
    if(widths){
      for(const [name,metrics] of Object.entries(report.metrics)){
        console.log(name)
        console.table(metrics)
      }
    } else console.table(report.metrics)
  } finally {
    server.close()
    server.closeAllConnections()
    try {
      await browser?.close()
    } finally {
      if(previous===undefined) delete process.env.TMPDIR
      else process.env.TMPDIR = previous
      fs.rmSync(root,{recursive:true,force:true})
    }
  }
}

await main()
