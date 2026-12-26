import {esc,icon,plurals} from './ui.mjs'
import {fold} from './taste.mjs'
import {pairSuggestions,removePart} from './mix-model.mjs'
import {flavorMatches,pickRow} from './mix-view.mjs'
import {panel} from './panels.mjs'
import {packMixes,previewMixes,maxMixBytes} from './mix-transfer.mjs'

export function choosePart({flavors,parts,shelf,replace,onPick}){
  const remaining=replace==null?parts:removePart(parts,parts[replace].id)
  const options=flavors.filter(f=>!parts.some(p=>p.id===f.id))
  const modes=remaining.length?{common:'Общее',contrast:'Контраст',all:'Все'}:{all:'Все'}
  const descriptions={
    common:'Одинаковые ноты или аккорды с выбранными вкусами.',
    contrast:'Новый аккорд с интенсивностью от 75 из 100.',
    all:'Можно искать по вкусу, бренду, аккорду или ноте.'
  }
  const groups={all:options.map(flavor=>({flavor}))}
  const entries=shelf.all()
  const modal=panel(replace==null?'Добавить вкус':'Заменить вкус',`<div class="sheet-body">
    <label class="mix-find">${icon('search',18)}<input type="search" aria-label="Поиск ингредиента" autocomplete="off" placeholder="Вкус, бренд или нота" maxlength="128"></label>
    <div class="mix-sources">${remaining.length?`<div class="segment">${Object.entries(modes).map(([id,label])=>
      `<button type="button" data-mode="${id}">${label}</button>`).join('')}</div>`:''}
      <label class="mix-only"><input type="checkbox"> С моей полки</label>
    </div>
    <div class="hint" role="status"></div><div class="mix-results"></div>
  </div>`,'mix-picker')
  const body=modal.querySelector('.sheet-body')
  const find=body.querySelector('input[type=search]'),only=body.querySelector('input[type=checkbox]')
  const results=body.querySelector('.mix-results')
  const rows=mode=>groups[mode]??=pairSuggestions(remaining,flavors,mode)
    .filter(({flavor})=>!parts.some(p=>p.id===flavor.id))
  let mode=remaining.length && rows('common').length?'common':'all'
  let limit=30
  function update(more=false){
    for(const b of body.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed',String(b.dataset.mode===mode))
    const words=fold(find.value).split(/\s+/).filter(Boolean)
    const selection=rows(mode).filter(({flavor:f})=>{
      if(only.checked && !Object.hasOwn(entries,f.id)) return false
      if(!words.length) return true
      const haystack=fold(flavorMatches(f))
      return words.every(w=>haystack.includes(w))
    })
    body.querySelector('.hint').textContent=descriptions[mode]+' Найдено · '+selection.length
    results.innerHTML=selection.slice(0,limit).map(({flavor,reason})=>pickRow(flavor,reason)).join('')+
      (selection.length>limit?'<button class="btn more" data-next>Ещё вкусы</button>':'')
    if(!selection.length){
      results.innerHTML=`<p>${only.checked?'Среди вкусов на полке нет совпадений.':'Подходящих вкусов нет.'}</p>
        <button class="link" data-reset>Показать все вкусы</button>`
    }
    if(more)results.querySelectorAll('[data-pick]')[limit-30]?.focus()
    else body.scrollTop=0
  }
  find.oninput=()=>{
    if(find.value.trim()) mode='all'
    limit=30;update()
  }
  find.onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing){e.preventDefault();results.querySelector('[data-pick]')?.focus()}
  }
  only.onchange=()=>{limit=30;update()}
  body.onclick=e=>{
    const button=e.target.closest('button')
    if(!button) return
    const {mode:next,pick}=button.dataset
    if(pick){
      if(!options.some(f=>f.id===pick)) return
      modal.close()
      return onPick(pick)
    }
    if(button.hasAttribute('data-next')) {limit+=30;return update(true)}
    if(next) mode=next
    else if(button.hasAttribute('data-reset')){find.value='';only.checked=false;mode='all';find.focus()}
    limit=30;update()
  }
  update()
}

