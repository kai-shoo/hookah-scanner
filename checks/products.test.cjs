const test = require('node:test')
const assert = require('node:assert/strict')
const {manual} = require('../codes.js')
const {parse} = require('../products.js')

const row = {brand:'Тест',name:'Белый чай',grams:25,gtin:'0036000291452'}
const canonical = {...row,gtin:'00036000291452'}
const header = 'brand,name,grams,gtin\n'
const csv = 'Тест,Белый чай,25,0036000291452'
function normalize({type,text}){
  const {record} = manual(text)
  return record?.type===type ? text.padStart(14,'0') : null
}
const load = rows=>parse(JSON.stringify(rows),'json',normalize)

test('browser API in an isolated tab with no DOM, storage or network',()=>{
  const window = {}
  require('node:vm').runInNewContext(require('node:fs').readFileSync(require.resolve('../products.js'),'utf8'),{window,TextEncoder})
  const list = window.ScanProducts.parse('\ufeff'+JSON.stringify([row]),'json',normalize)
  assert.deepEqual({...list.find(canonical.gtin)},canonical)
})

test('normalizes whitespace, preserves zeros, deduplicates canonical keys and protects results',()=>{
  const list = load([{...row,brand:' Тест ',name:' Белый\t \nчай ',grams:' 25 '},canonical])
  assert.equal(list.size,1)
  assert.deepEqual(list.find(canonical.gtin),canonical)
  assert.ok(!list.find(row.gtin))
  assert.ok(Object.isFrozen(list.search('')[0]))
  assert.throws(()=>load([row,canonical,{...row,grams:26}]),/Строка 3.*GTIN/)
  assert.throws(()=>load([row,{...row,name:'Другой'}]),/Строка 2.*GTIN/)
})

test('CSV accepts reordered quoted headers, both separators, embedded quotes and line breaks',()=>{
  for(const sep of [',',';']){
    const text = '\ufeff"gtin"|name|brand|grams\r\n"0036000291452"|"Чай, ""А"";\r\nБ"| Тест |25\r\n'.replaceAll('|',sep)
    assert.deepEqual(parse(text,'csv',normalize).search(''),[{...canonical,name:'Чай, "А"; Б'}])
    assert.throws(()=>parse(text+'bad','csv',normalize),/Строка 4/)
  }
})

test('invalid CSV cannot silently drop or shift fields',()=>{
  for(const bad of ['"a,b,25,0036000291452','a,b"c,25,0036000291452','"a"x,b,25,0036000291452',csv+',x','a,b','\n'+csv]){
    assert.throws(()=>parse(header+csv+'\n'+bad,'csv',normalize),/Строка 3/)
  }
  for(const bad of ['brand,brand,grams,gtin','brand,name,gtin','brand,name,grams,gtin,serial']){
    assert.throws(()=>parse(bad+'\n'+csv,'csv',normalize),/Строка 1/)
  }
})

test('CSV and JSON preserve punctuation and escaped text without interpreting it as keys or markup',()=>{
  const name = '<b>Тест</b> } "gtin": "0", \\'
  const json = load([{...row,name,grams:99999},{...row,gtin:'10012345000017'}])
  const list = parse(header+'Тест,"'+name.replaceAll('"','""')+'",99999,'+row.gtin,'csv',normalize)
  assert.deepEqual(list.search(''),json.search('',1))
  assert.equal(json.find(canonical.gtin).name,name)
  assert.equal(json.size,2)
  const duplicate = JSON.stringify([row]).replace('"gtin":','"\\u0067tin":"0","gtin":')
  assert.throws(()=>parse(duplicate,'json',normalize),/Строка 1/)
})

test('rejects the entire import without echoing private data',()=>{
  for(const bad of [null,[],{},1,{...row,serial:'secret'},{...row,brand:' '},{...row,name:4},{...row,name:'A\0B'},
    ...[0,-1,1.2,100000,'5g','1e2','',true].map(grams=>({...row,grams})),
    ...[4006381333931,'0036000291453','00000000000000','01'+canonical.gtin+'21secret','(01)'+canonical.gtin+'(21)secret'].map(gtin=>({...row,gtin}))]){
    assert.throws(()=>load([row,bad]),error=>/Строка 2/.test(error.message) && !error.message.includes('secret'))
  }
  for(const normalizeBad of [undefined,()=>null,()=>row.gtin,()=>{throw Error('secret')}]){
    assert.throws(()=>parse(header+csv,'csv',normalizeBad),/GTIN/)
  }
})

test('rejects malformed, empty and unsupported files',()=>{
  for(const bad of ['','{}','[]','[null','[{"brand":"x",'+JSON.stringify(row).slice(1)+']']){
    assert.throws(()=>parse(bad,'json',normalize),/Строка/)
  }
  assert.throws(()=>parse(header,'csv',normalize),/1000/)
  assert.throws(()=>parse(csv,'xml',normalize),/CSV/)
})

test('UTF-8 byte limit and raw record limit include duplicates',()=>{
  const base = header+csv
  const exact = base.padEnd(base.length+2*1024*1024-Buffer.byteLength(base))
  assert.equal(parse(exact,'csv',normalize).size,1)
  assert.throws(()=>parse(exact+' ','csv',normalize),/2 МиБ/)
  assert.equal(load(Array(1000).fill(row)).size,1)
  assert.throws(()=>load(Array(1001).fill(row)),/Строка 1001/)
  assert.throws(()=>parse(header+(csv+'\n').repeat(1001),'csv',normalize),/Строка 1002/)
})

test('case-insensitive substring search across fields in input order with configurable limits',()=>{
  const rows = Array.from({length:22},(_,i)=>{
    let gtin = String(100000000000+i)
    for(let d=0;d<10;d++) if(manual(gtin+d).record) return {...row,gtin:gtin+d,grams:i+1}
  })
  const list = load(rows)
  assert.equal(list.search(' тЕсТ  бЕлый\tЧАЙ ').length,20)
  assert.equal(list.search('Чай',50).length,22)
  assert.equal(list.search('',0).length,0)
  assert.equal(list.search('22').some(item=>item.grams===22),true)
  assert.equal(list.search(rows[3].gtin)[0].grams,4)
  assert.deepEqual(list.search('кофе'),[])
  assert.equal(list.search('',1)[0].grams,1)
})

test('JSON cannot hide nested values behind repeated GTIN keys',()=>{
  const text = JSON.stringify(row)
  for(const value of ['{}','[{}]','{"hidden":"secret"}']){
    const bad = text.replace('"gtin":','"gtin":'+value+',"gtin":')
    assert.throws(()=>parse('['+text+','+bad+']','json',normalize),/Строка 2/)
  }
})

test('JSON syntax reports physical lines even without a position in the engine error',()=>{
  const prefix = '[\r\n'+JSON.stringify(row)+',\r\n'
  for(const bad of ['oops]',']','{"brand":invalid}]','{"brand":"bad\\q"}]','{"brand":']){
    assert.throws(()=>parse(prefix+bad,'json',normalize),/Строка 3/)
  }
})
