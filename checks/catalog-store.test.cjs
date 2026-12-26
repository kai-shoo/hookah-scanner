const test=require('node:test')
const assert=require('node:assert/strict')
const {createShelf}=require('../atlas/taste.mjs')
const {catalogStore}=require('../atlas/catalog-store.mjs')

const cherry={id:'local-1',brand:'Вишня',line:'A',name:'Тоник'}
const other={...cherry,id:'local-2'}

function install(t,get){
  const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get})
  t.after(()=>{
    if(previous) Object.defineProperty(globalThis,'localStorage',previous)
    else delete globalThis.localStorage
  })
}

function storage(t){
  const data=new Map()
  const area={
    get length(){return data.size},
    key(i){return [...data.keys()][i]??null},
    getItem(key){return data.get(key)??null},
    setItem(key,value){data.set(key,value)},
    removeItem(key){data.delete(key)}
  }
  install(t,()=>area)
  return area
}

test('one entry per source and full product identity, independent of order and descriptions',t=>{
  const area=storage(t)
  const view=(flavors,source='edition')=>createShelf(catalogStore(flavors,source))
  const old=createShelf(area)
  old.set(cherry.id,{body:'Без привязки'})
  const current=view([cherry,other])
  assert.deepEqual(current.all(),{})
  current.set(cherry.id,{body:'Первая заметка'})
  current.set(other.id,{rating:3})
  assert.deepEqual(view([other,{...cherry,description:'Новое описание'}]).all(),current.all())
  for(const field of ['brand','line','name']){
    const changed=view([{...cherry,[field]:'Клюква'}])
    assert.deepEqual(changed.all(),{})
    changed.set(cherry.id,{body:field})
  }
  const local=view([cherry],'local')
  assert.deepEqual(local.all(),{})
  local.set(cherry.id,{body:'Локальная заметка'})
  assert.equal(view([cherry]).get(cherry.id).body,'Первая заметка')
  current.remove(cherry.id)
  assert.equal(local.get(cherry.id).body,'Локальная заметка')
  assert.equal(old.get(cherry.id).body,'Без привязки')
  assert.equal(view([other]).get(other.id).rating,3)
})

test('only matching keys of the same storage area trigger refresh, including on removal',t=>{
  const area=storage(t)
  const a=catalogStore([cherry],'edition')
  const b=catalogStore([cherry],'local')
  createShelf(a).set(cherry.id,{favorite:true})
  const key=area.key(0)
  const event={storageArea:area,key}
  assert.equal(b.eventKey(event),undefined)
  assert.equal(a.eventKey({...event,storageArea:{}}),undefined)
  assert.equal(a.eventKey({...event,key:null}),null)
  assert.equal(a.eventKey({...event,key:'hookah-scan:v1'}),undefined)
  assert.equal(a.getItem(a.eventKey(event)),area.getItem(key))
  createShelf(a).remove(cherry.id)
  assert.equal(a.eventKey(event),'hookah-atlas:shelf:v1:local-1')
  assert.equal(area.length,0)
})

test('private mode and a full quota keep an in-memory shelf without affecting other editions',t=>{
  const area=storage(t)
  const db=catalogStore([cherry],'edition')
  const shelf=createShelf(db)
  area.setItem=()=>{throw Error('Quota')}
  shelf.set(cherry.id,{rating:4})
  assert.equal(shelf.get(cherry.id).rating,4)
  assert.equal(shelf.persistent(),false)
  assert.deepEqual(createShelf(catalogStore([cherry],'local')).all(),{})
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw Error('Forbidden')}})
  assert.equal(catalogStore([cherry],'edition'),null)
})
