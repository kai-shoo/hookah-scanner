const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')

const qr = text => ({type:'QR',text})
function mount(fail = false, lookup){
  let writes = 0, download, revoked, opened
  const changes = []
  const element = tag => ({
    tag,children:[],
    set textContent(value){ writes++; this.text = value },
    get textContent(){ return this.text },
    setAttribute(name,value){ writes++; this[name] = String(value) },
    append(...nodes){ writes++; this.children.push(...nodes) },
    prepend(node){ writes++; this.children.unshift(node) },
    replaceChildren(...nodes){ writes++; this.children = nodes },
    focus(){ document.activeElement = this },
    click(){
      if(this.tag !== 'a') return this.onclick()
      if(fail) throw Error()
      assert.equal(this.href,'blob:test')
    }
  })
  let picker
  const document = {createElement(tag){
    const node = element(tag)
    if(tag === 'input') node.click = () => { picker = node }
    return node
  }}
  const container = element('div'), window = {}
  const URL = {
    createObjectURL(blob){ download = blob; return 'blob:test' },
    revokeObjectURL(url){ revoked = url }
  }
  vm.runInNewContext(fs.readFileSync(require.resolve('../series.js'),'utf8'),
    {window,document,Blob,URL,TextDecoder,setTimeout:fn=>fn()})
  const api = window.ScanSeries.create({container,lookup,onChange:value=>changes.push(value),onOpen:r=>{ opened = r }})
  function flatten(node){ return [node,...node.children.flatMap(flatten)] }
  const control = name=>flatten(container).find(node=>node.className === 'series-'+name)
  const click = name=>control(name).click()
  return {api,control,click,changes,focused:()=>document.activeElement,writes:()=>writes,opened:()=>opened,revoked:()=>revoked,
    select(file){
      click('import')
      assert.equal(picker.type,'file')
      assert.equal(flatten(container).includes(picker),false)
      picker.files = [file]
      return picker.onchange()
    },
    async rows(){
      click('export')
      assert.equal(download.type,'application/json')
      return JSON.parse(await download.text())
    }}
}

test('mode, exact pairs and three consecutive misses gate feedback without DOM churn',async()=>{
  const h = mount(), {api,click,control} = h
  const a = qr('01')
  assert.equal(api.enabled(),false)
  assert.equal(api.hit(a),'disabled')
  click('toggle')
  assert.equal(api.enabled(),true)
  assert.equal(control('summary')['aria-expanded'],'false')
  for(const record of [null,{},qr(''),qr(1),{type:'?',text:'a'}]) assert.equal(api.hit(record),'invalid')
  assert.equal(api.hit(a),'added')
  const before = h.writes()
  for(let i=0;i<20;i++){
    api.miss()
    api.miss()
    assert.equal(api.hit({...a}),'held')
  }
  assert.equal(h.writes(),before)
  api.miss()
  api.miss()
  api.miss()
  assert.equal(api.hit(a),'duplicate')
  api.resetLatch()
  assert.equal(api.hit(a),'duplicate')
  const b = {type:'Data Matrix',text:a.text}
  assert.equal(api.hit(b),'added')
  assert.equal(api.hit(a),'duplicate')
  click('toggle')
  click('toggle')
  assert.equal(api.hit(a),'duplicate')
  assert.deepEqual(h.changes,[true,false,true])
  assert.deepEqual(await h.rows(),[b,a].map(row=>({...row,quantity:1})))
})

test('manual changes, removal and clear can be undone across scans without leaking fields',async()=>{
  const h = mount(), {api,click,control} = h
  click('toggle')
  click('summary')
  const a = qr(' <img>\u001d ')
  api.hit({...a,report:'secret'})
  click('open')
  assert.deepEqual(structuredClone(h.opened()),a)
  h.opened().text = 'changed'
  click('plus')
  assert.deepEqual(await h.rows(),[{...a,quantity:2}])
  assert.equal(h.revoked(),'blob:test')
  click('undo')
  click('minus')
  assert.equal(control('list').children.length,0)
  assert.equal(api.hit(a),'held')
  click('undo')
  click('plus')
  click('clear')
  assert.equal(control('list').children.length,0)
  assert.equal(api.hit(qr('b')),'added')
  click('undo')
  assert.deepEqual(await h.rows(),[{...qr('b'),quantity:1},{...a,quantity:2}])
  assert.match(control('summary').textContent,/2.*3/)
  assert.equal(mount().control('list').children.length,0)
})

test('limit never evicts rows, even when undo would exceed capacity',async()=>{
  const h = mount(), {api,click,control} = h
  click('toggle')
  for(let i=0;i<200;i++) assert.equal(api.hit(qr(String(i))),'added')
  assert.equal(api.hit(qr('200')),'full')
  assert.equal(api.hit(qr('200')),'held')
  assert.equal(api.hit(qr('0')),'duplicate')
  click('minus')
  assert.equal(api.hit(qr('200')),'added')
  assert.ok(control('undo').hidden)
  click('undo')
  const rows = await h.rows()
  assert.equal(rows.length,200)
  assert.equal(rows[0].text,'200')
  assert.equal(rows.at(-1).text,'0')
})

