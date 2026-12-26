;(function(){
  'use strict'

  function checkDigit(text){
    let sum = 0
    for(let i=text.length-2, weight=3;i>=0;i--, weight=4-weight){
      sum += Number(text[i])*weight
    }
    return (10-sum%10)%10
  }

  function manual(text){
    if(typeof text!=='string' || !/^\d{13,14}$/.test(text)){
      return {error:'Введите 13 или 14 цифр без пробелов.'}
    }
    if(/^0+$/.test(text)) return {error:'Номер не может состоять только из нулей.'}
    const expected = checkDigit(text)
    if(expected!==Number(text.at(-1))){
      return {error:'Неверная контрольная цифра, ожидается '+expected+'. Сверьте номер с упаковкой.'}
    }
    return {record:{type:text.length===13?'EAN-13':'GTIN-14',text}}
  }

  function matrixNumber(text){
    const data = text.replace(/^(?:\]d2)?\x1d?/,'')
    const head = /^(?:01|\(01\))(\d{14})/.exec(data)
    if(!head) return
    const tail = data.slice(head[0].length)
    if(!tail) return head[1]

    // Only the GTIN checksum is verified by manual(). Recognize a bounded
    // set of immediate continuations, without validating all GS1 fields.
    const readable = data.startsWith('(01)')
    const next = readable ? /^\((\d{2,4})\)/.exec(tail)
      : /^\x1d?(240|310[0-5]|\d{2})/.exec(tail)
    if(!next) return
    const ai = next[1], value = tail.slice(next[0].length)
    if(/^(?:10|21|240|9\d)$/.test(ai)){
      if(/^(?!\(\d{2,4}\))[^\p{Cc}\p{Cf}]/u.test(value)) return head[1]
      return
    }
    if(!/^(?:20|1[123567]|310[0-5])$/.test(ai)) return
    const field = (ai==='20' ? /^\d{2}/ : /^\d{6}/).exec(value)
    if(!field) return
    const rest = value.slice(field[0].length)
    if(!rest || (readable ? /^\(\d{2,4}\)/ : /^\x1d?\d{2}/).test(rest)) return head[1]
  }

  function qrSummary(text){
    const value = text.trim()
    if(/^wifi:\S/i.test(value)) return 'Сеть Wi-Fi · В истории может сохраниться пароль.'
    if(/^mailto:\S/i.test(value)) return 'Электронная почта'
    if(/^tel:\S/i.test(value)) return 'Телефонный номер'
    if(/^sms(?:to)?:\S/i.test(value)) return 'Сообщение SMS'
    if(/^begin:vcard[\r\n]/i.test(value) && /[\r\n]end:vcard$/i.test(value)) return 'Контакт · vCard'

    // Let the browser resolve credentials, unusual IP notation and backslashes.
    try {
      const {protocol,host} = new URL(value)
      if(protocol==='http:' || protocol==='https:'){
        if(host.length>261 || /[\p{Cc}\p{Cf}]/u.test(host)){
          return 'Веб-адрес · Не удалось безопасно показать хост целиком.'
        }
        return 'Веб-адрес · '+protocol.slice(0,-1).toUpperCase()+' · Фактический хост — '+host
      }
    } catch {}
    return 'QR-код · Текстовые данные'
  }

  function analyze(record){
    if(typeof record?.text!=='string') return {summary:''}
    const {type,text} = record
    if(type==='QR') return {summary:qrSummary(text)}

    let number = text, format, tentative = false
    if(type==='Data Matrix'){
      number = matrixNumber(text)
      const sample = /^(\d{14})[^\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]{15}$/u.exec(text)?.[1]
      if(sample && !manual(sample).error){
        // A plausible AI 01 prefix may also pass the sample checksum.
        // Never reinterpret a damaged or ambiguous GS1 scan as a sample.
        if(/^01\d{14}/.test(text)) return {summary:'Data Matrix · Не удалось однозначно определить номер товара.'}
        number = sample
        tentative = true
        format = 'Data Matrix · Предположительно извлечено по образцу табачного кода'
      } else {
        if(!number) return {summary:'Data Matrix · Двумерный код'}
        format = 'GS1 Data Matrix · AI 01'
      }
    } else if(type==='EAN-13' || type==='GTIN-14'){
      if(!/^\d+$/.test(text) || text.length!==(type==='EAN-13'?13:14)) return {summary:'Номер не соответствует формату.'}
      format = type==='EAN-13'?'Линейный штрихкод':'Номер товара'
    } else return {summary:''}

    const {error} = manual(number)
    const summary = format+' · GTIN-'+number.length+' · '+number+'\n'
      +(error || 'Контрольная цифра '+number.at(-1)+' верна. '
        +(type==='Data Matrix'?'Остальные поля кода не проверялись. ':'')
        +'Подлинность товара не проверялась.')
    return {summary,gtin:error ? null : number.padStart(14,'0'),tentative}
  }

  function gtin(record){
    if(record?.type==='QR') return null
    return analyze(record).gtin ?? null
  }

  function details(record){
    return analyze(record).summary
  }

  function addCopy(container,gtin,tentative){
    const label = tentative?'предполагаемый GTIN':'GTIN'
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = 'Копировать '+label
    button.setAttribute('aria-live','polite')
    const field = document.createElement('input')
    field.className = 'codes-gtin'
    field.setAttribute('aria-label',label+' для ручного копирования')
    field.readOnly = true
    field.value = gtin
    field.hidden = true
    button.onclick = async () => {
      try {
        await navigator.clipboard.writeText(gtin)
        field.hidden = true
        button.textContent = tentative?'Предполагаемый GTIN скопирован':'GTIN скопирован'
      } catch {
        button.textContent = 'Скопируйте '+label+' вручную'
        field.hidden = false
        field.focus()
        field.select()
      }
    }
    container.append(button,field)
  }

  function describe(container,record){
    const {summary,gtin,tentative} = analyze(record)
    container.replaceChildren()
    if(summary){
      const p = document.createElement('p')
      p.className = 'codes-summary'
      p.textContent = summary
      container.appendChild(p)
      if(gtin && record.type==='Data Matrix') addCopy(container,gtin,tentative)
    }
  }

  let sequence = 0
  function mount(container,onSubmit){
    const form = document.createElement('form')
    form.className = 'codes-form'
    const label = document.createElement('label')
    label.textContent = 'Номер EAN-13 или GTIN-14'
    const input = document.createElement('input')
    input.id = 'codes-number-'+(++sequence)
    label.htmlFor = input.id
    input.inputMode = 'numeric'
    input.autocomplete = 'off'
    input.placeholder = '13 или 14 цифр'
    const button = document.createElement('button')
    button.type = 'submit'
    button.textContent = 'Ввести'
    const status = document.createElement('p')
    status.id = input.id+'-error'
    status.setAttribute('role','alert')
    input.setAttribute('aria-describedby',status.id)
    if(typeof onSubmit!=='function'){
      button.disabled = input.disabled = true
      status.textContent = 'Ручной ввод недоступен.'
    }
    input.oninput = () => {
      input.removeAttribute('aria-invalid')
      status.textContent = ''
    }
    form.onsubmit = event => {
      event.preventDefault()
      if(button.disabled) return
      const {error,record} = manual(input.value)
      if(error){
        input.setAttribute('aria-invalid','true')
        status.textContent = error
        input.focus()
        return
      }
      onSubmit(record)
      form.reset()
    }
    form.append(label,input,button,status)
    container.replaceChildren(form)
  }

  if(typeof module!=='undefined' && module.exports) module.exports = {manual,details,gtin}
  else window.ScanCodes = {mount,describe,gtin}
})()
