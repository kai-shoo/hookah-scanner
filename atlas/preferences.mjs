import {fold,recommend} from './taste.mjs'

const root=new URL('../',import.meta.url).pathname
export const configured=p=>Boolean(p.like.length || p.avoid.length || p.strengths.length)

export function normalizePreferences(raw,accords){
  const names=new Set(accords.map(a=>a.name))
  const list=k=>new Set(Array.isArray(raw?.[k])?raw[k]:[])
  const liked=list('like'), excluded=list('avoid'), levels=list('strengths')
  const avoid=[...names].filter(name=>excluded.has(name))
  const negative=new Set(avoid.map(fold))
  return {
    like:[...names].filter(name=>liked.has(name) && !negative.has(fold(name))),
    avoid,
    strengths:[1,2,3,4,5].filter(n=>levels.has(n))
  }
}

export function eligible(flavors,entries,choice){
  const like=new Set(choice.like.map(fold)), avoid=new Set(choice.avoid.map(fold))
  return flavors.filter(f=>{
    if(entries[f.id]?.tried || choice.strengths.length && !choice.strengths.includes(f.strength)) return false
    const names=f.accords.map(a=>fold(a.name))
    return !names.some(n=>avoid.has(n)) && (!like.size || names.some(n=>like.has(n)))
  })
}

export function personalPicks(flavors,entries,choice,limit=6){
  if(!configured(choice)) return recommend(flavors,entries,limit)
  const ranked=new Map(recommend(flavors,entries,flavors.length).map(item=>[item.flavor.id,item]))
  const wanted=new Set(choice.like.map(fold))
  // Match explicit interests first, then use the reader's existing taste profile
  // to distinguish results. Never relax a restriction to fill an empty row.
  return eligible(flavors,entries,choice).map(flavor=>{
    const learned=ranked.get(flavor.id)
    const liked=flavor.accords.filter(a=>wanted.has(fold(a.name)))
    const reasons=liked.map(a=>a.name)
    if(choice.strengths.length) reasons.push('Крепость '+flavor.strength+'/5')
    if(!reasons.length && choice.avoid.length) reasons.push('Без аккорда «'+choice.avoid[0]+'»')
    const shared=[...new Set([...reasons,...(learned?.shared||[])])]
    return {flavor,shared,matched:liked.length,similarity:learned?.score||0,
      intensity:liked.reduce((sum,a)=>sum+a.intensity,0)}
  }).sort((a,b)=>b.matched-a.matched || b.similarity-a.similarity || b.intensity-a.intensity)
    .slice(0,Math.max(0,limit))
}

export function preferenceStore(accords,source,storage){
  if(storage===undefined){
    try{storage=globalThis.localStorage}catch{storage=null}
  }
  const key='hookah-atlas:preferences:v1:'+JSON.stringify([source,root])
  const clean=value=>normalizePreferences(value,accords)
  const parse=raw=>{
    try{return clean(JSON.parse(raw))}catch{return clean(null)}
  }
  let raw=null,current=clean(null),temporary=false
  function get(){
    try{
      const latest=storage.getItem(key)
      // A failed write is still useful in this tab until an actual external change.
      if(latest!==raw){
        raw=latest
        current=parse(raw)
        temporary=false
      }
    }catch{ /* The current session can still use its settings. */ }
    return clean(current)
  }
  function save(next,expected){
    if(JSON.stringify(get())!==JSON.stringify(clean(expected))) return false
    current=clean(next)
    const payload=configured(current)?JSON.stringify(current):null
    try{
      if(payload===null) storage.removeItem(key)
      else storage.setItem(key,payload)
      raw=payload
      temporary=false
      return 'saved'
    }catch{
      temporary=true
      return 'memory'
    }
  }
  return {get,save,temporary:()=>temporary,changed:e=>(!e.storageArea || e.storageArea===storage) && (e.key===key || e.key===null)}
}
