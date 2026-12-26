const root = new URL('../',import.meta.url)
const positions=['top','heart','finish']
const safeName=value=>typeof value==='string' && Array.from(value).length<=60 && !/[\u0000-\u001f\u007f]/.test(value)

// A public pyramid is three positions in order, never a copy of the page URL.
// Only the picker can supply the selected catalog terms.
export function pyramidHash(selection){
  const params=new URLSearchParams()
  for(const key of positions){
    const name=selection[key]
    if(safeName(name) && name.trim()) params.set(key,name)
  }
  return '#pyramid'+(params.size?'?'+params:'')
}

export function pyramidStart(selection){
  const names=positions.map(key=>selection[key]||'')
  if(!names.every(safeName) || !names.some(n=>n.trim())) return ''
  const binary=String.fromCharCode(...new TextEncoder().encode(JSON.stringify(names)))
  const start='notes_'+btoa(binary).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
  return start.length<=512 ? start : ''
}

export function fromPyramidStart(start){
  if(typeof start!=='string' || !/^notes_[\w-]{1,506}$/.test(start)) return ''
  try{
    const binary=atob(start.slice(6).replaceAll('-','+').replaceAll('_','/'))
    const names=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(binary,c=>c.charCodeAt(0))))
    if(!Array.isArray(names) || names.length!==3 || !names.every(safeName) || !names.some(n=>n.trim())) return ''
    return pyramidHash(Object.fromEntries(positions.map((key,i)=>[key,names[i]]))).slice(1)
  }catch{return ''}
}

// Only a route can be supplied by a launch link. Let the official SDK consume
// its fragment before replacing it. The app never needs the Telegram payload.
export function launchRoute(){
  const url=new URL(location.href)
  const route=url.searchParams.get('tgWebAppStartParam')
  const fragment=url.hash.startsWith('#tgWebApp')
  if(route===null && !fragment) return ''
  url.searchParams.delete('tgWebAppStartParam')
  const item=/^flavor_([a-z0-9][a-z0-9_-]{0,80})$/.exec(route)
  const pair=/^pair_([a-z0-9][a-z0-9-]{0,80})_([a-z0-9][a-z0-9-]{0,80})$/.exec(route)
  const mix=/^mix_([\w-]{1,508})$/.exec(route)
  const screen=item ? 'flavor/'+item[1] : pair ? 'compare/'+pair[1]+'/'+pair[2] :
    mix ? 'mixes/share/'+mix[1] : route?.startsWith('mix_') ? 'mixes/share' :
    ['catalog','notes','pyramid','brands','shelf','scan','profile','mixes'].includes(route) ? route : fromPyramidStart(route)||'home'
  if(!url.hash || fragment) url.hash='#'+screen
  const script=document.querySelector('script[src^="https://telegram.org/js/telegram-web-app.js"]')
  function finish(){
    if(fragment && !location.hash.startsWith('#tgWebApp')) return
    history.replaceState(history.state,'',url)
  }
  if(fragment && script && !window.Telegram?.WebApp){
    script.addEventListener('load',finish,{once:true})
    script.addEventListener('error',finish,{once:true})
    if(document.readyState==='complete') finish()
    else window.addEventListener('load',finish,{once:true})
  } else finish()
  return screen
}

async function register(){
  try {
    await navigator.serviceWorker?.register(new URL('sw.js',root),{scope:root.href,updateViaCache:'none'})
  } catch {
    // Embedded browsers and private windows can forbid registration. The online app still works.
  }
}

function optional(action){
  // Older Telegram clients may expose a method but throw when it is called.
  try { action() } catch {}
}

