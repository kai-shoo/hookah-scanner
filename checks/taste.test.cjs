const {test, before} = require('node:test')
const assert = require('node:assert/strict')
let selectFlavors, similar, createShelf, tasteProfile, recommend
before(async () => {
  ({selectFlavors, similar, createShelf, tasteProfile, recommend} = await import('../atlas/taste.mjs'))
})

const citrus = {name:'Цитрусовый', intensity:90, color:'#fed454'}
const sweet = {name:'Сладкий', intensity:35, color:'#ca8093'}
const ice = {name:'Холодок', intensity:80, color:'#628ada'}
const oak = {name:'Древесный', intensity:85, color:'#893a13'}
const lemon = {
  id:'lemon', name:'Цедра', brand:'Роща', line:'Лёгкая', strength:2,
  accords:[citrus,sweet], notes:{top:['Лимон'], heart:['Жёлтая слива'], finish:['Ваниль']},
  packages:[{gtin:'04006381333931',grams:25},{gtin:'09512345678901',grams:50}]
}
const lime = {
  id:'local-42', name:'Лайм', brand:'Тест', line:'Зима', strength:3,
  accords:[ice,citrus,sweet], notes:{top:['Лайм'], heart:['Лимон'], finish:['Желтая слива']},
  packages:[{gtin:'14006381333931',grams:100}]
}
const dark = {
  id:'dark', name:'Ветки', brand:'Тест', line:'Зима', strength:5,
  accords:[oak], notes:{top:['Дуб'], heart:[], finish:[]}, packages:[]
}
const flavors = [lime, dark, lemon]
const ids = items => items.map(item=>item.id)

test('search combines words across fields and normalizes Russian spelling',()=>{
  for(const q of [' ЦЕд   лёгкая   роЩа  ', 'леГКаЯ', 'сЛаДкИй  Ваниль', '  ЛИМОН   роща']) {
    assert.deepEqual(selectFlavors(flavors,{q}), [lemon])
  }
  assert.deepEqual(selectFlavors(flavors,{q:'жеЛтая СЛИВА'}), [lime,lemon])
  assert.deepEqual(selectFlavors(flavors,{q:'жёлтая слива'}), [lime,lemon])
  assert.deepEqual(selectFlavors(flavors,{q:'никакой'}), [])
})

test('GTIN-14 and EAN-13 match exact package codes, never suffixes of other packaging',()=>{
  for(const q of ['4006381333931', '04006381333931', ' 09512345678901 ']) {
    assert.deepEqual(selectFlavors(flavors,{q}), [lemon])
  }
  assert.deepEqual(selectFlavors(flavors,{q:'1104006381333931'}), [])
  assert.deepEqual(selectFlavors(flavors,{q:'4006381333931',strengths:[5]}), [])
})

test('AND for accords and notes, NOT for exclusions, OR within brands and strengths',()=>{
  const filters = {
    include:['цитрусовый','сладкий'], notes:['лимон','Жёлтая слива'],
    brands:['Роща','Тест'], strengths:[2,'3']
  }
  assert.deepEqual(selectFlavors(flavors,filters), [lime,lemon])
  assert.deepEqual(selectFlavors(flavors,{...filters,exclude:['Холодок','древесный']}), [lemon])
  assert.deepEqual(selectFlavors(flavors,{...filters,brands:['Тест']}), [lime])
  assert.deepEqual(selectFlavors(flavors,{...filters,strengths:[2]}), [lemon])
  assert.deepEqual(selectFlavors(flavors,{...filters,notes:['Лимон','Лайм']}), [lime])
  assert.deepEqual(selectFlavors(flavors,{include:['Сладкий','Древесный']}), [])
  assert.deepEqual(selectFlavors(flavors,{include:['Холодок'],exclude:['Холодок']}), [])
})

