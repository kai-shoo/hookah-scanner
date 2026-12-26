import {icon,esc,notesOf,countLabel,tone,stages} from './ui.mjs'
import {selectFlavors} from './taste.mjs'
import {maxTransferBytes,packShelf,previewShelf,applyShelf} from './transfer.mjs'
import {localDay,repeat,sameJournal,editTarget,editArchived} from './journal.mjs'
import {choices} from './choices.mjs'

const modal = document.querySelector('#sheet')
let onDisplay
export function observePanel(fn) {
  onDisplay = fn
  modal.addEventListener('close',()=> {
    if (!modal.open) {
      modal.replaceChildren()
      document.body.classList.remove('locked')
      fn(false)
    }
  })
  modal.addEventListener('click', e=>{
    if (e.target.closest('[data-dismiss]') || e.target === modal) modal.close()
  })
}

export function panel(title,content,kind='') {
  modal.className=kind
  modal.innerHTML=`<div class="sheet-inner">
    <header class="sheet-head"><h2 id="sheet-title">${esc(title)}</h2>
      <button class="round" data-dismiss aria-label="Закрыть">${icon('close')}</button>
    </header>${content}</div>`
  if(!modal.open) modal.showModal()
  modal.scrollTop=0
  document.body.classList.add('locked')
  onDisplay?.(true)
  return modal
}

export function editPreferences(accords,initial,{count,onSave}) {
  panel('Мои предпочтения','<div id="choice-mount"></div>','preference-sheet')
  const form=choices(accords,initial,{
    count,
    onCancel:()=>modal.close(),
    onSave(next,overwrite){
      if(onSave(next,overwrite)===false) return false
      modal.close()
    }
  })
  modal.querySelector('#choice-mount').replaceWith(form)
}

export function dictionary(flavors) {
  const values = new Map(), notes = new Set(), brands = new Set()
  for (const f of flavors) {
    for(const a of f.accords) values.set(a.name,a)
    notesOf(f).forEach(n=>notes.add(n))
    brands.add(f.brand)
  }
  const sorted = items => [...items].sort((a,b)=>a.localeCompare(b,'ru'))
  return {accords:[...values.values()],notes:sorted(notes),brands:sorted(brands)}
}

const pick=(list,value)=>list.includes(value) ? list.filter(i=>i!==value) : [...list,value]
export const filterTags = state => ['include','exclude','strengths','brands','notes']
  .flatMap(key=>state[key].map(value=>({key,value})))
  .concat(state.line?[{key:'line',value:state.line}]:[])