test('failed download reports an error and revokes its object URL',()=>{
  const h = mount(true)
  h.click('toggle')
  h.api.hit(qr('a'))
  h.click('export')
  assert.match(h.control('error').textContent,/скачать/)
  assert.equal(h.revoked(),'blob:test')
})

function filter(h,text,format = ''){
  h.control('search').value = text
  h.control('format').value = format
  h.control('search').oninput()
}

test('200 rows keep exact quantities, focus, order and full actions under both filters',async()=>{
  const h = mount(), {api,click,control} = h
  click('toggle')
  click('summary')
  for(let i=0;i<199;i++){
    api.hit(qr('code-'+i))
    assert.equal(control('filters').hidden,i<4)
  }
  const pair = {type:'Data Matrix',text:'code-17'}
  api.hit(pair)
  filter(h,' CODE-17 ','Data Matrix')
  assert.equal(control('list').children.length,1)
  const plus = control('plus')
  plus.focus()
  plus.click()
  plus.click()
  assert.equal(control('plus'),plus)
  assert.equal(h.focused(),plus)
  assert.match(control('count').textContent,/1 код.*3 шт.*200 код.*202 шт/s)
  const before = h.writes()
  assert.equal(api.hit(pair),'held')
  assert.equal(h.writes(),before)
  assert.equal(api.hit(qr('code-17')),'duplicate')
  assert.match(control('status').textContent,/Повтор.*фильтр/)
  assert.equal(h.writes(),before+1)
  assert.equal(control('plus'),plus)
  const rows = await h.rows()
  assert.equal(rows.length,200)
  assert.deepEqual(rows[0],{...pair,quantity:3})
  assert.equal(rows.find(row=>row.type==='QR' && row.text===pair.text).quantity,1)
  click('undo')
  assert.equal(control('quantity').textContent,'2')
  assert.equal(h.focused(),control('plus'))
  filter(h,'absent')
  assert.match(control('count').textContent,/Нет совпадений.*200 код.*201 шт/s)
  click('clear')
  assert.equal(control('export').hidden,true)
  click('undo')
  assert.equal((await h.rows()).length,200)
  click('reset')
  assert.equal(control('list').children.length,200)
  assert.equal(h.focused(),control('search'))
})

test('filters remain usable below threshold and report hidden additions',()=>{
  const h = mount(), {api,click,control} = h
  click('toggle')
  click('summary')
  for(let i=0;i<5;i++) api.hit(qr(String(i)))
  control('format').value = 'QR'
  control('format').onchange()
  click('minus')
  click('minus')
  assert.equal(control('filters').hidden,false)
  assert.equal(api.hit({type:'EAN-13',text:'4601234567893'}),'added')
  assert.match(control('status').textContent,/Добавлено.*фильтр/)
  assert.equal(control('list').children.length,3)
  click('reset')
  assert.equal(control('filters').hidden,true)
  assert.equal(h.focused(),control('summary'))
  assert.equal(control('code').textContent,'4601234567893')
})

test('product matches refresh without copying product data into edits or exports',async()=>{
  let product = {brand:'Тест',name:'<Лайм>',grams:50}
  const h = mount(false,record=>record.text==='3' ? product : null)
  const {api,click,control} = h
  click('toggle')
  click('summary')
  for(let i=0;i<5;i++) api.hit(qr(String(i)))
  for(const name of ['тест','ЛАЙМ','50 г']){
    filter(h,name)
    assert.equal(control('list').children.length,1)
    assert.equal(control('code').textContent,'3')
    assert.match(control('product').textContent,/Тест.*<Лайм>/)
    assert.equal(control('weight').textContent,'50 г')
  }
  click('plus')
  const rows = await h.rows()
  assert.deepEqual(rows[1],{...qr('3'),quantity:2})
  product = null
  api.refreshProducts()
  assert.equal(control('list').children.length,0)
  click('undo')
  click('reset')
  assert.equal(control('product'),undefined)
  product = {brand:'Другой',name:'Персик',grams:40}
  api.refreshProducts()
  filter(h,'персик')
  assert.equal(control('quantity').textContent,'1')
  assert.match(control('product').textContent,/Другой.*Персик/)
  assert.equal(control('weight').textContent,'40 г')
  control('minus').focus()
  api.refreshProducts()
  assert.equal(h.focused(),control('minus'))
})

const entry = (text,quantity=1,type='QR') => ({type,text,quantity})
function json(rows){
  const blob = new Blob([typeof rows==='string' ? rows : JSON.stringify(rows)])
  blob.name = 'hookah-series.json'
  return blob
}

