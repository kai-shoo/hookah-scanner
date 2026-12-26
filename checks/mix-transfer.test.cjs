const test=require('node:test')
const assert=require('node:assert/strict')
const {createMixBook}=require('../atlas/mix-book.mjs')
const {maxMixBytes,packMixes,previewMixes}=require('../atlas/mix-transfer.mjs')

const flavors=[
  {id:'a',brand:'Демо',line:'A',name:'Вишня',packages:[{gtin:'example-code'}]},
  {id:'b',brand:'Демо',name:'Мята'},
  {id:'c',brand:'Демо',line:'B',name:'Вишня'}
]
const split=(a,b)=>[{id:'a',percent:a},{id:'b',percent:b}]
const draft={title:'Пример',parts:split(65,35),rating:4,note:'Личная заметка'}

test('a private export includes only the recipe and relocates its ordered parts by name',()=>{
  const saved=createMixBook(flavors,'demo',null).save(draft).entry
  const archive=packMixes(flavors,[{...saved,account:'example',key:'local-key'}])
  assert.deepEqual(archive,{format:'sloy-mixes',version:1,skipped:0,entries:[{
    title:draft.title,parts:[
      {brand:'Демо',line:'A',name:'Вишня',percent:65},
      {brand:'Демо',line:'',name:'Мята',percent:35}
    ],rating:4,note:draft.note
  }]})
  const target=[flavors[2],{...flavors[1],id:'a'},{...flavors[0],id:'z'}]
  const plan=previewMixes(JSON.stringify(archive),target,[])
  assert.deepEqual(plan,{additions:[{...draft,parts:[{id:'z',percent:65},{id:'a',percent:35}]}],
    conflicts:0,skipped:0})
  assert.ok(createMixBook(target,'edition',null).save(plan.additions[0]).ok)
})

test('a missing, ambiguous or hidden ingredient excludes its entire mix in either direction',()=>{
  const second={...draft,parts:[{id:'b',percent:30},{id:'c',percent:70}]}
  const archive=packMixes(flavors,[draft,second])
  const file=JSON.stringify(archive)
  const [cherry,...rest]=flavors
  for(const rows of [
    rest,[...flavors,{...cherry,id:'other'}],[...flavors,{...cherry,name:'Другой'}],
    [{...cherry,visible:false},...rest],[{...cherry,hidden:true},...rest]
  ]){
    assert.deepEqual(packMixes(rows,[draft,second]),{...archive,entries:[archive.entries[1]],skipped:1})
    assert.deepEqual(previewMixes(file,rows,[]),{additions:[second],skipped:1,conflicts:0})
  }
  for(const key of ['brand','line','name']){
    const changed=[{...cherry,[key]:cherry[key].toLowerCase()},...rest]
    assert.deepEqual(previewMixes(file,changed,[]),{additions:[second],skipped:1,conflicts:0})
  }
})

test('preview distinguishes ordered versions and detects local, in-file and repeat duplicates',()=>{
  const book=createMixBook(flavors,'edition',null)
  const original=book.save(draft).entry
  const variants=[
    {...draft,title:'Другое название'},{...draft,rating:0},{...draft,note:''},
    {...draft,parts:split(35,65)},{...draft,parts:[...draft.parts].reverse()}
  ]
  const archive=packMixes(flavors,[draft,...variants])
  archive.entries.push(archive.entries[1])
  const file=JSON.stringify(archive)
  const plan=previewMixes(file,flavors,book.all())
  assert.deepEqual(plan,{additions:variants,conflicts:2,skipped:0})
  assert.deepEqual(book.all(),[original])
  assert.equal(book.appendAll(plan.additions).length,variants.length)
  assert.deepEqual(previewMixes(file,flavors,book.all()),{additions:[],conflicts:7,skipped:0})
  assert.deepEqual(book.get(original.id),original)
})

test('the full five-flavor recipe, optional impressions and exact field limits survive a round trip',()=>{
  const catalog=[...flavors,{...flavors[0],id:'d',line:'C'},{...flavors[1],id:'e',line:'C'}]
  const parts=catalog.map(({id},i)=>({id,percent:i?1:96}))
  const full={title:'ю'.repeat(64),parts,note:'ё'.repeat(1000),rating:5}
  const book=createMixBook(catalog,'demo',null)
  book.save({title:'Черновик',parts})
  book.save(full)
  const snapshot=JSON.stringify(packMixes(catalog,book.all()))
  const {additions}=previewMixes(snapshot,catalog,[])
  assert.deepEqual(additions,[full,{title:'Черновик',parts,note:'',rating:0}])
  const other=createMixBook(catalog,'edition',null)
  other.appendAll(additions)
  assert.equal(JSON.stringify(packMixes(catalog,other.all())),snapshot)
})

test('reject malformed backups and unsafe fields before offering any additions',()=>{
  const archive=packMixes(flavors,[draft])
  const [row]=archive.entries
  const check=value=>assert.throws(()=>previewMixes(value,flavors,[]),/файл миксов/)
  for(const value of [null,'','{','[]','null','false','{}']) check(value)
  for(const patch of [
    {format:'sloy-shelf'},{version:2},{entries:[]},{entries:{}},{skipped:-1},{account:'extra'}
  ]) check(JSON.stringify({...archive,...patch}))
  const [first,second]=row.parts
  for(const patch of [
    {title:42},{title:' '},{title:'a'.repeat(65)},{rating:-1},{rating:6},{rating:4.5},{rating:'1'},
    {note:null},{note:'x'.repeat(1001)},{id:'key'},{updatedAt:123},
    ...[null,[],[first],[null,second],[first,{...first,percent:35}],Array(6).fill(first)].map(parts=>({parts})),
    ...[{brand:' '},{name:2},{line:null},{name:'x'.repeat(513)},{id:'a'},{percent:1},
      {percent:0},{percent:'65'},{percent:65.5}].map(data=>({parts:[{...first,...data},second]}))
  ]) check(JSON.stringify({...archive,entries:[row,{...row,...patch}]}))
})

test('entry and UTF-8 byte limits apply to both export and preview',()=>{
  const archive=packMixes(flavors,Array(501).fill(draft))
  assert.equal(archive.entries.length,500)
  assert.equal(archive.skipped,1)
  assert.equal(previewMixes(JSON.stringify(archive),flavors,[]).conflicts,499)
  archive.entries.push(archive.entries[0])
  assert.throws(()=>previewMixes(JSON.stringify(archive),flavors,[]),/500/)
  const large=JSON.stringify({...archive,entries:['я'.repeat(maxMixBytes/2)]})
  assert.ok(large.length<maxMixBytes)
  assert.throws(()=>previewMixes(large,flavors,[]),/4 МБ/)
  const long=flavors.map(f=>({...f,name:f.id+'я'.repeat(511),brand:'я'.repeat(512),line:'я'.repeat(512)}))
  const big=packMixes(long,Array(500).fill({...draft,note:'音'.repeat(1000)}))
  assert.ok(big.skipped>0 && big.skipped<500)
  assert.equal(big.entries.length+big.skipped,500)
  assert.ok(Buffer.byteLength(JSON.stringify(big))<=maxMixBytes)
  assert.equal(previewMixes(JSON.stringify(big),long,[]).additions.length,1)
})
