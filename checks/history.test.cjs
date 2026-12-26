const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')

const key = 'hookah-scan:v1'
const qr = text => ({type:'QR',text})
const matrix = text => ({type:'Data Matrix',text})

function mount(initial = '[]', blocked = false, data = new Map([[key,initial]])){
  const element = tag => ({
    tag, children:[], value:'', textContent:'',
    setAttribute(name,value){ this[name] = value },
    append(...nodes){ this.children.push(...nodes) },
    replaceChildren(...nodes){ this.children = nodes },
    click(){ this.onclick() }
  })
  const items = element('div'), tools = element('div'), clear = element('button')
  const nodes = {'#items':items,'#history-tools':tools,'#clear':clear}
  const document = {querySelector:id=>nodes[id]}
  const localStorage = {
    getItem:k=>data.get(k) ?? null,
    setItem(k,v){
      if(blocked) throw Error('Quota')
      data.set(k,v)
    }
  }
  let opened, download, revoked
  const URL = {
    createObjectURL(blob){ download = blob; return 'blob:test' },
    revokeObjectURL(url){ revoked = url }
  }
  document.createElement = tag => tag === 'a'
    ? {...element(tag),click(){ assert.equal(this.href,'blob:test') }}
    : element(tag)
  const listeners = {}
  const window = {addEventListener(type,fn){ listeners[type] = fn }}
  vm.runInNewContext(fs.readFileSync(require.resolve('../history.js'),'utf8'),
    {window,document,localStorage,Blob,URL,setTimeout:fn=>fn()})
  const api = window.ScanHistory.create({onOpen:record=>{ opened = record }})
  function flatten(node){ return [node,...(node.children || []).flatMap(flatten)] }
  return {
    api,items,clear,data,localStorage,notify:key=>listeners.storage({key,storageArea:localStorage}),
    control:id=>flatten(tools).find(node=>node.id === id),
    saved:()=>JSON.parse(data.get(key)), all:()=>structuredClone(api.all()),
    opened:()=>opened, download:()=>download, revoked:()=>revoked
  }
}

test('loads v1 defensively, keeps exact values and limits distinct pairs',()=>{
  for(const raw of ['{','null','{}','123']){
    const h = mount(raw)
    assert.deepEqual(h.all(),[])
    assert.equal(h.items.children[0].textContent,'Здесь появятся отсканированные коды')
    assert.ok(h.clear.hidden)
  }
  const rows = Array.from({length:25},(_,i)=>qr(String(i)))
  const h = mount(JSON.stringify([null,{},qr(2),qr(''),{type:[],text:'x'},...rows]))
  assert.deepEqual(h.all(),rows.slice(0,20))
  const text = ' <img>\u001d '
  h.api.add([null,{...qr(text),report:'skip'},matrix(text),qr(text)])
  assert.deepEqual(h.saved(),[qr(text),matrix(text),...rows.slice(0,18)])
  assert.equal(h.items.children.length,20)
  assert.ok(h.items.children.every(node=>node.tag === 'button'))
  h.items.children[0].click()
  assert.equal(h.opened().text,text)
  h.opened().text = 'changed'
  h.api.all()[0].text = 'changed'
  assert.deepEqual(h.all(),h.saved())
})

test('filters combine, survive render and leave JSON export intact',async()=>{
  const rows = [qr('КОД'),matrix('код'),matrix('other')]
  const h = mount(JSON.stringify(rows))
  const search = h.control('history-search'), format = h.control('history-format')
  search.value = ' код '
  search.oninput()
  assert.equal(h.items.children.length,2)
  format.value = 'Data Matrix'
  format.onchange()
  h.api.render()
  assert.equal(h.items.children.length,1)
  h.items.children[0].click()
  assert.equal(h.opened().type,'Data Matrix')
  h.control('history-export').click()
  assert.deepEqual(JSON.parse(await h.download().text()),rows)
  assert.equal(h.revoked(),'blob:test')
  search.value = 'нет'
  search.oninput()
  assert.equal(h.items.children[0].tag,'p')
})

test('remove by pair and undo, clear and undo after a new scan',()=>{
  const rows = [qr('a'),matrix('a'),qr('b')]
  const h = mount(JSON.stringify(rows))
  assert.equal(h.api.remove(matrix('a')),true)
  assert.deepEqual(h.saved(),[rows[0],rows[2]])
  assert.equal(h.api.remove(matrix('a')),false)
  h.control('history-undo').click()
  assert.deepEqual(h.saved(),rows)
  h.clear.click()
  assert.deepEqual(h.saved(),[])
  assert.ok(h.clear.hidden)
  h.api.add([qr('c')])
  h.control('history-undo').click()
  assert.deepEqual(h.saved(),[qr('c'),...rows])
  assert.ok(h.control('history-undo').hidden)
})

