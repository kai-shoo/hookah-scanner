// Calendar days belong to the person entering them. A shelf update timestamp
// can also describe a like or a transfer, so it isn't a tasting date.
export function validDay(value){
  if(typeof value!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return false
  const date=new Date(value+'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===value
}

export function localDay(now=new Date()){
  return [String(now.getFullYear()).padStart(4,'0'),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-')
}

export function validImpression(value){
  if(!value || typeof value!=='object' || Array.isArray(value)) return false
  const {rating,notes,body,tastedOn}=value
  return (tastedOn==='' || validDay(tastedOn))
    && Number.isInteger(rating) && rating>=0 && rating<=5
    && typeof body==='string' && body.length<=1000
    && Array.isArray(notes) && notes.length<=12
    && notes.every(n=>typeof n==='string' && n.trim() && n.length<=60)
}

function snapshot({tastedOn='',rating,body,notes}){
  return {tastedOn,rating,body,notes:[...notes]}
}

export function journalFields(value){
  if(!value.tried) return {}
  const fields={}
  if(validDay(value.tastedOn)) fields.tastedOn=value.tastedOn
  const past=Array.isArray(value.past) ? value.past.filter(validImpression).map(snapshot) : []
  if(past.length) fields.past=past
  return fields
}

export function sameJournal(a,b){
  return a.tried===b.tried && JSON.stringify(snapshot(a))===JSON.stringify(snapshot(b))
    && JSON.stringify(a.past||[])===JSON.stringify(b.past||[])
}

// Old shelves have no entry IDs. A repeat moves the whole previous timeline
// to the tail unchanged, so the exact original can still be edited in place.
// If the original is gone or ambiguous, do not mix the draft with another day.
export function editTarget(base,current){
  if(base.tried!==current.tried) return 'separate'
  const before=base.past||[], after=current.past||[]
  if(JSON.stringify(before)===JSON.stringify(after)) return 'current'
  const index=after.length-before.length-1
  if(index>=0 && JSON.stringify(after.slice(index))===JSON.stringify([snapshot(base),...before])) return index
  if(JSON.stringify(snapshot(base))===JSON.stringify(snapshot(current))) return 'current'
  return 'separate'
}

export function repeat(current,fields){
  const past=current.tried ? [snapshot(current),...(current.past||[])] : []
  return {tried:true,want:false,...snapshot(fields),past}
}

// A repeat prepends items. Require the previous history to be intact before
// writing. Never apply an index to a stale list.
export function archiveOffset(base,current){
  const before=base.past||[], after=current.past||[]
  const offset=after.length-before.length
  return current.tried && offset>=0 && JSON.stringify(after.slice(offset))===JSON.stringify(before) ? offset : -1
}

export function editArchived(base,index,current,fields){
  const before=base.past||[], after=current.past||[]
  if(!Number.isInteger(index) || !before[index] || !current.tried || !validImpression(fields)) return null
  const offset=archiveOffset(base,current)
  if(offset<0) return null
  const past=after.slice()
  past[offset+index]=snapshot(fields)
  return {patch:{past},index:offset+index}
}

export function removeImpression(current,index){
  const past=[...(current.past||[])]
  if(!current.tried || !Number.isInteger(index) || index < -1 || index>=past.length) throw RangeError('Запись недоступна')
  if(index!==-1){
    past.splice(index,1)
    return {past}
  }
  if(past.length) return {...past.shift(),past}
  return {tried:false,body:'',rating:0,notes:[],tastedOn:'',past:[]}
}