export function filters(flavors,dict,initial,onApply) {
  let state={...initial}
  panel('Фильтры',`<div class="sheet-body">
      <div class="filter-label"><h3>Аккорды</h3><div class="segment">
        <button data-side="include" aria-pressed="true">Включить</button>
        <button data-side="exclude" aria-pressed="false">Исключить</button></div>
      </div>
      <p class="hint" id="how">Во вкусе должны быть все выбранные аккорды.</p>
      <div class="row-tags" id="choices"></div>
      <h3>Крепость</h3>
      <div class="strengths" id="levels"></div>
      <div class="range-ends"><span>Лёгкая</span><span>Крепкая</span></div>
      <h3>Бренды</h3><div class="row-tags" id="makers"></div>
      <label id="line-filter" hidden>Линейка<select class="field" aria-label="Линейка"></select></label>
      ${dict.notes.length ? `<h3>Ноты</h3>
      <label id="stage-filter" hidden>Этап раскрытия
        <select class="field" aria-label="Этап раскрытия"><option value="">Любой этап</option>
        ${Object.entries(stages).map(([key,title])=>`<option value="${key}">${title}</option>`).join('')}</select>
      </label>
      <input id="note-filter" class="field" placeholder="Например, лайм" aria-label="Найти ноту">
      <div class="row-tags scroll-notes" id="choose-notes"></div>`:''}
    </div>
    <footer class="sheet-foot"><button class="btn text" id="reset">Сбросить</button>
      <button class="btn primary" id="apply"></button></footer>`,'filters')
  const $ = sel=>modal.querySelector(sel)
  let mode='include'
  const noteFilter=$('#note-filter')
  const choice=(key,name,color='')=>{
    const yes=state[key].includes(name)
    const other=key==='include'?'exclude':key==='exclude'?'include':null
    const opposite=other && state[other].includes(name)
    const actual=opposite?other:yes?key:''
    return `<button class="chip ${actual==='exclude'?'negative':''} ${actual?'selected':''}"
      data-key="${key}" data-option="${esc(name)}" aria-pressed="${yes}" aria-label="${esc(name)}">
      ${actual?icon(actual==='exclude'?'minus':'check',15):color?`<i style="--dye:${tone(color)}"></i>`:''}${esc(name)}</button>`
  }
  function refreshNotes() {
    if(!noteFilter) return
    if(!state.notes.length) state.stage=''
    $('#stage-filter').hidden=!state.notes.length
    $('#stage-filter select').value=state.stage||''
    const q=noteFilter.value.trim().toLowerCase().replaceAll('ё','е')
    const visible=dict.notes.filter(name=>name.toLowerCase().replaceAll('ё','е').includes(q))
    $('#choose-notes').innerHTML=visible.map(n=>choice('notes',n)).join('') || '<span class="hint">Такой ноты нет</span>'
  }
  function refresh() {
    const active=document.activeElement?.dataset.option
    const group=document.activeElement?.dataset.key
    modal.querySelectorAll('[data-side]').forEach(el=>el.setAttribute('aria-pressed',el.dataset.side===mode))
    $('#how').textContent=mode==='include'?'Во вкусе должны быть все выбранные аккорды.':'Скроем вкусы, где есть хотя бы один из этих аккордов.'
    if(state.intensity) $('#how').textContent+=` Интенсивность «${state.include[0]}» от ${state.intensity} из 100.`
    $('#choices').innerHTML=dict.accords.map(a=>choice(mode,a.name,a.color)).join('')
    $('#levels').innerHTML=[1,2,3,4,5].map(n=>choice('strengths',n)).join('')
    $('#makers').innerHTML=dict.brands.map(name=>choice('brands',name)).join('')
    const lines=state.brands.length===1 ? [...new Set(flavors.filter(f=>f.brand===state.brands[0] && f.line).map(f=>f.line))] : []
    $('#line-filter').hidden=lines.length===0
    const line=$('#line-filter select')
    line.replaceChildren(new Option('Все линейки',''),...lines.sort((a,b)=>a.localeCompare(b,'ru')).map(name=>new Option(name,name)))
    line.value=state.line||''
    const scroll=$('#choose-notes')?.scrollTop
    refreshNotes()
    if(scroll) $('#choose-notes').scrollTop=scroll
    const count=selectFlavors(flavors,state).length
    $('#apply').textContent=count?'Показать '+countLabel(count):'Нет совпадений'
    $('#apply').disabled=!count
    if(active) Array.from(modal.querySelectorAll('[data-option]')).find(el=>el.dataset.option===active && el.dataset.key===group)?.focus({preventScroll:true})
  }
  $('.sheet-body').onclick=e=>{
    const button=e.target.closest('button')
    if(!button) return
    const {side,key,option} = button.dataset
    if(side) mode=side
    if(key) {
      state[key]=pick(state[key],key==='strengths'?Number(option):option)
      if(key==='brands') state.line=''
      const other=key==='include'?'exclude':key==='exclude'?'include':null
      if(other) state[other]=state[other].filter(n=>n!==option)
      if(state.include.length!==1 || state.include[0]!==initial.include[0]){
        state.intensity=0
        if(state.sort==='intensity') state.sort='default'
      }
    }
    refresh()
  }
  $('#line-filter select').onchange=e=>{state.line=e.target.value;refresh()}
  if(noteFilter) {
    noteFilter.oninput=refreshNotes
    $('#stage-filter select').onchange=e=>{state.stage=e.target.value;refresh()}
  }
  $('#apply').onclick=()=>{ modal.close(); onApply(state) }
  $('#reset').onclick=()=>{
    state={...state,q:'',sort:'default',include:[],exclude:[],intensity:0,brands:[],line:'',strengths:[],notes:[],stage:''}
    mode='include'
    if(noteFilter) noteFilter.value=''
    refresh()
  }
  refresh()
}

