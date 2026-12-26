import {fold,notesOf,similar} from './taste.mjs'

const validId=id=>typeof id==='string' && id.length>0 && id===id.trim()
const visible=f=>validId(f?.id) && f.visible!==false && f.hidden!==true

// A missing ingredient invalidates the whole recipe. Never display a partial estimate.
function resolve(parts,flavors){
  if(!Array.isArray(parts) || !parts.length || parts.length>5 || !Array.isArray(flavors)) return []
  const selected=new Map()
  let total=0
  for(const part of parts){
    if(!part || !Object.hasOwn(part,'id') || !Object.hasOwn(part,'percent') || Object.keys(part).length!==2
      || selected.has(part.id) || !Number.isInteger(part.percent) || part.percent<1) return []
    const flavor=flavors.find(f=>f?.id===part.id && visible(f))
    if(!flavor) return []
    selected.set(part.id,{flavor,percent:part.percent})
    total+=part.percent
  }
  return total===100 ? [...selected.values()] : []
}

export function validMix(parts,flavors){
  return resolve(parts,flavors).length>=2
}

// Lock shares below one point first. Distribute the rest by largest remainder,
// with ties resolved in recipe order and no floating-point comparison of fractions.
function distribute(parts,total){
  if(!parts.length) return []
  const shares=new Map()
  let pending=parts
  let sum=parts.reduce((s,p)=>s+p.percent,0)
  while(pending.length){
    const small=pending.find(p=>p.percent*total<sum)
    if(!small) break
    shares.set(small.id,1)
    total--
    sum-=small.percent
    pending=pending.filter(p=>p!==small)
  }
  let left=total
  const rest=pending.map(({id,percent})=>{
    const amount=Math.floor(percent*total/sum)
    shares.set(id,amount)
    left-=amount
    return {id,remainder:percent*total%sum}
  })
  rest.sort((a,b)=>b.remainder-a.remainder)
  for(const {id} of rest.slice(0,left)) shares.set(id,shares.get(id)+1)
  return parts.map(({id})=>({id,percent:shares.get(id)}))
}

export function equalMix(ids){
  const unique=[...new Set(ids.filter(validId))].slice(0,5)
  return distribute(unique.map(id=>({id,percent:1})),100)
}

export function addPart(parts,id){
  if(!validId(id) || parts.length>=5 || parts.some(p=>p.id===id)) return parts
  const percent=Math.round(100/(parts.length+1))
  return [...distribute(parts,100-percent),{id,percent}]
}

export function removePart(parts,id){
  return distribute(parts.filter(p=>p.id!==id),100)
}

export function setPercent(parts,id,value){
  const index=parts.findIndex(p=>p.id===id)
  if(index<0 || parts.length<2 || !Number.isFinite(value)) return parts
  const percent=Math.max(1,Math.min(101-parts.length,Math.round(value)))
  if(parts[index].percent===percent) return parts
  const result=distribute(parts.filter(p=>p.id!==id),100-percent)
  result.splice(index,0,{id,percent})
  return result
}

const stages=['top','heart','finish']
const ranked=map=>[...map.values()].sort((a,b)=>b.weight-a.weight)
const names=rows=>rows.map(row=>row.name)
const shared=rows=>names(rows.filter(row=>row.count>=2))

// Match spelling as in catalog search. Repeated notes and spelling variants
// must not count as contributions from different flavors.
function notes(flavor,stage){
  const result=new Map()
  for(const name of notesOf(flavor,stage)){
    if(typeof name!=='string') continue
    const key=fold(name)
    if(key && !result.has(key)) result.set(key,name.trim())
  }
  return result
}

function accords(flavor){
  const result=new Map()
  for(const {name,intensity,color} of flavor.accords ?? []){
    if(typeof name!=='string') continue
    const key=fold(name)
    if(!key || !Number.isInteger(intensity) || intensity<1 || intensity>100) continue
    const current=result.get(key)
    if(!current) result.set(key,{name:name.trim(),color,intensity})
    else current.intensity=Math.max(current.intensity,intensity)
  }
  return result
}

