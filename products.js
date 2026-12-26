;(function(){
  'use strict'

  const fields = ['brand','name','grams','gtin']

  function fail(line,message){
    throw Error('Строка '+line+'. '+message)
  }

  function squish(text){
    return text.trim().replace(/\s+/gu,' ')
  }

  function label(value,key,line){
    const text = typeof value==='string' ? squish(value) : ''
    if(!text || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(text)) fail(line,'Проверьте текст поля '+key+'.')
    return text
  }

  function jsonRows(text,add){
    // Decode scalar tokens separately so JSON.parse never overwrites a key.
    const scalar = /"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y
    let i = 0, line = 1, record = 0
    function syntax(){
      fail(line,'Проверьте синтаксис JSON.')
    }
    function space(){
      while(text[i]===' ' || text[i]==='\t' || text[i]==='\n'){
        if(text[i]==='\n') line++
        i++
      }
    }
    function take(char){
      space()
      if(text[i]!==char) return false
      i++
      return true
    }
    function read(){
      space()
      scalar.lastIndex = i
      const token = scalar.exec(text)
      if(!token) syntax()
      i = scalar.lastIndex
      return JSON.parse(token[0])
    }

    if(!take('[')) fail(line,'Нужен массив объектов JSON.')
    if(!take(']')){
      do {
        record++
        if(!take('{')){
          if(text[i]!=='[') read()
          fail(record,'Нужен объект JSON.')
        }
        const row = Object.create(null)
        if(!take('}')){
          do {
            const key = read()
            if(typeof key!=='string' || !take(':')) syntax()
            if(!fields.includes(key)) fail(record,'Нужны только поля brand, name, grams, gtin.')
            if(Object.hasOwn(row,key)) fail(record,'Повторяющееся поле JSON.')
            space()
            if(text[i]==='{' || text[i]==='[') fail(record,'Вложенные объекты и массивы не допускаются.')
            row[key] = read()
          } while(take(','))
          if(!take('}')) syntax()
        }
        add(row,record)
      } while(take(','))
      if(!take(']')) syntax()
    }
    space()
    if(i!==text.length) syntax()
  }

  function csvRows(text,add){
    const separator = text.split('\n',1)[0].includes(';') ? ';' : ','
    let header, line = 1, i = 0
    while(i<text.length){
      const start = line, cells = []
      while(true){
        if(cells.length===fields.length) fail(start,'Лишние столбцы CSV.')
        let value
        if(text[i]==='"'){
          const begin = ++i
          while(i<text.length){
            if(text[i]==='"'){
              if(text[i+1]!=='"') break
              i++
            } else if(text[i]==='\n') line++
            i++
          }
          if(i===text.length) fail(start,'Не закрыты кавычки CSV.')
          value = text.slice(begin,i++).replaceAll('""','"')
          while(text[i]===' ' || text[i]==='\t') i++
          if(i<text.length && text[i]!==separator && text[i]!=='\n') fail(start,'Лишние символы после кавычек.')
        } else {
          const begin = i
          while(i<text.length && text[i]!==separator && text[i]!=='\n'){
            if(text[i]==='"') fail(start,'Неожиданные кавычки CSV.')
            i++
          }
          value = text.slice(begin,i)
        }
        cells.push(value.trim())
        if(text[i]!==separator) break
        i++
      }
      if(cells.length!==fields.length) fail(start,'В CSV должно быть четыре столбца.')
      if(!header){
        if(!fields.every(key=>cells.includes(key))) fail(start,'Нужен заголовок CSV с полями brand, name, grams, gtin.')
        header = cells
      } else {
        add(Object.fromEntries(header.map((key,index)=>[key,cells[index]])),start)
      }
      i++
      line++
    }
  }

  function parse(text,format,normalize){
    if(typeof text!=='string') fail(1,'Нужен текст файла.')
    const bytes = 2*1024*1024
    if(text.length>bytes || new TextEncoder().encode(text).length>bytes) fail(1,'Размер файла превышает 2 МиБ.')
    if(typeof normalize!=='function') fail(1,'Недоступна проверка GTIN.')
    const products = new Map()
    let count = 0
    function add(row,line){
      if(++count>1000) fail(line,'Допускается до 1000 записей.')
      if(Object.keys(row).length!==fields.length || !fields.every(key=>Object.hasOwn(row,key))){
        fail(line,'Нужны только поля brand, name, grams, gtin.')
      }
      const brand = label(row.brand,'brand',line), name = label(row.name,'name',line)
      const grams = typeof row.grams==='string' && /^\d+$/.test(row.grams.trim()) ? Number(row.grams) : row.grams
      if(!Number.isInteger(grams) || grams<1 || grams>99999) fail(line,'Масса должна быть целым числом от 1 до 99 999 г.')
      const number = typeof row.gtin==='string' ? row.gtin.trim() : ''
      if(!/^\d{13,14}$/.test(number)) fail(line,'Нужен GTIN строкой из 13 или 14 цифр.')
      let gtin
      try {
        gtin = normalize({type:number.length===13?'EAN-13':'GTIN-14',text:number})
      } catch {
        fail(line,'Ошибка проверки GTIN.')
      }
      if(gtin!==number.padStart(14,'0')) fail(line,'Проверьте GTIN и контрольную цифру.')
      const previous = products.get(gtin)
      if(!previous) products.set(gtin,Object.freeze({brand,name,grams,gtin}))
      else if(previous.brand!==brand || previous.name!==name || previous.grams!==grams){
        fail(line,'Для этого GTIN уже указаны другие данные упаковки.')
      }
    }

    text = text.replace(/^\ufeff/,'').replace(/\r\n?/g,'\n')
    if(format==='csv') csvRows(text,add)
    else if(format==='json') jsonRows(text,add)
    else fail(1,'Выберите CSV или JSON.')
    if(!count) fail(1,'Нужно от 1 до 1000 записей.')

    const index = Array.from(products.values(),product=>({
      product,
      text:fields.map(key=>product[key]).join(' ').toLowerCase()
    }))
    function search(query,limit=20){
      if(typeof query!=='string' || !Number.isInteger(limit) || limit<1) return []
      const needle = squish(query).toLowerCase()
      const matches = []
      for(const entry of index){
        if(entry.text.includes(needle)) matches.push(entry.product)
        if(matches.length===limit) break
      }
      return matches
    }
    return Object.freeze({size:products.size,find:gtin=>products.get(gtin),search})
  }

  if(typeof module!=='undefined' && module.exports) module.exports = {parse}
  else window.ScanProducts = {parse}
})()
