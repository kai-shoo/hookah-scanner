import {validMix} from './mix-model.mjs'

// A shared composition is an explicit snapshot. No private entry key, title,
// comment, rating or Telegram launch data is copied into its URL.
function base64url(bytes){
  return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
}
const tokenPattern=/^[A-Za-z0-9_-]{1,508}$/
const sources=['demo','local','edition']

export async function encodeMix(parts,flavors,source){
  if(!sources.includes(source) || !validMix(parts,flavors)) return ''
  const data=[1,source,parts.map(({id,percent})=>[id,percent])]
  if(source!=='demo'){
    // Local product ids can be reused after switching releases. Match only
    // stable identifying fields, so an updated note doesn't invalidate a link.
    const names=parts.map(({id})=>{
      const f=flavors.find(f=>f.id===id)
      return [f.brand,f.line||'',f.name]
    })
    if(!globalThis.crypto?.subtle) return ''
    const bytes=new TextEncoder().encode(JSON.stringify(names))
    data.push(base64url(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))))
  }
  const token=base64url(new TextEncoder().encode(JSON.stringify(data)))
  return tokenPattern.test(token)?token:''
}

export async function decodeMix(token,flavors,source){
  if(typeof token!=='string' || !tokenPattern.test(token)) return null
  try{
    const raw=atob(token.replaceAll('-','+').replaceAll('_','/'))
    const payload=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(raw,c=>c.charCodeAt(0))))
    if(!Array.isArray(payload) || payload[0]!==1 || payload[1]!==source || !Array.isArray(payload[2])) return null
    const parts=payload[2].map(([id,percent])=>({id,percent}))
    // An exact canonical round trip also rejects extra fields and aliases.
    return await encodeMix(parts,flavors,source)===token?parts:null
  } catch { return null }
}
