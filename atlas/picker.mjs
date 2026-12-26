import {fold,notesOf} from './taste.mjs'
import {countLabel,esc,icon,ingredient,plurals,sprite} from './ui.mjs'

const labels = {top:'Начало',heart:'Сердце',finish:'Послевкусие'}
const stages = Object.keys(labels)
const where = {top:'в начале',heart:'в сердце',finish:'в послевкусии'}
const noteCount = n=>n+' '+plurals(n,'нота','ноты','нот')
const pageSize = 24

function requested(selection){
  return stages.filter(stage=>Object.hasOwn(selection??{},stage) && typeof selection[stage]==='string')
    .map(stage=>[stage,fold(selection[stage])]).filter(([,key])=>key)
}

function findNote(flavor,stage,key){
  return notesOf(flavor,stage).find(name=>typeof name==='string' && fold(name)===key)
}

// Resolve each part independently. A real but incompatible pair must stay visible.
export function cleanPyramid(flavors,selection){
  const clean = {}
  for(const [stage,key] of requested(selection)){
    for(const flavor of flavors){
      const name = findNote(flavor,stage,key)
      if(name){
        clean[stage] = name.trim()
        break
      }
    }
  }
  return clean
}

export function selectPyramid(flavors,selection){
  const parts = requested(selection)
  return flavors.filter(flavor=>parts.every(([stage,key])=>findNote(flavor,stage,key)))
}

// Each count predicts a replacement at this stage, keeping only the other two fixed.
function alternatives(flavors,selection,stage){
  const pool = new Set(selectPyramid(flavors,{...selection,[stage]:''}))
  const notes = new Map()
  for(const flavor of flavors){
    const counted = new Set()
    for(const name of notesOf(flavor,stage)){
      if(typeof name!=='string') continue
      const key = fold(name)
      if(!key || counted.has(key)) continue
      counted.add(key)
      if(!notes.has(key)) notes.set(key,{name:name.trim(),key,count:0})
      if(pool.has(flavor)) notes.get(key).count++
    }
  }
  return [...notes.values()].sort((a,b)=>b.count-a.count || a.name.localeCompare(b.name,'ru'))
}

function picture(name){
  const art = ingredient(name)
  return art?sprite(art):icon('layers',21)
}

function stageRow(stage,index){
  const level = [0,1,2].map(n=>`<i class="${n===index?'on':''}"></i>`).join('')
  return `<div class="pick-row">
    <button type="button" data-pick-stage="${stage}" aria-label="${labels[stage]}" aria-describedby="picked-${stage}" aria-controls="pick-notes">
      <span class="level" aria-hidden="true">${level}</span>
      <span>${labels[stage]}</span>
      <bdi id="picked-${stage}"></bdi>
      ${icon('next',16)}
    </button>
    <button type="button" data-unpick="${stage}" hidden>${icon('close',18)}</button>
  </div>`
}

function choice({name,count},selected){
  return `<button type="button" data-pick-note="${esc(name)}" aria-pressed="${selected===name}"
    aria-label="${esc(name)}" aria-description="${countLabel(count)}" class="${count?'':'pick-zero'}">
    ${picture(name)}<bdi>${esc(name)}</bdi><small>${count}</small>
  </button>`
}

