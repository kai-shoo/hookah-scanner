const workerURL=new URL('../sw.js',import.meta.url).href
let mount

// Keep one panel per page. Profile rerenders and a trip to another screen
// can reuse a pending operation, including its single reply channel.
function createPanel(){
  const panel=document.createElement('section')
  panel.className='block availability'
  panel.setAttribute('aria-labelledby','availability-title')
  panel.innerHTML=`
    <div>
      <h2 id="availability-title">Без интернета</h2>
      <div role="status" aria-atomic="true">
        <div class="availability-items"><span></span><span></span></div>
        <p class="hint"></p>
      </div>
    </div>
    <button class="btn" type="button"></button>`
  const [catalog,scanner]=panel.querySelectorAll('span')
  const hint=panel.querySelector('p'), button=panel.querySelector('button')
  let workers, close, status, prepare=false
  try { workers=navigator.serviceWorker } catch {}
  button.hidden=!workers

  function show(next){
    status=next
    const {catalog:ready,scannerShell,stored,total,failed,busy,notice}=next
    const online=navigator.onLine!==false
    const complete=scannerShell && stored===total && !busy
    prepare=!!scannerShell && !complete
    catalog.textContent=notice || (ready?'Каталог готов':'Каталог сохранён не полностью')
    catalog.classList.toggle('ready',!!ready)
    scanner.hidden=!!notice
    scanner.textContent=notice?'':!scannerShell?'Сканер недоступен':complete?'Сканер готов':`Сканер · ${stored} из ${total}`
    scanner.classList.toggle('ready',!!complete)
    hint.textContent=notice?'':busy?'Сохраняем файлы сканера…':
      !scannerShell?'Откройте сканер при подключении к сети и повторите проверку.':
      prepare && !online?'Для загрузки файлов нужен интернет.':
      failed?'Не удалось сохранить все файлы. Проверьте соединение и свободное место, затем повторите.':
      prepare?'Загрузим файлы сканера (до 11 МБ) без запуска камеры.':
      !ready?'Откройте каталог с интернетом и повторите проверку.':''
    hint.hidden=!hint.textContent
    button.textContent=busy?'Загрузка…':prepare?'Подготовить сканер':'Проверить снова'
    button.disabled=!!close || (prepare && !online)
  }

  function request(start=false){
    if(close || !panel.isConnected) return
    const worker=workers?.controller
    if(!worker || worker.scriptURL!==workerURL){
      show({notice:workers?'Офлайн-версия ещё не установлена.':'В этом браузере офлайн-режим недоступен.'})
      return
    }
    const unavailable=()=>{
      close?.()
      show({notice:'Не удалось проверить сохранённые файлы.'})
    }
    try {
      const {port1,port2}=new MessageChannel()
      let timeout
      close=()=>{
        clearTimeout(timeout)
        port1.close()
        close=null
      }
      // A previous release may still control this tab without supporting
      // availability messages. Never leave the button locked indefinitely.
      timeout=setTimeout(unavailable,start?75000:10000)
      port1.onmessageerror=unavailable
      port1.onmessage=({data})=>{
        if(data.unavailable) return unavailable()
        if(data.busy){
          clearTimeout(timeout)
          timeout=setTimeout(unavailable,75000)
        } else close()
        show(data)
      }
      show(start?{...status,busy:true}:{notice:'Проверяем сохранённые файлы…'})
      worker.postMessage(start?'sloy:prepare':'sloy:availability',[port2])
    } catch { unavailable() }
  }

  button.onclick=()=>request(prepare && navigator.onLine!==false)
  workers?.addEventListener('controllerchange',()=>{
    close?.()
    request()
  })
  for(const event of ['online','offline']) window.addEventListener(event,()=>{
    if(panel.isConnected) show(status)
  })
  window.addEventListener('pageshow',event=>{ if(event.persisted) request() })
  return container=>{
    container.replaceChildren(panel)
    request()
  }
}

export function mountAvailability(container){
  if(!container || document.querySelector('meta[name="atlas-source"][content="local"],script[src="telegram-disabled"]')) return
  mount ??= createPanel()
  mount(container)
}
