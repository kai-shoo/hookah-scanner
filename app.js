const formats = ['QRCode','EAN13','DataMatrix']
async function initialize(name){
  if(name==='ZXing'){
    importScripts('./vendor/zxing.js')
    const {wasmBinary}=await new Promise(resolve=>{
      self.onmessage=({data})=>resolve(data)
    })
    await ZXingWASM.prepareZXingModule({
      overrides:{...(wasmBinary && {wasmBinary}),locateFile:()=>new URL('vendor/zxing_reader.wasm',location.href).href},
      fireImmediately:true
    })
    return image=>ZXingWASM.readBarcodes(image,{formats,maxNumberOfSymbols:1,textMode:'Plain'})
  }
  const {Scanner} = await import('./vendor/tapirscan/dist/index.js')
  const options = name==='Turbo 8' ? {experimentalTurbo:8,eanAddOnPolicy:'ignore'}
    : {mode:name==='Medium'?'medium':'very-high'}
  const scanner = await Scanner.create({...options,formats})
  return image=>scanner.scan(image,{stopAfterFirst:true}).barcodes
}

// Run even synchronous WASM in a disposable worker. ImageData is cloned, never
// transferred: later readers must see precisely the same frame.
async function runWorker(){
  try {
    const read=await initialize(self.name)
    self.onmessage=async({data:{id,image}})=>{
      try {
        const [result]=await read(image)
        self.postMessage({id,result})
      } catch { self.postMessage({id,error:true}) }
    }
    self.postMessage({id:0})
  } catch { self.postMessage({id:0,error:true}) }
}

if(typeof document==='undefined') runWorker()
else runScanner(document.currentScript.src)

