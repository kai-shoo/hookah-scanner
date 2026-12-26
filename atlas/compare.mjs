import {fold,selectFlavors,similar} from './taste.mjs'
import {art,countLabel,esc,icon,palette,stages,strength,tone} from './ui.mjs'

const maker = f=>`<span class="maker">${esc(f.brand)}${f.line?`<span> · ${esc(f.line)}</span>`:''}</span>`
const image = f=>`<span class="compare-art" style="--wash:${palette(f)}">${art(f)}</span>`
function summary(f,change=false){
  return `<div class="compare-item">
    <a href="#flavor/${esc(f.id)}">${image(f)}
      <div>${maker(f)}<h2>${esc(f.name)}</h2>
        <span class="compare-strength"><span aria-hidden="true">Крепость</span>${strength(Number(f.strength))}</span></div>
    </a>
    ${change?`<button class="compare-change" aria-label="Сменить второй вкус" title="Сменить второй вкус">${icon('edit',15)}Сменить</button>`:''}
  </div>`
}

function headings(left,right,center=''){
  const same=fold(left.name)===fold(right.name)
  const column=f=>`<th scope="col">${same?maker(f):''}${esc(f.name)}</th>`
  return `<thead><tr>${column(left)}${center}${column(right)}</tr></thead>`
}

function intensity(accord){
  const value=accord && Number(accord.intensity)
  return `<td><div class="compare-value"><span>${value??'—'}</span>
    <span class="compare-track">${accord?`<span class="compare-fill" style="background:${tone(accord.color)};width:${value}%"></span>`:''}</span>
  </div></td>`
}

function chart(left,right){
  const rows=new Map()
  for(const [side,f] of [['left',left],['right',right]]){
    for(const accord of f.accords){
      const key=fold(accord.name)
      if(!rows.has(key)) rows.set(key,{name:accord.name})
      rows.get(key)[side]=accord
    }
  }
  const peak=row=>Math.max(row.left?.intensity??0,row.right?.intensity??0)
  const sorted=[...rows.values()].sort((a,b)=>peak(b)-peak(a)||a.name.localeCompare(b.name,'ru'))
  return `<section class="block">
    <h2 id="compare-accords">Аккорды</h2>
    ${sorted.length?`<table class="compare-chart" aria-labelledby="compare-accords">
      ${headings(left,right,'<th scope="col">Аккорд</th>')}
      <tbody>${sorted.map(row=>`<tr>${intensity(row.left)}<th scope="row">${esc(row.name)}</th>${intensity(row.right)}</tr>`).join('')}</tbody>
    </table>
    <p class="hint">Интенсивность от 1 до 100. Прочерк означает, что аккорд не указан.</p>`
    :'<p class="hint">Аккорды пока не указаны.</p>'}
  </section>`
}

function pyramid(left,right){
  const all=f=>Object.keys(stages).flatMap(stage=>f.notes[stage]??[])
  const second=new Set(all(right).map(fold))
  const common=new Map()
  for(const note of all(left)){
    const key=fold(note)
    if(second.has(key) && !common.has(key)) common.set(key,note)
  }
  function cell(notes){
    const labels=notes?.map(note=>`<span${common.has(fold(note))?' class="shared-note"':''}>${esc(note)}</span>`)
    return `<td><div>${labels?.join(' ')||'—'}</div></td>`
  }
  return `<section class="block">
    <h2 id="compare-notes">Пирамида вкуса</h2>
    <div class="compare-common">${icon('sparkle',18)}${common.size?
      `<strong>Общие ноты</strong> ${[...common.values()].map(esc).join(', ')}`:
      (all(left).length && second.size?'Общих нот нет':'Ноты указаны не для обоих вкусов')}</div>
    <table class="compare-notes" aria-labelledby="compare-notes">
      ${headings(left,right)}
      ${Object.entries(stages).map(([stage,label])=>`<tbody>
        <tr><th scope="rowgroup" colspan="2"><span>${label}</span></th></tr>
        <tr>${cell(left.notes[stage])}${cell(right.notes[stage])}</tr>
      </tbody>`).join('')}
    </table>
  </section>`
}

function option(f,shared){
  const detail=(shared||f.accords.map(a=>a.name)).slice(0,2).join(' · ')
  return `<button class="compare-option" data-choice="${esc(f.id)}">
    ${image(f)}<span>${maker(f)}<strong>${esc(f.name)}</strong>
      ${detail?`<span class="hint">${shared?icon('sparkle',14):''}${esc(detail)}</span>`:''}
    </span>${icon('next',17)}
  </button>`
}

