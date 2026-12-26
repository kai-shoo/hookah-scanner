import {art,esc,icon,palette} from './ui.mjs'
import {fold} from './taste.mjs'
import {panel} from './panels.mjs'
import {accordChanges,shelfAlternatives} from './mix-model.mjs'
import {flavorMatches,pickRow} from './mix-view.mjs'

export function changedParts(original,current){
  return !!original && (original.length!==current.length ||
    original.some((p,i)=>p.id!==current[i].id || p.percent!==current[i].percent))
}

// A draft needs only the public parts of its source. Match by id so that
// removing a row never makes the next ingredient look like its replacement.
function composition(before,after,lookup){
  const ids=new Set([...before,...after].map(p=>p.id))
  const amount=(parts,id)=>parts.find(p=>p.id===id)?.percent
  const share=n=>n?n+'%':'—'
  return `<div class="mix-shifts">${[...ids].map(id=>{
    const f=lookup(id),a=amount(before,id),b=amount(after,id)
    return `<div class="mix-shift"><span class="mix-name"><small>${esc([f.brand,f.line].filter(Boolean).join(' · '))}</small>
      <strong>${esc(f.name)}</strong></span>
      <span>${share(a)}</span>${icon('arrow',15)}<b>${share(b)}</b></div>`
  }).join('')}</div>`
}

function changes(before,after,flavors){
  if(after.length<2)return '<p class="hint">Для сравнения аккордов нужны хотя бы два вкуса.</p>'
  const rows=accordChanges(before,after,flavors)
  if(!rows.length)return '<p class="hint">Расчётная интенсивность аккордов не изменилась.</p>'
  return `<div class="mix-deltas"><h3>Как изменятся аккорды</h3>
    <p class="hint">Интенсивность по шкале от 0 до 100. Расчёт по карточкам и долям.</p>
    ${rows.map(({name,before:a,after:b})=>`<div class="mix-delta">
      <span>${esc(name)}</span><span>${a}</span>${icon('arrow',15)}<b>${b}</b>
      <span class="mix-track" aria-hidden="true" style="--before:${a}%;--after:${b}%"></span>
    </div>`).join('')}</div>`
}

export function compareOriginal(before,after,flavors,lookup,restore){
  const modal=panel('Исходный и текущий состав',`<div class="sheet-body">
      ${composition(before,after,lookup)}${changes(before,after,flavors)}
    </div><div class="sheet-foot">
      <button class="btn" data-restore>Вернуть исходный состав</button>
      <button class="btn primary" data-dismiss>Оставить текущий</button>
    </div>`,'mix-adapt')
  modal.querySelector('[data-restore]').onclick=()=>{modal.close();restore()}
}

function previewFlavor(f){
  return `<span class="mix-name"><span class="mix-thumb" style="--wash:${palette(f)}">${art(f)}</span>
    <small>${esc([f.brand,f.line].filter(Boolean).join(' · '))}</small><strong>${esc(f.name)}</strong></span>`
}

