import {countLabel,esc,icon,tone} from './ui.mjs'
import {fold} from './taste.mjs'

export function choices(accords,initial,{onSave,onCancel,count}){
  const form = document.createElement('form')
  form.id = 'preferences-form'
  const field = (key,title,hint)=>`<fieldset aria-describedby="hint-${key}">
    <legend>${title}</legend>
    <p class="hint" id="hint-${key}">${hint}</p>
    <div class="row-tags">${accords.map(({name,color})=>`
      <button type="button" class="chip" data-pref="${key}" data-value="${esc(name)}" aria-pressed="${initial[key].includes(name)}">
        <i style="--dye:${tone(color)}"></i>${icon(key==='like'?'check':'minus',12)}<bdi>${esc(name)}</bdi>
      </button>`).join('')}</div>
  </fieldset>`
  form.innerHTML = `<div class="sheet-body">
    <p class="hint">Подберём вкусы, которые вы ещё не пробовали. Без ограничений рекомендуем по вашим оценкам.</p>
    ${accords.length ? field('like','Интересуют','Нужен хотя бы один из этих аккордов.')
      + field('avoid','Исключить','Пропустим вкусы с любым из этих аккордов.') : ''}
    <fieldset aria-describedby="hint-strengths">
      <legend>Крепость</legend>
      <p class="hint" id="hint-strengths">Можно выбрать несколько уровней. По умолчанию подходит любая крепость.</p>
      <div class="strengths">${[1,2,3,4,5].map(level=>`
        <button type="button" class="chip" data-pref="strengths" data-value="${level}" aria-pressed="${initial.strengths.includes(level)}">${level}</button>`).join('')}
      </div>
      <div class="range-ends"><span>Лёгкая</span><span>Крепкая</span></div>
    </fieldset>
    <p class="hint">Настройки останутся в этом браузере и не изменят поиск по каталогу.</p>
  </div>
  <footer class="sheet-foot">
    <div class="pref-summary">
      <p id="preferences-count" role="status" aria-atomic="true"></p>
      <button type="button" class="link">Сбросить</button>
    </div>
    <p class="conflict" role="alert" tabindex="-1" hidden>
      <strong>Предпочтения изменены в другой вкладке.</strong> «Заменить» сохранит ваш выбор поверх новых настроек.
    </p>
    <button class="btn danger" type="button" hidden>Заменить</button>
    <button class="btn text" type="button">Отмена</button>
    <button class="btn primary" type="submit">Сохранить</button>
  </footer>`

  const summary = form.querySelector('.pref-summary')
  const status = form.querySelector('[role=status]')
  const conflict = form.querySelector('.conflict')
  const replace = form.querySelector('.danger')
  const save = form.querySelector('[type=submit]')
  const buttons = [...form.querySelectorAll('[data-pref]')]
  function values(){
    const next = {like:[],avoid:[],strengths:[]}
    for(const button of buttons){
      if(button.getAttribute('aria-pressed')!=='true') continue
      const {pref,value} = button.dataset
      next[pref].push(pref==='strengths'?Number(value):value)
    }
    return next
  }
  function warn(show){
    conflict.hidden = replace.hidden = !show
    summary.hidden = save.hidden = show
    if(show) conflict.focus()
  }
  function refresh(){
    warn(false)
    const next = values()
    const matches = count(next)
    const limited = Object.values(next).some(group=>group.length)
    status.textContent = (limited?'В подборке':'Без ограничений')+' · '+countLabel(matches)
    if(!matches && limited) status.textContent += '. «Сбросить» снимет ограничения.'
  }
  for(const button of buttons) button.onclick=()=>{
    const active = button.getAttribute('aria-pressed')==='true'
    const {pref,value} = button.dataset
    if(!active && pref!=='strengths'){
      const other = pref==='like'?'avoid':'like'
      const name = fold(value)
      for(const b of buttons){
        if(b.dataset.pref===other && fold(b.dataset.value)===name) b.setAttribute('aria-pressed','false')
      }
    }
    button.setAttribute('aria-pressed',!active)
    refresh()
  }
  summary.querySelector('button').onclick=()=>{
    for(const button of buttons) button.setAttribute('aria-pressed','false')
    refresh()
  }
  form.querySelector('.text').onclick=()=>onCancel()
  form.onsubmit=event=>{
    event.preventDefault()
    if(conflict.hidden && onSave(values())===false) warn(true)
  }
  replace.onclick=()=>{
    if(!conflict.hidden && onSave(values(),true)===false) warn(true)
  }
  refresh()
  return form
}
