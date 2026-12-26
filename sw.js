// Bump this revision when releasing any asset. An update activates after the
// old clients close, so an open tasting form keeps its matching scripts.
const revision = 'v1-atlas-2'
// scripts/edition.mjs pins the public asset list and exact catalog bytes here.
const edition = null
const scope = self.registration.scope
const prefix = 'sloy:'+encodeURIComponent(scope)+':'
const cacheName = prefix+revision
const manifest = 'atlas/files.json'
const rootPath = new URL(scope).pathname
const shellPath = /^(?:index\.html|manifest\.webmanifest|atlas\/(?:(?:files|edition)\.json|[a-z0-9_-]+\.(?:css|mjs|png|svg|webp|woff2)))$/
const scannerPath = /^(?:scanner\.html|atlas\/reader\.js|app\.js|style\.css|(?:history|camera|codes|products|product-panel|pair|series|crop|photos)\.(?:js|css))$/
const readerFiles = new Set([
  'vendor/zxing.js','vendor/zxing_reader.wasm',
  ...['experimental-turbo8','medium','very-high'].map(name=>'vendor/tapirscan/wasm/'+name+'.wasm'),
  ...['browser-medium','browser-scanner','browser-types','browser-worker-core','browser-worker-medium',
    'browser-worker','browser','freeze','handover','index','layout','multiformat/format-registry',
    'multiformat/formats','row-scan','rust-session','support'].map(name=>'vendor/tapirscan/dist/'+name+'.js')
])

let allowed
function allowlist({shell,scanner,vendor}){
  // The build manifest is necessary but not sufficient. Neither a URL, a
  // parent directory, nor an API path becomes cacheable by being listed.
  return new Set([
    ...shell.filter(name=>typeof name==='string' && shellPath.test(name)),
    ...scanner.filter(name=>typeof name==='string' && scannerPath.test(name)),
    ...vendor.filter(name=>readerFiles.has(name))
  ])
}

async function verify(bytes,expected){
  const hash = await crypto.subtle.digest('SHA-256',bytes)
  if(btoa(String.fromCharCode(...new Uint8Array(hash)))!==expected) throw Error('Mismatched edition')
}

async function download(file,signal){
  // Always create a clean request; cache keys never include navigation data,
  // SDK launch parameters, cookies, or a token-bearing referrer.
  const response = await fetch(scope+file,{credentials:'omit',cache:'reload',redirect:'error',referrerPolicy:'no-referrer',signal})
  if(file==='atlas/edition.json'){
    await verify(await response.clone().arrayBuffer(),edition?.data)
  } else if(file==='index.html'){
    const html = await response.clone().text()
    if(html.includes('<meta name="atlas-source" content="edition">')!==!!edition) throw Error('Mismatched catalog page')
  }
  return response
}

function cacheable(response,file){
  if(response.status!==200 || response.type!=='basic' || response.url!==scope+file) return false
  if(/\b(?:private|no-store)\b/i.test(response.headers.get('Cache-Control')||'')) return false
  // Some servers return a 200 HTML login or fallback page for missing assets.
  const type = (response.headers.get('Content-Type')||'').split(';')[0].trim().toLowerCase()
  if(/\.m?js$/.test(file)) return /^(text|application)\/(java|ecma)script$/.test(type)
  if(file.endsWith('.wasm')) return type==='application/wasm'
  if(file.endsWith('.css')) return type==='text/css'
  return file.endsWith('.html') ? type==='text/html' : type!=='text/html'
}

async function install(){
  const listing = await download(manifest)
  if(!cacheable(listing,manifest)) throw Error('Cannot cache the public asset manifest')
  allowed = allowlist(await listing.clone().json())
  if(!allowed.has('index.html') || !allowed.has(manifest)) throw Error('Incomplete asset list')
  // Compare only public paths. A stale manifest must not omit installed assets,
  // and a demo worker must never adopt the catalog of an editorial build.
  if(edition) await verify(new TextEncoder().encode(JSON.stringify([...allowed])),edition.assets)
  else if(allowed.has('atlas/edition.json') || (allowed.has('atlas/app.mjs') && !allowed.has('atlas/samples.mjs'))){
    throw Error('Mismatched catalog manifest')
  }
  const files = [...allowed].filter(name=>!readerFiles.has(name))
  const responses = await Promise.all(files.map(async file=>{
    const response = file===manifest ? listing : await download(file)
    if(!cacheable(response,file)) throw Error('Cannot cache '+file)
    return response
  }))
  const cache = await caches.open(cacheName)
  await Promise.all(files.map((file,i)=>cache.put(scope+file,responses[i])))
}