export function confirmMix({title,explain,action,onAccept,cancel='Отмена',onCancel}){
  const modal=panel(title,`<div class="sheet-body"><p>${esc(explain)}</p></div>
    <footer class="sheet-foot"><button class="btn" data-cancel>${esc(cancel)}</button>
    <button class="btn danger" data-accept>${esc(action)}</button></footer>`,'mix-confirm')
  modal.querySelector('[data-accept]').onclick=()=>{modal.close();onAccept()}
  modal.querySelector('[data-cancel]').onclick=()=>{modal.close();onCancel?.()}
}

const pendingEdits=new WeakMap()

export function savePanel(draft,{fallback,onSave,persistent}){
  const prior=pendingEdits.get(draft)
  const modal=panel(draft.base?'Изменить микс':'Сохранить микс',`<form autocomplete="off">
    <div class="sheet-body">
      <label class="mix-label">Название<input id="mix-title" aria-label="Название" required maxlength="64" class="field" placeholder="Мой микс"
         value="${esc(prior?.title??(draft.title||fallback))}"></label>
      <fieldset><legend>Моя оценка</legend>
        <div class="mix-stars">${[1,2,3,4,5].map(n=>`<button type="button" data-rate="${n}" aria-label="${n} ${plurals(n,'звезда','звезды','звёзд')}"></button>`).join('')}
        <button class="link" type="button" data-rate="0">Сбросить</button></div>
      </fieldset>
      <label class="mix-label">Личная заметка<textarea class="field" aria-label="Личная заметка" maxlength="1000" placeholder="Что почувствовали в начале и в конце?" rows="3"></textarea></label>
      <p class="hint">${persistent?'Только в этом браузере. В ссылку попадут лишь вкусы и доли.':'Хранилище недоступно. Запись останется только до закрытия вкладки.'}</p>
      <p role="alert"></p>
    </div><div class="sheet-foot"><button type="button" class="btn" data-cancel>Отмена</button>
    <button type="submit" class="btn primary">Сохранить</button></div>
  </form>`,'mix-save')
  const title=modal.querySelector('#mix-title'),note=modal.querySelector('textarea')
  const form=modal.querySelector('form')
  let rating=prior?.rating??draft.rating??0,copy=false
  note.value=prior?.note??draft.note??''
  function remember(){pendingEdits.set(draft,{title:title.value,note:note.value,rating})}
  form.oninput=remember
  form.querySelector('[data-cancel]').onclick=()=>{pendingEdits.delete(draft);modal.close()}
  function paint(){
    for(const b of form.querySelectorAll('[data-rate]')){
      const n=Number(b.dataset.rate)
      if(!n){b.hidden=!rating;continue}
      b.innerHTML=icon('star',25,n<=rating)
      b.classList.toggle('filled',n<=rating)
      b.setAttribute('aria-pressed',String(n===rating))
    }
  }
  form.querySelector('.mix-stars').onclick=e=>{
    const b=e.target.closest('[data-rate]')
    if(!b)return
    rating=Number(b.dataset.rate)
    remember()
    paint()
  }
  paint()
  title.oninput=()=>title.setCustomValidity('')
  form.onsubmit=e=>{
    e.preventDefault()
    if(!title.value.trim()){title.setCustomValidity('Введите название микса.');title.reportValidity();return}
    const result=onSave({title:title.value.trim(),parts:draft.parts,note:note.value.trim(),rating},copy)
    if(result.ok){pendingEdits.delete(draft);modal.close();return}
    const error=form.querySelector('[role=alert]')
    if(result.error==='conflict'){
      copy=true
      error.textContent='В другой вкладке этот микс изменили или удалили. Чтобы сохранить свою версию отдельно, создайте копию.'
      form.querySelector('button[type=submit]').textContent='Создать копию'
    }else error.textContent='Проверьте название, вкусы и доли.'
    error.scrollIntoView({block:'nearest'})
  }
}

