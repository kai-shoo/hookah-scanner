const test=require('node:test')
const assert=require('node:assert/strict')
const {samples}=require('../atlas/samples.mjs')
const {createShelf,tasteProfile}=require('../atlas/taste.mjs')
const {packShelf,previewShelf,applyShelf}=require('../atlas/transfer.mjs')
const {validDay,localDay,repeat,removeImpression,sameJournal}=require('../atlas/journal.mjs')
const id=samples[0].id
const a={tastedOn:'2024-02-29',rating:5,body:'Первая заметка',notes:['Вишня']}
const b={tastedOn:'2025-03-01',rating:3,body:'Вторая заметка',notes:['Тоник']}
const c={tastedOn:'2025-03-01',rating:1,body:'',notes:[]}
function store(){
  const data=new Map()
  return {get length(){return data.size},key:i=>[...data.keys()][i]??null,
    getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}
}

test('date is a real local calendar day, including leap day and no normalization of invalid input',()=>{
  assert.equal(localDay(new Date(2024,1,29,0,15)),'2024-02-29')
  for(const date of ['2024-02-29','2025-01-01','2026-12-31']) assert.ok(validDay(date))
  for(const date of ['','0000-01-01','2023-02-29','2024-11-31','2024-00-01','2024-01-00','24-1-2','2027-01-01T00:00Z',42,null]) assert.equal(validDay(date),false)
})

test('only explicit repeats are archived and only the latest rating counts',()=>{
  const storage=store(),shelf=createShelf(storage)
  const first=shelf.set(id,{...a,favorite:true})
  const second=shelf.set(id,repeat(first,b))
  first.notes.push('Ваниль')
  assert.deepEqual(second.past,[a])
  const latest=shelf.set(id,{body:'Исправлено'})
  assert.deepEqual(latest.past,[a])
  const third=shelf.set(id,repeat(latest,c))
  third.past[1].notes.length=0
  const persisted=createShelf(storage).get(id)
  assert.deepEqual(persisted.past,[{...b,body:'Исправлено'},a])
  const profile=tasteProfile(samples,shelf.all())
  assert.equal(profile.tried,1)
  assert.equal(profile.rated,1)
  assert.equal(profile.average,1)
  assert.ok(sameJournal(persisted,{...persisted,favorite:false,updatedAt:777}))
  assert.equal(sameJournal(third,persisted),false)
})

test('remove only the selected impression, promote the previous when current is removed, preserve favorite',()=>{
  for(const storage of [null,store()]){
    const shelf=createShelf(storage)
    const first=shelf.set(id,{...a,favorite:true}), second=shelf.set(id,repeat(first,b))
    const third=shelf.set(id,repeat(second,c))
    assert.throws(()=>removeImpression(third,2))
    const two=shelf.set(id,removeImpression(third,0))
    assert.deepEqual(two.past,[a])
    assert.equal(two.rating,c.rating)
    const one=shelf.set(id,removeImpression(two,-1))
    assert.equal(one.tastedOn,a.tastedOn)
    assert.equal(one.body,a.body)
    assert.equal(one.past?.length||0,0)
    const cleared=shelf.set(id,removeImpression(one,-1))
    assert.equal(cleared.tried,false)
    assert.equal(cleared.favorite,true)
    assert.equal(cleared.tastedOn,undefined)
    assert.equal(cleared.past,undefined)
  }
})

test('legacy records are undated, typed transfers restore full history without copying extra payload',()=>{
  const shelf=createShelf(null)
  const legacy=shelf.set(id,{body:'До дневника',favorite:true})
  const v1=packShelf(samples,shelf.all())
  assert.equal(v1.version,1)
  const restored=createShelf(null)
  assert.equal(applyShelf(previewShelf(JSON.stringify(v1),samples,restored),restored),1)
  assert.equal(restored.get(id).tastedOn,undefined)
  const second=shelf.set(id,repeat(legacy,b))
  assert.equal(second.past[0].tastedOn,'')
  second.past[0].secret='Не копировать'
  const backup=packShelf(samples,{[id]:second})
  assert.equal(backup.version,2)
  assert.equal(JSON.stringify(backup).includes('Не копировать'),false)
  const clean=createShelf(null)
  assert.equal(applyShelf(previewShelf(JSON.stringify(backup),samples,clean),clean),1)
  assert.deepEqual(clean.get(id),shelf.get(id))
  for(const patch of [{tastedOn:'2024-02-30'},{past:null},{past:[null]},{past:[{...a,rating:6}]},{past:[{...a,notes:['']}]},{past:[{...a,body:'x'.repeat(1001)}]},{past:[{...a,tastedOn:'invalid'}]}]){
    const invalid=structuredClone(backup)
    Object.assign(invalid.entries[0],patch)
    assert.throws(()=>previewShelf(JSON.stringify(invalid),samples,clean))
  }
  assert.throws(()=>previewShelf(JSON.stringify({...backup,version:1}),samples,clean))
})