const opinionKeys=['rating','body','notes','tastedOn']
const differs=(a,b,key)=>key==='tastedOn'?(a[key]||'')!==(b[key]||''):JSON.stringify(a[key])!==JSON.stringify(b[key])
// Unsaved writing survives a native Back, Escape or an accidental tap outside
// the sheet, but never goes to disk or another browser.
const drafts=new Map()
const draftKey=(id,adding)=>adding?'repeat:'+id:id
export function clearDraft(id){
  drafts.delete(id)
  drafts.delete(draftKey(id,true))
}
export function recoverDraft(id,base,fields,adding=false){
  const key=draftKey(id,adding)
  if(!drafts.has(key)) drafts.set(key,{base,fields,recovered:true})
}
export const recoveredDraft=(id,adding)=>!!drafts.get(draftKey(id,adding))?.recovered

export function tasting(flavor,initial,onSave,latest,adding=false,index=-1) {
  const archived=index>=0
  const key=archived?JSON.stringify([flavor.id,initial.past.length-index,initial.past[index]]):draftKey(flavor.id,adding)
  const restored=drafts.get(key)
  const entry=restored?.base||(archived?{...initial.past[index],tried:true}:initial)
  const today=localDay()
  const baseline=adding?{rating:0,body:'',notes:[],tastedOn:today}:entry.tried?entry:{...entry,tastedOn:today}
  const fields=restored?.fields||baseline
  const available=[...new Set([...notesOf(flavor),...entry.notes,...fields.notes])]
  const selected=new Set(fields.notes)
  panel(archived?'Запись дневника':adding?'Новое впечатление':'Моё впечатление',`<form id="tasting">
    <div class="sheet-body">
      <p class="tasting-title">${esc(flavor.brand)} · ${esc(flavor.name)}</p>
      ${adding?'<p class="hint">Прошлая запись останется в дневнике. В профиле будет учитываться новая.</p>':''}
      ${archived?'<p class="hint">Вы редактируете прошлую запись. Оценка в профиле останется прежней.</p>':''}
      ${restored?'<p role="status" class="hint">Черновик восстановлен. «Отмена» удалит его.</p>':''}
      <label class="tasting-day">Дата впечатления
        <input type="date" name="tastedOn" class="field" max="${today}" value="${esc(fields.tastedOn)}"></label>
      <fieldset><legend>Ваша оценка</legend>
        <div class="stars">${[1,2,3,4,5].map(n=>`<label>
          <input type="radio" name="rating" value="${n}" aria-label="${n} из 5" ${fields.rating===n?'checked':''}>
          ${icon('star',36,true)}</label>`).join('')}</div>
        <div class="rating-caption"><span id="level" aria-live="polite"></span>
          <button type="button" class="link" id="unrate">Снять оценку</button></div>
      </fieldset>
      <fieldset><legend>Какие ноты вы заметили?</legend>
        <div class="row-tags" id="note-votes"></div>
        <div class="add-note"><input class="field" id="extra" aria-label="Своя нота" maxlength="60" placeholder="Своя нота">
          <button type="button" class="round" id="add-note" aria-label="Добавить ноту">${icon('plus')}</button></div>
        <div role="status" id="note-error"></div>
      </fieldset>
      <label class="note-label" for="tasting-body">Личная заметка</label>
      <textarea class="field" maxlength="1000" name="body" id="tasting-body" rows="3" placeholder="Что запомнилось?">${esc(fields.body)}</textarea>
      <p class="hint">Сохранится на этой полке в текущем браузере. Публикация отзывов выполняется отдельно.</p>
      <div class="conflict" role="alert" hidden>
        <strong>${archived?'Запись дневника изменилась в другой вкладке':'Впечатление изменено в другой вкладке'}</strong>
        <p>${archived?'Правки не сохранены. Скопируйте нужный текст перед закрытием и проверьте дневник.':''}</p>
        ${archived?'':'<button class="btn" type="button" id="keep-mine">Сохранить моё</button>'}
        <button class="btn" type="button" id="reload-entry">${archived?'К дневнику':'Загрузить новое'}</button>
      </div>
    </div>
    <footer class="sheet-foot">
      <button class="btn text" type="button" data-dismiss>Отмена</button>
      <button class="btn primary" type="submit">Сохранить</button>
    </footer></form>`,'tasting-sheet')
  const form=modal.querySelector('form')
  const extra=form.querySelector('#extra')
  extra.value=restored?.extra||''
  function values(){
    return {rating:Number(form.elements.rating.value),body:form.elements.body.value,notes:[...selected],tastedOn:form.elements.tastedOn.value}
  }
  function rememberDraft(){
    const fields=values()
    if(extra.value || opinionKeys.some(k=>differs(baseline,fields,k))){
      drafts.set(key,{base:entry,fields,extra:extra.value})
    } else drafts.delete(key)
  }
  form.oninput=rememberDraft
  form.querySelector('[data-dismiss]').onclick=()=>drafts.delete(key)
  const status=form.querySelector('#note-error')
  const votes=form.querySelector('#note-votes')
  const captions=['Без оценки','Совсем не моё','Не понравилось','Нормально','Понравилось','Отлично']
  function stars() {
    const current=Number(form.elements.rating.value)
    form.querySelectorAll('.stars label').forEach((el,i)=>el.classList.toggle('filled',i<current))
    form.querySelector('#level').textContent=captions[current]
    form.querySelector('#unrate').hidden=!current
  }
  function refresh(){
    votes.innerHTML=available.map((n,i)=>`<button type="button" class="chip" data-vote="${i}" aria-pressed="${selected.has(n)}">${esc(n)}</button>`).join('')
  }
  function choose(name){
    if (selected.size>=12 && !selected.has(name)) {
      status.textContent='Можно отметить до 12 нот.'
      return false
    }
    status.textContent=''
    selected.add(name)
    return true
  }
  function add(){
    const value=extra.value.trim().replace(/\s+/g,' ')
    if(!value) return true
    const name=available.find(v=>v.toLowerCase()===value.toLowerCase())||value
    if(!choose(name)) return false
    if(!available.includes(name)) available.push(name)
    extra.value=''
    refresh()
    rememberDraft()
    return true
  }
  form.onchange=stars
  form.querySelector('#unrate').onclick=()=>{
    form.elements.rating.forEach(radio=>radio.checked=false)
    stars()
    rememberDraft()
  }
  votes.onclick=e=>{
    const button=e.target.closest('[data-vote]')
    if(!button) return
    const name=available[button.dataset.vote]
    status.textContent=''
    if(selected.has(name)) selected.delete(name)
    else choose(name)
    button.setAttribute('aria-pressed',selected.has(name))
    rememberDraft()
  }
  form.querySelector('#add-note').onclick=()=>{add();extra.focus()}
  extra.onkeydown=e=>{
    if(e.key==='Enter' && !e.isComposing){e.preventDefault();add()}
  }
  const conflict=form.querySelector('.conflict')
  let acknowledged
  function showConflict(){
    conflict.hidden=false
    conflict.querySelector('#reload-entry').focus()
    conflict.scrollIntoView({block:'nearest'})
  }
  function finish(patch,target){
    drafts.delete(key)
    modal.close()
    onSave(patch,target)
  }
  function submit(force=false){
    if(!form.reportValidity() || !add()) return
    const saved=latest()
    const draft=values()
    draft.body=draft.body.trim()
    if(archived){
      const update=editArchived(initial,index,saved,draft)
      if(!update) return showConflict()
      return finish(update.patch,update.index)
    }
    const fields=opinionKeys.filter(key=>differs(entry,draft,key))
    const target=adding?'separate':editTarget(entry,saved)
    const collision=adding ? !sameJournal(entry,saved) :
      target!=='current' || differs(saved,entry,'past') || fields.some(key=>differs(saved,entry,key) && differs(saved,draft,key))
    if(collision && !(force && acknowledged===JSON.stringify(saved))){
      acknowledged=JSON.stringify(saved)
      conflict.querySelector('p').textContent=typeof target==='number' ?
        'В дневнике появилась новая запись. «Сохранить моё» изменит только исходную запись. В профиле останется новая.' :
        target==='separate' ? '«Сохранить моё» добавит отдельную запись и оставит другие впечатления в дневнике.' :
          'Оставьте свои правки или замените черновик последней сохранённой версией.'
      return showConflict()
    }
    // Send only the edited fields, keeping unrelated newer edits in other tabs.
    const patch=target==='separate' ? repeat(saved,draft) :
      typeof target==='number' ? {past:saved.past.map((row,i)=>i===target?draft:row)} :
        Object.fromEntries(fields.map(k=>[k,draft[k]]))
    finish({tried:true,want:false,...patch},typeof target==='number'?target:-1)
  }
  form.onsubmit=e=>{e.preventDefault();submit()}
  if(!archived) conflict.querySelector('#keep-mine').onclick=()=>submit(true)
  conflict.querySelector('#reload-entry').onclick=()=>{
    drafts.delete(key)
    if(archived) return modal.close()
    tasting(flavor,latest(),onSave,latest)
    modal.querySelector('[name="rating"]:checked, #tasting-body').focus()
  }
  stars()
  refresh()
}

