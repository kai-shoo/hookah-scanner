import {journalFields,sameJournal,archiveOffset} from './journal.mjs'

export const fold = value => String(value ?? '').normalize('NFKC').trim().toLowerCase().replaceAll('ё','е')
const russian = new Intl.Collator('ru',{sensitivity:'base',numeric:true})
const byName = (a,b) => russian.compare(a.name,b.name)
const byScore = (a,b) => b.score-a.score
const labels = names => {
  const unique = new Map()
  for(const name of Array.isArray(names) ? names : []){
    if(typeof name !== 'string') continue
    const key = fold(name)
    if(key && !unique.has(key)) unique.set(key,name.trim())
  }
  return unique
}
const steps=['top','heart','finish']
export const notesOf = (flavor,stage) => steps.includes(stage)
  ? flavor.notes?.[stage] ?? []
  : steps.flatMap(key=>flavor.notes?.[key] ?? [])
const accordsOf = flavor => flavor.accords ?? []
export function accordFor(flavor,name){
  const key=fold(name)
  return accordsOf(flavor).find(a=>fold(a.name)===key)
}

export function selectFlavors(flavors,{
  q='',include=[],exclude=[],notes=[],stage='',brands=[],line='',strengths=[],sort='default',ratings={},intensity=0
}={}){
  const words = fold(q).split(/\s+/).filter(Boolean)
  const required = include.map(fold), skipped = exclude.map(fold), wantedNotes = notes.map(fold)
  const threshold=required.length===1 && [50,75].includes(intensity) ? intensity : 0
  const values=new Map()
  const makers = new Set(brands), levels = strengths.map(Number)
  const results = flavors.filter(flavor=>{
    // Text search ignores case and ё, but separate editorial names must not
    // merge when a reader follows a specific brand or product line.
    if(makers.size && !makers.has(flavor.brand)) return false
    if(line && flavor.line!==line) return false
    if(levels.length && !levels.includes(flavor.strength)) return false
    if(!words.length && !required.length && !skipped.length && !wantedNotes.length) return true
    const accords = accordsOf(flavor).map(item=>fold(item.name))
    if(required.some(key=>!accords.includes(key)) || skipped.some(key=>accords.includes(key))) return false
    if(required.length===1 && (threshold || sort==='intensity')){
      const score=accordFor(flavor,required[0])?.intensity||0
      if(score<threshold) return false
      values.set(flavor,score)
    }
    const stages = notesOf(flavor,stage).map(fold)
    if(wantedNotes.some(key=>!stages.includes(key))) return false
    if(!words.length) return true
    const haystack = [fold(flavor.name),fold(flavor.brand),fold(flavor.line),...accords,...notesOf(flavor).map(fold)].join(' ')
    // A package code is an exact identifier. Its last 13 digits may identify a different package.
    return words.every(word=>/^\d{13,}$/.test(word)
      ? word.length<=14 && flavor.packages?.some(pack=>pack.gtin===word.padStart(14,'0'))
      : haystack.includes(word))
  })

  const rating = id => ratings[id]?.count>0 ? ratings[id] : {average:0,count:0}
  if(sort==='name') results.sort(byName)
  if(sort==='strength') results.sort((a,b)=>a.strength-b.strength || byName(a,b))
  if(sort==='intensity' && required.length===1) results.sort((a,b)=>values.get(b)-values.get(a))
  if(sort==='rating') results.sort((a,b)=>
    rating(b.id).average-rating(a.id).average || rating(b.id).count-rating(a.id).count)
  return results
}

// A vector stores normalized labels for matching and the original labels for explanations.
function add(vector,item,weight){
  const key = fold(item.name)
  if(!key || !(weight>0)) return
  if(!vector.has(key)) vector.set(key,{name:item.name,color:item.color,weight:0})
  vector.get(key).weight += weight
}

function vectorOf(flavor){
  const accords = new Map(), notes = new Map()
  for(const item of accordsOf(flavor)) add(accords,item,item.intensity)
  for(const name of labels(notesOf(flavor)).values()) add(notes,{name},1)
  return {accords,notes}
}

// Weighted Jaccard. Count each note once even if it recurs at multiple stages.
function overlap(left,right,shared){
  let common = 0, union = 0
  for(const [key,item] of left){
    union += item.weight
    if(right.has(key)){
      common += Math.min(item.weight,right.get(key).weight)
      shared.set(key,item.name)
    }
  }
  for(const item of right.values()) union += item.weight
  return union ? common/(union-common) : null
}

function rank(flavors,reference,limit){
  const ranked = []
  for(const flavor of flavors){
    const vector = vectorOf(flavor)
    const shared = new Map()
    const notes = overlap(reference.notes,vector.notes,shared)
    const accords = overlap(reference.accords,vector.accords,shared)
    if(!shared.size) continue
    // Give the broad profile more influence, then distinguish individual notes.
    const match = accords===null ? notes : notes===null ? accords : accords*.65+notes*.35
    ranked.push({flavor,score:Math.max(1,Math.round(100*match)),shared:[...shared.values()]})
  }
  return ranked.sort(byScore).slice(0,Math.max(0,limit))
}

