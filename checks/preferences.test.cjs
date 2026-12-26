const test=require('node:test')
const assert=require('node:assert/strict')
const {samples}=require('../atlas/samples.mjs')
const {recommend}=require('../atlas/taste.mjs')
const {normalizePreferences,personalPicks,preferenceStore,eligible}=require('../atlas/preferences.mjs')
const accords=Array.from(new Map(samples.flatMap(f=>f.accords.map(a=>[a.name,a]))).values())
const blank={like:[],avoid:[],strengths:[]}
const pref={like:['Ягодный'],avoid:['Холодок'],strengths:[2,4]}
const chosen=entry=>entry.flavor.id
const store=()=>{
  const data=new Map()
  return {data,getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}
}

test('choices use only known labels, ignore injected fields and prefer exclusion on conflict',()=>{
  const raw={like:['Ягодный',null,'Холодок','Ягодный','Нет'],avoid:['Холодок','Холодок'],strengths:[-1,'2',4,4,0,2,6,2.1],body:'Личное'}
  assert.deepEqual(normalizePreferences(raw,accords),pref)
  for(const payload of [null,42,'',[],{like:'Ягодный'},{avoid:4},{strengths:null}]){
    assert.deepEqual(normalizePreferences(payload,accords),blank)
  }
})

test('personal choices work before reviews and exclude every forbidden or already tried flavor',()=>{
  const result=personalPicks(samples,{},pref,100)
  const expected=samples.filter(f=>[2,4].includes(f.strength)&&f.accords.some(a=>a.name==='Ягодный')&&!f.accords.some(a=>a.name==='Холодок'))
  assert.ok(expected.length>=1)
  assert.deepEqual(result.map(chosen).sort(),expected.map(f=>f.id).sort())
  assert.ok(result.every(x=>x.shared.includes('Ягодный')))
  const tried={[result[0].flavor.id]:{tried:true,rating:5,notes:['Вишня']}}
  assert.equal(eligible(samples,tried,pref).length,expected.length-1)
  assert.ok(!personalPicks(samples,tried,pref,50).some(r=>chosen(r)===chosen(result[0])))
  assert.deepEqual(personalPicks(samples,tried,blank),recommend(samples,tried))
  assert.deepEqual(personalPicks(samples,{},blank),[])
  const none={like:['Цитрусовый'],avoid:['Цитрусовый'],strengths:[]}
  assert.deepEqual(personalPicks(samples,{},none),[])
})

test('an optional positive list is disjunctive, strength and exclusions are still required',()=>{
  const likes={...blank,like:['Ягодный','Цитрусовый']}
  const all=personalPicks(samples,{},likes,100)
  for(const id of ['cherry-tonic','pink-grapefruit'])assert.ok(all.some(item=>chosen(item)===id))
  const filtered=personalPicks(samples,{}, {...blank,avoid:['Холодок'],strengths:[3]},100)
  assert.ok(filtered.length>0)
  assert.ok(filtered.every(({flavor,shared})=>flavor.strength===3 && !flavor.accords.some(a=>a.name==='Холодок') && shared.length))
  assert.equal(personalPicks(samples,{},likes,1).length,1)
  assert.deepEqual(personalPicks(samples,{},likes,0),[])
})

test('stale tabs cannot implicitly overwrite preference changes and resetting affects only this catalog',()=>{
  const storage=store()
  const a=preferenceStore(accords,'demo',storage)
  const b=preferenceStore(accords,'demo',storage)
  const local=preferenceStore(accords,'local',storage)
  const old=a.get()
  assert.equal(storage.data.size,0)
  assert.equal(b.save({...pref,body:'секрет'},old),'saved')
  assert.equal(JSON.stringify([...storage.data]).includes('секрет'),false)
  assert.deepEqual(local.get(),blank)
  assert.deepEqual(a.get(),pref)
  assert.equal(a.save(blank,old),false)
  assert.deepEqual(b.get(),pref)
  const edited=a.get()
  edited.like.length=0
  assert.deepEqual(a.get(),pref)
  assert.equal(local.save(pref,blank),'saved')
  assert.equal(a.save(blank,pref),'saved')
  assert.deepEqual(b.get(),blank)
  assert.deepEqual(local.get(),pref)
  assert.equal(storage.data.size,1)
})

test('while storage is disabled the latest change applies for this visit and external changes win on recovery',()=>{
  const memory=preferenceStore(accords,'demo',null)
  assert.equal(memory.save(pref,blank),'memory')
  assert.deepEqual(memory.get(),pref)
  const storage=store()
  const a=preferenceStore(accords,'demo',storage)
  const b=preferenceStore(accords,'demo',storage)
  const {setItem}=storage
  storage.setItem=()=>{throw Error('quota')}
  assert.equal(a.save(pref,blank),'memory')
  assert.deepEqual(a.get(),pref)
  assert.deepEqual(b.get(),blank)
  storage.setItem=setItem
  const other={...blank,strengths:[1]}
  b.save(other,blank)
  assert.equal(a.save(blank,pref),false)
  assert.deepEqual(a.get(),other)
})