export function confirmRemoval(entry,latest,onConfirm,index=-1){
  const change=index>=0?'Из дневника исчезнет только выбранная запись.':
    entry.past?.length?'Предыдущее впечатление станет текущим и будет учитываться в профиле.':
    'Оценка, отмеченные ноты, отметка «Пробовал» и заметка исчезнут с этой полки.'
  panel('Удалить впечатление?',`<div class="sheet-body"><p>${change} Избранное и ранее отправленный отзыв сохранятся.</p></div>
    <footer class="sheet-foot"><button class="btn text" data-dismiss>Отмена</button><button class="btn danger" id="confirm-remove">Удалить</button></footer>`)
  modal.querySelector('#confirm-remove').onclick=()=>{
    const saved=latest()
    if(!sameJournal(saved,entry)){
      panel('Впечатление изменено',`<div class="sheet-body">Пока вы подтверждали удаление, в другой вкладке сохранили правки. Сначала проверьте новую версию.</div>
        <footer class="sheet-foot"><button class="btn primary" data-dismiss>Понятно</button></footer>`)
      return
    }
    modal.close()
    onConfirm(saved)
  }
}

export function transfer(flavors,shelf,onDone){
  const pack=()=>packShelf(flavors,shelf.all())
  const first=pack()
  const skipped=n=>n?'Одноимённые позиции пропущены при переносе · '+n+'. Записи на полке сохранены.':''
  panel('Перенос полки',`<div class="sheet-body transfer">
    <h3>Сохранить в файл</h3>
    <p>В файл попадут ваши отметки и весь дневник доступных вкусов, включая даты, оценки, ноты и личные заметки. Миксы можно перенести отдельно в разделе «Мои миксы». Предпочтения подбора останутся в браузере. Не отправляйте файл посторонним.</p>
    <p id="transfer-skipped" class="hint" role="status">${skipped(first.skipped)}</p>
    <button class="btn" id="download-shelf" ${first.entries.length?'':'disabled'}>${icon('download',17)} Скачать JSON</button>
    <h3>Загрузить из файла</h3>
    <p>Выберите выгрузку «Слоя» до 8 МБ. Добавим только новые позиции. Уже сохранённые впечатления останутся без изменений.</p>
    <input id="shelf-file" hidden type="file" accept=".json,application/json">
    <button class="btn" id="choose-shelf">Выбрать файл</button>
    <p id="transfer-status" role="status"></p></div>
    <footer class="sheet-foot"><button class="btn text" data-dismiss>Отмена</button>
      <button class="btn primary" id="import-shelf" hidden>Добавить</button></footer>`)
  const input=modal.querySelector('#shelf-file')
  const status=modal.querySelector('#transfer-status')
  const confirm=modal.querySelector('#import-shelf')
  let plan, sequence=0
  modal.querySelector('#download-shelf').onclick=()=>{
    const archive=pack()
    modal.querySelector('#transfer-skipped').textContent=skipped(archive.skipped)
    if(!archive.entries.length){
      status.textContent='На полке пока нет доступных вкусов.'
      return
    }
    const blob=new Blob([JSON.stringify(archive)],{type:'application/json'})
    if(blob.size>maxTransferBytes){
      status.textContent='Полка превышает лимит переноса 8 МБ.'
      return
    }
    const link=document.createElement('a')
    link.href=URL.createObjectURL(blob)
    link.download='sloy-shelf-'+new Date().toISOString().slice(0,10)+'.json'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),30000)
  }
  modal.querySelector('#choose-shelf').onclick=()=>input.click()
  input.onchange=async()=>{
    const file=input.files[0]
    if(!file) return
    input.value=''
    const pending=++sequence
    plan=null
    confirm.hidden=true
    status.textContent='Проверяем файл…'
    try {
      if(file.size>maxTransferBytes) throw Error('Размер файла превышает 8 МБ.')
      const text=await file.text()
      if(pending!==sequence || !input.isConnected) return
      plan=previewShelf(text,flavors,shelf)
      status.textContent=`Новых позиций — ${plan.additions.length}. Уже на полке — ${plan.conflicts}. Не найдены однозначно — ${plan.skipped}.`
      confirm.hidden=!plan.additions.length
      if(!confirm.hidden) confirm.focus()
    } catch (error) {
      if(pending===sequence) status.textContent=error.name==='Error'?error.message:'Не удалось прочитать файл.'
    }
    status.scrollIntoView({block:'nearest'})
  }
  confirm.onclick=()=>{
    if(!plan || !confirm.isConnected) return
    confirm.disabled=true
    const count=applyShelf(plan,shelf)
    modal.close()
    onDone(count)
  }
}