test('sorting does not mutate data, ranking uses real votes and places unrated flavors last',()=>{
  const ratings = {dark:{average:4.7,count:5},lemon:{average:4.7,count:12}}
  assert.deepEqual(ids(selectFlavors(flavors,{sort:'rating',ratings})), ['lemon','dark','local-42'])
  ratings.dark.average=4.8
  assert.deepEqual(ids(selectFlavors(flavors,{sort:'rating',ratings})), ['dark','lemon','local-42'])
  assert.deepEqual(ids(selectFlavors(flavors,{sort:'name'})), ['dark','local-42','lemon'])
  assert.deepEqual(ids(selectFlavors(flavors,{sort:'strength'})), ['lemon','local-42','dark'])
  assert.deepEqual(ids(selectFlavors(flavors)), ['local-42','dark','lemon'])
  assert.deepEqual(ids(flavors), ['local-42','dark','lemon'])
})

test('similarity reflects intensities, reports real overlap across stages and respects limits',()=>{
  const exact = {...lemon,id:'copy'}
  const close = {...lemon,id:'soft',accords:[{...citrus,intensity:80},sweet]}
  const noteOnly = {...dark,id:'note',notes:{finish:['ЛИМОН','лимон']}}
  const list = [...flavors,exact,close,noteOnly,{id:'empty'}]
  const results = similar(list,lemon)
  assert.deepEqual(results.map(r=>r.flavor.id), ['copy','soft','local-42','note'])
  assert.equal(results[0].score,100)
  assert.ok(results[1].score < 100 && results[1].score > results[2].score)
  assert.ok(results.every(item=>item.score>0 && item.shared.length>0))
  assert.ok(results[2].shared.includes('Лимон'))
  assert.deepEqual(results[3].shared,['Лимон'])
  assert.deepEqual(similar(list,lemon,2),results.slice(0,2))
  assert.deepEqual(similar(list,lemon,0),[])
  assert.deepEqual(similar([lemon,dark],dark),[])
})

function store(){
  const data = new Map()
  return {
    data,
    get length(){ return data.size },
    key:i=>Array.from(data.keys())[i] ?? null,
    getItem:key=>data.get(key) ?? null,
    setItem(key,value){ data.set(key,value) },
    removeItem(key){ data.delete(key) }
  }
}

test('shelf persists only known fields, returns copies, protects impressions and removes empty entries',()=>{
  const storage = store(), shelf = createShelf(storage)
  const blank = {favorite:false,want:false,tried:false,rating:0,body:'',notes:[],updatedAt:0}
  assert.deepEqual(shelf.get('lemon'),blank)
  assert.equal(shelf.persistent(),true)
  const wanted = shelf.set('lemon',{favorite:true,want:true,brand:'do not store'})
  assert.deepEqual(wanted,{...blank,favorite:true,want:true,updatedAt:wanted.updatedAt})
  assert.ok(wanted.updatedAt>0)
  assert.equal(shelf.set('lemon',{tried:true}).want,false)
  assert.equal(shelf.set('lemon',{want:true}).tried,false)
  const rated = shelf.set('lemon',{rating:5,body:'  Люблю лимон  ',notes:['Лимон','лимон','  ','Ваниль']})
  assert.deepEqual(rated,{favorite:true,want:false,tried:true,rating:5,body:'Люблю лимон',notes:['Лимон','Ваниль'],updatedAt:rated.updatedAt})
  assert.deepEqual(createShelf(storage).get('lemon'),rated)
  rated.notes.push('мёд')
  shelf.get('lemon').notes.length = 0
  shelf.all().lemon.rating = 3
  assert.equal(shelf.set('lemon',{tried:false}).tried,true)
  assert.equal(shelf.set('lemon',{want:true}).want,false)
  assert.deepEqual(shelf.get('lemon').notes,['Лимон','Ваниль'])
  assert.equal(shelf.get('lemon').rating,5)
  assert.equal(shelf.set('lemon',{body:'',notes:[],rating:0,tried:false}).favorite,true)
  assert.deepEqual(shelf.set('lemon',{favorite:false}),blank)
  assert.deepEqual(createShelf(storage).all(),{})
  shelf.set('local-42',{notes:['Лайм']})
  assert.equal(shelf.get('local-42').tried,true)
  shelf.remove('local-42')
  assert.deepEqual(shelf.all(),{})
})

