const test=require('node:test')
const assert=require('node:assert/strict')

const flavors=Array.from({length:6},(_,i)=>({
  id:'local-'+(i+1),brand:'Демо',line:'A',name:'Вкус '+(i+1)
}))
const split=(...shares)=>shares.map((percent,i)=>({id:flavors[i].id,percent}))
const draft={title:'Вишня и мята',parts:split(65,35)}
const conflict={ok:false,error:'conflict'}
let createMixBook
test.before(async()=>{
  createMixBook=(await import('../atlas/mix-book.mjs')).createMixBook
})

function store(){
  const data=new Map()
  return {
    get length(){return data.size},
    key:i=>[...data.keys()][i]??null,
    getItem:key=>data.get(key)??null,
    setItem:(key,value)=>data.set(key,value),
    removeItem:key=>data.delete(key)
  }
}

test('create, copy, edit and delete isolated recipes across visits',t=>{
  t.mock.method(Date,'now',()=>1770000000000)
  const area=store(), open=()=>createMixBook(flavors,'edition',area)
  const book=open()
  const result=book.save({...draft,title:'  '+draft.title+'  ',secret:'ignore'})
  assert.equal(result.ok,true)
  const original=result.entry
  assert.match(original.id,/^[a-f0-9]{32}$/)
  assert.equal(original.title,draft.title)
  assert.equal(original.note,'')
  assert.equal(original.rating,0)
  assert.equal(book.persistent(),true)
  assert.deepEqual(open().get(original.id),original)
  assert.ok(!area.getItem(area.key(0)).includes('ignore'))
  const copy=book.save(original).entry
  assert.notEqual(copy.id,original.id)
  assert.equal(area.length,2)
  assert.deepEqual(open().all(),[copy,original])
  const edit=book.save({...draft,note:'Личная заметка',rating:5,parts:split(20,30,50)},original).entry
  assert.equal(edit.id,original.id)
  assert.deepEqual(open().all(),[edit,copy])
  assert.equal(book.remove(copy).ok,true)
  assert.equal(open().get(copy.id),null)
  assert.deepEqual(open().all(),[edit])
  assert.equal(area.length,1)
})

test('reject invalid compositions and private fields before touching storage',()=>{
  const area=store(),book=createMixBook(flavors,'edition',area)
  for(const patch of [
    {title:'   '},{title:42},{title:'x'.repeat(65)},{note:'x'.repeat(1001)},{note:null},
    {rating:-1},{rating:6},{rating:1.5},{rating:'1'},
    ...[null,[null,null],split(100),split(10,10,20,20,20,20),split(50,49),split(0,100),
      split(50.5,49.5),split('50',50),[...split(50),...split(50)],
      [...split(50),{id:'unknown',percent:50}]].map(parts=>({parts}))
  ]) assert.deepEqual(book.save({...draft,...patch}),{ok:false,error:'invalid'})
  assert.equal(area.length,0)
  assert.equal(book.save({title:'x'.repeat(64),note:'x'.repeat(1000),parts:split(1,1,1,1,96)}).ok,true)
})

test('match the edition, path and complete identity of each ingredient, even with reused local IDs',()=>{
  const area=store(),open=(list,source='edition')=>createMixBook(list,source,area)
  const original=open(flavors).save(draft).entry
  const key=area.key(0)
  assert.ok(key.includes(new URL('../',require('node:url').pathToFileURL(__filename)).pathname))
  assert.deepEqual(open([...flavors].reverse()).all(),[original])
  assert.deepEqual(open(flavors,'local').all(),[])
  assert.deepEqual(open(flavors.slice(1)).all(),[])
  const hidden=open([{...flavors[0],visible:false},flavors[1]])
  assert.deepEqual(hidden.all(),[])
  assert.deepEqual(hidden.save(draft),{ok:false,error:'invalid'})
  for(const field of ['brand','line','name']){
    const changed=open(flavors.map((f,i)=>i===1?{...f,[field]:'Другой'}:f))
    assert.deepEqual(changed.all(),[])
    assert.deepEqual(changed.remove(original),conflict)
    assert.equal(changed.save(draft).ok,true)
  }
  assert.deepEqual(open(flavors).all(),[original])
})