export function about({local,demo,installed}){
  panel('Об атласе',`<div class="sheet-body prose">
    <p>«Слой» помогает сравнивать вкусы кальянных табаков. Для совершеннолетних. Курение вредит здоровью.</p>
    ${demo?'<p>Это демонстрация. Названия, упаковки, описания и коды в примерах вымышлены. Для проверки сканера введите <strong>2000000000015</strong>.</p>':''}
    <h3>Как читать профиль</h3>
    <p>Аккорд описывает общее впечатление, например ягодное или кислое. Нота обозначает конкретный оттенок, например вишню. В пирамиде ноты распределены по этапам от начала до послевкусия.</p>
    <p>Длина полосы показывает редакторскую оценку выраженности аккорда по шкале от 1 до 100. Крепость указывается отдельно, от 1 до 5.</p>
    <h3>Как работает подбор</h3>
    <p>В профиле выберите аккорды и крепость. Достаточно совпадения хотя бы одного любимого аккорда. Подбор пропустит уже знакомые вкусы и все исключённые аккорды. В каталоге останутся все карточки.</p>
    <p>Сходство аккордов и нот помогает упорядочить подборку. Чем выше ваша оценка, тем сильнее вкус влияет на рекомендации. Оценки 1 и 2 в подборе не участвуют.</p>
    <p>В дневнике можно добавить несколько впечатлений об одном вкусе. Профиль учитывает последнюю добавленную запись. Если удалить её, вернётся предыдущая.</p>
    <h3>Миксы</h3>
    <p>Выберите от двух до пяти вкусов. Шкала показывает среднюю интенсивность аккорда с учётом долей. Реальное впечатление можно записать отдельно. В ссылке на микс есть только состав и доли.</p>
    <h3>Где хранятся данные</h3>
    <p>Полка, миксы, заметки и настройки доступны в этом браузере. Перед очисткой данных сайта сохраните полку через «Перенос полки» в профиле. Для личных рецептов выберите «Перенос миксов» в разделе «Мои миксы». Предпочтения не входят в файл полки или миксов. У сканера отдельная история, её можно отключить.</p>
    <p>${local?'Отзывы появятся у других посетителей этого каталога после отправки и модерации. Право на изменение связано с сессией браузера.':'В автономном каталоге нет общего рейтинга и отправки отзывов.'}</p>
    ${installed?'':'<h3>Установка</h3><p>Откройте веб-версию в браузере. Если установка доступна, выберите «Установить приложение» в меню браузера или «Поделиться» → «На экран Домой».</p>'}
    </div><footer class="sheet-foot"><button class="btn primary" data-dismiss>Понятно</button></footer>`)
}