function runScanner(workerURL){
const $ = selector => document.querySelector(selector)
const video = $('video'), statusLine = $('#status'), dialog = $('dialog')
const file = $('input[type=file]'), start = $('#start')
const canvas = document.createElement('canvas')
const context = canvas.getContext('2d', {willReadFrequently:true})
let session = 0, active = false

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

const productTools = $('#lookup') ? null : $('#products')
const productDetails = $('#product-details')
let currentRecord
const products = productTools && productDetails && window.ProductPanel?.create({
  container:productTools,
  onChange(){
    renderProduct()
    series?.refreshProducts()
  }
})
if(productTools && !products) productTools.textContent = 'Модуль справочника недоступен. Перезагрузите страницу.'

function renderProduct(){
  if(!products) return
  if(!currentRecord) return productDetails.replaceChildren()
  products.describe(productDetails,currentRecord)
  productDetails.querySelector('.product-source')?.append(' · локальный файл')
}
dialog.addEventListener('close',()=>{
  if(dialog.open) return
  currentRecord = null
  renderProduct()
})

const pairTools = $('#lookup') ? null : $('#pair-tools')
const pairActions = $('#pair-actions')
const pair = pairTools && pairActions && window.ScanPair?.create({
  container:pairTools,
  actions:pairActions,
  onChange(reference){
    if(dialog.open) dialog.close()
    const target = reference ? pairTools : start
    target.focus()
    target.scrollIntoView({block:'nearest'})
  }
})

function show(record,report=''){
  ScanCodes.describe($('#details'),record)
  if(!series?.enabled()) pair?.describe(record)
  currentRecord = record
  renderProduct()
  const remove = $('#delete-record')
  remove.hidden = !scanHistory.all().some(item=>item.type===record.type && item.text===record.text)
  remove.onclick = () => {
    scanHistory.remove(record)
    dialog.close()
  }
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
$('#copy').setAttribute('aria-live','polite')
$('dialog pre').tabIndex=0

const camera = ScanCamera.create({video,container:$('#camera-tools'),onError:stop})
function openRecord(record,report){
  stop()
  show(record,report)
}
const scanHistory = ScanHistory.create({onOpen:openRecord})
const seriesTools = $('#lookup') ? null : $('#series-tools')
const series = seriesTools && ScanSeries.create({
  container:seriesTools,
  lookup:products?.lookup,
  onOpen:openRecord,
  onChange(enabled){
    stop(enabled?'Включите камеру для серии':undefined)
  }
})
const cropPanel = $('#crop'), cropPhoto = $('#crop-photo'), retryCrop = $('#retry-crop')
const canCrop = cropPanel && window.ScanCrop
let crop, sourcePhoto, cropTimer, cancelDecode
const photoResults = $('#photo-results')
const photos = photoResults && ScanPhotos.create({
  container:photoResults,
  processFile,
  onOpen:openRecord,
  onCancel:()=>stop('Обработка фото отменена')
})
ScanCodes.mount($('#manual'),record=>{
  stop('Код введён вручную')
  scanHistory.add([record])
  show(record)
})
$('#manual').oninput=()=>stop()

const autoOrder = ['Medium','ZXing','Very High']
const comparison = [...autoOrder,'Turbo 8']
const modes = document.querySelectorAll('#modes button')
const engines = new Map()
let mode = 'Авто'

const loadTimeout=6000, readTimeout=3500
const retryAfter=new Map()
let currentRead, frameTimer

function engine(name,preheat=false){
  if(engines.has(name)) return engines.get(name)
  const worker=new Worker(workerURL,{name})
  let sequence=0, pending
  const reader={dispose,scan}
  engines.set(name,reader)

  function dispose(error){
    if(engines.get(name)!==reader) return
    engines.delete(name)
    worker.terminate()
    clearTimeout(pending?.timer)
    pending?.reject(error)
    pending=null
  }

  function request(id,timeout,image){
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>dispose(Error('Scanner timeout')),timeout)
      pending={id,timer,resolve,reject}
      if(image){
        try { worker.postMessage({id,image}) }
        catch(error){ dispose(error) }
      }
    })
  }
  worker.onerror=worker.onmessageerror=()=>dispose(Error('Scanner worker failed'))
  worker.onmessage=({data})=>{
    if(!pending || pending.id!==data.id) return
    if(data.error) return dispose(Error('Scanner unavailable'))
    clearTimeout(pending.timer)
    pending.resolve(data.result)
    pending=null
  }
  function read(image){
    if(engines.get(name)!==reader || pending) throw Error('Scanner not ready')
    return request(++sequence,readTimeout,image)
  }
  // Share the entire warm-up with a scan arriving while the reader is loading.
  reader.ready=request(0,loadTimeout).then(()=>{
    if(preheat) return read(new ImageData(160,96))
  })
  if(name==='ZXing') startZXing()
  async function startZXing(){
    // WebKit can bypass the service worker for a WASM request inside a reader.
    // Transfer the cached bytes from the controlled page without copying them.
    try {
      if(navigator.serviceWorker?.controller){
        const response=await fetch('vendor/zxing_reader.wasm')
        if(response.ok){
          const bytes=await response.arrayBuffer()
          if(engines.get(name)===reader) worker.postMessage({wasmBinary:new Uint8Array(bytes)},[bytes])
          return
        }
      }
    } catch { /* Let the reader use its normal loader. */ }
    if(engines.get(name)===reader) worker.postMessage({})
  }
  async function scan(image){
    await reader.ready
    return read(image)
  }
  return reader
}

async function warm(name){
  try { await engine(name,true).ready }
  catch(error){ if(error) console.warn(name,error) }
}
warm('Medium').then(()=>warm('Very High'))
warm('ZXing')

for(const button of modes) button.onclick = () => {
  stop()
  mode = button.textContent
  for(const item of modes) item.setAttribute('aria-pressed',String(item===button))
  if(mode==='Сравнить') setStatus('Четыре сканера проверят один кадр')
  if(mode==='Сравнить' || mode==='Turbo 8'){
    if(!engines.has('Turbo 8')) warm('Turbo 8')
  }
}