test('malformed data, invalid fields, prototype keys and unrelated storage cannot corrupt shelf',()=>{
  const storage = store(), shelf = createShelf(storage)
  shelf.set('a',{favorite:true})
  const key = [...storage.data.keys()][0]
  storage.setItem('hookah-scan:v1','[]')
  storage.setItem(key,'not JSON')
  assert.deepEqual(createShelf(storage).all(),{})
  for(const id of ['__proto__','constructor','toString','',null]){
    shelf.set(id,{favorite:true})
  }
  shelf.set('bad',{favorite:1,tried:'true',rating:6,body:{},notes:[null,'',42]})
  assert.deepEqual(shelf.all(),{})
  assert.equal({}.favorite,undefined)
  shelf.set('a',{body:'note'})
  assert.equal(shelf.get('a').tried,true)
  assert.equal(createShelf(storage).get('a').body,'note')
  assert.equal(storage.getItem('hookah-scan:v1'),'[]')
})

test('memory fallback handles inaccessible storage, failed writes and removal without stale reappearance',()=>{
  for(const storage of [null, {get length(){ throw Error('blocked') }, getItem(){ throw Error('blocked') }}]){
    const shelf = createShelf(storage)
    assert.equal(shelf.set('test',{rating:4}).tried,true)
    assert.equal(shelf.persistent(),false)
    assert.equal(shelf.all().test.rating,4)
    shelf.remove('test')
    assert.deepEqual(shelf.all(),{})
  }
  const storage = store(), shelf = createShelf(storage)
  shelf.set('test',{rating:4})
  const {setItem, removeItem} = storage
  storage.setItem = storage.removeItem = ()=>{throw Error('quota')}
  shelf.set('test',{rating:3})
  assert.equal(shelf.get('test').rating,3)
  assert.equal(shelf.persistent(),false)
  assert.equal(createShelf(storage).get('test').rating,4)
  storage.setItem = setItem
  shelf.set('test',{favorite:true})
  assert.equal(shelf.persistent(),true)
  assert.equal(createShelf(storage).get('test').rating,3)
  shelf.remove('test')
  assert.equal(shelf.persistent(),false)
  assert.deepEqual(shelf.all(),{})
  storage.removeItem = removeItem
  shelf.remove('test')
  assert.deepEqual(createShelf(storage).all(),{})
  assert.equal(shelf.persistent(),true)
})

test('cross-tab updates read current storage before patching, listen for clears and unsubscribe',t=>{
  const events = new EventTarget()
  const original = global.window
  t.after(()=>{ if(original) global.window=original; else delete global.window })
  global.window=events
  const storage = store(), a = createShelf(storage), b = createShelf(storage)
  const notifications = []
  const unsubscribe = b.subscribe(()=>notifications.push(b.all()))
  a.set('lemon',{want:true})
  const key = [...storage.data.keys()][0]
  b.set('lemon',{favorite:true})
  assert.equal(b.get('lemon').want,true)
  assert.equal(notifications.length,1)
  const deliver = (key,storageArea=storage)=>events.dispatchEvent(Object.assign(new Event('storage'),{key,storageArea}))
  deliver('unrelated')
  deliver(key,store())
  assert.equal(notifications.length,1)
  a.set('lemon',{rating:5})
  deliver(key)
  assert.equal(notifications.at(-1).lemon.rating,5)
  assert.equal(notifications.at(-1).lemon.favorite,true)
  storage.data.clear()
  deliver(null)
  assert.deepEqual(notifications.at(-1),{})
  unsubscribe()
  a.set('lemon',{tried:true})
  deliver(key)
  assert.equal(notifications.length,3)
})