export function startPlatform({onBack,onChange,onDeactivate}={}){
  const hosted = !document.querySelector('meta[name="atlas-source"][content="local"],script[src="telegram-disabled"]')
  let app = null, backVisible = false, prompt = null, shortcut = false
  const changed = ()=>onChange?.()

  function syncBack(){
    optional(()=>backVisible ? app?.BackButton?.show() : app?.BackButton?.hide())
  }

  function insets(){
    const pixels = value=>Number.isFinite(value) && value>0 ? value : 0
    for(const edge of ['top','bottom','left','right']){
      const total = pixels(app.safeAreaInset?.[edge])+pixels(app.contentSafeAreaInset?.[edge])
      document.documentElement.style.setProperty('--tg-'+edge,total+'px')
    }
  }

  function connect(){
    const sdk = window.Telegram?.WebApp
    // Loading the SDK alone in a regular browser must not switch to Mini App mode.
    if(app || !sdk?.platform || sdk.platform==='unknown') return
    app = sdk
    prompt = null
    optional(()=>app.ready())
    optional(()=>app.expand())
    if(onDeactivate) optional(()=>app.onEvent?.('deactivated',onDeactivate))
    optional(()=>app.BackButton?.onClick(()=>{ if(backVisible) onBack?.() }))
    syncBack()
    optional(insets)
    for(const event of ['safeAreaChanged','contentSafeAreaChanged']) optional(()=>app.onEvent?.(event,insets))
    optional(()=>{
      if(!app.isVersionAtLeast?.('8.0') || typeof app.addToHomeScreen!=='function') return
      let added=false
      app.onEvent?.('homeScreenAdded',()=>{
        added=true
        shortcut=false
        queueMicrotask(changed)
      })
      app.checkHomeScreenStatus?.(status=>{
        shortcut=!added && (status==='missed'||status==='unknown')
        queueMicrotask(changed)
      })
    })
    // The host may instantiate this module before assigning its own platform variable.
    queueMicrotask(changed)
  }

  document.querySelector('script[src^="https://telegram.org/js/telegram-web-app.js"]')?.addEventListener('load',connect,{once:true})
  connect()

  if(hosted){
    window.addEventListener('beforeinstallprompt',event=>{
      if(app || navigator.standalone || matchMedia('(display-mode: standalone)').matches) return
      event.preventDefault()
      prompt = event
      changed()
    })
    window.addEventListener('appinstalled',()=>{
      prompt = null
      changed()
    })
    register()
  }

  function publicLink(command,hash){
    const bot=hosted && app && document.querySelector('meta[name="telegram-main-app"]')?.content
    if(command && bot && /^[a-z][a-z0-9_]{1,28}bot$/i.test(bot)){
      return new URL('https://t.me/'+bot+'?startapp='+command)
    }
    const url=new URL(location.origin)
    url.pathname=location.pathname
    url.hash=hash
    return url
  }

  return {
    telegram:()=>Boolean(app),
    setBack(visible){
      backVisible = Boolean(visible)
      syncBack()
    },
    haptic(){ optional(()=>app?.HapticFeedback?.selectionChanged()) },
    canInstall:()=>app?shortcut:Boolean(prompt),
    async install(){
      if(app){
        if(!shortcut) return false
        try { app.addToHomeScreen(); return true }
        catch { shortcut=false; changed(); return false }
      }
      if(!prompt) return false
      const request = prompt
      prompt = null
      try {
        const answer = await request.prompt() ?? await request.userChoice
        return answer?.outcome==='accepted'
      } catch {
        return false
      } finally {
        changed()
      }
    },
    shareLink(ids){
      // Build links from validated product ids. Never forward a launch URL,
      // session fragment, search expression or a personal note.
      const command=ids.every(id=>/^[a-z0-9][a-z0-9-]{0,80}$/.test(id)) &&
        (ids.length===2?'pair_'+ids.join('_'):'flavor_'+ids[0])
      return publicLink(command,(ids.length===2?'compare/':'flavor/')+ids.map(encodeURIComponent).join('/'))
    },
    sharePyramid(selection){
      return publicLink(pyramidStart(selection),pyramidHash(selection))
    },
    shareMix(token){
      if(!/^[\w-]{1,508}$/.test(token)) return null
      return publicLink('mix_'+token,'mixes/share/'+token)
    },
    canSend(url){
      return hosted && typeof app?.openTelegramLink==='function' && url.protocol==='https:'
    },
    shareOnTelegram(url){
      if(!this.canSend(url)) return false
      try {
        app.openTelegramLink('https://t.me/share/url?url='+encodeURIComponent(url.href))
        return true
      } catch { return false }
    }
  }
}
