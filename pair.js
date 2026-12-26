;(function(){
  'use strict'

  function element(tag,className,text){
    const node = document.createElement(tag)
    node.className = className
    if(text) node.textContent = text
    if(tag === 'button') node.type = 'button'
    return node
  }

  function create({container,actions,onChange}){
    const normalize = window.ScanCodes?.gtin
    const hint = 'Сверяем номер товара, не подлинность'
    const panel = element('div','pair-panel')
    const pinned = element('p','pair-number')
    const cancel = element('button','pair-button','Отменить сверку')
    panel.append(pinned,cancel,element('p','pair-hint',hint))
    container.hidden = true
    container.replaceChildren(panel)

    const result = element('div','pair-result')
    const status = element('div','pair-status')
    status.setAttribute('role','status')
    status.setAttribute('aria-atomic','true')
    const select = element('button','pair-button')
    result.append(status,select,element('p','pair-hint',hint))
    result.hidden = true
    actions.append(result)

    let reference = null, current = null

    function render(compare){
      container.hidden = !reference
      pinned.textContent = reference ? 'Эталон · '+reference : ''
      result.hidden = !reference && !current && typeof normalize==='function'
      select.hidden = !current
      select.textContent = !reference ? 'Сверить со следующим'
        : current===reference ? 'Отменить сверку' : 'Заменить эталон'
      status.className = 'pair-status'
      status.replaceChildren()
      if(typeof normalize!=='function'){
        status.textContent = 'Сверка недоступна. Перезагрузите страницу.'
      } else if(reference){
        const same = current===reference
        const title = !compare ? 'Эталон выбран. Сканируйте следующую упаковку.'
          : !current ? 'Невозможно сравнить · нет корректного GTIN'
          : same ? 'Номера совпадают' : 'Номера различаются'
        if(compare) status.className += !current ? ' pair-unknown' : same ? ' pair-match' : ' pair-different'
        status.append(element('strong','pair-title',title),element('p','pair-number',pinned.textContent))
        if(compare && current) status.append(element('p','pair-number','Сейчас · '+current))
      }
    }

    function change(next){
      if(reference===next) return
      reference = next
      render(false)
      onChange?.(reference)
    }

    function clear(){
      change(null)
    }

    cancel.onclick = clear
    select.onclick = () => {
      if(current) change(current===reference ? null : current)
    }

    function describe(record){
      current = typeof normalize==='function' ? normalize(record) : null
      render(true)
    }

    return {describe,clear}
  }

  window.ScanPair = {create}
})()