test('one interrupted read does not discard unsaved edits or overwrite unseen details on retry',()=>{
  const storage = store(), initial = createShelf(storage)
  initial.set('lemon',{body:'Previously saved note'})
  const {getItem} = storage
  storage.getItem = ()=>{ throw Error('temporarily blocked') }
  const shelf = createShelf(storage)
  shelf.set('lemon',{favorite:true})
  assert.equal(shelf.persistent(),false)
  storage.getItem = getItem
  assert.equal(shelf.get('lemon').body,'Previously saved note')
  assert.equal(shelf.get('lemon').favorite,true)
  shelf.set('lemon',{rating:5})
  assert.equal(shelf.persistent(),true)
  const restored = createShelf(storage).get('lemon')
  assert.equal(restored.body,'Previously saved note')
  assert.equal(restored.favorite,true)
  assert.equal(restored.rating,5)
})

test('fallback preserves implicit tried status and rebases unsaved flags on the newest impression',()=>{
  const memory = createShelf(null)
  memory.set('direct',{rating:4})
  assert.equal(memory.set('direct',{rating:0}).tried,true)
  memory.set('lemon',{want:true})
  memory.set('lemon',{rating:4})
  const cleared = memory.set('lemon',{rating:0})
  assert.equal(cleared.tried,true)
  assert.equal(cleared.want,false)

  const storage = store(), a = createShelf(storage), b = createShelf(storage)
  a.set('lemon',{rating:5,body:'Цедра'})
  const {setItem} = storage
  storage.setItem = ()=>{ throw Error('quota') }
  b.set('lemon',{favorite:true})
  storage.setItem = setItem
  a.set('lemon',{rating:3})
  const edited = b.set('lemon',{notes:['Лимон']})
  assert.equal(edited.rating,3)
  assert.equal(edited.favorite,true)
  assert.equal(edited.body,'Цедра')
  assert.deepEqual(a.get('lemon'),edited)

  storage.setItem = ()=>{ throw Error('quota') }
  b.set('lemon',{rating:4})
  a.remove('lemon')
  assert.deepEqual(b.all(),{})
})

test('profile counts only known tried flavors, weights accords by enjoyment, counts personal notes once',()=>{
  const entries = {
    lemon:{tried:true,rating:5,notes:['Лимон','лимон','Цедра']},
    'local-42':{tried:true,rating:3,notes:['лимон']},
    dark:{tried:true,rating:1,notes:[]},
    missing:{tried:true,rating:5,notes:['Мёд']}
  }
  const profile = tasteProfile(flavors,entries)
  assert.equal(profile.tried,3)
  assert.equal(profile.rated,3)
  assert.equal(profile.average,3)
  assert.equal(profile.accords[0].name,'Цитрусовый')
  assert.equal(profile.accords[0].color,citrus.color)
  assert.equal(profile.accords[0].score,100)
  assert.ok(profile.accords[1].score>profile.accords[2].score)
  assert.deepEqual(profile.notes,[{name:'Лимон',count:2},{name:'Цедра',count:1}])
  assert.deepEqual(tasteProfile(flavors,{}),{accords:[],notes:[],tried:0,rated:0,average:null})
})

test('recommendations omit tried flavors, cold starts, low ratings and unrelated items',()=>{
  assert.deepEqual(recommend(flavors,{}),[])
  assert.deepEqual(recommend(flavors,{lemon:{want:true}}),[])
  assert.deepEqual(recommend(flavors,{lemon:{tried:true,rating:2}}),[])
  const entries = {lemon:{tried:true,rating:4,notes:['Дуб']}}
  const picks = recommend(flavors,entries)
  assert.deepEqual(picks.map(r=>r.flavor.id),['local-42','dark'])
  assert.deepEqual(picks[1].shared,['Дуб'])
  assert.deepEqual(recommend(flavors,entries,1),picks.slice(0,1))
  assert.deepEqual(recommend(flavors,{...entries,dark:{tried:true}}).map(r=>r.flavor.id),['local-42'])
})

