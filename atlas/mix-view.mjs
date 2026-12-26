import {art,bars,countLabel,esc,icon,palette,pyramid,sprite,star,tone} from './ui.mjs'
import {mixProfile} from './mix-model.mjs'

export function mixBanner(){
  return `<a class="mix-invite" href="#mixes" aria-label="Миксы">
    <span class="mix-emblem" aria-hidden="true">${sprite(1)}${sprite(19)}</span>
    <span><strong>Миксы</strong><small>Сравните ноты и соберите свой состав</small></span>
    <span class="round">${icon('arrow',20)}</span></a>`
}

export function mixArt(parts,lookup){
  const first=lookup(parts[0].id),last=lookup(parts.at(-1).id)
  return `<div class="mix-art" data-count="${parts.length}" aria-hidden="true"
    style="--wash-a:${palette(first)};--wash-b:${palette(last)}">
    ${parts.map(({id,percent},i)=>`<span class="mix-tin" style="--n:${i};--tilt:${i%2?9:-9}deg;--scale:${.8+percent/200}">${art(lookup(id))}</span>`).join('')}
  </div>`
}

const line=f=>[f.brand,f.line].filter(Boolean).join(' · ')
const swatches=['#ce4c40','#448680','#7556ae','#b57816','#4a78ab']
export const swatch=i=>swatches[i%swatches.length]
export function mixBar(parts){
  return `<span class="mix-strip" aria-hidden="true">${parts.map(({percent},i)=>
    `<i style="flex:${percent};background:${swatch(i)}"></i>`).join('')}</span>`
}

export function mixCard(mix,lookup,{mine=false,temporary=false,onShelf=0}={}){
  const path=mine?'saved':'idea'
  return `<a class="mix-card" href="#mixes/${path}/${esc(mix.id)}">
    ${mixArt(mix.parts,lookup)}
    ${temporary?'<span class="mix-temp">Только в этой вкладке</span>':''}
    <div class="mix-card-head"><h2>${esc(mix.title)}</h2>${mine&&mix.rating?star(mix.rating,true):icon('next',18)}</div>
    <div class="mix-card-lines">${mix.parts.map(({id,percent},i)=>`<span><i style="--ink-dot:${swatch(i)}"></i>${esc(lookup(id).name)}<b>${percent}%</b></span>`).join('')}</div>
    ${onShelf?`<span class="mix-have">${icon('bookmark',15)} На полке ${onShelf} из ${mix.parts.length}</span>`:''}
    ${mixBar(mix.parts)}
  </a>`
}

export function mixRows(parts,lookup,editing=false){
  return parts.map(({id,percent},i)=>{
    const f=lookup(id),name=esc(f.name)
    const flavor=`<span class="mix-thumb" style="--wash:${palette(f)}">${art(f)}</span>
      <span class="mix-name"><small>${esc(line(f))}</small><strong>${name}</strong><span class="mix-mark" hidden></span></span>`
    return `<div class="mix-row" style="--ink-dot:${swatch(i)}" data-index="${i}">
      ${editing?`<button class="mix-ingredient" data-swap="${i}" aria-label="Заменить ${name}">${flavor}${icon('down',15)}</button>`
        :`<a class="mix-ingredient" href="#flavor/${esc(f.id)}">${flavor}${icon('next',16)}</a>`}
      ${editing&&parts.length>1?`<label class="mix-amount"><input aria-label="Доля ${name} в процентах" inputmode="numeric" type="number" step="1" min="1" max="${101-parts.length}" value="${percent}"><span>%</span></label>`:`<strong class="mix-readonly">${percent}%</strong>`}
      ${editing?`<button class="mix-remove" data-cut="${i}" aria-label="Убрать ${name}">${icon('close',17)}</button>`:''}
      ${editing&&parts.length>1?`<input type="range" min="1" max="${101-parts.length}" step="1" value="${percent}" aria-label="Доля ${name}" aria-valuetext="${percent}%">`:''}
    </div>`
  }).join('')
}

export function describeMix(parts,flavors){
  const profile=mixProfile(parts,flavors)
  const shared=profile.commonNotes.length?profile.commonNotes:profile.commonAccords
  const label=profile.commonNotes.length?'Общие ноты':'Общие аккорды'
  const why=shared.length?`<div class="mix-why">${icon('layers',17)}<span><b>${label}</b> ${shared.slice(0,4).map(esc).join(' · ')}</span></div>`:
    '<p class="mix-why">Контрастное сочетание. В карточках нет общих нот и аккордов.</p>'
  return `<section class="block mix-summary"><h2>Профиль микса</h2>${why}
    ${bars(profile.accords.slice(0,6))}
    <p class="hint">Расчёт по долям и аккордам из карточек. Одни ноты могут перекрывать другие.</p>
    </section>${pyramid(profile)}`
}

export function pickRow(f,reason,action='plus'){
  return `<button type="button" class="mix-pick" data-pick="${esc(f.id)}">
    <span class="mix-thumb" style="--wash:${palette(f)}">${art(f)}</span>
    <span class="mix-name"><small>${esc(line(f))}</small><strong>${esc(f.name)}</strong>
      <span class="mix-reason">${esc(reason||f.accords.slice(0,2).map(a=>a.name).join(' · '))}</span>
    </span>${icon(action,19)}</button>`
}

export function mixPartsLabel(parts,lookup){
  return parts.map(({id,percent})=>lookup(id).name+' '+percent+'%').join(' · ')
}

export function mixCount(parts){
  return parts.length?countLabel(parts.length):'От 2 до 5 вкусов'
}

export function flavorMatches(f){
  return [f.name,f.brand,f.line,...Object.values(f.notes).flat(),...f.accords.map(a=>a.name)].join(' ')
}