test('quota failures leave an explicit warning and usable memory history',()=>{
  const h = mount('[]',true)
  h.api.add([qr('a')])
  assert.deepEqual(h.all(),[qr('a')])
  assert.deepEqual(h.saved(),[])
  assert.match(h.control('history-warning').textContent,/сохранить/)
})

test('latest scan wins, even across undo and repeated hits',()=>{
  const rows = Array.from({length:20},(_,i)=>qr(String(i)))
  const h = mount(JSON.stringify(rows))
  h.api.remove(rows[0])
  h.api.add([rows[1],rows[2],rows[1],qr('new')])
  h.control('history-undo').click()
  assert.deepEqual(h.saved(),[qr('new'),rows[1],rows[2],rows[0],...rows.slice(3,19)])
})

test('GTIN-14 retains leading zero across reload and filters by format',()=>{
  const record = {type:'GTIN-14',text:'04006381333931'}
  const h = mount()
  h.api.add([record,qr(record.text)])
  assert.deepEqual(h.saved(),[qr(record.text),record])

  const restored = mount(JSON.stringify(h.saved()))
  assert.deepEqual(restored.all(),h.saved())
  const format = restored.control('history-format')
  assert.ok(format.children.some(option=>option.value === record.type && option.textContent === record.type))
  format.value = record.type
  format.onchange()
  assert.equal(restored.items.children.length,1)
  restored.items.children[0].click()
  assert.deepEqual(structuredClone(restored.opened()),record)
})

test('saving defaults on, persists independently and never backfills private scans',async()=>{
  const h = mount()
  const toggle = h.control('history-saving')
  assert.equal(toggle.type,'checkbox')
  assert.equal(toggle.checked,true)
  const rows = [qr('a'),matrix('b')]
  h.api.add([...rows].reverse())
  h.api.remove(rows[0])
  toggle.checked = false
  toggle.onchange()
  assert.equal(h.data.size,2)
  h.api.add([qr('private'),rows[0]])
  assert.deepEqual(h.all(),[rows[1]])
  assert.deepEqual(h.saved(),[rows[1]])
  h.control('history-undo').click()
  assert.deepEqual(h.all(),rows)
  h.control('history-export').click()
  assert.deepEqual(JSON.parse(await h.download().text()),rows)

  const restored = mount(undefined,false,h.data)
  const saving = restored.control('history-saving')
  assert.equal(saving.checked,false)
  restored.clear.click()
  restored.api.add([matrix('secret')])
  assert.deepEqual(restored.all(),[])
  assert.deepEqual(restored.saved(),[])
  assert.equal(restored.api.remove(rows[0]),false)
  saving.checked = true
  saving.onchange()
  restored.api.add([qr('new')])
  restored.control('history-undo').click()
  assert.deepEqual(restored.saved(),[qr('new'),...rows])
  assert.equal(mount(undefined,false,h.data).control('history-saving').checked,true)
})

test('failed preference writes keep recording off in memory and warn even after deletion',()=>{
  const h = mount(JSON.stringify([qr('old')]),true)
  const toggle = h.control('history-saving')
  toggle.checked = false
  toggle.onchange()
  h.api.add([qr('private')])
  assert.deepEqual(h.all(),[qr('old')])
  assert.equal(h.api.remove(qr('old')),true)
  assert.deepEqual(h.all(),[])
  assert.match(h.control('history-setting-warning').textContent,/до перезагрузки/)
  h.control('history-undo').click()
  assert.deepEqual(h.all(),[qr('old')])
})

const savingKey = 'hookah-scan:save-history'

test('mutations reconcile current storage before delayed events arrive',()=>{
  const h = mount(JSON.stringify([qr('a'),qr('b')]))
  h.api.remove(qr('a'))
  h.data.set(key,'[]')
  h.control('history-undo').click()
  assert.deepEqual(h.saved(),[])
  assert.deepEqual(h.all(),[])
  h.data.set(key,JSON.stringify([qr('other')]))
  h.api.add([qr('new')])
  assert.deepEqual(h.saved(),[qr('new'),qr('other')])
  h.data.set(key,'[]')
  assert.equal(h.api.remove(qr('other')),false)
  h.data.set(savingKey,'false')
  h.api.add([qr('private')])
  assert.deepEqual(h.saved(),[])
  h.data.delete(savingKey)
  h.api.add([qr('public')])
  assert.deepEqual(h.saved(),[qr('public')])
})

test('external changes invalidate undo, including preference updates and storage.clear',()=>{
  const h = mount(JSON.stringify([qr('a'),qr('b')]))
  h.api.remove(qr('a'))
  h.data.set(savingKey,'false')
  h.notify(savingKey)
  assert.ok(h.control('history-undo').hidden)
  assert.equal(h.control('history-saving').checked,false)
  h.data.clear()
  h.notify(null)
  assert.deepEqual(h.all(),[])
  assert.equal(h.control('history-saving').checked,true)
})

