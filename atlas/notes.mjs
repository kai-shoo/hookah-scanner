import {fold,notesOf,selectFlavors} from './taste.mjs'
import {countLabel,esc,icon,ingredient,plurals,sprite,stages} from './ui.mjs'
import {pyramidHash} from './platform.mjs'

const steps={'':'Все',top:'Начало',heart:'Сердце',finish:'Послевкусие'}
const countNotes=n=>n+' '+plurals(n,'нота','ноты','нот')
const alphabetical=(a,b)=>a.name.localeCompare(b.name,'ru')
export const validStage=value=>Object.hasOwn(stages,value)?value:''
export function directoryHref(q='',stage=''){
  const params=new URLSearchParams()
  if(q) params.set('q',q)
  if(validStage(stage)) params.set('stage',stage)
  return '#notes'+(params.size?'?'+params:'')
}

// A note can reappear in the finish. Its count always represents distinct flavors.
function occurrences(flavors,stage=''){
  const entries=new Map()
  for(const f of flavors){
    const counted=new Set()
    for(const name of notesOf(f,stage)){
      const key=fold(name)
      if(!key||counted.has(key)) continue
      counted.add(key)
      if(!entries.has(key)) entries.set(key,{name,count:0,colors:new Map()})
      const entry=entries.get(key)
      entry.count++
      const color=f.accords[0]?.color
      if(color) entry.colors.set(color,(entry.colors.get(color)||0)+1)
    }
  }
  return [...entries.values()]
}

function illustration(note){
  const n=ingredient(note)
  return n?sprite(n):icon('layers',27)
}

export function notesLink(notes){
  if(!notes.length) return ''
  const pictures=notes.filter(ingredient).slice(0,3)
  return `<a class="notes-link" href="#notes">
    <span class="note-preview" aria-hidden="true">${(pictures.length?pictures:notes.slice(0,1)).map(name=>`<i>${illustration(name)}</i>`).join('')}</span>
    <span><b>Атлас нот</b><small>Начало, сердце и послевкусие</small></span>${icon('arrow',21)}</a>`
}

function positionTabs(chosen,url,counts){
  return `<nav class="step-picker" aria-label="Этап раскрытия">${Object.entries(steps).map(([key,title])=>
    `<a href="${esc(url(key))}" data-step="${key}" ${key===chosen?'aria-current="true"':''}>${title}${counts?`<small>${counts[key]}</small>`:''}</a>`).join('')}</nav>`
}

export function directory(flavors,{q,stage},href){
  const entries=occurrences(flavors,stage)
    .filter(n=>fold(n.name).includes(fold(q))).sort(alphabetical)
  return `<div class="detail-tools"><button class="link" data-action="back">${icon('back',19)} Назад</button>
    <a class="link" href="#catalog">Каталог ${icon('arrow',16)}</a></div>
    <div class="page-head notes-title"><h1>Атлас нот</h1><span class="sub-count" role="status">${countNotes(entries.length)}</span></div>
    <div class="notes-intro"><p class="notes-sub">Выберите ноту и посмотрите, в каких вкусах она раскрывается.</p>
      <a class="link find-pyramid" href="#pyramid">${icon('layers',18)} Поиск по пирамиде ${icon('arrow',17)}</a>
    </div>
    ${positionTabs(stage,s=>directoryHref(q,s))}
    ${entries.length?`<div class="note-grid">${entries.map(({name,count,colors})=>{
      const primary=[...colors].sort((a,b)=>b[1]-a[1])[0]?.[0]
      const color=/^#[0-9a-f]{6}$/i.test(primary)?primary:'#dedada'
      return `<a data-ingredient="${esc(name)}" class="ingredient" href="${esc(href({notes:[name],stage}))}">
        <span class="botanical" style="--dye:${color}" aria-hidden="true">${illustration(name)}</span>
        <span><b>${esc(name)}</b><small>${countLabel(count)}</small></span>${icon('next',16)}</a>`
    }).join('')}</div>`:`<section class="empty"><h2>Такой ноты нет</h2>
      <p>Попробуйте другое название или этап раскрытия.</p><a class="btn primary" href="#notes">Показать все ноты</a></section>`}`
}

export function noteContext(flavors,results,state,href){
  if(!state.notes.length) return ''
  const counts={}
  for(const stage of Object.keys(steps)){
    counts[stage]=state.stage===stage?results.length:selectFlavors(flavors,{...state,stage,sort:'default'}).length
  }
  const picked=new Set(state.notes.map(fold))
  const neighbors=occurrences(results,state.stage).filter(n=>!picked.has(fold(n.name)))
    .sort((a,b)=>b.count-a.count || alphabetical(a,b)).slice(0,4)
  return `<section class="note-context">
    <div class="section-head"><h2>Этап раскрытия</h2><a class="link" href="#notes">Атлас нот ${icon('arrow',16)}</a></div>
    ${positionTabs(state.stage,s=>href({...state,stage:s}),counts)}
    ${state.notes.length===1 && state.stage?`<a class="link find-pyramid" href="${esc(pyramidHash({[state.stage]:state.notes[0]}))}">${icon('layers',17)} Добавить ноту другого этапа ${icon('arrow',16)}</a>`:''}
    ${neighbors.length?`<div class="row-tags neighbors"><span>Ноты рядом</span>${neighbors.map(({name,count})=>
      `<a class="chip" data-neighbor="${esc(name)}" href="${esc(href({...state,notes:[...state.notes,name]}))}">${icon('plus',14)}${esc(name)}<small>${count}</small></a>`).join('')}</div>`:''}
  </section>`
}
