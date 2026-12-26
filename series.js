;(function(){
  'use strict'

  const limit = 200
  const formats = ['QR','EAN-13','GTIN-14','Data Matrix']
  const same = (a,b) => a?.type === b.type && a.text === b.text
  const valid = row => formats.includes(row?.type) && typeof row.text === 'string' && row.text.length>0

  function parseSeries(buffer){
    let source, items
    try {
      source = new TextDecoder('utf-8',{fatal:true}).decode(buffer)
      items = JSON.parse(source)
    } catch {
      throw Error('Проверьте синтаксис JSON и кодировку UTF-8.')
    }
    if(!Array.isArray(items)) throw Error('Ожидается массив записей серии.')
    if(!items.length) throw Error('Ведомость пуста.')
    if(items.length>limit) throw Error('В серии допускается до '+limit+' кодов.')
    let sum = 0
    const result = []
    for(const row of items){
      const position = result.length+1
      if(!valid(row) || !Object.hasOwn(row,'quantity') || Object.keys(row).length!==3)
        throw Error('Запись '+position+' — нужны тип кода (type), текст (text) и количество (quantity).')
      const {type,text,quantity} = row
      if(!Number.isSafeInteger(quantity) || quantity<1 || !Number.isSafeInteger(sum+quantity))
        throw Error('Запись '+position+' — укажите положительное целое количество и проверьте общую сумму.')
      if(result.some(item=>same(item,row))) throw Error('Повтор кода в записи '+position+'.')
      sum += quantity
      result.push({type,text,quantity})
    }
    // JSON.parse collapses duplicate keys. Each validated flat row must have exactly three fields.
    let quoted = false, fields = 0
    for(let i=0;i<source.length;i++){
      if(source[i]==='\\') i++
      else if(source[i]==='"') quoted = !quoted
      else if(!quoted && source[i]===':') fields++
    }
    if(fields!==3*result.length) throw Error('Повторяющееся поле JSON.')
    return result
  }

  function element(tag,name,text){
    const node = document.createElement(tag)
    node.className = 'series-'+name
    if(text) node.textContent = text
    if(tag === 'button') node.type = 'button'
    return node
  }

  function create({container,onChange,onOpen,lookup}){
    const root = element('div','root')
    const bar = element('div','bar')
    const toggle = element('button','toggle','Серия')
    const summary = element('button','summary')
    const status = element('p','status')
    status.setAttribute('role','status')
    const panel = element('div','panel')
    const actions = element('div','actions')
    const download = element('button','export','Скачать JSON')
    const choose = element('button','import','Открыть JSON')
    const preview = element('p','preview')
    preview.setAttribute('role','status')
    const confirm = element('button','confirm','Заменить серию')
    const cancel = element('button','cancel','Отмена')
    confirm.hidden = cancel.hidden = true
    const decision = element('div','actions')
    decision.append(cancel,confirm)
    const clear = element('button','clear','Очистить серию')
    const undo = element('button','undo','Отменить')
    const error = element('p','error')
    error.setAttribute('role','alert')
    const list = element('div','list')
    const scope = element('p','scope','JSON содержит полные коды. Загрузка до '+limit+' кодов и 2 МиБ. Замена, скачивание и очистка — для всей серии.')
    const filters = element('div','filters')
    const search = element('input','search')
    search.type = 'search'
    search.autocomplete = 'off'
    search.placeholder = lookup ? 'Код, бренд, название или масса' : 'Поиск по коду'
    search.setAttribute('aria-label','Поиск в серии')
    const format = element('select','format')
    format.setAttribute('aria-label','Тип кода в серии')
    for(const name of ['',...formats]){
      const option = element('option','option',name || 'Все форматы')
      option.value = name
      format.append(option)
    }
    search.value = format.value = ''
    const reset = element('button','reset','Сбросить')
    const count = element('p','count')
    count.setAttribute('role','status')
    filters.append(search,format,reset)
    actions.append(choose,download,clear)
    const results = element('div','results')
    results.append(count,undo)
    panel.append(element('p','help','Только в этой вкладке до перезагрузки. Повторы не учитываются. Меняйте количество кнопками − и +. Ноль удаляет позицию.'),
      scope,actions,error,preview,decision,filters,results,list)
    bar.append(toggle,summary)
    root.append(bar,status,panel)
    container.replaceChildren(root)

    let active = false, expanded = false, rows = [], previous = null
    let latch = null, misses = 0
    let visible = [], edited = null

    const total = items => items.reduce((sum,row)=>sum+row.quantity,0)
    const plural = new Intl.PluralRules('ru')
    const words = {one:'код',few:'кода',many:'кодов'}
    function stats(items){
      const n = items.length
      return n+' '+words[plural.select(n)]+' · '+total(items)+' шт.'
    }

    function update(message){
      filters.hidden = rows.length<5 && !search.value && !format.value
      reset.disabled = !search.value && !format.value
      count.hidden = filters.hidden
      count.textContent = (visible.length ? 'Видно '+stats(visible) : 'Нет совпадений')+'\nВсего '+stats(rows)
      toggle.setAttribute('aria-pressed',String(active))
      summary.hidden = !active && !rows.length && !previous
      summary.setAttribute('aria-expanded',String(expanded))
      summary.textContent = rows.length ? 'Кодов '+rows.length+' · '+total(rows)+' шт.' : 'Ведомость'
      panel.hidden = !expanded
      clear.hidden = download.hidden = !rows.length
      undo.hidden = !previous
      status.textContent = message
    }

    function item(row){
      if(format.value && format.value !== row.type) return
      const product = lookup?.({type:row.type,text:row.text})
      const fields = product ? [product.brand,product.name,product.grams+' г'] : []
      const query = search.value.trim().toLowerCase()
      if(query && !row.text.toLowerCase().includes(query) && !fields.join(' ').toLowerCase().includes(query)) return
      const node = element('div','row')
      const open = element('button','open',row.type)
      if(product){
        open.append(element('span','product',product.brand+' · '+product.name),
          element('span','weight',product.grams+' г'))
      }
      open.append(element('span','code',row.text))
      open.onclick = () => onOpen({type:row.type,text:row.text})
      const quantity = element('span','quantity',String(row.quantity))
      function step(name,label,delta){
        const button = element('button',name,label)
        button.setAttribute('aria-label',(delta === 1 ? 'Увеличить' : 'Уменьшить')+' количество '+row.type+' '+row.text)
        button.onclick = () => {
          if(!rows.includes(row)) return
          if(delta>0 && total(rows)===Number.MAX_SAFE_INTEGER){
            status.textContent = 'Достигнуто максимальное количество единиц.'
            return
          }
          invalidatePreview()
          edited = {type:row.type,text:row.text,button:button.className}
          previous = rows.map(item=>({...item}))
          row.quantity += delta
          if(row.quantity){
            quantity.textContent = String(row.quantity)
            update('Количество · '+row.quantity)
          } else {
            rows = rows.filter(item=>item !== row)
            render('Позиция удалена')
            undo.focus()
          }
        }
        return button
      }
      node.append(open,step('minus','−',-1),quantity,step('plus','+',1))
      return node
    }

    function render(message,focus){
      const nodes = []
      visible = []
      for(const row of rows){
        const node = item(row)
        if(!node) continue
        nodes.push(node)
        visible.push(row)
      }
      list.replaceChildren(...nodes)
      update(message)
      if(focus){
        const index = visible.findIndex(row=>same(row,focus))
        if(index<0) summary.focus()
        else Array.from(nodes[index].children).find(child=>child.className===focus.button).focus()
      }
    }

    function refreshProducts(){
      const button = document.activeElement
      const index = Array.from(list.children).findIndex(node=>Array.from(node.children).includes(button))
      const row = visible[index]
      render('',row && {type:row.type,text:row.text,button:button.className})
    }

    search.oninput = format.onchange = () => {
      render('')
      list.scrollTop = 0
      if(filters.hidden) summary.focus()
    }
    reset.onclick = () => {
      search.value = format.value = ''
      search.oninput()
      if(!filters.hidden) search.focus()
    }

    function resetLatch(){
      latch = null
      misses = 0
    }

    function miss(){
      if(latch && ++misses >= 3) resetLatch()
    }

    function hit(record){
      if(!active) return 'disabled'
      if(!valid(record)) return 'invalid'
      misses = 0
      if(same(latch,record)) return 'held'
      latch = {type:record.type,text:record.text}
      const existing = rows.find(row=>same(row,latch))
      if(existing){
        status.textContent = 'Повтор · '+(visible.includes(existing) ? '' : 'скрыт фильтром · ')+'уже учтено '+existing.quantity+' шт.'
        return 'duplicate'
      }
      if(rows.length >= limit || total(rows)===Number.MAX_SAFE_INTEGER){
        status.textContent = (rows.length >= limit ? 'Лимит '+limit+' кодов.' : 'Достигнуто максимальное количество единиц.')+' Скачайте ведомость и очистите серию.'
        return 'full'
      }
      invalidatePreview()
      const row = {...latch,quantity:1}
      rows.unshift(row)
      const node = item(row)
      if(node){
        visible.unshift(row)
        list.prepend(node)
      }
      let message = 'Добавлено · '+(node ? '' : 'скрыто фильтром · ')+row.type+' '+row.text
      // Undo only the manual edit, retaining subsequent scans.
      if(previous && !previous.some(item=>same(item,row))){
        if(previous.length < limit && total(previous)<Number.MAX_SAFE_INTEGER) previous.unshift({...row})
        else {
          previous = null
          edited = null
          message = 'Добавлено'+(node ? '' : ' · скрыто фильтром')+'. Отмена превысит лимит.'
        }
      }
      update(message)
      return 'added'
    }

    toggle.onclick = () => {
      dismiss()
      active = !active
      expanded = false
      resetLatch()
      update(active ? 'Серия хранится только в этой вкладке до перезагрузки.' : '')
      onChange(active)
    }
    summary.onclick = () => {
      if(expanded) dismiss()
      expanded = !expanded
      update(!rows.length && expanded ? 'Ведомость пуста' : '')
    }
    clear.onclick = () => {
      if(!rows.length) return
      invalidatePreview()
      edited = null
      previous = rows
      rows = []
      render('Серия очищена')
      undo.focus()
    }
    undo.onclick = () => {
      if(!previous) return
      invalidatePreview()
      rows = previous
      previous = null
      render('Изменение отменено',edited)
      if(!edited) summary.focus()
      edited = null
    }
    let revision = 0, pending = null
    function dismiss(message=''){
      revision++
      pending = null
      preview.textContent = ''
      confirm.hidden = cancel.hidden = true
      error.textContent = message
    }
    function invalidatePreview(){
      if(!cancel.hidden) dismiss('Серия изменилась. Выберите файл заново.')
    }
    const input = element('input','file')
    input.type = 'file'
    input.accept = '.json'
    choose.onclick = () => {
      dismiss()
      input.click()
    }
    input.onchange = async() => {
      const file = input.files[0]
      input.value = ''
      if(!file || !expanded) return
      dismiss()
      if(!/\.json$/i.test(file.name)) return dismiss('Выберите файл .json.')
      if(file.size>2**21) return dismiss('Файл больше 2 МиБ.')
      if(!file.size) return dismiss('Файл пуст.')
      const current = revision
      cancel.hidden = false
      preview.textContent = 'Чтение файла…'
      let buffer
      try {
        buffer = await file.arrayBuffer()
      } catch {
        if(current===revision) dismiss('Не удалось прочитать файл. Попробуйте ещё раз.')
        return
      }
      if(current!==revision) return
      try {
        pending = parseSeries(buffer)
      } catch(err){
        dismiss(err.message)
        return
      }
      preview.textContent = 'В файле '+stats(pending)+'. Заменить всю серию?'
      confirm.hidden = false
      cancel.focus()
    }
    cancel.onclick = () => {
      dismiss()
      choose.focus()
    }
    confirm.onclick = () => {
      if(!pending) return
      previous = rows
      rows = pending
      edited = null
      dismiss()
      search.value = format.value = ''
      list.scrollTop = 0
      render('Серия восстановлена · '+stats(rows))
      undo.focus()
    }
    download.onclick = () => {
      if(!rows.length) return
      error.textContent = ''
      try {
        const link = document.createElement('a')
        const blob = new Blob([JSON.stringify(rows,null,2)],{type:'application/json'})
        const url = URL.createObjectURL(blob)
        try {
          link.href = url
          link.download = 'hookah-series.json'
          link.click()
        } finally { setTimeout(()=>URL.revokeObjectURL(url),30000) }
      } catch {
        error.textContent = 'Не удалось скачать ведомость. Попробуйте ещё раз.'
      }
    }

    update('')
    return {enabled:()=>active,hit,miss,resetLatch,refreshProducts}
  }

  window.ScanSeries = {create}
})()
