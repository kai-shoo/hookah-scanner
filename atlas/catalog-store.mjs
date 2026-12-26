// An editor id can be reused by an independent catalog, even on the same origin.
// Include just the product identity, so changing an accord or reordering a release
// keeps existing impressions. Leave unscoped keys alone: their owner is unknown.
const root = new URL('../',import.meta.url).pathname
const prefix = 'hookah-atlas:shelf:v1:'

export function catalogStore(flavors,source){
  let storage
  try { storage=globalThis.localStorage } catch { return null }
  if(!storage) return null

  const scoped=new Map(), logical=new Map()
  for(const {id,brand,line,name} of flavors){
    const key=prefix+id
    const identity=JSON.stringify([source,root,id,brand,line||'',name])
    const physical='hookah-atlas:catalog:v1:'+identity
    scoped.set(key,physical)
    logical.set(physical,key)
  }

  return {
    // createShelf scans indexes once per refresh and skips unrelated keys.
    get length(){return storage.length},
    key(i){return logical.get(storage.key(i))??null},
    getItem(key){return scoped.has(key)?storage.getItem(scoped.get(key)):null},
    setItem(key,value){
      if(!scoped.has(key)) throw Error('Unknown catalog entry')
      storage.setItem(scoped.get(key),value)
    },
    removeItem(key){
      if(scoped.has(key)) storage.removeItem(scoped.get(key))
    },
    eventKey(event){
      if(event.storageArea && event.storageArea!==storage) return undefined
      return event.key===null ? null : logical.get(event.key)
    }
  }
}