async function decode(name,image,stream){
  const begin = performance.now()
  try {
    if(begin<retryAfter.get(name)) return {name,error:true}
    const reader=engine(name)
    currentRead={reader,stream}
    const result=await reader.scan(image)
    const ms = Math.round(performance.now()-begin)
    const type = result?.text && (({EAN13:'EAN-13',DataMatrix:'Data Matrix'})[result.format] || 'QR')
    return {name,ms,type,text:result?.text}
  } catch(error){
    if(error){
      console.warn(name,error)
      retryAfter.set(name,performance.now()+15000)
    }
    return {name,error:true}
  } finally { currentRead=null }
}

const unconfirmed = 'EAN-13 не подтверждён. Переснимите крупнее или проверьте вручную.'

async function recognize(image,{id,startedAt,stream,batch}){
  const order = mode==='Авто' ? autoOrder : mode==='Сравнить' ? comparison : [mode]
  const runs = [], hits = []
  let firstHit, different=false
  for(const name of order){
    const run = await decode(name,image,stream)
    if(id!==session || (stream && stream!==video.srcObject)) return
    runs.push(run)
    if(run.type){
      firstHit ??= Math.round(performance.now()-startedAt)
      hits.push(run)
      if(run.text!==hits[0].text || run.type!==hits[0].type) different=true
      if(mode==='Сравнить') continue
      if(mode!=='Авто' || hits[0].type!=='EAN-13') break
      if(hits.length===2 && !different) break
    }
  }
  const report = runs.map(r=>r.name+' · '+(r.error?'недоступен':(r.type || 'не найдено')+' · '+r.ms+' мс')
    +(mode==='Сравнить' && different && r.type?'\n'+r.text:'')).join('\n')
  if(!hits.length) return {error:report,unavailable:runs.every(r=>r.error)}
  if(mode==='Авто' && hits[0].type==='EAN-13' && (different || hits.length<2)){
    return {error:unconfirmed+'\n'+report,unconfirmed:true}
  }
  const from = stream?'От первого кадра':batch?'От начала обработки фото':'От выбора фото'
  const timing = from+' до первого результата · '+firstHit+' мс'
  return {hits,different,report:report+'\n'+timing+(different?'\nРезультаты различаются. Проверьте код.':'')}
}

function present({hits,different,report},fromCamera=false){
  stop(different?'Найдены разные коды':'Код распознан',fromCamera && !different)
  scanHistory.add(hits)
  show(hits[0],report)
}

let misses=0
function cameraHint(){
  misses=0
  setStatus(series?.enabled()?'Серия · показывайте коды по одному':'Наведите камеру на код')
}
function handleFrame(result){
  if(result.unavailable) return stop(result.error+'\nПовторите попытку или смените режим.')
  if(result.unconfirmed) return setStatus(unconfirmed)
  if(result.error){
    if(series?.enabled()) series.miss()
    if(++misses===8) setStatus('Поднесите код ближе и проверьте освещение')
    return
  }
  if(!series?.enabled()) return present(result,true)
  cameraHint()
  if(result.different){
    stop('Найдены разные коды. Серия приостановлена.')
    show(result.hits[0],result.report)
    return
  }
  const state=series.hit(result.hits[0])
  if(state==='added') scanHistory.add([result.hits[0]])
  if(state==='full') stop('Серия заполнена. Камера остановлена.')
}

// Camera frames can update the status while the drop hint is visible.
let dragging=false, scanStatus=statusLine.textContent
function setStatus(message){
  if(scanStatus===message) return
  scanStatus=message
  if(!dragging) statusLine.textContent=message
}
function hintDrop(show){
  if(dragging===show) return
  dragging=show
  statusLine.textContent=show?'Отпустите фото для сканирования':scanStatus
}

