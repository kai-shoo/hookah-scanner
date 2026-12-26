// An explicit export is the only supported source. Never discover local Rails
// data or read a project's raw database when preparing a public distribution.
import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'

const {gtin}=createRequire(import.meta.url)('../codes.js')
const project=path.resolve(import.meta.dirname,'..')
const fail=message=>{throw Error(message)}
const integer=(n,max)=>Number.isInteger(n) && n>=1 && n<=max
const exact=(obj,keys)=>obj && typeof obj==='object' && !Array.isArray(obj)
  && Object.keys(obj).every(k=>keys.includes(k))
const text=(v,max=512,required=true)=>typeof v==='string' && (!required||v.trim().length>0)
  && v.length<=max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]|:\/\/|www\.|<\s*[a-z/!?]/i.test(v)
const unsafeMixTitle=/[<>\p{Cc}]|\/\/\S+|\b(?:https?|ftp|mailto|javascript|data|tel):|[\p{L}\d][\p{L}\d-]*\.\p{L}{2,}/iu

export function publicEdition(data){
  if(!exact(data,['format','version','flavors','mixes']) || data.format!=='sloy-atlas' || data.version!==1
    || !Array.isArray(data.flavors) || !data.flavors.length) fail('Ожидается непустая выгрузка атласа версии 1.')
  const ids=new Set(), packages=new Set(), slots=new Set()
  for(const [i,f] of data.flavors.entries()){
    const invalid=field=>fail('Карточка '+(i+1)+' · проверьте поле «'+field+'».')
    if(!exact(f,['id','brand','line','name','description','strength','accords','notes','packages','featuredSlot'])) invalid('состав полей')
    if(typeof f.id!=='string' || !/^local-[1-9]\d{0,18}$/.test(f.id) || ids.has(f.id)) invalid('id')
    ids.add(f.id)
    if(!text(f.brand)||!text(f.name)||!text(f.line,512,false)||!text(f.description,10000,false)) invalid('название и описание')
    if(!integer(f.strength,5)) invalid('крепость')
    if(Object.hasOwn(f,'featuredSlot')){
      if(!integer(f.featuredSlot,4)||slots.has(f.featuredSlot)) invalid('В фокусе')
      slots.add(f.featuredSlot)
    }
    const names=new Set()
    if(!Array.isArray(f.accords)||!f.accords.length) invalid('аккорды')
    for(const a of f.accords){
      if(!exact(a,['name','color','intensity']) || !text(a.name,60) || names.has(a.name)
        || typeof a.color!=='string' || !/^#[a-f0-9]{6}$/i.test(a.color) || !integer(a.intensity,100)) invalid('аккорд')
      names.add(a.name)
    }
    const stages=['top','heart','finish']
    if(!exact(f.notes,stages) || !stages.every(key=>Array.isArray(f.notes[key]) &&
      f.notes[key].every(n=>text(n,60)))) invalid('пирамида')
    if(!Array.isArray(f.packages)) invalid('фасовки')
    for(const pack of f.packages){
      if(!exact(pack,['gtin','grams']) || !integer(pack.grams,99999) || typeof pack.gtin!=='string' ||
        gtin({type:'GTIN-14',text:pack.gtin})!==pack.gtin || packages.has(pack.gtin)) invalid('код упаковки')
      packages.add(pack.gtin)
    }
  }
  // Old exports have no mixes. Never strip unknown fields and publish the rest.
  if(Object.hasOwn(data,'mixes')){
    if(!Array.isArray(data.mixes)) fail('Некорректный список миксов.')
    const seen=new Set()
    for(const [index,mix] of data.mixes.entries()){
      const invalid=()=>fail('Микс '+(index+1)+' · проверьте название, вкусы и сумму долей.')
      if(!exact(mix,['id','title','parts']) || typeof mix.id!=='string' || !/^mix-[1-9]\d{0,18}$/.test(mix.id)
        || seen.has(mix.id) || !text(mix.title,64) || unsafeMixTitle.test(mix.title) || !Array.isArray(mix.parts)
        || mix.parts.length<2 || mix.parts.length>5) invalid()
      seen.add(mix.id)
      const used=new Set()
      let total=0
      for(const part of mix.parts){
        if(!exact(part,['id','percent']) || !ids.has(part.id) || used.has(part.id) || !integer(part.percent,99)) invalid()
        used.add(part.id)
        total+=part.percent
      }
      if(total!==100) invalid()
    }
  }
  return data
}

function outside(file){
  const relative=path.relative(project,file)
  if(relative!=='..' && !relative.startsWith('..'+path.sep) && !path.isAbsolute(relative)){
    fail('Выберите файл и новую папку вне репозитория.')
  }
}

function build(input,destination){
  if(!input || !destination || process.argv.length!==4) fail('node scripts/edition.mjs <sloy-atlas-v1.json> <новая папка>')
  const source=fs.realpathSync(input)
  const out=path.resolve(destination)
  outside(source)
  outside(path.join(fs.realpathSync(path.dirname(out)),path.basename(out)))
  const stats=fs.lstatSync(input)
  if(!stats.isFile()||stats.size>24*1024*1024) fail('Ожидается обычный файл до 24 МБ.')
  let parsed
  try { parsed=JSON.parse(fs.readFileSync(source,'utf8')) } catch { fail('Не удалось прочитать JSON.') }
  const edition=publicEdition(parsed)
  // preview.mjs fails if the destination exists or an ancestor is a symlink.
  execFileSync(process.execPath,[path.join(import.meta.dirname,'preview.mjs'),out],{cwd:project,stdio:'inherit'})
  const read=name=>fs.readFileSync(path.join(out,name),'utf8')
  const write=(name,body)=>fs.writeFileSync(path.join(out,name),body)
  const files=JSON.parse(read('atlas/files.json'))
  const sampleAssets=['atlas/samples.mjs','atlas/cherry.webp','atlas/tins.webp','atlas/tins2.webp']
  files.shell=files.shell.filter(file=>!sampleAssets.includes(file))
  files.shell.push('atlas/edition.json')
  const index=read('index.html').replace('<head>','<head>\n  <meta name="atlas-source" content="edition">')
  const data=JSON.stringify(edition)
  const digest=value=>createHash('sha256').update(value).digest('base64')
  const integrity={
    assets:digest(JSON.stringify([...files.shell,...files.scanner,...files.vendor])),
    data:digest(data)
  }
  const template=read('sw.js')
  const revised=template.replace(/^const revision = .+$/m,"const revision = 'edition-"+randomUUID()+"'")
  const sw=revised.replace(/^const edition = null$/m,'const edition = '+JSON.stringify(integrity))
  if(index===read('index.html') || revised===template || sw===revised) fail('Шаблон сайта изменился, проверьте сборку.')
  for(const name of sampleAssets) fs.unlinkSync(path.join(out,name))
  write('atlas/files.json',JSON.stringify(files))
  write('atlas/edition.json',data)
  write('sw.js',sw)
  write('index.html',index)
  console.log('Готово карточек · '+edition.flavors.length+'. Публикация не выполнялась.')
}

if(import.meta.main){
  try { build(process.argv[2],process.argv[3]) }
  catch(error){console.error(error.message);process.exitCode=1}
}
