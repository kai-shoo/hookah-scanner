const test = require('node:test')
const assert = require('node:assert/strict')
const {samples} = require('../atlas/samples.mjs')
const {packShelf,previewShelf,applyShelf} = require('../atlas/transfer.mjs')
const {createShelf} = require('../atlas/taste.mjs')

function example(){
  const shelf=createShelf(null)
  const [cherry,grapefruit]=samples
  shelf.set(cherry.id,{body:'Личная заметка',rating:5,notes:['Вишня'],favorite:true})
  shelf.set(grapefruit.id,{want:true})
  return {shelf,cherry,grapefruit,archive:packShelf(samples,shelf.all())}
}

test('portable file contains known marks and no product, reader or community payload',()=>{
  const {shelf,cherry,grapefruit,archive}=example()
  const file=JSON.stringify(archive)
  assert.ok(!file.includes(cherry.packages[0].gtin))
  assert.ok(!file.includes(cherry.description))
  const target=createShelf(null)
  const plan=previewShelf(file,samples,target)
  assert.equal(plan.additions.length,2)
  assert.equal(plan.skipped,0)
  assert.equal(plan.conflicts,0)
  assert.equal(target.get(cherry.id).tried,false)
  assert.equal(applyShelf(plan,target),2)
  for(const f of [cherry,grapefruit]){
    assert.deepEqual(target.get(f.id),shelf.get(f.id))
  }
})

test('cross-app transfer uses an exact unambiguous product identity, never an id alone',()=>{
  const {archive,cherry,grapefruit}=example()
  const other=[{...cherry,id:'local-42'}, {...grapefruit,name:'Другое название'}]
  const target=createShelf(null)
  const file=JSON.stringify(archive)
  const plan=previewShelf(file,other,target)
  assert.equal(plan.skipped,1)
  assert.equal(plan.additions.length,1)
  assert.equal(applyShelf(plan,target),1)
  assert.equal(target.get('local-42').rating,5)
  assert.equal(target.get(cherry.id).rating,0)
  const ambiguous=[...other,{...cherry,id:'local-43'}]
  assert.equal(previewShelf(file,ambiguous,target).skipped,2)
})

test('existing entries and edits made after preview always win',()=>{
  const {archive,cherry,grapefruit}=example()
  const target=createShelf(null)
  target.set(cherry.id,{rating:3,body:'Новый текст'})
  const plan=previewShelf(JSON.stringify(archive),samples,target)
  assert.equal(plan.conflicts,1)
  assert.equal(plan.additions.length,1)
  target.set(grapefruit.id,{rating:1})
  assert.equal(applyShelf(plan,target),0)
  assert.equal(target.get(cherry.id).body,'Новый текст')
  assert.equal(target.get(grapefruit.id).rating,1)
})

test('invalid or ambiguous transfer files never modify the shelf',()=>{
  const {archive}=example()
  const target=createShelf(null)
  for(const patch of [{rating:6},{rating:'5'},{notes:[{}]},{notes:Array(13).fill('a')},{tried:false},{want:true},
    {body:'x'.repeat(1001)},{updatedAt:-1},{updatedAt:1.2},{name:''},{favorite:'true'}]){
    const edited=structuredClone(archive)
    Object.assign(edited.entries[0],patch)
    assert.throws(()=>previewShelf(JSON.stringify(edited),samples,target))
  }
  archive.entries.push(archive.entries[0])
  for(const file of [JSON.stringify(archive),'','[]','{"version":1}','null', '{}','{bad json']){
    assert.throws(()=>previewShelf(file,samples,target))
  }
  assert.deepEqual(target.all(),{})
})

test('an ambiguous pair in the source does not invalidate the other transferable entries',()=>{
  const {shelf,cherry,grapefruit}=example()
  const duplicate={...cherry,id:'local-77'}
  shelf.set(duplicate.id,{body:'Невозможно сопоставить'})
  const rows=[...samples,duplicate]
  const archive=packShelf(rows,shelf.all())
  assert.equal(archive.entries.length,1)
  assert.equal(archive.entries[0].name,grapefruit.name)
  const target=createShelf(null)
  assert.equal(applyShelf(previewShelf(JSON.stringify(archive),rows,target),target),1)
  assert.equal(target.get(grapefruit.id).want,true)
})