function add(map,key,name,weight,color){
  if(!map.has(key)) map.set(key,{name,color,weight:0,count:0})
  const row=map.get(key)
  row.weight+=weight
  row.count++
}

function summary(selected){
  const tones=new Map(), labels=new Map()
  for(const {flavor,percent} of selected){
    for(const [key,a] of accords(flavor)) add(tones,key,a.name,percent*a.intensity,a.color)
    for(const [key,name] of notes(flavor)) add(labels,key,name,percent)
  }
  return {tones,labels}
}

export function mixProfile(parts,flavors){
  const selected=resolve(parts,flavors)
  const {tones,labels}=summary(selected)
  const rows=ranked(tones)
  const pyramid={}
  for(const stage of stages){
    const group=new Map()
    for(const {flavor,percent} of selected){
      for(const [key,name] of notes(flavor,stage)) add(group,key,name,percent)
    }
    pyramid[stage]=names(ranked(group).slice(0,4))
  }
  return {
    accords:rows.map(({name,color,weight})=>({name,color,intensity:Math.max(1,Math.round(weight/100))})),
    notes:pyramid,commonNotes:shared(ranked(labels)),commonAccords:shared(rows)
  }
}

export function accordChanges(before,after,flavors){
  if(!validMix(before,flavors) || !validMix(after,flavors)) return []
  const rows=new Map()
  for(const [side,parts] of [['before',before],['after',after]]){
    for(const {name,intensity} of mixProfile(parts,flavors).accords){
      const key=fold(name)
      if(!rows.has(key)) rows.set(key,{name,before:0,after:0})
      rows.get(key)[side]=intensity
    }
  }
  const delta=row=>Math.abs(row.after-row.before)
  return [...rows.values()].filter(row=>row.before!==row.after).sort((a,b)=>delta(b)-delta(a))
}

export function shelfAlternatives(parts,index,flavors,entries){
  const selected=resolve(parts,flavors)
  if(selected.length<2 || !Number.isInteger(index) || !selected[index] || !entries) return []
  const target=selected[index].flavor
  const used=new Set(parts.map(part=>part.id))
  const choices=flavors.filter(f=>visible(f) && !used.has(f.id) && Object.hasOwn(entries,f.id))
  const remaining=new Set(choices)
  const targetNotes=notes(target)
  const picks=similar(choices,target,choices.length).map(({flavor,shared})=>{
    remaining.delete(flavor)
    const name=shared[0].trim(), key=fold(name)
    const note=targetNotes.has(key) && notes(flavor).has(key)
    return {flavor,reason:(note ? 'Общая нота' : 'Общий аккорд')+' «'+name+'»'}
  })
  for(const flavor of remaining) picks.push({flavor,reason:'Нет общих нот и аккордов'})
  return picks
}

export function pairSuggestions(parts,flavors,mode='common'){
  const selected=resolve(parts,flavors)
  const {tones,labels}=summary(selected)
  const picks=[]
  if(mode==='contrast' ? !tones.size : !tones.size && !labels.size) return picks
  for(const flavor of flavors){
    if(!visible(flavor) || selected.some(item=>item.flavor.id===flavor.id)) continue
    const matches=[]
    if(mode==='common'){
      for(const key of notes(flavor).keys()){
        const note=labels.get(key)
        if(note) matches.push({weight:note.weight,reason:'Общая нота «'+note.name+'»'})
      }
    }
    for(const [key,a] of accords(flavor)){
      const tone=tones.get(key)
      if(mode==='common' && tone){
        matches.push({weight:Math.min(tone.weight/100,a.intensity),reason:'Общий аккорд «'+tone.name+'»'})
      }else if(mode==='contrast' && !tone && a.intensity>=75){
        matches.push({weight:a.intensity,reason:'Новый аккорд «'+a.name+'»'})
      }
    }
    if(!matches.length) continue
    const best=ranked(matches)[0]
    const weight=mode==='contrast' ? best.weight : matches.reduce((sum,m)=>sum+m.weight,0)
    picks.push({flavor,reason:best.reason,weight})
  }
  return ranked(picks).map(({flavor,reason})=>({flavor,reason}))
}
