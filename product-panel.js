;(function(){
  'use strict'

  function element(tag,className,text){
    const node = document.createElement(tag)
    if(className) node.className = className
    if(text) node.textContent = text
    if(tag === 'button') node.type = 'button'
    return node
  }

  function card(product){
    const row = element('div','product-card')
    const title = [product.brand,product.name].filter(Boolean).join(' · ')
    const weight = product.grams ? product.grams+' г · ' : ''
    row.append(element('strong',null,title),element('p',null,weight+'GTIN '+product.gtin))
    return row
  }

  function create({container,onChange}){
    const panel = element('details','product-panel')
    const summary = element('summary',null,'Мой справочник')
    const count = element('span')
    summary.append(count)
    const hint = element('p',null,'CSV или JSON в UTF-8 до 2 МиБ, до 1000 записей. Данные доступны только в этой вкладке до перезагрузки.')
    const format = element('details','product-format')
    format.append(element('summary',null,'Примеры файлов'),
      element('p',null,'CSV · первая строка — заголовки'),
      element('code',null,'gtin,brand,name,grams\n04601234567893,Пример,Лайм,50'),
      element('p',null,'JSON · массив объектов, GTIN в кавычках'),
      element('code',null,'[{"gtin":"04601234567893","brand":"Пример","name":"Лайм","grams":50}]'))
    const actions = element('div','product-actions')
    const choose = element('button',null,'Выбрать файл')
    const disconnect = element('button','product-disconnect','Отключить и стереть из памяти')
    disconnect.hidden = true
    actions.append(choose,disconnect)
    const status = element('p','product-status')
    status.setAttribute('role','status')
    const warning = element('p')
    warning.setAttribute('role','alert')
    const search = element('input')
    search.type = 'search'
    search.autocomplete = 'off'
    search.placeholder = 'Бренд, название или GTIN'
    search.setAttribute('aria-label','Поиск по справочнику')
    search.hidden = true
    const feedback = element('p')
    feedback.setAttribute('role','status')
    const results = element('div','product-results')
    panel.append(summary,hint,format,actions,status,warning,search,feedback,results)
    container.replaceChildren(panel)

    let index = null, revision = 0
    const normalize = window.ScanCodes?.gtin
    const parse = window.ScanProducts?.parse
    if(typeof normalize !== 'function' || typeof parse !== 'function'){
      choose.disabled = true
      warning.textContent = 'Модуль справочника недоступен. Перезагрузите страницу.'
    }

    function renderSearch(){
      const query = search.value.trim()
      results.replaceChildren()
      feedback.textContent = ''
      if(!index || !query) return
      const matches = index.search(query,21)
      feedback.textContent = matches.length > 20 ? 'Первые 20 совпадений. Уточните запрос.'
        : matches.length ? 'Найдено · '+matches.length : 'Ничего не найдено'
      for(const product of matches.slice(0,20)) results.append(card(product))
    }

    function update(next,name){
      index = next
      status.textContent = index ? name+' · Записей '+index.size : 'Справочник отключён'
      count.textContent = index ? ' · '+index.size : ''
      warning.textContent = ''
      choose.textContent = index ? 'Заменить файл' : 'Выбрать файл'
      disconnect.hidden = search.hidden = !index
      search.value = ''
      renderSearch()
      onChange()
    }

    search.oninput = renderSearch
    disconnect.onclick = () => {
      revision++
      choose.focus()
      update(null)
    }

    const input = element('input')
    input.type = 'file'
    input.accept = '.csv,.json'
    choose.onclick = () => input.click()
    input.onchange = async() => {
      const file = input.files[0]
      if(!file) return
      input.value = ''
      const current = ++revision
      const extension = /\.(csv|json)$/i.exec(file.name)?.[1].toLowerCase()
      warning.textContent = ''
      choose.textContent = 'Чтение…'
      let next
      try {
        if(!extension) throw Error('Выберите файл .csv или .json.')
        if(file.size > 2**21) throw Error('Файл больше 2 МиБ.')
        if(!file.size) throw Error('Файл пуст.')
        const text = await file.text()
        if(current !== revision) return
        next = parse(text,extension,normalize)
        if(!next.size) throw Error('В файле нет записей.')
      } catch(error){
        if(current !== revision) return
        choose.textContent = index ? 'Заменить файл' : 'Выбрать файл'
        warning.textContent = (error.name === 'Error' && error.message || 'Не удалось прочитать файл.') +
          (index ? ' Прежний справочник подключён.' : '')
        return
      }
      update(next,file.name)
    }

    function lookup(record){
      const id = index && normalize(record)
      return id ? index.find(id) || null : null
    }

    function describe(target,record){
      target.replaceChildren()
      const id = index && normalize(record)
      if(!id) return
      const product = index.find(id)
      if(!product){
        target.append(element('p','product-missing','В моём справочнике нет этого GTIN'))
        return
      }
      target.append(element('p','product-source','Мой справочник'),card(product))
    }

    return {lookup,describe}
  }

  window.ProductPanel = {create}
})()