test('malformed stored records stay hidden and untouched',()=>{
  const area=store(),book=createMixBook(flavors,'demo',area)
  const entry=book.save(draft).entry
  const key=area.key(0),saved=JSON.parse(area.getItem(key))
  const broken=[{id:'other'},{updatedAt:-1},{updatedAt:Number.MAX_SAFE_INTEGER},{note:33},{parts:split(1,1)}]
  for(const raw of ['{','null','[]',...broken.map(patch=>JSON.stringify({...saved,...patch}))]){
    area.setItem(key,raw)
    assert.deepEqual(book.all(),[])
    assert.deepEqual(book.save(draft,entry),conflict)
    assert.equal(area.getItem(key),raw)
  }
})

test('reject stale edits and removals, including a change back to an old value',t=>{
  t.mock.method(Date,'now',()=>1770000000000)
  const area=store(),a=createMixBook(flavors,'demo',area),b=createMixBook(flavors,'demo',area)
  const first=a.save(draft).entry
  const second=b.save({...draft,rating:3},first).entry
  assert.deepEqual(a.save({...draft,rating:4},first),conflict)
  assert.deepEqual(a.remove(first),conflict)
  assert.deepEqual(a.get(first.id),second)
  const third=b.save(draft,second).entry
  assert.deepEqual(a.remove(first),conflict)
  assert.deepEqual(a.remove({...third,title:'Другой'}),conflict)
  assert.equal(b.remove(third).ok,true)
  assert.deepEqual(a.save(draft,third),conflict)
  assert.deepEqual(a.all(),[])
})

test('blocked storage keeps independent copies for this visit',t=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw Error('blocked')}})
  t.after(()=>{
    if(previous) Object.defineProperty(globalThis,'localStorage',previous)
    else delete globalThis.localStorage
  })
  const book=createMixBook(flavors)
  const input=structuredClone(draft)
  const first=book.save(input).entry
  input.parts.pop()
  first.parts.pop()
  book.all()[0].parts.pop()
  book.get(first.id).parts.pop()
  assert.deepEqual(book.get(first.id).parts,draft.parts)
  assert.equal(book.persistent(),false)
  const next=book.save({...draft,note:'Правка'},book.get(first.id)).entry
  assert.equal(book.get(first.id).note,next.note)
  assert.equal(book.remove(next).ok,true)
  assert.deepEqual(book.all(),[])
})

test('failed writes stay local and never overwrite a later external change or deletion',()=>{
  const area=store(),a=createMixBook(flavors,'demo',area),b=createMixBook(flavors,'demo',area)
  const first=a.save(draft).entry
  const {setItem,removeItem}=area
  area.setItem=()=>{throw Error('quota')}
  const temporary=a.save({...draft,note:'Временно'},first).entry
  assert.deepEqual(a.all(),[temporary])
  assert.equal(a.persistent(),false)
  assert.deepEqual(b.all(),[first])
  area.setItem=setItem
  const external=b.save({...draft,note:'Вторая вкладка'},first).entry
  assert.deepEqual(a.save(draft,temporary),conflict)
  assert.deepEqual(a.get(first.id),external)
  const kept=a.all().find(r=>r.id!==first.id)
  assert.equal(kept.note,temporary.note)
  assert.equal(a.persistent(),false)
  assert.deepEqual(b.all(),[external])
  assert.equal(a.remove(kept).ok,true)
  area.removeItem=()=>{throw Error('blocked')}
  assert.deepEqual(a.remove(external),{ok:false,error:'storage'})
  assert.deepEqual(a.all(),[external])
  assert.deepEqual(b.all(),[external])
  area.removeItem=removeItem
  const last=b.save(draft,external).entry
  assert.deepEqual(a.all(),[last])
  area.setItem=()=>{throw Error('quota')}
  const pending=a.save({...draft,rating:5},last).entry
  b.remove(last)
  assert.equal(a.get(last.id),null)
  assert.equal(a.all().length,1)
  const saved=a.all()[0]
  assert.notEqual(saved.id,last.id)
  assert.equal(saved.rating,5)
  assert.deepEqual(a.save(draft,pending),conflict)
  area.setItem=setItem
  assert.equal(a.save(saved,saved).ok,true)
  assert.deepEqual(b.all(),a.all())
  assert.equal(a.persistent(),true)
})

