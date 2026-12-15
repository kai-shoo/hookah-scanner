const $ = selector => document.querySelector(selector)
const video = $('video'), statusLine = $('#status'), dialog = $('dialog')
const file = $('input'), start = $('#start')
const canvas = document.createElement('canvas')
const context = canvas.getContext('2d', {willReadFrequently:true})
const key = 'hookah-scan:v1'
let records = [], session = 0, active = false
try { records = JSON.parse(localStorage.getItem(key) || '[]') } catch {}
function initTelegram(){
  const app = window.Telegram?.WebApp
  app?.ready()
  app?.expand()
}
if(window.Telegram) initTelegram()
else $('script[src*="telegram"]').addEventListener('load',initTelegram)

for(let x=45,i=0; x<235; i++){
  const w = [3,2,6,2,4,7,2,2,4][i%9]
  const bar = document.createElementNS('http://www.w3.org/2000/svg','path')
  bar.setAttribute('d', 'M'+x+' 39V133')
  bar.setAttribute('stroke-width',w)
  $('#bars').append(bar)
  x+=w+3+(i%3)
}

function show(record,report=''){
  $('#report').textContent=report
  $('dialog h2').textContent = record.type
  $('pre').textContent = record.text
  $('#copy').textContent = 'Скопировать'
  $('#copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(record.text)
      $('#copy').textContent = 'Скопировано'
    } catch { $('#copy').textContent = 'Выделите текст вручную' }
  }
  dialog.showModal()
}
$('#close').onclick = () => dialog.close()
function render(){
  const list = $('#items')
  list.replaceChildren()
  $('#clear').hidden = !records.length
  if(!records.length) list.appendChild(document.createElement('p')).textContent = 'Здесь появятся отсканированные коды'
  for(const record of records){
    const row = list.appendChild(document.createElement('button'))
    row.textContent = record.type
    row.appendChild(document.createElement('span')).textContent = record.text
    row.append('›')
    row.onclick = () => { stop(); show(record) }
  }
}
function save(){
  try { localStorage.setItem(key,JSON.stringify(records)) } catch {}
  render()
}
$('#clear').onclick = () => { records=[]; save() }
render()

ZXingWASM.prepareZXingModule({overrides:{locateFile:()=>new URL('vendor/zxing_reader.wasm',location.href).href}})
const formats = ['QRCode','EAN13','DataMatrix']
const modes = document.querySelectorAll('#modes button')
let mode = 'Авто', tapir
for(const button of modes) button.onclick = () => {
  stop()
  mode = button.textContent
  for(const item of modes) item.setAttribute('aria-pressed',String(item===button))
  if(mode==='Сравнить') statusLine.textContent='Оба сканера получат один и тот же кадр'
}

async function decode(name,image){
  const begin = performance.now()
  try {
    let results
    if(name==='ZXing'){
      results = await ZXingWASM.readBarcodes(image,{formats,maxNumberOfSymbols:1,textMode:'Plain'})
    } else {
      if(!tapir){
        const {Scanner} = await import('./vendor/tapirscan/dist/browser-medium.js')
        tapir ??= new Scanner({formats})
      }
      results = (await tapir.scan(image,{stopAfterFirst:true})).barcodes
    }
    const result = results[0]
    const ms = Math.round(performance.now()-begin)
    const type = result && (({EAN13:'EAN-13',DataMatrix:'Data Matrix'})[result.format] || 'QR')
    return {name,ms,type,text:result?.text}
  } catch(error){
    console.warn(name,error)
    return {name,error:true}
  }
}

async function scan(image,id){
  const runs = [await decode(mode==='TapirScan'?'TapirScan':'ZXing',image)]
  if(id!==session) return true
  if(mode==='Сравнить' || (mode==='Авто' && !runs[0].type)){
    runs.push(await decode('TapirScan',image))
  }
  if(id!==session) return true
  const report = runs.map(r=>r.name+' · '+(r.error?'недоступен':(r.type || 'не найдено')+' · '+r.ms+' мс')).join('\n')
  const hits = runs.filter(r=>r.type)
  if(!hits.length){
    statusLine.textContent = report
    if(runs.every(r=>r.error)){ stop(report); return true }
    return false
  }
  const different = hits.length===2 && (hits[0].text!==hits[1].text || hits[0].type!==hits[1].type)
  stop(different?'Найдены разные коды':'Код распознан')
  const found = different ? hits : hits.slice(0,1)
  for(const {type,text} of found){
    records = [{type,text},...records.filter(r=>r.type!==type || r.text!==text)].slice(0,20)
  }
  save()
  show(hits[0],report+(different?'\nВторой код сохранён в истории. Откройте его для проверки.':''))
  return true
}
function stop(message='Поместите код с упаковки в рамку'){
  session++
  active=false
  video.srcObject?.getTracks().forEach(t=>t.stop())
  video.srcObject=null
  video.hidden=true
  statusLine.textContent=message
  $('#start span').textContent='Включить камеру'
}
async function frame(id){
  if(id!==session) return
  try {
    if(video.readyState>=2){
      const scale=Math.min(1,1440/Math.max(video.videoWidth,video.videoHeight))
      canvas.width=Math.round(video.videoWidth*scale)
      canvas.height=Math.round(video.videoHeight*scale)
      context.drawImage(video,0,0,canvas.width,canvas.height)
      if(await scan(context.getImageData(0,0,canvas.width,canvas.height),id)) return
    }
    setTimeout(()=>frame(id),200)
  } catch { if(id===session) stop('Ошибка сканера. Попробуйте перезагрузить страницу.') }
}
start.onclick=async()=>{
  if(active) return stop()
  const id=++session
  active=true
  $('#start span').textContent='Остановить камеру'
  statusLine.textContent='Подключаем камеру…'
  try {
    const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}}})
    if(id!==session) return stream.getTracks().forEach(t=>t.stop())
    video.srcObject=stream
    video.hidden=false
    await video.play()
    if(id!==session) return
    statusLine.textContent='Наведите камеру на код'
    frame(id)
  } catch { if(id===session) stop('Разрешите доступ к камере или выберите фото') }
}
$('#photo').onclick=()=>{stop();file.click()}
file.onchange=async()=>{
  const image=file.files[0]
  if(!image) return
  file.value=''
  const id=++session
  statusLine.textContent='Распознаём…'
  try {
    const img = new Image()
    const url = URL.createObjectURL(image)
    try {
      img.src=url
      await img.decode()
      if(id!==session) return
      const scale=Math.min(1,3200/Math.max(img.naturalWidth,img.naturalHeight))
      canvas.width=Math.round(img.naturalWidth*scale)
      canvas.height=Math.round(img.naturalHeight*scale)
      context.drawImage(img,0,0,canvas.width,canvas.height)
      const pixels=context.getImageData(0,0,canvas.width,canvas.height)
      if(!await scan(pixels,id)) stop(statusLine.textContent)
    } finally { URL.revokeObjectURL(url) }
  } catch { if(id===session) stop('Не удалось прочитать фото. Попробуйте JPEG или PNG.') }
}
document.onvisibilitychange=()=>{if(document.hidden && active) stop()}
window.onpagehide=()=>stop()