const pauseButton=$('#camera-pause')
function stop(message='Поместите код с упаковки в рамку',pause=false){
  hintDrop(false)
  session++
  clearTimeout(frameTimer)
  currentRead?.reader.dispose()
  retryAfter.clear()
  active=false
  statusLine.style.minHeight=''
  const paused=camera.stop(pause)
  if(pauseButton) pauseButton.hidden=true
  series?.resetLatch()
  photos?.cancel()
  cancelDecode?.()
  cancelDecode=null
  clearTimeout(cropTimer)
  sourcePhoto=null
  crop?.clear()
  if(retryCrop) retryCrop.hidden=true
  setStatus(message)
  $('#start span').textContent='Включить камеру'
  return paused
}
if(pauseButton) pauseButton.onclick=()=>{
  if(!stop('Готово к следующему сканированию',true)) setStatus('Камера выключена')
  start.focus({preventScroll:true})
}
// Camera switching replaces srcObject without starting a new app session.
video.addEventListener('emptied',()=>{
  if(currentRead?.stream && currentRead.stream!==video.srcObject) currentRead.reader.dispose()
})
async function frame(id,previous,startedAt){
  if(id!==session) return
  try {
    const stream=video.srcObject
    if(stream && video.readyState>=2){
      if(stream!==previous){
        startedAt=performance.now()
        retryAfter.clear()
        cameraHint()
        series?.resetLatch()
      }
      previous=stream
      const scale=Math.min(1,1440/Math.max(video.videoWidth,video.videoHeight))
      canvas.width=Math.round(video.videoWidth*scale)
      canvas.height=Math.round(video.videoHeight*scale)
      context.drawImage(video,0,0,canvas.width,canvas.height)
      const pixels=context.getImageData(0,0,canvas.width,canvas.height)
      const result=await recognize(pixels,{id,startedAt,stream})
      if(result && id===session && stream===video.srcObject) handleFrame(result)
    }
    if(id===session) frameTimer=setTimeout(()=>frame(id,previous,startedAt),200)
  } catch { if(id===session) stop('Ошибка сканера. Включите камеру снова или выберите фото.') }
}
start.onclick=async()=>{
  if(active) return stop()
  if(dialog.open) dialog.close()
  stop('Подключаем камеру…')
  const id=session
  active=true
  statusLine.style.minHeight='2lh'
  $('#start span').textContent='Остановить камеру'
  try {
    if(!await camera.start() || id!==session) return
    if(pauseButton && window.frameElement?.cameraSession){
      $('#start span').textContent='Выключить'
      pauseButton.hidden=false
    }
    cameraHint()
    frame(id)
  } catch(error){ if(id===session) stop(error.message) }
}

const photoTimeout=15000
async function readPhoto(image,id,batch){
  const startedAt=performance.now()
  const img = new Image()
  const url = URL.createObjectURL(image)
  let timer
  const cancelled=new Promise((_,reject)=>{
    cancelDecode=()=>reject(Error('Photo decode cancelled'))
    timer=setTimeout(cancelDecode,photoTimeout)
  })
  try {
    img.src=url
    await Promise.race([img.decode(),cancelled])
    if(id!==session) return
    const scale=Math.min(1,3200/Math.max(img.naturalWidth,img.naturalHeight))
    canvas.width=Math.round(img.naturalWidth*scale)
    canvas.height=Math.round(img.naturalHeight*scale)
    context.drawImage(img,0,0,canvas.width,canvas.height)
    const pixels=context.getImageData(0,0,canvas.width,canvas.height)
    return recognize(pixels,{id,startedAt,batch})
  } finally {
    clearTimeout(timer)
    if(id===session) cancelDecode=null
    img.removeAttribute('src')
    URL.revokeObjectURL(url)
    canvas.width=canvas.height=0
  }
}

async function processFile(image){
  const id=session
  const result=await readPhoto(image,id,true)
  if(id!==session || !result) return {error:'Отменено'}
  if(result.error) return {error:result.error}
  if(result.different) return {error:result.report}
  const {type,text}=result.hits[0]
  const record={type,text}
  scanHistory.add([record])
  return {record,report:result.report}
}

function choosePhoto(multiple){
  stop()
  file.multiple=multiple
  file.click()
}

