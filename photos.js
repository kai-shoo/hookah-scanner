;(function(){
  'use strict'

  function element(tag,text){
    const node = document.createElement(tag)
    if(text) node.textContent = text
    if(tag === 'button') node.type = 'button'
    return node
  }

  // Keep plain JSON data only, without invoking decoder or file serialization hooks.
  function copyData(value,parents = new Set()){
    if(value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return value
    if(typeof value !== 'object' || parents.has(value)) return
    const array = Array.isArray(value)
    const proto = Object.getPrototypeOf(value)
    if(!array && proto && Object.getPrototypeOf(proto) !== null) return
    parents.add(value)
    const copy = array
      ? Array.from(value,item=>copyData(item,parents)).filter(item=>item !== undefined)
      : Object.fromEntries(Object.entries(value).map(([key,item])=>[key,copyData(item,parents)])
        .filter(([,item])=>item !== undefined))
    parents.delete(value)
    return copy
  }

  async function read(file,processFile){
    if(!Number.isSafeInteger(file?.size) || file.size <= 0) return {error:'Пустой или недоступный файл'}
    if(file.size > 20*1024*1024) return {error:'Размер больше 20 МБ'}
    try {
      const result = await processFile(file)
      if(typeof result?.error === 'string' && result.error) return {error:result.error}
      const {type,text} = result.record
      if(!result.error && typeof type === 'string' && type && typeof text === 'string' && text){
        const report = copyData(result.report)
        return {record:{...copyData(result.record),type,text},report:report === undefined ? '' : report}
      }
    } catch {
      return {error:'Не удалось прочитать фото'}
    }
    return {error:'Нет результата распознавания'}
  }

  function create({container,processFile,onOpen,onCancel}){
    const panel = element('section')
    panel.className = 'scan-photos'
    const heading = element('h2','Результаты фото')
    const status = element('p')
    status.setAttribute('role','status')
    const actions = element('div')
    const cancelButton = element('button','Отменить')
    const hide = element('button','Скрыть')
    const download = element('button','Скачать JSON')
    actions.append(cancelButton,download,hide)
    const warning = element('p')
    warning.setAttribute('role','alert')
    const list = element('ol')
    list.setAttribute('aria-label','Результаты по файлам')
    panel.append(heading,status,actions,warning,list)
    container.replaceChildren(panel)

    let active = null, rows = [], completed = 0

    function render(cancelled = false){
      cancelButton.hidden = !active
      hide.hidden = !!active
      download.hidden = !!active || !rows.length
      const hits = rows.filter(row=>row.record).length
      status.textContent = (cancelled ? 'Отменено · ' : '') +
        'Обработано '+completed+' из '+rows.length+' · Успешно '+hits
    }

    function append(name){
      const item = element('li')
      const details = element('div')
      const message = element('p','В очереди')
      details.append(element('bdi',name),message)
      item.append(details)
      list.append(item)
      return {name,item,message}
    }

    function finish(row,result){
      Object.assign(row,result)
      if(row.error){
        row.message.textContent = row.error
        row.message.className = 'photo-error'
        return
      }
      row.message.textContent = 'Распознано · '+row.record.type
      row.message.className = 'photo-success'
      const open = element('button','Открыть')
      open.setAttribute('aria-label','Открыть результат для '+row.name)
      open.onclick = () => onOpen(copyData(row.record),copyData(row.report))
      row.item.append(open)
    }

    function cancel(){
      if(!active) return
      active.stop()
      active = null
      for(const row of rows.slice(completed)) finish(row,{error:'Отменено'})
      render(true)
    }

    function clear(){
      cancel()
      rows = []
      completed = 0
      list.replaceChildren()
      status.textContent = warning.textContent = ''
      container.hidden = true
    }

    async function run(files){
      clear()
      container.hidden = false
      if(!Number.isInteger(files?.length) || files.length < 2 || files.length > 20){
        render()
        status.textContent = 'Выберите от 2 до 20 фото.'
        return
      }
      const queue = Array.from(files)
      rows = queue.map((file,i)=>append(typeof file?.name === 'string' && file.name || 'Фото '+(i+1)))
      const batch = {}
      const stopped = new Promise(resolve=>{ batch.stop = resolve })
      active = batch
      render()
      for(const file of queue){
        const row = rows[completed]
        row.message.textContent = 'Распознаём…'
        // Cancellation must release the queue even if the decoder never settles.
        const result = await Promise.race([read(file,processFile),stopped])
        if(active !== batch) return
        finish(row,result)
        completed++
        if(completed === rows.length) active = null
        render()
      }
    }

    cancelButton.onclick = () => {
      if(!active) return
      cancel()
      onCancel()
    }
    hide.onclick = clear
    download.onclick = () => {
      warning.textContent = ''
      try {
        const data = rows.map(({name,record,report,error})=>({name,record,report,error}))
        const link = element('a')
        const blob = new Blob([JSON.stringify(data,null,2)],{type:'application/json'})
        const url = URL.createObjectURL(blob)
        link.href = url
        link.download = 'hookah-photos.json'
        try { link.click() }
        finally { setTimeout(()=>URL.revokeObjectURL(url),30000) }
      } catch {
        warning.textContent = 'Не удалось скачать отчёт. Попробуйте открыть сканер в другом браузере.'
      }
    }
    clear()
    return {run,cancel,clear}
  }

  window.ScanPhotos = {create}
})()