export function similar(flavors,flavor,limit=4){
  return rank(flavors.filter(other=>other.id!==flavor.id),vectorOf(flavor),limit)
}

function preferences(flavors,entries){
  const accords = new Map(), notes = new Map(), reported = new Map()
  let tried = 0, rated = 0, total = 0, weightSum = 0
  for(const flavor of flavors){
    const entry = entries[flavor.id]
    if(!entry?.tried) continue
    tried++
    if(entry.rating){
      rated++
      total += entry.rating
    }
    const listed = labels(notesOf(flavor)), personal = labels(entry.notes)
    for(const key of personal.keys()) if(listed.has(key)) personal.set(key,listed.get(key))
    for(const name of personal.values()) add(reported,{name},1)
    // Keep low ratings in the tasting log without interpreting them as preferences.
    const weight = entry.rating ? entry.rating-2 : 1
    if(weight<=0) continue
    weightSum += weight
    for(const item of accordsOf(flavor)) add(accords,item,item.intensity*weight)
    for(const [key,name] of listed){
      if(!personal.has(key)) add(notes,{name},personal.size ? weight*.5 : weight)
    }
    for(const name of personal.values()) add(notes,{name},weight)
  }
  for(const vector of [accords,notes]){
    for(const item of vector.values()) item.weight /= weightSum
  }
  return {accords,notes,reported,tried,rated,average:rated ? total/rated : null}
}

export function tasteProfile(flavors,entries){
  const {accords,reported,tried,rated,average} = preferences(flavors,entries)
  const maximum = [...accords.values()].reduce((max,item)=>Math.max(max,item.weight),0)
  return {
    accords:[...accords.values()].map(({name,color,weight})=>({
      name,color,score:Math.max(1,Math.round(100*weight/maximum))
    })).sort(byScore),
    notes:[...reported.values()].map(({name,weight})=>({name,count:weight})).sort((a,b)=>b.count-a.count),
    tried,rated,average
  }
}

export function recommend(flavors,entries,limit=6){
  const profile = preferences(flavors,entries)
  if(!profile.accords.size && !profile.notes.size) return []
  return rank(flavors.filter(flavor=>!entries[flavor.id]?.tried),profile,limit)
}

const prefix = 'hookah-atlas:shelf:v1:'
const validId = id => typeof id==='string' && /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,127}$/u.test(id)
  && !Object.hasOwn(Object.prototype,id)

function entry(value={}){
  const rating = Number.isInteger(value.rating) && value.rating>=1 && value.rating<=5 ? value.rating : 0
  const body = typeof value.body==='string' ? value.body.trim() : ''
  const notes = [...labels(value.notes).values()]
  // Changing a shelf flag must never silently erase a tasting.
  const tried = value.tried===true || !!(rating || body || notes.length)
  return {
    favorite:value.favorite===true,
    want:!tried && value.want===true,
    tried,rating,body,notes,...journalFields({...value,tried}),
    updatedAt:Number.isSafeInteger(value.updatedAt) && value.updatedAt>0 ? value.updatedAt : 0
  }
}

const empty = record => !(record.tried || record.favorite || record.want)

function parse(raw){
  try {
    return entry(JSON.parse(raw))
  } catch {
    return entry()
  }
}

