import {fold} from './taste.mjs'
import {art,countLabel,empty,esc,icon,palette,plurals} from './ui.mjs'

const alphabet=new Intl.Collator('ru',{numeric:true})
const byName=([a],[b])=>alphabet.compare(a,b)
const brandCount=n=>n+' '+plurals(n,'бренд','бренда','брендов')
const lineCount=n=>n+' '+plurals(n,'линейка','линейки','линеек')

// Normalize for search only. Distinct catalog labels can have the same folded spelling.
function groupBrands(flavors,selected){
  const brands=new Map()
  for(const f of flavors){
    if(selected!==undefined && f.brand!==selected) continue
    if(typeof f.brand!=='string' || !f.brand.trim()) continue
    if(!brands.has(f.brand)) brands.set(f.brand,{example:f,count:0,lines:new Map()})
    const brand=brands.get(f.brand)
    brand.count++
    if(typeof f.line!=='string' || !f.line.trim()) continue
    if(!brand.lines.has(f.line)) brand.lines.set(f.line,{example:f,count:0})
    brand.lines.get(f.line).count++
  }
  return brands
}

function lineLink(brand,line,count,url,selected){
  const label=line||'Все вкусы'
  return `<a class="chip" data-line="${esc(line)}" href="${esc(url)}" ${line===selected?'aria-current="true"':''}
    aria-label="${esc(label)} · ${esc(brand)} · ${countLabel(count)}">${esc(label)}<small>${count}</small></a>`
}

function brandCard({brand,group,lines,byLine},href){
  const total=group.lines.size
  lines.sort(byName)
  const example=byLine?lines[0][1].example:group.example
  return `<article class="brand-card">
    <a class="brand-open" data-maker="${esc(brand)}" href="${esc(href({brands:[brand]}))}">
      <span class="brand-picture" style="--wash:${palette(example)}" aria-hidden="true">${art(example)}</span>
      <div><h2>${esc(brand)}</h2><p>${byLine?'Всего ':''}${countLabel(group.count)}${total?' · '+lineCount(total):''}</p></div>${icon('next',18)}
    </a>
    ${lines.length?`<div class="row-tags brand-lines">${lines.map(([line,{count}])=>
      lineLink(brand,line,count,href({brands:[brand],line}))).join('')}</div>`:''}
  </article>`
}

export function brandDirectory(flavors,{q='',limit=24},href){
  const words=fold(q).split(/\s+/).filter(Boolean)
  const entries=[]
  for(const [brand,group] of [...groupBrands(flavors)].sort(byName)){
    const name=fold(brand)
    const rest=words.filter(word=>!name.includes(word))
    const lines=[...group.lines].filter(([line])=>{
      if(!rest.length) return true
      const label=fold(line)
      return rest.every(word=>label.includes(word))
    })
    if(!rest.length || lines.length) entries.push({brand,group,lines,byLine:rest.length>0})
  }
  const reset='<a class="link" href="#brands">Сбросить поиск</a>'
  const heading=`<div class="detail-tools"><button class="link" data-action="back">${icon('back',19)} Назад</button>
    <a class="link" href="#catalog">Каталог ${icon('arrow',16)}</a></div>
    <div class="page-head brands-title"><h1>Бренды</h1><span class="sub-count" role="status">${brandCount(entries.length)}</span></div>`
  if(!entries.length) return heading+(words.length
    ? empty('Совпадений нет','Попробуйте другое название бренда или линейки.',reset)
    : empty('Брендов пока нет','Здесь появятся бренды из каталога.'))
  return heading+`<div class="brands-intro"><p>Откройте все вкусы бренда или выберите линейку.</p>${words.length?reset:''}</div>
    <div class="brand-grid">${entries.slice(0,limit).map(entry=>brandCard(entry,href)).join('')}</div>
    ${entries.length>limit?`<button class="btn more" data-action="more">Показать ещё ${Math.min(24,entries.length-limit)}${icon('down',16)}</button>`:''}`
}

export function brandContext(flavors,state,href){
  if(state.brands?.length!==1) return ''
  const [brand]=state.brands
  const group=groupBrands(flavors,brand).get(brand)
  if(!group?.lines.size) return ''
  const choices=[['',group],...[...group.lines].sort(byName)]
  const filtered=state.q || ['include','exclude','notes','strengths'].some(key=>state[key]?.length)
  return `<section class="brand-context">
    <h2>Линейки ${esc(brand)}</h2>
    <div class="row-tags brand-lines">${choices.map(([line,{count}])=>
      lineLink(brand,line,count,href({...state,line}),state.line||'')).join('')}</div>
    ${filtered?'<p class="hint">Количество вкусов указано без учёта других фильтров.</p>':''}
  </section>`
}
