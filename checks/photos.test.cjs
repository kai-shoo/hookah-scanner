const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')

const file = (name,size=10) => ({name,size})
const files = [file('<фото>.jpg'),file('два.png')]
const hit = {record:{type:'QR',text:'КОД'},report:'Авто · 15 мс'}

function mount(processFile){
  const element = tag => ({
    tag,children:[],textContent:'',
    setAttribute(name,value){ this[name] = value },
    append(...nodes){ this.children.push(...nodes) },
    replaceChildren(...nodes){ this.children = nodes },
    click(){ this.onclick() }
  })
  const container = element('div'), window = {}
  let blob, revoked, opened, cancelled = 0
  const URL = {
    createObjectURL(value){ blob = value; return 'blob:test' },
    revokeObjectURL(url){ revoked = url }
  }
  const document = {createElement:tag=>tag === 'a'
    ? {...element(tag),click(){ assert.equal(this.href,'blob:test') }}
    : element(tag)}
  vm.runInNewContext(fs.readFileSync(require.resolve('../photos.js'),'utf8'),
    {window,document,Blob,URL,setTimeout:fn=>fn()})
  const api = window.ScanPhotos.create({container,processFile,
    onOpen(...args){ opened = args },onCancel(){ cancelled++ }})
  function visible(node){ return node.hidden ? [] : [node,...node.children.flatMap(visible)] }
  const button = label => visible(container).find(n=>n.tag === 'button' && n.textContent === label)
  return {
    ...api,container,button,opened:()=>opened,cancelled:()=>cancelled,
    text:()=>visible(container).map(n=>n.textContent).join(' '),
    async download(){
      button('Скачать JSON').click()
      assert.equal(revoked,'blob:test')
      return JSON.parse(await blob.text())
    }
  }
}

test('snapshots input, processes one at a time and opens and exports results in order',async()=>{
  const first = Promise.withResolvers(), seen = []
  const h = mount(f=>{
    seen.push(f.name)
    return seen.length === 1 ? first.promise : {error:'Код не найден'}
  })
  const selection = [...files]
  const done = h.run(selection)
  selection.length = 0
  assert.deepEqual(seen,[files[0].name])
  assert.match(h.text(),/0 из 2/)
  assert.match(h.text(),/<фото>.jpg/)
  first.resolve({...hit,file:files[0]})
  await done
  assert.deepEqual(seen,files.map(f=>f.name))
  assert.match(h.text(),/2 из 2/)
  assert.match(h.text(),/Код не найден/)
  h.button('Открыть').click()
  assert.deepEqual(structuredClone(h.opened()),[hit.record,hit.report])
  assert.deepEqual(await h.download(),[{name:files[0].name,...hit},{name:files[1].name,error:'Код не найден'}])
  h.button('Скрыть').click()
  assert.ok(h.container.hidden)
})

test('rejects invalid counts, skips empty and oversized files, continues on exceptions and invalid output',async()=>{
  const max = 20*1024*1024, seen = []
  const h = mount(async f=>{
    seen.push(f.size)
    if(seen.length === 1) throw Error('decode')
    if(seen.length === 2) return {}
    return hit
  })
  for(const count of [0,1,21]){
    await h.run(Array(count).fill(files[0]))
    assert.match(h.text(),/от 2 до 20/)
    assert.equal(seen.length,0)
  }
  await h.run([file('большой',max+1),file('пустой',0),file('битый',max),...Array(17).fill(files[0])])
  assert.equal(seen.length,18)
  assert.equal(seen[0],max)
  const rows = await h.download()
  assert.equal(rows.length,20)
  assert.match(rows[0].error,/20 МБ/)
  assert.ok(rows.slice(0,4).every(row=>row.error))
  assert.deepEqual(rows[19].record,hit.record)
})

test('button cancels immediately, keeps completed rows and ignores late completion',async()=>{
  const pending = Promise.withResolvers(), started = Promise.withResolvers()
  let calls = 0
  const h = mount(()=>{
    if(++calls === 1) return hit
    started.resolve()
    return pending.promise
  })
  const done = h.run([...files,file('три')])
  await started.promise
  h.button('Отменить').click()
  await done
  h.cancel()
  assert.equal(h.cancelled(),1)
  assert.match(h.text(),/Отменено/)
  pending.resolve({error:'поздно'})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(calls,2)
  assert.doesNotMatch(h.text(),/поздно/)
  assert.deepEqual((await h.download())[0].record,hit.record)
})

test('cancel, clear and replacement runs are silent and isolate stale failures',async()=>{
  for(const action of ['cancel','clear','run']){
    const pending = Promise.withResolvers()
    const h = mount(f=>f === files[0] ? pending.promise : hit)
    const done = h.run(files)
    await h[action]([file('новый'),file('ещё')])
    await done
    pending.reject(Error('late'))
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(h.cancelled(),0)
    if(action === 'clear') assert.ok(h.container.hidden)
    if(action === 'cancel') assert.match(h.text(),/Отменено/)
    if(action === 'run') assert.deepEqual((await h.download()).map(r=>r.name),['новый','ещё'])
  }
})

test('opening and JSON export preserve decoder metadata and structured reports',async()=>{
  const record = {...hit.record,formatId:0,points:[{x:12,y:14}]}
  const report = {runs:[{name:'Авто',ms:15}],different:false}
  const h = mount(async file=>({record,report,file}))
  await h.run(files)
  h.button('Открыть').click()
  assert.deepEqual(structuredClone(h.opened()),[record,report])
  assert.deepEqual(await h.download(),files.map(({name})=>({name,record,report})))
})

test('nested files, blobs and scanner instances never enter results or the export',async()=>{
  class Scanner {
    constructor(){ this.internal = 'private' }
    toJSON(){ return {internal:this.internal} }
  }
  const scanner = new Scanner()
  const original = new File(['image'],'секрет.jpg')
  const preview = new Blob(['preview'])
  const record = {...hit.record,metadata:{original,scanner,quality:1}}
  const report = {runs:[preview,{image:original,ms:15}],scanner}
  const h = mount(async()=>({record,report,scanner,original}))
  await h.run(files)
  record.metadata.after = original
  const expected = [{...hit.record,metadata:{quality:1}},{runs:[{ms:15}]}]
  h.button('Открыть').click()
  assert.deepEqual(structuredClone(h.opened()),expected)
  h.opened()[1].runs.push(original)
  assert.deepEqual(await h.download(),files.map(({name})=>({name,record:expected[0],report:expected[1]})))
})