export function createShelf(storage,recover=()=>{}){
  if(storage===undefined){
    try { storage = globalThis.localStorage } catch { storage = null }
  }
  // One key per flavor prevents a stale tab from overwriting unrelated edits.
  const records = new Map(), pending = new Map(), listeners = new Set()
  let readable = false

  function remember(id,record){
    if(empty(record)){
      // Respect deletion in another tab, including after a failed local write.
      if(records.delete(id)) pending.delete(id)
    } else records.set(id,record)
  }

  function read(id){
    const raw = storage.getItem(prefix+id)
    const current=raw===null ? entry() : parse(raw)
    const edits=pending.get(id)
    if(edits && (!empty(current) || records.has(id))){
      // An old, failed write must never ride along with a later unrelated edit
      // and overwrite another tab. Only rebase fields whose base is unchanged.
      const base=records.get(id) ?? entry()
      const draft=entry({...base,...edits})
      let conflict=false
      let correctedHistory
      // Rebase an archive-only correction independently of the current
      // impression. A later repeat only moves the old rows down the list.
      if(edits.past?.length && edits.past.length===base.past?.length &&
          !['tried','rating','body','notes','tastedOn'].some(k=>Object.hasOwn(edits,k))){
        const offset=archiveOffset(base,current)
        if(offset>=0) correctedHistory=[...current.past.slice(0,offset),...edits.past]
        else {
          const unsaved=edits.past.find((row,i)=>JSON.stringify(row)!==JSON.stringify(base.past[i]) &&
            JSON.stringify(row)!==JSON.stringify(current.past?.[i]))
          if(unsaved) recover(id,current,unsaved,current.tried)
        }
        delete edits.past
      }
      // Replacing a timeline changes the meaning of its active fields together.
      // Do not mix a score or date from a pending repeat into a different entry.
      const historyChanged=JSON.stringify(base.past)!==JSON.stringify(current.past)
      // Another tab can remove just the impression while keeping the favorite.
      // Even previously empty fields then belong to an entry that no longer exists.
      if(historyChanged || (base.tried && !current.tried) || (empty(current) && draft.tried)
          || (Object.hasOwn(edits,'past') && !sameJournal(base,current))){
        const adding=(draft.past?.length||0)>(base.past?.length||0)
        const writing=adding || !Object.hasOwn(edits,'past') && ['rating','notes','body','tastedOn'].some(k=>Object.hasOwn(edits,k))
        if(writing && draft.tried && !sameJournal(current,draft)){
          // With no remaining impression, the only available editor is the
          // first-rating form. Let the reader opt in to restoring their own text.
          if(!current.tried) recover(id,current,{...draft,past:undefined},false)
          else recover(id,base,draft,adding)
        }
        for(const key of ['tried','past','rating','notes','body','tastedOn']) delete edits[key]
      }
      for(const key of Object.keys(edits)){
        if(key==='updatedAt' || JSON.stringify(base[key])===JSON.stringify(current[key])) continue
        if(['body','rating','notes','tastedOn'].includes(key) && JSON.stringify(edits[key])!==JSON.stringify(current[key])) conflict=true
        delete edits[key]
      }
      if(conflict) recover(id,base,draft)
      if(correctedHistory) edits.past=correctedHistory
      if(!Object.keys(edits).some(k=>k!=='updatedAt')) pending.delete(id)
    }
    remember(id,current)
  }

  function refresh(id){
    try {
      if(id!==undefined){
        read(id)
        readable = true
        return
      }
      const ids = new Set([...records.keys(),...pending.keys()])
      const length = storage.length
      for(let i=0;i<length;i++){
        const key = storage.key(i)
        if(key?.startsWith(prefix)) ids.add(key.slice(prefix.length))
      }
      for(const id of ids) if(validId(id)) read(id)
      readable = true
    } catch { readable = false }
  }
  refresh()

  function copy(id){
    return entry({...records.get(id),...pending.get(id)})
  }

  function get(id){
    if(!validId(id)) return entry()
    if(!listeners.size) refresh(id)
    return copy(id)
  }

  function all(){
    if(!listeners.size) refresh()
    const result = {}
    for(const id of new Set([...records.keys(),...pending.keys()])){
      const current = copy(id)
      if(!empty(current)) result[id] = current
    }
    return result
  }

  function notify(external=false){
    for(const listener of listeners) listener(external)
  }

  function write(id,record){
    if(!readable) return false
    try {
      if(empty(record)) storage.removeItem(prefix+id)
      else storage.setItem(prefix+id,JSON.stringify(record))
      return true
    } catch { return false }
  }

  function update(id,patch,append=false){
    if(!validId(id)) return append ? false : entry()
    refresh(id)
    if(append && !empty(copy(id))) return false
    const changes = patch===null ? entry() : {
      ...pending.get(id),...patch,
      ...(patch.want===true && patch.tried!==true && {tried:false}),
      updatedAt:append ? patch.updatedAt : Date.now()
    }
    const stored = records.get(id) ?? entry()
    const next = entry({...stored,...changes})
    if(write(id,next)){
      remember(id,next)
      pending.delete(id)
    } else {
      // Remember only user edits and their implicit status changes. When access
      // returns a retry can merge those fields with previously unseen details.
      const edits = {}
      for(const key of Object.keys(next)) if(Object.hasOwn(changes,key)) edits[key] = next[key]
      // Explicitly clearing optional fields must work in memory too.
      if(Object.hasOwn(changes,'past')) edits.past=next.past||[]
      if(Object.hasOwn(changes,'tastedOn')) edits.tastedOn=next.tastedOn||''
      if(stored.tried!==next.tried) edits.tried = next.tried
      if(stored.want!==next.want) edits.want = next.want
      pending.set(id,edits)
    }
    notify()
    return append ? true : copy(id)
  }

  function onStorage(event){
    const key=typeof storage?.eventKey==='function' ? storage.eventKey(event) :
      event.storageArea && event.storageArea!==storage ? undefined : event.key
    if(key===undefined) return
    if(key===null) refresh()
    else {
      const id = key.slice(prefix.length)
      if(!key.startsWith(prefix) || !validId(id)) return
      refresh(id)
    }
    notify(true)
  }

  function subscribe(fn){
    if(!listeners.size){
      refresh()
      globalThis.window?.addEventListener('storage',onStorage)
    }
    listeners.add(fn)
    return ()=>{
      listeners.delete(fn)
      if(!listeners.size) globalThis.window?.removeEventListener('storage',onStorage)
    }
  }

  return {
    get,all,subscribe,
    latest(id){
      if(!validId(id)) return entry()
      refresh(id)
      return copy(id)
    },
    set:(id,patch={})=>update(id,patch),
    append:(id,patch)=>update(id,patch,true),
    remove:id=>update(id,null),
    persistent:()=>readable && !pending.size
  }
}