test('a failed repeat never overwrites another tab when toggling a favorite later',()=>{
  const storage=store(), recovered=[]
  const first=createShelf(storage,(...args)=>recovered.push(args)), other=createShelf(storage)
  first.set(id,a)
  const {setItem}=storage
  storage.setItem=()=>{throw Error('quota')}
  first.set(id,repeat(first.get(id),b))
  storage.setItem=setItem
  other.set(id,{body:'Правка из другой вкладки'})
  first.set(id,{favorite:true})
  const after=other.get(id)
  assert.equal(after.body,'Правка из другой вкладки')
  assert.equal(after.rating,a.rating)
  assert.equal(after.tastedOn,a.tastedOn)
  assert.equal(after.past,undefined)
  assert.equal(recovered[0][2].body,b.body)
})

test('a failed rating stays a draft after another tab deletes the impression but keeps the favorite',()=>{
  const storage=store(), recovered=[]
  const first=createShelf(storage,(...args)=>recovered.push(args)), other=createShelf(storage)
  first.set(id,{favorite:true,tried:true,body:'старый'})
  const {setItem}=storage
  storage.setItem=()=>{throw Error('quota')}
  first.set(id,{rating:4})
  storage.setItem=setItem
  other.set(id,removeImpression(other.get(id),-1))
  assert.equal(other.get(id).tried,false)
  first.set(id,{favorite:true})
  const after=other.get(id)
  assert.equal(after.tried,false)
  assert.equal(after.rating,0)
  assert.equal(after.favorite,true)
  assert.equal(recovered[0][2].rating,4)
})

test('deleting the only stored impression preserves a local failed edit as an unsaved draft',()=>{
  for(const adding of [false,true]) for(const favorite of [false,true]){
    const storage=store(), recovered=[]
    const first=createShelf(storage,(...args)=>recovered.push(args)), other=createShelf(storage)
    first.set(id,{...a,favorite})
    const {setItem}=storage
    storage.setItem=()=>{throw Error('quota')}
    first.set(id,adding?repeat(first.get(id),b):b)
    storage.setItem=setItem
    other.set(id,removeImpression(other.get(id),-1))
    assert.equal(first.get(id).tried,false)
    assert.equal(first.get(id).favorite,favorite)
    assert.equal(recovered.length,1)
    assert.equal(recovered[0][1].tried,false)
    assert.equal(recovered[0][2].rating,b.rating)
    assert.equal(recovered[0][2].body,b.body)
    assert.equal(recovered[0][2].tastedOn,b.tastedOn)
    assert.equal(recovered[0][3],false)
    assert.equal(other.get(id).tried,false)
  }
})

test('a historical correction follows later repeats but cannot mutate an unrelated record',()=>{
  const {editArchived}=require('../atlas/journal.mjs')
  const shelf=createShelf(null)
  const first=shelf.set(id,a)
  const base=shelf.set(id,repeat(first,b))
  const next=shelf.set(id,repeat(base,c))
  const fields={...a,rating:3,body:'Обновление',notes:['Мята']}
  const update=editArchived(base,0,next,fields)
  assert.equal(update.index,1)
  assert.deepEqual(Object.keys(update.patch),['past'])
  assert.deepEqual(update.patch.past,[b,fields])
  assert.deepEqual(next.past,[b,a])
  fields.notes.push('Лайм')
  assert.deepEqual(update.patch.past[1].notes,['Мята'])
  assert.equal(editArchived(base,0,first,a),null)
  assert.equal(editArchived(base,0,{...base,past:[c]},a),null)
  assert.equal(editArchived(base,99,next,a),null)
  assert.equal(editArchived(base,0,base,{...a,tastedOn:'2025-02-29'}),null)
})

test('a failed archive correction survives a later change to the current impression or another repeat',()=>{
  const {editArchived}=require('../atlas/journal.mjs')
  for(const append of [false,true]){
    const storage=store(), recovered=[]
    const first=createShelf(storage,(...args)=>recovered.push(args)), other=createShelf(storage)
    const one=first.set(id,a)
    const base=first.set(id,repeat(one,b))
    const {setItem}=storage
    storage.setItem=()=>{throw Error('quota')}
    first.set(id,editArchived(base,0,base,{...a,body:'Исправленная заметка'}).patch)
    storage.setItem=setItem
    const saved=other.set(id,append?repeat(base,c):{body:'Вчерашняя заметка'})
    first.set(id,{favorite:true})
    const after=other.get(id)
    assert.equal(after.body,saved.body)
    assert.equal(after.rating,saved.rating)
    assert.equal(after.past.length,saved.past.length)
    assert.equal(after.past.at(-1).body,'Исправленная заметка')
    assert.deepEqual(recovered,[])
  }
})

test('conflicting archived corrections leave the saved history intact and recover private text separately',()=>{
  const {editArchived}=require('../atlas/journal.mjs')
  const storage=store(), recovered=[]
  const first=createShelf(storage,(...args)=>recovered.push(args)), other=createShelf(storage)
  const one=first.set(id,a)
  const base=first.set(id,repeat(one,b))
  const {setItem}=storage
  storage.setItem=()=>{throw Error('quota')}
  first.set(id,editArchived(base,0,base,{...a,body:'Попытка правки'}).patch)
  storage.setItem=setItem
  other.set(id,editArchived(base,0,base,{...a,body:'Правка из другой вкладки'}).patch)
  first.set(id,{favorite:true})
  const after=other.get(id)
  assert.equal(after.body,b.body)
  assert.equal(after.past[0].body,'Правка из другой вкладки')
  assert.equal(recovered.length,1)
  assert.equal(recovered[0][2].body,'Попытка правки')
  assert.equal(recovered[0][3],true)
})