function picker(root,left,choices,onChoose){
  const candidates=new Map(choices.map(f=>[f.id,f]))
  const suggestions=similar(choices,left,3)
  const suggested=new Set(suggestions.map(({flavor})=>flavor.id))
  const others=choices.filter(f=>!suggested.has(f.id))
  const input=root.querySelector('input')
  const results=root.querySelector('.compare-results')
  const status=root.querySelector('[role="status"]')
  const pageSize=12
  function list(title,items){
    return items.length?`<h2>${title}</h2><div class="compare-list">${items.join('')}</div>`:''
  }
  function update(limit=pageSize){
    const q=input.value.trim()
    const matches=q?selectFlavors(choices,{q}):others
    const more=matches.length-limit
    status.textContent=q?countLabel(matches.length):''
    results.innerHTML=(q?'':list('Похожие вкусы',suggestions.map(({flavor,shared})=>option(flavor,shared))))
      +list(q?'Результаты поиска':suggestions.length?'Другие вкусы':'Все вкусы',matches.slice(0,limit).map(f=>option(f)))
      +(q&&!matches.length?'<p class="compare-none">Совпадений нет</p>':'')
      +(more>0?`<button class="btn more">Показать ещё ${Math.min(more,pageSize)} ${icon('down',16)}</button>`:'')
    const next=results.querySelector('.more')
    if(next) next.onclick=()=>{
      const count=results.querySelectorAll('[data-choice]').length
      update(limit+pageSize)
      results.querySelectorAll('[data-choice]')[count].focus()
    }
  }
  input.oninput=()=>update()
  input.onkeydown=e=>{
    if(e.key!=='Enter' || e.isComposing) return
    // Let the reader inspect the first match before activating its button.
    e.preventDefault()
    results.querySelector('[data-choice]')?.focus()
  }
  results.onclick=e=>{
    const f=candidates.get(e.target.closest('[data-choice]')?.dataset.choice)
    if(f) onChoose(f)
  }
  update()
}

export function comparison(left,right,flavors,{onChoose,onSwap,onClose,onShare,onMix}){
  const root=document.createElement('section')
  root.className='comparison'
  const pair=right && left.id!==right.id
  const choices=flavors.filter(f=>f.id!==left.id && f.id!==right?.id)

  function render(choose){
    root.innerHTML=`<div class="compare-head">
        <button class="round compare-back" aria-label="Назад">${icon('back')}</button>
        <h1>Сравнение вкусов</h1>
        ${!choose?`<button class="btn compare-swap" aria-label="Поменять местами">${icon('sort',18)}<span>Поменять местами</span></button>
        ${onShare?`<button class="round compare-share" aria-label="Поделиться сравнением">${icon('share',18)}</button>`:''}`:
          pair?'<button class="link compare-cancel">Отмена</button>':''}
      </div>
      ${choose?`<div class="compare-picker">${summary(left)}
        ${choices.length?`<div>
          <h2>Выберите второй вкус</h2>
          <label class="compare-search">${icon('search')}
            <input type="search" aria-label="Второй вкус" placeholder="Найти второй вкус" maxlength="128" autocomplete="off" enterkeyhint="search">
          </label>
          <span class="hint" role="status"></span>
        </div>`:'<p>В каталоге пока один вкус</p>'}
      </div><div class="compare-results"></div>`:
      `<div class="compare-pair">${summary(left)}${summary(right,choices.length>0)}</div>
       ${onMix?'<button class="btn compare-mix">'+icon('layers',18)+' Собрать микс из пары</button>':''}
       <div class="profile-grid">${chart(left,right)}${pyramid(left,right)}</div>`}`
    root.querySelector('.compare-back').onclick=()=>onClose()
    if(choose){
      if(choices.length) picker(root,left,choices,onChoose)
      if(pair){
        root.querySelector('.compare-cancel').onclick=()=>{
          render(false)
          root.querySelector('.compare-change').focus()
        }
        root.querySelector('input').focus()
      }
    } else {
      root.querySelector('.compare-swap').onclick=()=>onSwap()
      if(onShare) root.querySelector('.compare-share').onclick=()=>onShare()
      if(onMix) root.querySelector('.compare-mix').onclick=()=>onMix()
      const change=root.querySelector('.compare-change')
      if(change) change.onclick=()=>render(true)
    }
  }
  root.onkeydown=e=>{
    if(e.key!=='Escape' || e.isComposing || (e.target.type==='search' && e.target.value)) return
    const cancel=root.querySelector('.compare-cancel')
    if(cancel) cancel.click()
    else onClose()
  }
  render(!pair)
  return root
}
