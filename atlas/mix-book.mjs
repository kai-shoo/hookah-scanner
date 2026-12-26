import {validMix} from './mix-model.mjs'

const root=new URL('../',import.meta.url).pathname
const validId=id=>typeof id==='string' && /^[a-f0-9]{32}$/.test(id)
const newId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')
const copy=entry=>entry ? {...entry,parts:entry.parts.map(p=>({...p}))} : null

function same(entry,base){
  return entry && ['id','title','note','rating','updatedAt'].every(key=>entry[key]===base[key])
    && Array.isArray(base.parts) && entry.parts.length===base.parts.length
    && entry.parts.every(({id,percent},i)=>id===base.parts[i]?.id && percent===base.parts[i]?.percent)
}

export function createMixBook(flavors,source='demo',storage){
  if(storage===undefined){
    try{storage=globalThis.localStorage}catch{storage=null}
  }
  const prefix='hookah-atlas:mix:v1:'+JSON.stringify([source,root])+':'
  // An editor can reuse local-N for a different product in a later edition.
  const products=new Map(flavors.map(({id,brand,line,name})=>[id,JSON.stringify([id,brand,line||'',name])]))
  const identities=parts=>parts.map(({id})=>products.get(id))
  const records=new Map()
  let readable=false,latest=0
  const recovered=new Set()

  function fields(value){
    const {title,parts,rating=0,note=''}=value||{}
    if(typeof title!=='string' || !title.trim() || title.trim().length>64 ||
      typeof note!=='string' || note.length>1000 ||
      !Number.isInteger(rating) || rating<0 || rating>5 || !validMix(parts,flavors)) return null
    return {title:title.trim(),parts:parts.map(({id,percent})=>({id,percent})),rating,note}
  }

  function parse(id,raw){
    let row
    try{row=JSON.parse(raw)}catch{return null}
    const draft=fields(row)
    if(!draft || row.id!==id || !Number.isInteger(row.updatedAt) || row.updatedAt<=0 ||
      !Number.isFinite(new Date(row.updatedAt).valueOf()) || !Array.isArray(row.products) ||
      row.products.length!==draft.parts.length ||
      !identities(draft.parts).every((product,i)=>product===row.products[i])) return null
    return {id,...draft,updatedAt:row.updatedAt}
  }

  function read(id){
    const raw=storage.getItem(prefix+id)
    const previous=records.get(id)
    if(previous?.raw===raw) return
    // Keep the private, unsynced version under a separate ID. Never replay a
    // failed write on top of another tab's edit or restore a deleted key.
    if(previous?.pending){
      const savedId=newId()
      records.set(savedId,{raw:null,entry:{...previous.entry,id:savedId},pending:true})
      recovered.add(savedId)
      recovered.delete(id)
    }
    const entry=raw===null ? null : parse(id,raw)
    if(entry){
      records.set(id,{raw,entry})
      latest=Math.max(latest,entry.updatedAt)
    }else records.delete(id)
  }

  function refresh(id){
    if(!storage) return
    try{
      if(id) read(id)
      else{
        const ids=new Set(records.keys())
        const length=storage.length
        for(let i=0;i<length;i++){
          const key=storage.key(i)
          if(key?.startsWith(prefix)) ids.add(key.slice(prefix.length))
        }
        for(const key of ids) if(validId(key)) read(key)
      }
      readable=true
    }catch{readable=false}
  }
  refresh()

  function get(id){
    if(!validId(id)) return null
    refresh(id)
    return copy(records.get(id)?.entry)
  }

  function all(){
    refresh()
    return [...records.values()].filter(r=>r.entry).map(r=>copy(r.entry)).sort((a,b)=>b.updatedAt-a.updatedAt)
  }

  function write(id,entry){
    const raw=JSON.stringify({...entry,products:identities(entry.parts)})
    if(readable){
      try{
        storage.setItem(prefix+id,raw)
        records.set(id,{raw,entry})
        recovered.delete(id)
        return
      }catch{ /* Keep the change available for this visit. */ }
    }
    const previous=records.get(id)?.raw??null
    records.set(id,{raw:previous,entry,pending:true})
  }

  function store(data,id){
    // Consecutive edits in the same millisecond still need distinct versions.
    latest=Math.max(Date.now(),latest+1)
    const entry={id,...data,updatedAt:latest}
    write(id,entry)
    return copy(entry)
  }

  function save(draft,base=null){
    const data=fields(draft)
    if(!data) return {ok:false,error:'invalid'}
    refresh()
    if(base!==null && !same(records.get(base.id)?.entry,base)) return {ok:false,error:'conflict'}
    return {ok:true,entry:store(data,base===null?newId():base.id)}
  }

  function appendAll(rows){
    if(!Array.isArray(rows) || !rows.length)return []
    const entries=rows.map(fields)
    if(entries.some(entry=>!entry))return []
    // Collect the latest timestamp once per import. Each copy gets a new key.
    refresh()
    return entries.reverse().map(data=>store(data,newId())).reverse()
  }

  function remove(base){
    if(!same(get(base?.id),base)) return {ok:false,error:'conflict'}
    if(records.get(base.id).raw!==null){
      if(!readable) return {ok:false,error:'storage'}
      try{storage.removeItem(prefix+base.id)}
      catch{return {ok:false,error:'storage'}}
    }
    records.delete(base.id)
    recovered.delete(base.id)
    return {ok:true}
  }

  function subscribe(fn){
    function onStorage({storageArea,key}){
      if(!storage || storageArea && storageArea!==storage) return
      if(key!==null && (!key?.startsWith(prefix) || !validId(key.slice(prefix.length)))) return
      const id=key?.slice(prefix.length)
      const known=records.has(id)
      refresh(id)
      if(id && !known && !records.has(id)) return
      fn()
    }
    globalThis.window?.addEventListener('storage',onStorage)
    return ()=>globalThis.window?.removeEventListener('storage',onStorage)
  }

  return {all,get,save,appendAll,remove,subscribe,
    temporary:id=>!!records.get(id)?.pending,
    recovered:()=>recovered.size>0,
    persistent:()=>readable && ![...records.values()].some(r=>r.pending)}
}