export function share(flavors,platform){
  const url=platform.shareLink(flavors.map(f=>f.id))
  const title=flavors.map(f=>f.name).join(' и ')
  const label=flavors.length===2?'Ссылка на сравнение':'Ссылка на вкус'
  return shareAddress(url,title,label,platform)
}

export function sharePyramid(selection,platform){
  if(!Object.keys(selection).length) return
  const title='Пирамида вкуса · '+Object.keys(stages).map(k=>selection[k]).filter(Boolean).join(' → ')
  return shareAddress(platform.sharePyramid(selection),title,'Ссылка на подбор',platform)
}

export function shareMix(token,platform){
  return shareAddress(platform.shareMix(token),'Состав микса · Слой','Ссылка на микс',platform)
}

async function shareAddress(url,title,label,platform){
  const telegram=platform.canSend(url)
  if(!telegram && navigator.share){
    try { await navigator.share({title,url:url.href}); return }
    catch(error){ if(error.name==='AbortError') return }
  }
  panel(label,`<div class="sheet-body">
    <input class="field" id="address" aria-label="${label}" readonly value="${esc(url.href)}">
    <p class="hint" role="status">${url.hostname==='127.0.0.1'||url.hostname==='localhost'?'Эта ссылка открывается только на этом компьютере.':'Личные оценки и заметки в ссылку не входят.'}</p>
    ${telegram?'<button class="btn" id="telegram-share">Поделиться в Telegram</button>':''}
    </div><footer class="sheet-foot"><button class="btn primary" id="copy-address">Скопировать</button></footer>`)
  if(telegram) modal.querySelector('#telegram-share').onclick=()=>{
    if(!platform.shareOnTelegram(url)) modal.querySelector('.hint').textContent='Выбор чата недоступен. Скопируйте ссылку.'
  }
  modal.querySelector('#copy-address').onclick=async e=>{
    const field=modal.querySelector('#address')
    field.focus()
    field.select()
    try { await navigator.clipboard.writeText(field.value); e.target.textContent='Скопировано' }
    catch { e.target.textContent='Скопируйте выделенную ссылку' }
  }
}