test('a refused persistent deletion can be retried without hiding the entry',()=>{
  const area=store(),a=createMixBook(flavors,'demo',area)
  const current=a.save(draft).entry
  const {removeItem}=area
  area.removeItem=()=>{throw Error('blocked')}
  assert.deepEqual(a.remove(current),{ok:false,error:'storage'})
  assert.deepEqual(a.get(current.id),current)
  area.removeItem=removeItem
  assert.equal(a.remove(current).ok,true)
  assert.deepEqual(createMixBook(flavors,'demo',area).all(),[])
})

test('retry a temporary creation without writing over unrelated recipes',t=>{
  t.mock.method(Date,'now',()=>1770000000000)
  const area=store(),a=createMixBook(flavors,'demo',area),b=createMixBook(flavors,'demo',area)
  const {setItem}=area
  area.setItem=()=>{throw Error('quota')}
  const temporary=a.save(draft).entry
  assert.equal(a.persistent(),false)
  assert.deepEqual(a.all(),[temporary])
  assert.deepEqual(b.all(),[])
  area.setItem=setItem
  const retry=a.save({...draft,rating:3},temporary).entry
  assert.equal(a.persistent(),true)
  const another=b.save(draft).entry
  assert.deepEqual(a.all(),[another,retry])
  assert.deepEqual(b.all(),[another,retry])
})

test('a failed read cannot authorize writing over an unseen edit',()=>{
  const area=store(),a=createMixBook(flavors,'demo',area),b=createMixBook(flavors,'demo',area)
  const first=a.save(draft).entry
  const external=b.save({...draft,note:'Другая вкладка'},first).entry
  const {getItem}=area
  area.getItem=()=>{throw Error('blocked')}
  const local=a.save({...draft,note:'Временно'},first).entry
  assert.equal(a.persistent(),false)
  assert.deepEqual(a.all(),[local])
  area.getItem=getItem
  assert.deepEqual(a.remove(local),conflict)
  assert.deepEqual(b.all(),[external])
})

test('subscriptions are scoped to external storage changes and can be removed',t=>{
  const area=store(),events=new EventTarget()
  globalThis.window=events
  t.after(()=>delete globalThis.window)
  const a=createMixBook(flavors,'edition',area),b=createMixBook(flavors,'edition',area)
  let calls=0
  const off=a.subscribe(()=>calls++)
  const send=(key,storageArea=area)=>events.dispatchEvent(Object.assign(new Event('storage'),{key,storageArea}))
  const first=a.save(draft).entry
  send('unrelated')
  send(area.key(0),store())
  const unrelated=createMixBook([{...flavors[0],name:'Другой'},flavors[1]],'edition',area)
  unrelated.save(draft)
  send(area.key(area.length-1))
  assert.equal(calls,0)
  const next=b.save({...draft,rating:2},first).entry
  send(area.key(0))
  assert.equal(calls,1)
  assert.deepEqual(a.all(),[next])
  b.remove(next)
  send(null)
  assert.equal(calls,2)
  assert.deepEqual(a.all(),[])
  off()
  b.save(draft)
  send(area.key(area.length-1))
  assert.equal(calls,2)
})

test('a bulk transfer validates every row up front and preserves the preview order',()=>{
  const area=store(),book=createMixBook(flavors,'demo',area)
  const base=book.save(draft).entry
  assert.deepEqual(book.appendAll([draft,{...draft,rating:-1}]),[])
  assert.deepEqual(book.all(),[base])
  const batch=[{...draft,title:'А'},{...draft,title:'Я'}]
  const added=book.appendAll(batch)
  assert.deepEqual(added.map(e=>e.title),['А','Я'])
  assert.deepEqual(createMixBook(flavors,'demo',area).all(),[...added,base])
  area.setItem=()=>{throw Error('quota')}
  const copies=book.appendAll(batch)
  assert.ok(copies.every(c=>book.temporary(c.id)))
  assert.deepEqual(book.all(),[...copies,...added,base])
  assert.deepEqual(createMixBook(flavors,'demo',area).all(),[...added,base])
})