test('pyramid position restricts only the requested notes and preserves the other filters',()=>{
  const all=[lemon,lime,dark]
  assert.deepEqual(selectFlavors(all,{notes:['лимон']}),[lemon,lime])
  assert.deepEqual(selectFlavors(all,{notes:['лимон'],stage:'top'}),[lemon])
  assert.deepEqual(selectFlavors(all,{notes:['Лимон'],stage:'heart'}),[lime])
  assert.deepEqual(selectFlavors(all,{notes:['желтая слива'],stage:'finish',exclude:['Холодок']}),[])
  assert.deepEqual(selectFlavors(all,{notes:['Лимон','Лайм'],stage:'top'}),[])
  assert.deepEqual(selectFlavors(all,{notes:['Лимон'],stage:'__proto__'}),[lemon,lime])
  assert.deepEqual(selectFlavors(all,{stage:'top'}),all)
})

test('a later favorite must not persist a stale tasting from before a quota failure',()=>{
  const storage=store(), recovered=[]
  const a=createShelf(storage,(...args)=>recovered.push(args)), b=createShelf(storage)
  b.set('lemon',{body:'Исходный отзыв',rating:3})
  const {setItem}=storage
  storage.setItem=()=>{throw Error('quota')}
  a.set('lemon',{body:'Мой черновик',rating:4})
  storage.setItem=setItem
  b.set('lemon',{body:'Более свежий текст',notes:['Цедра']})
  a.set('lemon',{favorite:true})
  const fresh=createShelf(storage).get('lemon')
  assert.equal(fresh.body,'Более свежий текст')
  assert.equal(fresh.favorite,true)
  assert.deepEqual(fresh.notes,['Цедра'])
  assert.equal(fresh.rating,4)
  assert.equal(recovered.length,1)
  assert.equal(recovered[0][0],'lemon')
  assert.equal(recovered[0][1].body,'Исходный отзыв')
  assert.equal(recovered[0][2].body,'Мой черновик')
})

test('brand and line links keep exact labels while free text matches spelling variants',()=>{
  const similarBrand={...lemon,id:'lower',brand:'роща'}
  const similarLine={...lemon,id:'e',line:'Легкая'}
  const catalog=[lemon,similarBrand,similarLine]
  assert.deepEqual(selectFlavors(catalog,{q:'роща легкая'}),catalog)
  assert.deepEqual(selectFlavors(catalog,{brands:['Роща']}),[lemon,similarLine])
  assert.deepEqual(selectFlavors(catalog,{brands:['Роща'],line:'Лёгкая'}),[lemon])
  assert.deepEqual(selectFlavors(catalog,{brands:['роща'],line:'Легкая'}),[])
})

test('a single accord supports a minimum and a stable intensity order independent of strength',()=>{
  const {accordFor}=require('../atlas/taste.mjs')
  const rows=[35,75,90,75,50,12].map((n,i)=>({...lemon,id:'test-'+i,strength:i===5?5:1,
    accords:[{...sweet,intensity:n},citrus]}))
  const state={include:['сладкий'],intensity:50,sort:'intensity'}
  assert.deepEqual(ids(selectFlavors(rows,state)),['test-2','test-1','test-3','test-4'])
  assert.deepEqual(ids(selectFlavors(rows,{...state,intensity:75})),['test-2','test-1','test-3'])
  assert.deepEqual(ids(selectFlavors(rows,{...state,strengths:[5]})),[])
  assert.deepEqual(ids(selectFlavors(rows,{...state,include:['Сладкий','Цитрусовый']})),ids(rows))
  assert.deepEqual(ids(selectFlavors(rows,{...state,include:[]})),ids(rows))
  assert.equal(accordFor(rows[0],'СЛАДКИЙ').intensity,35)
  assert.equal(accordFor(rows[0],'Холодок'),undefined)
})