function watchCrop(submit){
  clearTimeout(cropTimer)
  cropTimer=setTimeout(()=>{
    // Encoding can fail and leave the editor open for another attempt.
    if(!submit || submit.hasAttribute('aria-disabled')) stop('Не удалось обработать фото вовремя. Выберите другое фото.')
  },photoTimeout)
}

async function editPhoto(image){
  stop('Поместите нужный код в рамку')
  photos?.clear()
  if(!crop){
    crop=ScanCrop.create({
      container:cropPanel,
      onResult:area=>scanPhotos([area],sourcePhoto),
      onCancel:()=>stop('Выделение отменено')
    })
    const submit=cropPanel.querySelector('.crop-submit')
    submit.addEventListener('click',()=>{
      if(!submit.hasAttribute('aria-disabled')) watchCrop(submit)
    },true)
  }
  sourcePhoto=image
  const id=session
  watchCrop()
  await crop.open(image)
  if(id!==session) return
  clearTimeout(cropTimer)
  if(cropPanel.querySelector('[role=alert]').textContent) sourcePhoto=null
}

if(canCrop){
  cropPhoto.hidden=false
  cropPhoto.onclick=()=>choosePhoto(false)
  retryCrop.onclick=()=>{
    cropPhoto.focus()
    editPhoto(sourcePhoto)
  }
}
$('#photo').onclick=()=>choosePhoto(true)
file.oncancel=()=>{file.multiple=true}
file.onchange=()=>{
  const files=Array.from(file.files)
  const edit=!file.multiple
  file.value=''
  file.multiple=true
  if(edit && files.length) editPhoto(files[0])
  else scanPhotos(files)
}

function isImage(item){
  return item.kind==='file' && item.type.startsWith('image/')
}
function transferPhotos(data){
  return Array.from(data.items).filter(isImage).map(item=>item.getAsFile())
    .filter(image=>image?.type.startsWith('image/'))
}

document.addEventListener('paste',event=>{
  if(event.defaultPrevented || dialog.open || !event.clipboardData) return
  const target=event.target
  if(target.isContentEditable || target.closest?.('input,textarea,select,form,[role=textbox]')) return
  const files=transferPhotos(event.clipboardData)
  if(!files.length) return
  event.preventDefault()
  scanPhotos(files)
})

const viewer=$('#viewer')
function dragFiles(event){
  const data=event.dataTransfer
  if(!data?.types.includes('Files')) return
  event.preventDefault()
  const accept=!dialog.open && viewer.contains(event.target) && Array.from(data.items).some(isImage)
  data.dropEffect=accept?'copy':'none'
  hintDrop(accept)
}
document.addEventListener('dragenter',dragFiles)
document.addEventListener('dragover',dragFiles)
viewer.addEventListener('dragleave',event=>{
  if(!viewer.contains(event.relatedTarget)) hintDrop(false)
})
document.addEventListener('dragend',()=>hintDrop(false))
document.addEventListener('drop',event=>{
  hintDrop(false)
  const data=event.dataTransfer
  if(!data?.types.includes('Files')) return
  event.preventDefault()
  if(!dialog.open && viewer.contains(event.target)) scanPhotos(transferPhotos(data))
})

async function scanPhotos(files,original=files[0]){
  if(!files.length) return
  stop('Распознаём…')
  const id=session
  if(files.length>1){
    if(!photos) return stop('Выберите одно фото.')
    await photos.run(files)
    if(id===session) stop('Результаты под кнопкой «Выбрать фото»')
    return
  }
  photos?.clear()
  try {
    const result=await readPhoto(files[0],id)
    if(id!==session || !result) return
    if(!result.error) return present(result)
    stop(result.error)
    if(canCrop && original.size<=20*1024*1024){
      sourcePhoto=original
      retryCrop.hidden=false
    }
  } catch { if(id===session) stop('Не удалось прочитать фото. Попробуйте JPEG или PNG.') }
}
document.onvisibilitychange=()=>{if(document.hidden) stop()}
window.onpagehide=()=>stop()
}
