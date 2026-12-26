// An explicit local transfer. No package codes, scanner history, reviews or account data.
import {journalFields,validImpression} from './journal.mjs'
export const maxTransferBytes=8*1024*1024
const format='sloy-shelf'
const identity=({brand,line,name})=>JSON.stringify([brand,line||'',name].map(value=>value.normalize('NFC').trim()))
function marks(value){
  const {favorite,want,tried,rating,body,notes,updatedAt}=value
  return {favorite,want,tried,rating,body,notes:[...notes],updatedAt,...journalFields(value)}
}
const present=e=>e && (e.favorite||e.want||e.tried)

export function packShelf(flavors,entries){
  const rows=[]
  const counts=new Map()
  let skipped=0
  for(const f of flavors){
    const key=identity(f)
    counts.set(key,(counts.get(key)||0)+1)
  }
  for(const f of flavors){
    const {id,brand,line,name}=f
    if(Object.hasOwn(entries,id) && present(entries[id])){
      if(counts.get(identity(f))!==1){skipped++;continue}
      rows.push({brand,line:line||'',name,...marks(entries[id])})
    }
  }
  const version=rows.some(row=>row.tastedOn || row.past) ? 2 : 1
  return {format,version,entries:rows,...(skipped?{skipped}:{})}
}

function valid(row,version){
  if(!row || typeof row!=='object' || Array.isArray(row)) return false
  const {brand,line,name,favorite,want,tried,rating,body,notes,updatedAt}=row
  if((version===1 || !tried) && ('tastedOn' in row || 'past' in row)) return false
  if('past' in row && (!Array.isArray(row.past) || !row.past.every(validImpression))) return false
  return [brand,line,name].every(v=>typeof v==='string' && v.length<=512) && brand.trim() && name.trim()
    && [favorite,want,tried].every(v=>typeof v==='boolean') && present(row) && !(want&&tried)
    && validImpression({tastedOn:'',...row})
    && (tried || !(rating || body || notes.length))
    && Number.isSafeInteger(updatedAt) && updatedAt>0
}

export function previewShelf(text,flavors,shelf){
  const invalid=()=>{throw Error('Выберите корректный файл полки «Слой» в формате JSON.')}
  if(typeof text!=='string' || text.length>maxTransferBytes) invalid()
  let file
  try { file=JSON.parse(text) } catch { invalid() }
  if(file?.format!==format || ![1,2].includes(file.version) || !Array.isArray(file.entries) || !file.entries.length) invalid()
  const byName=new Map()
  for(const flavor of flavors){
    const key=identity(flavor)
    byName.set(key,byName.has(key)?null:flavor)
  }
  const plan={additions:[],conflicts:0,skipped:0}
  const seen=new Set()
  for(const row of file.entries){
    if(!valid(row,file.version)) invalid()
    const key=identity(row)
    if(seen.has(key)) invalid()
    seen.add(key)
    const flavor=byName.get(key)
    if(!flavor) plan.skipped++
    else if(present(shelf.latest(flavor.id))) plan.conflicts++
    else plan.additions.push({id:flavor.id,entry:marks(row)})
  }
  return plan
}

export function applyShelf(plan,shelf){
  let count=0
  for(const {id,entry} of plan.additions){
    if(shelf.append(id,entry)) count++
  }
  return count
}
