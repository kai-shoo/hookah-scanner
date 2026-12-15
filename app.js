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

const formats = ['QRCode','EAN13','DataMatrix']
const autoOrder = ['Medium','ZXing','Very High']
const comparison = [...autoOrder,'Turbo 8']
const modes = document.querySelectorAll('#modes button')
const engines = new Map()
let mode = 'Авто', startedAt

async function initialize(name){
  if(name==='ZXing'){
    await ZXingWASM.prepareZXingModule({
      overrides:{locateFile:()=>new URL('vendor/zxing_reader.wasm',location.href).href},
      fireImmediately:true
    })
    return image=>ZXingWASM.readBarcodes(image,{formats,maxNumberOfSymbols:1,textMode:'Plain'})
  }
  const {Scanner} = await import('./vendor/tapirscan/dist/browser.js')
  const options = name==='Turbo 8' ? {experimentalTurbo:8,eanAddOnPolicy:'ignore'}
    : {mode:name==='Medium'?'medium':'very-high'}
  const scanner = new Scanner({...options,formats})
  try { await scanner.ready }
  catch(error){ scanner.dispose(); throw error }
  return async image=>(await scanner.scan(image,{stopAfterFirst:true})).barcodes
}

function engine(name){
  if(!engines.has(name)){
    const loading = initialize(name).catch(error=>{
      engines.delete(name)
      throw error
    })
    engines.set(name,loading)
  }
  return engines.get(name)
}

// Never pass warm-up results through the history or camera flow.
async function warm(name){
  try {
    const read = await engine(name)
    await read(new ImageData(160,96))
  } catch(error){ console.warn(name,error) }
}
warm('Medium').then(()=>warm('Very High'))
warm('ZXing')

for(const button of modes) button.onclick = () => {
  stop()
  mode = button.textContent
  for(const item of modes) item.setAttribute('aria-pressed',String(item===button))
  if(mode==='Сравнить') statusLine.textContent='Четыре сканера проверят один кадр'
  if(mode==='Сравнить' || mode==='Turbo 8'){
    if(!engines.has('Turbo 8')) warm('Turbo 8')
  }
}

async function decode(name,image){
  const begin = performance.now()
  try {
    const read = await engine(name)
    const [result] = await read(image)
    const ms = Math.round(performance.now()-begin)
    const type = result && (({EAN13:'EAN-13',DataMatrix:'Data Matrix'})[result.format] || 'QR')
    return {name,ms,type,text:result?.text}
  } catch(error){
    console.warn(name,error)
    return {name,error:true}
  }
}

async function scan(image,id){
  const order = mode==='Авто' ? autoOrder : mode==='Сравнить' ? comparison : [mode]
  const runs = []
  let firstHit
  for(const name of order){
    const run = await decode(name,image)
    if(id!==session) return true
    runs.push(run)
    if(run.type){
      firstHit ??= Math.round(performance.now()-startedAt)
      if(mode!=='Сравнить') break
    }
  }
  const hits = runs.filter(r=>r.type)
  const different = hits.some(r=>r.text!==hits[0].text || r.type!==hits[0].type)
  const report = runs.map(r=>r.name+' · '+(r.error?'недоступен':(r.type || 'не найдено')+' · '+r.ms+' мс')
    +(different && r.type?'\n'+r.text:'')).join('\n')
  if(!hits.length){
    statusLine.textContent = report
    if(runs.every(r=>r.error)){ stop(report); return true }
    return false
  }
  const timing = (active?'От первого кадра':'От выбора фото')+' до первого результата · '+firstHit+' мс'
  stop(different?'Найдены разные коды':'Код распознан')
  for(const {type,text} of hits){
    records = [{type,text},...records.filter(r=>r.type!==type || r.text!==text)].slice(0,20)
  }
  save()
  show(hits[0],report+'\n'+timing+(different?'\nРезультаты различаются. Проверьте код.':''))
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
      startedAt ??= performance.now()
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
  startedAt=undefined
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
  startedAt=performance.now()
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