self.addEventListener('install',event=>event.waitUntil(install()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys()){
    if(name.startsWith(prefix) && name!==cacheName) await caches.delete(name)
  }
  await self.clients.claim()
})()))

async function serve(event,file){
  let cache
  try {
    cache = await caches.open(cacheName)
    if(!allowed){
      const listing = await cache.match(scope+manifest)
      if(!listing) return fetch(event.request)
      allowed = allowlist(await listing.json())
    }
    if(!allowed.has(file)) return fetch(event.request)
    const hit = await cache.match(scope+file)
    if(hit) return hit
  } catch {
    // Storage can be revoked while the application is open.
    return fetch(event.request)
  }

  // Outside explicit offline preparation, keep readers lazy.
  const response = await download(file)
  if(cacheable(response,file)){
    event.waitUntil(cache.put(scope+file,response.clone()).catch(()=>{}))
  }
  return response
}

self.addEventListener('fetch',event=>{
  const request = event.request
  if(request.method!=='GET' || !request.url.startsWith(scope)
    || request.headers.has('Range') || request.headers.has('Authorization')) return
  const url = new URL(request.url)
  const file = url.pathname.slice(rootPath.length) || 'index.html'
  if(!(shellPath.test(file) || scannerPath.test(file) || readerFiles.has(file))) return
  if(url.search && !(file==='scanner.html' && url.search==='?atlas')
    && !/^\?v=\d+$/.test(url.search)) return
  event.respondWith(serve(event,file))
})

// Use this worker's own installed manifest, even when an updated worker is
// waiting. The client never supplies paths, cache names or request options.
async function inventory(cache){
  const listing = await cache.match(scope+manifest)
  if(!listing || !cacheable(listing,manifest)) throw Error('Missing installed manifest')
  const files = [...allowlist(await listing.json())]
  const saved = new Set()
  await Promise.all(files.map(async file=>{
    const response = await cache.match(scope+file)
    if(response && cacheable(response,file)) saved.add(file)
  }))
  const complete = pattern=>files.filter(file=>pattern.test(file)).every(file=>saved.has(file))
  const readers = files.filter(file=>readerFiles.has(file))
  const missing = readers.filter(file=>!saved.has(file))
  const status = {
    catalog:saved.has('index.html') && saved.has(manifest) && saved.has('atlas/app.mjs') &&
      (saved.has('atlas/samples.mjs') || saved.has('atlas/edition.json')) && complete(shellPath),
    scannerShell:saved.has('scanner.html') && saved.has('app.js') && saved.has('atlas/reader.js') &&
      complete(scannerPath) && readers.length===readerFiles.size,
    stored:readers.length-missing.length,
    total:readers.length
  }
  return {status,missing}
}

// A second tab can follow the same download without fetching readers twice.
const listeners = new Set()
let preparation
async function prepare(){
  const cache = await caches.open(cacheName)
  const {status,missing} = await inventory(cache)
  if(!status.scannerShell || !missing.length) return status
  const progress = ()=>{
    for(const port of listeners) port.postMessage({...status,busy:true})
  }
  progress()
  try {
    for(const file of missing){
      if(self.navigator.onLine===false) throw Error('Offline')
      const response = await download(file,AbortSignal.timeout?.(60000))
      if(!cacheable(response,file)) throw Error('Unusable reader')
      await cache.put(scope+file,response)
      status.stored++
      progress()
    }
  } catch {
    // Keep successfully saved readers. Quota errors and broken transfers
    // can both leave fewer files than the last progress report indicated.
  }
  const actual = await inventory(await caches.open(cacheName))
  return {...actual.status,failed:actual.missing.length>0}
}

async function report(port,start){
  try {
    if(start){
      listeners.add(port)
      preparation ??= prepare().finally(()=>{ preparation=null })
      port.postMessage(await preparation)
    } else {
      const {status} = await inventory(await caches.open(cacheName))
      port.postMessage(status)
    }
  } catch {
    port.postMessage({unavailable:true})
  } finally {
    listeners.delete(port)
    port.close()
  }
}

self.addEventListener('message',event=>{
  if(event.data!=='sloy:availability' && event.data!=='sloy:prepare') return
  const port = event.ports[0], source = event.source
  if(!port || source?.type!=='window' || event.origin!==self.location.origin) return
  const path = new URL(source.url).pathname
  if(path!==rootPath && path!==rootPath+'index.html') return
  event.waitUntil(report(port,event.data==='sloy:prepare'))
})
