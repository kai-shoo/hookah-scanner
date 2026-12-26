;(function(){
  'use strict'

  const key = 'hookah-scan:v1'
  const savingKey = 'hookah-scan:save-history'
  const formats = ['QR','EAN-13','GTIN-14','Data Matrix']
  const same = (a,b) => a.type === b.type && a.text === b.text

  function unique(rows){
    const result = []
    for(const row of rows){
      if(!formats.includes(row?.type) || typeof row.text !== 'string' || !row.text) continue
      if(result.some(item=>same(item,row))) continue
      result.push({type:row.type,text:row.text})
      if(result.length === 20) break
    }
    return result
  }

  function element(tag,id,text){
    const node = document.createElement(tag)
    if(id) node.id = id
    if(text) node.textContent = text
    if(tag === 'button') node.type = 'button'
    return node
  }

  function create({onOpen}){
    const tools = document.querySelector('#history-tools')
    const list = document.querySelector('#items')
    const clear = document.querySelector('#clear')
    const label = element('label','history-setting')
    const saving = element('input','history-saving')
    saving.type = 'checkbox'
    saving.autocomplete = 'off'
    saving.checked = true
    label.append(saving,'Сохранять историю')
    const hint = element('p','history-hint','Старые записи останутся. Серия и отчёт по фото доступны только в текущей вкладке.')
    saving.setAttribute('aria-describedby',hint.id)
    const settingWarning = element('p','history-setting-warning')
    settingWarning.setAttribute('role','alert')
    let storedSaving, storedHistory
    let readable, localPause = false, memoryOnly = false
    saving.onchange = () => {
      try {
        const value = String(saving.checked)
        localStorage.setItem(savingKey,value)
        storedSaving = value
        localPause = false
        settingWarning.textContent = ''
      } catch {
        localPause = true
        settingWarning.textContent = saving.checked
          ? 'Не удалось включить сохранение. В этой вкладке история остаётся на паузе.'
          : 'Пауза действует только в этой вкладке до перезагрузки.'
        saving.checked = false
      }
      render()
    }
    const controls = element('div','history-controls')
    const search = element('input','history-search')
    search.type = 'search'
    search.placeholder = 'Поиск по коду'
    search.setAttribute('aria-label',search.placeholder)
    const format = element('select','history-format')
    format.setAttribute('aria-label','Формат кода')
    for(const name of ['',...formats]){
      const option = element('option',null,name || 'Все форматы')
      option.value = name
      format.append(option)
    }
    const count = element('p','history-count')
    count.setAttribute('role','status')
    const download = element('button','history-export','Скачать JSON')
    download.title = 'Скачать всю историю'
    controls.append(search,format,count,download)

    const notice = element('div','history-notice')
    const message = element('p','history-message')
    message.setAttribute('role','status')
    const undo = element('button','history-undo','Отменить')
    notice.append(message,undo)
    const warning = element('p','history-warning')
    warning.setAttribute('role','alert')
    const exportError = element('p','history-export-error')
    exportError.setAttribute('role','alert')
    tools.replaceChildren(label,hint,settingWarning,controls,notice,warning,exportError)

    let records = [], previous = null

    // Compare with the last observed values, not the in-memory edits left by a failed write.
    function refresh(changed = false){
      readable = true
      try {
        const value = localStorage.getItem(savingKey)
        if(value !== storedSaving){
          // After a failed preference write only an explicit, successful retry can resume.
          saving.checked = !localPause && value !== 'false'
          storedSaving = value
          changed = true
        }
        if(!localPause) settingWarning.textContent = ''
      } catch {
        readable = false
        if(!localPause) settingWarning.textContent = 'Не удалось прочитать настройку сохранения.'
      }

      let raw
      try {
        raw = localStorage.getItem(key)
        if(raw !== storedHistory || (readable && memoryOnly)){
          changed = true
          storedHistory = raw
          memoryOnly = false
          records = []
          const rows = raw === null ? [] : JSON.parse(raw)
          if(!Array.isArray(rows)) throw Error()
          records = unique(rows)
          warning.textContent = ''
        }
      } catch {
        // A malformed value can be replaced. An inaccessible one must not be overwritten.
        if(raw === undefined) readable = false
        warning.textContent = 'Не удалось прочитать историю на устройстве.'
      }
      if(changed){
        previous = null
        render()
      }
    }

    window.addEventListener('storage',event=>{
      if(event.key !== null && event.key !== key && event.key !== savingKey) return
      // Queued edits can return to the same snapshot after a failed local write.
      if(event.key === null || event.key === key) storedHistory = undefined
      refresh(true)
    })

    function render(){
      const query = search.value.trim().toLowerCase()
      const visible = records.filter(record=>
        (!format.value || record.type === format.value) && record.text.toLowerCase().includes(query))
      controls.hidden = clear.hidden = !records.length
      hint.hidden = saving.checked
      notice.hidden = undo.hidden = !previous
      count.textContent = visible.length === records.length
        ? 'Всего кодов · '+records.length
        : 'Найдено '+visible.length+' из '+records.length
      list.replaceChildren()
      if(!visible.length){
        list.append(element('p',null,records.length
          ? 'Ничего не найдено. Измените запрос или формат.'
          : saving.checked ? 'Здесь появятся отсканированные коды' : 'История пуста'))
      }
      for(const record of visible){
        const row = element('button',null,record.type)
        row.append(element('span',null,record.text),'›')
        row.onclick = () => onOpen({...record})
        list.append(row)
      }
    }

    function save(){
      try {
        if(!readable){
          // Discard session-only scans on recovery so they cannot be persisted later.
          memoryOnly = true
          throw Error()
        }
        const raw = JSON.stringify(records)
        localStorage.setItem(key,raw)
        storedHistory = raw
        warning.textContent = ''
      } catch {
        warning.textContent = 'Не удалось сохранить изменения. Они видны только до перезагрузки.'
      }
      exportError.textContent = ''
      render()
    }

    function add(rows){
      refresh()
      if(localPause || storedSaving === 'false' || !Array.isArray(rows)) return
      // The last scan in a batch is the newest, as in v1.
      const hits = unique([...rows].reverse())
      if(!hits.length) return
      records = unique([...hits,...records])
      if(previous) previous = unique([...hits,...previous])
      save()
    }

    function remove(record){
      refresh()
      if(!record || !records.some(item=>same(item,record))) return false
      previous = records
      records = records.filter(item=>!same(item,record))
      message.textContent = 'Код удалён'
      save()
      return true
    }

    clear.onclick = () => {
      refresh()
      if(!records.length) return
      previous = records
      records = []
      search.value = format.value = ''
      message.textContent = 'История очищена'
      save()
    }
    undo.onclick = () => {
      refresh()
      if(!previous) return
      records = previous
      previous = null
      save()
    }
    search.oninput = format.onchange = render
    download.onclick = () => {
      exportError.textContent = ''
      try {
        const link = element('a')
        const blob = new Blob([JSON.stringify(records,null,2)],{type:'application/json'})
        const url = URL.createObjectURL(blob)
        link.href = url
        link.download = 'hookah-scan.json'
        try { link.click() }
        finally { setTimeout(()=>URL.revokeObjectURL(url),30000) }
      } catch {
        exportError.textContent = 'Не удалось скачать историю. Попробуйте открыть сканер в другом браузере.'
      }
    }

    refresh(true)
    return {add,render,remove,all:()=>records.map(record=>({...record}))}
  }

  window.ScanHistory = {create}
})()