export function picker(flavors,selection,{onBack,onChange,onShare,card,limit=pageSize,onMore}){
  let chosen = cleanPyramid(flavors,selection)
  let active = stages.find(stage=>chosen[stage]) ||
    stages.find(stage=>flavors.some(f=>notesOf(f,stage).length)) || 'top'
  let options
  const root = document.createElement('section')
  root.className = 'pyramid-picker'
  root.innerHTML = `<div class="detail-tools">
    <button type="button" class="link pick-back">${icon('back',19)} Назад</button>
    <button type="button" class="link pick-share" hidden>${icon('share',18)} Поделиться</button>
  </div>
  <h1>Поиск по пирамиде</h1>
  <p class="pick-lead">Выберите по ноте на нужных этапах.</p>
  <div class="pick-builder">
    <div class="pick-stages" role="group" aria-label="Этапы раскрытия">${stages.map(stageRow).join('')}</div>
    <div class="pick-options">
      <label class="pick-search">${icon('search',19)}
        <input type="search" aria-label="Найти ноту" autocomplete="off" maxlength="128" enterkeyhint="search" aria-controls="pick-notes">
      </label>
      <div class="pick-caption"><span role="status"></span><span>Рядом с нотой — число вкусов</span></div>
      <div id="pick-notes" role="group"></div>
    </div>
  </div>
  <div class="section-head">
    <h2 aria-live="polite" aria-atomic="true"></h2>
    <button type="button" class="link pick-reset" hidden>Сбросить всё</button>
  </div>
  <p class="pick-message" hidden>Эти ноты не встречаются вместе на выбранных этапах. Уберите одну из них или выберите другую.</p>
  <div class="cards"></div>
  <button type="button" class="btn more" hidden></button>`
  const get = selector=>root.querySelector(selector)
  const input = get('input'), list = get('#pick-notes')
  const share = get('.pick-share'), reset = get('.pick-reset')
  const cards = get('.cards'), more = get('.more')
  const rows = [...root.querySelectorAll('[data-pick-stage]')]

  function filterNotes(){
    const words = fold(input.value).split(/\s+/).filter(Boolean)
    const shown = options.filter(n=>words.every(word=>n.key.includes(word)))
    const compatible = shown.filter(n=>n.count>0).length
    get('.pick-caption [role=status]').textContent = compatible===shown.length?noteCount(shown.length):
      `${plurals(compatible,'Подходит','Подходят','Подходит')} ${compatible} из ${shown.length}`
    list.innerHTML = shown.map(n=>choice(n,chosen[active])).join('') ||
      `<p>${options.length?'Такой ноты на этом этапе нет.':'Для этого этапа пока нет нот.'}</p>`
    list.scrollTop = 0
  }

  function showStage(stage){
    active = stage
    for(const row of rows) row.setAttribute('aria-pressed',row.dataset.pickStage===stage)
    input.value = ''
    input.placeholder = 'Найти ноту '+where[stage]
    list.setAttribute('aria-label','Ноты '+where[stage])
    options = alternatives(flavors,chosen,stage)
    filterNotes()
  }

  function results(size=pageSize){
    const matches = selectPyramid(flavors,chosen)
    const any = Object.keys(chosen).length>0
    share.hidden = !any || !onShare
    reset.hidden = !any
    for(const row of rows){
      const stage = row.dataset.pickStage, name = chosen[stage]
      const clear = row.nextElementSibling
      row.querySelector('bdi').innerHTML = name?picture(name)+esc(name):'Любая нота'
      row.classList.toggle('picked',!!name)
      clear.hidden = !name
      if(name) clear.setAttribute('aria-label',`Убрать «${name}» ${where[stage]}`)
    }
    get('h2').textContent = matches.length?countLabel(matches.length):
      flavors.length?'Совпадений нет':'В каталоге пока нет вкусов'
    get('.pick-message').hidden = !!matches.length || !any
    cards.replaceChildren()
    let shown = 0
    function append(amount){
      const batch = matches.slice(shown,shown+amount)
      cards.insertAdjacentHTML('beforeend',batch.map(f=>card(f)).join(''))
      shown += batch.length
      more.hidden = shown===matches.length
      if(!more.hidden) more.innerHTML = `Показать ещё ${Math.min(pageSize,matches.length-shown)} ${icon('down',16)}`
    }
    more.onclick = ()=>{
      const first = shown
      append(pageSize)
      onMore?.(shown)
      cards.children[first]?.querySelector('.card-main')?.focus()
    }
    append(size)
  }

  get('.pick-back').onclick = ()=>onBack()
  share.onclick = ()=>onShare({...chosen})
  input.oninput = filterNotes
  input.onkeydown = event=>{
    if(event.key!=='Enter' || event.isComposing) return
    event.preventDefault()
    list.querySelector('button')?.focus()
  }
  for(const row of rows){
    const stage = row.dataset.pickStage
    row.onclick = ()=>showStage(stage)
    row.nextElementSibling.onclick = ()=>{
      delete chosen[stage]
      showStage(active)
      results()
      row.focus()
      onChange({...chosen})
    }
  }
  reset.onclick = ()=>{
    chosen = {}
    showStage(active)
    results()
    get('[aria-pressed=true][data-pick-stage]').focus()
    onChange({})
  }
  list.onclick = event=>{
    const button = event.target.closest('[data-pick-note]')
    if(!button) return
    const name = button.dataset.pickNote
    if(chosen[active]===name) delete chosen[active]
    else chosen[active] = name
    // Keep the focused option, filtered list and scroll position stable.
    list.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed',false)
    button.setAttribute('aria-pressed',!!chosen[active])
    results()
    onChange({...chosen})
  }
  showStage(active)
  results(limit)
  return root
}