export function transferMixes(flavors,book,onDone){
  const archive=()=>packMixes(flavors,book.all())
  const initial=archive()
  const summary=file=>'В копии миксов · '+file.entries.length+(file.skipped?' · пропущено '+file.skipped+' из-за ограничений файла или неоднозначных вкусов.':'')
  const modal=panel('Перенос миксов',`<div class="sheet-body transfer">
    <h3>Сохранить на устройстве</h3>
    <p>В файл попадут составы, названия, оценки и личные заметки. Храните копию у себя. Чтобы отправить только состав, откройте микс и нажмите «Поделиться».</p>
    <p class="hint" data-total>${summary(initial)}</p>
    <button class="btn" data-download ${initial.entries.length?'':'disabled'}>${icon('download',17)} Скачать JSON</button>
    <h3>Загрузить из файла</h3>
    <p>До 500 миксов и 4 МБ. Совпадения проверяются по бренду, линейке и названию каждого вкуса. Уже сохранённые версии останутся на месте.</p>
    <input type="file" accept=".json,application/json" hidden>
    <button class="btn" data-open>Выбрать файл</button>
    <p role="status"></p></div>
    <footer class="sheet-foot"><button class="btn" data-dismiss>Отмена</button>
      <button class="btn primary" data-apply hidden>Добавить</button></footer>`,'mix-transfer-panel')
  const input=modal.querySelector('input'),status=modal.querySelector('[role=status]')
  const confirm=modal.querySelector('[data-apply]')
  let plan,seq=0,raw=''
  modal.querySelector('[data-download]').onclick=()=>{
    const file=archive()
    modal.querySelector('[data-total]').textContent=summary(file)
    if(!file.entries.length)return
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([JSON.stringify(file)],{type:'application/json'}))
    link.download='sloy-mixes-'+new Date().toISOString().slice(0,10)+'.json'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),30000)
  }
  modal.querySelector('[data-open]').onclick=()=>input.click()
  function review(next,prefix=''){
    plan=next
    status.textContent=prefix+`Новых миксов — ${plan.additions.length}. Повторов — ${plan.conflicts}. Пропущено из-за отсутствующих или одноимённых вкусов — ${plan.skipped}.`
    confirm.hidden=!plan.additions.length
    if(!confirm.hidden)confirm.focus()
    status.scrollIntoView({block:'nearest'})
  }
  input.onchange=async()=>{
    const file=input.files[0]
    if(!file)return
    const pending=++seq
    input.value=''
    confirm.hidden=true
    plan=null
    raw=''
    status.textContent='Проверяем файл…'
    try{
      if(file.size>maxMixBytes)throw Error('Размер файла превышает 4 МБ.')
      const text=await file.text()
      if(pending!==seq||!modal.open||!input.isConnected)return
      raw=text
      review(previewMixes(raw,flavors,book.all()))
    }catch(error){
      if(pending!==seq||!modal.open||!input.isConnected)return
      status.textContent=error.name==='Error'?error.message:'Не удалось прочитать файл JSON.'
      status.scrollIntoView({block:'nearest'})
    }
  }
  confirm.onclick=()=>{
    if(!plan||confirm.disabled||!modal.open||!confirm.isConnected)return
    // Re-check the preview so a change in a second tab cannot silently expand the import.
    const current=previewMixes(raw,flavors,book.all())
    if(JSON.stringify(plan)!==JSON.stringify(current)){
      return review(current,'Книга изменилась. Проверьте новый список. ')
    }
    confirm.disabled=true
    const added=book.appendAll(plan.additions)
    if(!added.length){
      confirm.disabled=false
      return review(current,'Не удалось добавить записи. Проверьте составы. ')
    }
    modal.close()
    onDone(added.length,added.filter(entry=>book.temporary(entry.id)).length)
  }
}