function chooseSubstitute({parts,flavors,lookup,shelf,onApply,refresh,editing}){
  const entries=shelf.all()
  const indices=parts.map((p,i)=>i).filter(i=>!Object.hasOwn(entries,parts[i].id))
  if(!indices.length)return refresh()
  const label=i=>{
    const p=parts[i],f=lookup(p.id)
    return esc([f.brand,f.line,f.name,p.percent+'%'].filter(Boolean).join(' · '))
  }
  const modal=panel('Замена с полки',`<div class="sheet-body">
    ${indices.length===1 ? `<p class="mix-target">Вместо <strong>${label(indices[0])}</strong></p>` :
      `<label class="mix-which">Что заменить<select class="field">${indices.map(i=>
        `<option value="${i}">${label(i)}</option>`).join('')}</select></label>`}
    <p class="hint">Сначала похожие вкусы из избранного, «Хочу» и «Пробовал».</p>
    <label class="mix-find" hidden>${icon('search',18)}
      <input type="search" aria-label="Поиск замены" autocomplete="off" placeholder="Вкус, нота или бренд" maxlength="128">
    </label>
    <div class="mix-results"></div>
  </div><div class="sheet-body" hidden></div>
  <div class="sheet-foot" hidden><button class="link" data-options>${icon('back',16)} Другие варианты</button>
    <button class="btn primary" data-apply>Применить замену</button></div>`,'mix-adapt')
  const [list,preview]=modal.querySelectorAll('.sheet-body')
  const select=list.querySelector('select'),find=list.querySelector('input')
  const results=list.querySelector('.mix-results'),footer=modal.querySelector('.sheet-foot')
  const apply=footer.querySelector('[data-apply]')
  let index,options,proposed,opener,limit
  function draw(more=false){
    if(!more)limit=24
    const words=fold(find.value).split(/\s+/).filter(Boolean)
    const shown=words.length?options.filter(({flavor})=>{
      const text=fold(flavorMatches(flavor))
      return words.every(w=>text.includes(w))
    }):options
    results.innerHTML=shown.slice(0,limit).map(({flavor,reason})=>pickRow(flavor,reason,'next')).join('')+
      (shown.length>limit?'<button class="btn more" data-more>Ещё варианты</button>':'')
    if(!shown.length)results.innerHTML='<p class="hint" role="status">Таких вкусов на полке нет.</p>'
    if(more)results.children[limit-24]?.focus()
  }
  function load(){
    index=select?Number(select.value):indices[0]
    options=shelfAlternatives(parts,index,flavors,entries)
    find.closest('label').hidden=options.length<8
    find.value=''
    draw()
  }
  if(select)select.onchange=load
  find.oninput=()=>draw()
  results.onclick=e=>{
    if(e.target.closest('[data-more]')){limit+=24;return draw(true)}
    const row=e.target.closest('[data-pick]')
    if(!row)return
    const option=options.find(o=>o.flavor.id===row.dataset.pick)
    if(!option)return
    opener=row
    proposed=parts.map((p,i)=>i===index?{...p,id:option.flavor.id}:p)
    const left=lookup(parts[index].id),right=option.flavor
    preview.innerHTML=`<div class="mix-switching">
      <div>${previewFlavor(left)}${icon('arrow',19)}${previewFlavor(right)}</div>
      <p>${esc(option.reason)} · Доля ${parts[index].percent}%</p>
    </div>${changes(parts,proposed,flavors)}
      <p class="hint">${editing?'Изменится только черновик.':'Откроется новый черновик. Исходный микс сохранится.'}</p>`
    list.hidden=true
    preview.hidden=footer.hidden=false
    preview.scrollTop=0
    footer.querySelector('[data-options]').focus({preventScroll:true})
  }
  footer.querySelector('[data-options]').onclick=()=>{
    preview.hidden=footer.hidden=true
    list.hidden=false
    opener.focus()
  }
  apply.onclick=()=>{
    const old=shelf.latest(parts[index].id),next=shelf.latest(proposed[index].id)
    const marked=e=>e.tried||e.want||e.favorite
    if(marked(old)||!marked(next)){
      refresh()
      panel('Полка изменилась','<div class="sheet-body" role="alert">Состав остался прежним. Выберите замену ещё раз с учётом новых отметок.</div><div class="sheet-foot"><button class="btn primary" data-dismiss>Понятно</button></div>','mix-adapt')
      modal.querySelector('.sheet-foot button').focus()
      return
    }
    modal.close()
    onApply(proposed,index)
  }
  load()
}

export function connectShelf(root,{flavors,lookup,shelf,parts,onApply}){
  const box=root.querySelector('.mix-shelf')
  const editing=root.classList.contains('mix-editor')
  function refresh(){
    const entries=shelf.all(),current=parts()
    const used=new Set(current.map(p=>p.id))
    const marked=id=>Object.hasOwn(entries,id)
    const count=current.filter(p=>marked(p.id)).length
    const hasOther=flavors.some(f=>marked(f.id)&&!used.has(f.id))
    box.hidden=current.length<2||(!count&&!hasOther)
    for(const [i,mark] of root.querySelectorAll('.mix-mark').entries()){
      mark.hidden=box.hidden
      const hit=marked(current[i].id)
      mark.classList.toggle('on-shelf',hit)
      mark.textContent=hit?'На полке':'Без отметки'
    }
    if(box.hidden)return
    box.innerHTML=`<span>${icon('shelf',17)} На полке ${count} из ${current.length}</span>
      ${count<current.length&&hasOther?' <button class="link" data-substitute>Подобрать замену</button>':''}`
  }
  box.onclick=e=>{
    if(e.target.closest('[data-substitute]')){
      chooseSubstitute({flavors,lookup,shelf,parts:parts(),onApply,refresh,editing})
    }
  }
  root.addEventListener('shelfchange',refresh)
  return refresh
}
