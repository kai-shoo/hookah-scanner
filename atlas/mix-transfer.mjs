import {validMix} from './mix-model.mjs'

export const maxMixBytes=4*1024*1024
const limit=500
const format='sloy-mixes'
const encoder=new TextEncoder()
const size=value=>encoder.encode(JSON.stringify(value)).length
const invalid=()=>{throw Error('Выберите корректный файл миксов «Слой» в формате JSON версии 1.')}
const only=(value,keys)=>value && typeof value==='object' && !Array.isArray(value)
  && Object.keys(value).every(key=>keys.includes(key))
const label=value=>typeof value==='string' && value.length<=512
const identity=({brand,line,name})=>JSON.stringify([brand,line||'',name])
const named=(brand,line,name)=>label(brand) && brand.trim() && label(line) && label(name) && name.trim()

// Neither a reused local id nor an ambiguous product name can bind a recipe.
function catalog(flavors){
  const byId=new Map(),byName=new Map()
  for(const f of flavors){
    if(!f) continue
    const key=identity(f)
    const available=typeof f.id==='string' && f.id && f.id.trim()===f.id && f.visible!==false
      && f.hidden!==true && named(f.brand,f.line??'',f.name)
    byId.set(f.id,available && !byId.has(f.id)?f:null)
    byName.set(key,available && !byName.has(key)?f:null)
  }
  return {
    findId(id){
      const f=byId.get(id)
      return f && byName.get(identity(f))===f ? f : null
    },
    findName(key){
      const f=byName.get(key)
      return f && byId.get(f.id)===f ? f : null
    }
  }
}

function validFields({title,rating,note,parts}){
  return typeof title==='string' && title.trim() && title.trim().length<=64
    && Number.isInteger(rating) && rating>=0 && rating<=5 && typeof note==='string' && note.length<=1000
    && Array.isArray(parts) && parts.length>=2 && parts.length<=5
}

export function packMixes(flavors,entries=[]){
  const {findId}=catalog(flavors)
  const archive={format,version:1,entries:[],skipped:entries.length}
  // Reserve the entire envelope, including the largest possible skipped count.
  let bytes=size(archive)
  for(const entry of entries){
    if(archive.entries.length===limit) break
    if(!entry || !validFields(entry)) continue
    const products=entry.parts.map(p=>findId(p?.id))
    if(products.includes(null) || !validMix(entry.parts,products)) continue
    const parts=products.map(({brand,line,name},i)=>({brand,line:line||'',name,percent:entry.parts[i].percent}))
    const row={title:entry.title.trim(),parts,rating:entry.rating,note:entry.note}
    bytes+=size(row)+(archive.entries.length?1:0)
    if(bytes>maxMixBytes) break
    archive.entries.push(row)
    archive.skipped--
  }
  return archive
}

// Validate even unavailable recipes using the exact product triples as temporary ids.
function unpack(row,findName){
  if(!only(row,['title','parts','rating','note']) || !validFields(row)) invalid()
  const portable=row.parts.map(part=>{
    if(!only(part,['brand','line','name','percent']) || !named(part.brand,part.line,part.name)) invalid()
    return {id:identity(part),percent:part.percent}
  })
  if(!validMix(portable,portable)) invalid()
  const parts=[]
  for(const {id,percent} of portable){
    const product=findName(id)
    if(!product) return null
    parts.push({id:product.id,percent})
  }
  return {title:row.title.trim(),parts,rating:row.rating,note:row.note}
}

const signature=({title,parts,rating,note})=>JSON.stringify([title,parts.map(p=>[p.id,p.percent]),rating,note])

export function previewMixes(text,flavors,entries=[]){
  if(typeof text!=='string') invalid()
  if(text.length>maxMixBytes || encoder.encode(text).length>maxMixBytes) throw Error('Размер файла миксов превышает 4 МБ.')
  let file
  try{file=JSON.parse(text)}catch{invalid()}
  if(!only(file,['format','version','entries','skipped']) || file.format!==format || file.version!==1 ||
    !Array.isArray(file.entries) || !file.entries.length ||
    ('skipped' in file && (!Number.isSafeInteger(file.skipped) || file.skipped<0))) invalid()
  if(file.entries.length>limit) throw Error('В одном файле может быть не более 500 миксов.')
  const {findName}=catalog(flavors)
  const seen=new Set(entries.map(signature))
  const plan={additions:[],skipped:0,conflicts:0}
  for(const row of file.entries){
    const draft=unpack(row,findName)
    if(!draft){plan.skipped++;continue}
    const key=signature(draft)
    if(seen.has(key)){plan.conflicts++;continue}
    seen.add(key)
    plan.additions.push(draft)
  }
  return plan
}
