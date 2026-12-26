const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')

const product = {brand:'Тест',name:'<Мята>',grams:50,gtin:'04601234567893'}
const gtin = record => record.code || null
const record = {code:product.gtin}
const file = (name='мой.CSV',text='ok',size=2**21) => ({name,size,text:async()=>text})
const flatten = node => [node,...node.children.flatMap(flatten)]
const content = node => flatten(node).map(n=>n.textContent).join(' ')

function mount(enabled=true){
  let active, changes = 0
  const created = [], calls = []
  function createElement(tag){
    const node = {
      tag,children:[],textContent:'',value:'',
      setAttribute(key,value){ this[key] = value },
      append(...nodes){ this.children.push(...nodes) },
      replaceChildren(...nodes){ this.children = nodes },
      focus(){ active = this },
      click(){ this.clicked = true; this.onclick?.() }
    }
    created.push(node)
    return node
  }
  const window = {ScanCodes:{gtin}}
  if(enabled) window.ScanProducts = {
    parse(text,format,normalize){
      calls.push([text,format,normalize])
      if(text==='bad') throw Error('Ошибка строки 2')
      const row = {...product,brand:text}
      return {
        size:1,find:id=>id===product.gtin ? row : null,
        search(query,limit=20){
          if(query==='все') return Array(30).fill(row).slice(0,limit)
          return query==='Мята' ? [row] : []
        }
      }
    }
  }
  vm.runInNewContext(fs.readFileSync(require.resolve('../product-panel.js'),'utf8'),{window,document:{createElement}})
  const container = createElement('div'), dialog = createElement('div')
  const api = window.ProductPanel.create({container,onChange(){ changes++ }})
  const control = key => flatten(container).find(n=>[n.type,n.tag,n.className,n.role].includes(key))
  const choose = control('button')
  function load(data){
    choose.click()
    const input = created.findLast(n=>n.type==='file')
    assert.ok(input.clicked)
    assert.ok(!flatten(container).includes(input))
    input.files = data ? [data] : []
    return input.onchange()
  }
  return {api,container,dialog,control,load,calls,choose,changes:()=>changes,active:()=>active}
}

test('disconnected, matched, missing and invalid records in a reused dialog',async()=>{
  const {api,dialog,load,calls,changes,control,container} = mount()
  assert.ok(!control('details').open)
  assert.equal(api.lookup(record),null)
  api.describe(dialog,record)
  assert.equal(dialog.children.length,0)
  await load(file())
  assert.deepEqual(calls,[['ok','csv',gtin]])
  assert.equal(changes(),1)
  assert.match(content(container),/мой.CSV/)
  assert.match(content(container),/1/)
  assert.equal(api.lookup(record).name,product.name)
  api.describe(dialog,record)
  assert.match(content(dialog),/ok.*<Мята>.*50 г.*04601234567893/)
  api.describe(dialog,{code:'00000000000000'})
  assert.match(content(dialog),/нет|не найден/i)
  assert.doesNotMatch(content(dialog),/Мята/)
  api.describe(dialog,{})
  assert.equal(dialog.children.length,0)
})

test('failed or cancelled replacement keeps the index and search, successful JSON resets both',async()=>{
  const {api,load,calls,changes,control,container} = mount()
  await load(file())
  const search = control('search')
  search.value = 'Мята'
  search.oninput()
  assert.match(content(container),/<Мята>/)
  for(const invalid of [file('a.csv','ok',2**21+1),file('x.txt'),file('x.csv','',0),
    {name:'a.csv',size:1,text:async()=>{ throw Error() }},file('x.json','bad')]){
    await load(invalid)
    assert.ok(control('alert').textContent)
    assert.equal(api.lookup(record).brand,'ok')
    assert.equal(changes(),1)
    assert.equal(search.value,'Мята')
  }
  assert.equal(calls.length,2)
  await load()
  assert.equal(changes(),1)
  await load(file('new.json','new'))
  assert.deepEqual(calls.at(-1),['new','json',gtin])
  assert.equal(changes(),2)
  assert.equal(search.value,'')
  assert.equal(control('alert').textContent,'')
  assert.equal(api.lookup(record).brand,'new')
  assert.doesNotMatch(content(container),/мой.CSV/)
})

test('latest selection wins, disconnect clears data and focus returns even during a read',async()=>{
  const {load,api,container,changes,control,active,choose} = mount()
  let resolve
  const pending = ()=>load({...file('pending.csv'),text:()=>new Promise(done=>{ resolve = done })})
  const first = pending()
  await load(file())
  resolve('late')
  await first
  assert.equal(api.lookup(record).brand,'ok')
  const search = control('search')
  search.value = 'Мята'
  search.oninput()
  const second = pending()
  control('product-disconnect').click()
  resolve('late')
  await second
  assert.equal(api.lookup(record),null)
  assert.equal(changes(),2)
  assert.equal(active(),choose)
  assert.equal(search.value,'')
  assert.doesNotMatch(content(container),/мой.CSV|pending.csv|<Мята>/)
})

test('missing parser disables selection with an explanation',()=>{
  const {choose,control} = mount(false)
  assert.ok(choose.disabled)
  assert.ok(control('alert').textContent)
})

test('search limits the displayed list, explains empty results and clears on blank input',async()=>{
  const {load,control,container} = mount()
  await load(file())
  const search = control('search')
  search.value = 'все'
  search.oninput()
  assert.equal(control('product-results').children.length,20)
  assert.match(content(container),/Первые 20/)
  search.value = 'нет'
  search.oninput()
  assert.equal(control('product-results').children.length,0)
  assert.match(content(container),/Ничего не найдено/)
  search.value = ' '
  search.oninput()
  assert.doesNotMatch(content(container),/Ничего не найдено/)
})