test('unreadable storage keeps scans in memory without overwriting unknown history',()=>{
  const h = mount()
  const read = h.localStorage.getItem
  h.localStorage.getItem = ()=>{ throw Error('Denied') }
  h.api.add([qr('a')])
  h.api.add([qr('b')])
  assert.deepEqual(h.all(),[qr('b'),qr('a')])
  assert.deepEqual(h.saved(),[])
  h.localStorage.getItem = read
  h.data.set(savingKey,'false')
  h.notify(savingKey)
  h.data.set(savingKey,'true')
  h.api.add([qr('c')])
  assert.deepEqual(h.saved(),[qr('c')])
})

test('malformed external data cannot restore stale history',()=>{
  const h = mount(JSON.stringify([qr('a'),qr('b')]))
  h.api.remove(qr('a'))
  h.data.set(key,'{')
  h.notify(key)
  assert.ok(h.control('history-undo').hidden)
  assert.match(h.control('history-warning').textContent,/прочитать/)
  h.api.add([qr('new')])
  assert.deepEqual(h.saved(),[qr('new')])
})

test('failed writes retain local edits until the stored history changes',()=>{
  const h = mount(JSON.stringify([qr('old')]),true)
  h.api.add([qr('a')])
  h.api.add([qr('b')])
  assert.deepEqual(h.all(),[qr('b'),qr('a'),qr('old')])
  h.data.set(key,'[]')
  h.api.add([qr('c')])
  assert.deepEqual(h.all(),[qr('c')])
  assert.deepEqual(h.saved(),[])
})

test('unreadable preference alone prevents persisting scans but still shows history',()=>{
  const h = mount()
  const read = h.localStorage.getItem
  h.localStorage.getItem = name=>{
    if(name === savingKey) throw Error('Denied')
    return read(name)
  }
  h.data.set(key,JSON.stringify([qr('old')]))
  h.api.add([qr('a')])
  h.api.add([qr('b')])
  assert.deepEqual(h.all(),[qr('b'),qr('a'),qr('old')])
  assert.deepEqual(h.saved(),[qr('old')])
  h.localStorage.getItem = read
  h.api.add([qr('new')])
  assert.deepEqual(h.saved(),[qr('new'),qr('old')])
})

test('queued history events supersede a failed clear even when the final value matches',()=>{
  const h = mount(JSON.stringify([qr('a')]),true)
  h.clear.click()
  assert.deepEqual(h.all(),[])
  h.data.set(key,'[]')
  h.data.set(key,JSON.stringify([qr('a')]))
  h.notify(key)
  h.notify(key)
  assert.deepEqual(h.all(),[qr('a')])
  assert.equal(h.control('history-warning').textContent,'')
  assert.ok(h.control('history-undo').hidden)
})

test('failed resume cannot override a stored pause before or after queued events',()=>{
  const h = mount()
  const toggle = h.control('history-saving')
  toggle.checked = false
  toggle.onchange()
  assert.equal(h.data.get(savingKey),'false')
  const write = h.localStorage.setItem
  h.localStorage.setItem = (name,value)=>{
    if(name === savingKey) throw Error('Quota')
    write(name,value)
  }
  toggle.checked = true
  toggle.onchange()
  h.api.add([qr('private')])
  assert.deepEqual(h.saved(),[])
  assert.equal(toggle.checked,false)
  assert.match(h.control('history-setting-warning').textContent,/включить/)
  h.data.set(savingKey,'true')
  h.data.set(savingKey,'false')
  h.notify(savingKey)
  h.notify(savingKey)
  h.api.add([qr('still private')])
  assert.deepEqual(h.all(),[])
  h.localStorage.setItem = write
  toggle.checked = true
  toggle.onchange()
  assert.equal(h.data.get(savingKey),'true')
  assert.equal(h.control('history-setting-warning').textContent,'')
  h.api.add([qr('public')])
  assert.deepEqual(h.saved(),[qr('public')])
})

test('failed pause followed by failed resume stays paused even when history writes work',()=>{
  const h = mount()
  const toggle = h.control('history-saving')
  const write = h.localStorage.setItem
  h.localStorage.setItem = (name,value)=>{
    if(name === savingKey) throw Error('Quota')
    write(name,value)
  }
  toggle.checked = false
  toggle.onchange()
  h.api.add([qr('private')])
  assert.deepEqual(h.saved(),[])
  toggle.checked = true
  toggle.onchange()
  h.api.add([qr('still private')])
  assert.deepEqual(h.saved(),[])
  assert.equal(toggle.checked,false)
})