test('restore previews exact pairs, cancels, replaces all filters and undoes across scans',async()=>{
  const h = mount(), {click,control,api} = h
  click('toggle')
  click('summary')
  api.hit(qr('old'))
  click('plus')
  filter(h,'old')
  const text = ' <img onerror=alert(1)>\u001d '
  const rows = [entry(text,2),entry(text,3,'Data Matrix'),entry('04601234567893',1,'GTIN-14'),entry('4601234567893',1,'EAN-13')]
  await h.select(json(rows))
  assert.match(control('preview').textContent,/4 кода.*7 шт/)
  assert.deepEqual(await h.rows(),[entry('old',2)])
  click('cancel')
  assert.equal(control('confirm').hidden,true)
  assert.deepEqual(await h.rows(),[entry('old',2)])
  await h.select(json(rows))
  click('confirm')
  assert.equal(control('search').value,'')
  assert.equal(control('code').textContent,text)
  assert.deepEqual(await h.rows(),rows)
  api.hit(qr('next'))
  click('undo')
  assert.deepEqual(await h.rows(),[entry('next'),entry('old',2)])
})

test('invalid files preserve current rows and undo, including late invalid records',async()=>{
  const h = mount()
  h.click('toggle')
  h.click('summary')
  h.api.hit(qr('old'))
  h.click('plus')
  const a = entry('ok')
  for(const [file,message] of [
    [json(''),/пуст/],[json('{'),/JSON/],[json({}),/массив/],[json([]),/пуст/],
    [json([a,a]),/Повтор.*2/],[json(Array(201).fill(a)),/200/],
    [{name:'x.json',size:2**21+1},/2 МиБ/],
    [json([entry('x',Number.MAX_SAFE_INTEGER),a]),/количество/i],
    [json('[{"type":"QR","text":"x","quantity":1,"quantity":2}]'),/поле/],
    ...[null,{},entry(''),entry(1),entry('x',1,'other'),{...a,extra:1},
      ...[null,0,-1,'1',1.2,2**53].map(q=>entry('x',q))].map(row=>[json([a,row]),/2/])
  ]){
    await h.select(file)
    assert.match(h.control('error').textContent,message)
    assert.equal(h.control('confirm').hidden,true)
    assert.deepEqual(await h.rows(),[entry('old',2)])
  }
  h.click('undo')
  assert.deepEqual(await h.rows(),[entry('old')])
  const rows = Array.from({length:200},(_,i)=>entry(String(i)))
  await h.select(json(JSON.stringify(rows).padEnd(2**21)))
  h.click('confirm')
  assert.deepEqual(await h.rows(),rows)
})

test('stale reads and previews cannot overwrite scans, edits, or a newer selection',async()=>{
  const h = mount()
  h.click('toggle')
  h.click('summary')
  let finish
  const slow = () => h.select({name:'slow.json',size:50,arrayBuffer:()=>new Promise(resolve=>{
    finish = ()=>resolve(json([entry('late')]).arrayBuffer())
  })})
  const file = json([entry('fresh')])
  let pending = slow()
  h.api.hit(qr('scan'))
  finish()
  await pending
  assert.equal(h.control('confirm').hidden,true)
  await h.select(file)
  h.api.hit(qr('scan2'))
  h.click('confirm')
  assert.match(h.control('error').textContent,/измен/)
  assert.deepEqual(await h.rows(),[entry('scan2'),entry('scan')])
  await h.select(file)
  h.click('plus')
  assert.equal(h.control('confirm').hidden,true)
  pending = slow()
  await h.select(file)
  finish()
  await pending
  h.click('confirm')
  assert.deepEqual(await h.rows(),[entry('fresh')])
  h.click('undo')
  assert.deepEqual(await h.rows(),[entry('scan2',2),entry('scan')])
})

test('cancelled reads stay dismissed, read failures and invalid UTF-8 are recoverable',async()=>{
  const h = mount()
  h.click('toggle')
  h.click('summary')
  const reading = h.select(json([entry('delayed')]))
  h.click('cancel')
  await reading
  assert.equal(h.control('confirm').hidden,true)
  await h.select({name:'x.json',size:1,arrayBuffer:async()=>{ throw Error('private') }})
  assert.match(h.control('error').textContent,/прочитать/)
  await h.select({name:'x.json',size:1,arrayBuffer:async()=>Uint8Array.of(255).buffer})
  assert.match(h.control('error').textContent,/UTF-8/)
  const exact = [entry('a:"\\:',Number.MAX_SAFE_INTEGER)]
  await h.select(json(exact))
  h.click('confirm')
  h.click('plus')
  assert.equal(h.api.hit(qr('overflow')),'full')
  assert.deepEqual(await h.rows(),exact)
})
