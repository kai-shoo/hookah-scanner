import {fold} from './taste.mjs'
import {validDay} from './journal.mjs'
import {art,empty,esc,icon,palette,plurals} from './ui.mjs'

const months = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь']
const day = new Intl.DateTimeFormat('ru',{day:'numeric',month:'long',timeZone:'UTC'})
const count = n=>n+' '+plurals(n,'запись','записи','записей')

export function timeline(flavors,entries,query=''){
  const words = fold(query).split(/\s+/).filter(Boolean)
  const rows = []
  for(const flavor of flavors){
    const entry = entries[flavor.id]
    if(!entry?.tried) continue
    const history = entry.past ?? []
    for(let index=-1;index<history.length;index++){
      const record = index===-1 ? entry : history[index]
      const body = record.body?.slice(0,1000) ?? ''
      const notes = record.notes ?? []
      if(words.length){
        const text = fold([flavor.name,flavor.brand,body,...notes].join(' '))
        if(!words.every(word=>text.includes(word))) continue
      }
      // A shelf edit (updatedAt) cannot date an old tasting.
      const tastedOn = validDay(record.tastedOn) ? record.tastedOn : ''
      const rating = Number.isInteger(record.rating) && record.rating>=1 && record.rating<=5 ? record.rating : 0
      rows.push({flavor,entry,index,body,notes,rating,tastedOn})
    }
  }
  // ISO calendar dates sort lexically. A stable sort preserves newest-first ties.
  return rows.sort((a,b)=>a.tastedOn===b.tastedOn ? 0 : a.tastedOn>b.tastedOn ? -1 : 1)
}

function tasting({flavor:f,entry,index,body,notes,rating,tastedOn},i,editable){
  const date = tastedOn ? `<time datetime="${tastedOn}">${day.format(new Date(tastedOn))}</time>` : ''
  const description = `log-name-${i} log-meta-${i}`
  return `<li class="log-row" data-flavor="${esc(f.id)}" data-index="${index}" style="--wash:${palette(f)}">
    <article aria-labelledby="log-name-${i}">
      <a class="log-flavor" href="#flavor/${esc(f.id)}" aria-label="${esc(f.brand)} · ${esc(f.name)}">
        <span class="card-art">${art(f)}</span>
        <div><bdi class="maker">${esc(f.brand)}</bdi><h3 id="log-name-${i}" dir="auto">${esc(f.name)}</h3></div>
        ${icon('next',16)}
      </a>
      <div class="log-meta" id="log-meta-${i}">
        ${date}
        ${rating?`<span>Моя оценка <span class="star mine">${icon('star',15,true)} ${rating}</span></span>`:'Без оценки'}
        ${index===-1&&entry.past?.length?'<small class="log-profile">В профиле</small>':''}
      </div>
      ${body?`<p class="private-text" dir="auto">${esc(body)}</p>`:''}
      ${notes.length?`<div class="row-tags">${notes.map(n=>`<bdi class="chip">${esc(n)}</bdi>`).join('')}</div>`:''}
      <div class="log-actions">
        ${editable?`<button type="button" class="log-edit" aria-label="Изменить запись" title="Изменить запись"
          aria-describedby="${description}">${icon('edit',18)}</button>`:''}
        <button type="button" class="log-remove" aria-label="Удалить запись" title="Удалить запись"
          aria-describedby="${description}">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 6h18M9 6V3h6v3m-10 0 1 14q0 1 1 1h10q1 0 1-1l1-14M10 10v7m4-7v7"/>
          </svg>
        </button>
      </div>
    </article>
  </li>`
}

function sections(rows,editable){
  const groups = new Map()
  rows.forEach((row,i)=>{
    const month = row.tastedOn.slice(0,7)
    if(!groups.has(month)) groups.set(month,[])
    groups.get(month).push(tasting(row,i,editable))
  })
  return [...groups].map(([month,items])=>{
    const [year,m] = month.split('-')
    const title = month?`${months[Number(m)-1]} <span>${year}</span>`:'Без даты'
    return `<section class="log-month"><h2>${title}</h2><ol role="list">${items.join('')}</ol></section>`
  }).join('')
}

export function logbook(flavors,entries,{onBack,onEdit,onRemove,query='',onQuery}){
  const root = document.createElement('section')
  root.className = 'logbook'
  const rows = timeline(flavors,entries,query)
  const editable = typeof onEdit==='function'
  const filtering = !!fold(query)
  const reset = `<button type="button" class="btn log-reset">${icon('close',16)} Сбросить поиск</button>`
  root.innerHTML = `<div class="detail-tools">
    <button type="button" class="link log-back">${icon('back',19)} Назад</button>
    ${rows.length||filtering?`<a class="link" href="#catalog">Каталог ${icon('arrow',16)}</a>`:''}
  </div>
  <div class="page-head"><h1>Дневник</h1><span class="sub-count" role="status">${count(rows.length)}</span>
    ${filtering&&rows.length?reset:''}</div>
  ${rows.length?sections(rows,editable):filtering?
    empty('Совпадений нет','Попробуйте другое название, бренд, ноту или слово из заметки.',reset):
    empty('Здесь будут ваши впечатления','Откройте вкус в каталоге и отметьте, что пробовали его.',
      `<a class="btn primary" href="#catalog">В каталог ${icon('arrow',18)}</a>`)}`
  root.querySelector('.log-back').onclick = ()=>onBack()
  if(filtering) root.querySelector('.log-reset').onclick = ()=>onQuery('')
  root.querySelectorAll('.log-actions').forEach((actions,i)=>{
    const {flavor,index,entry} = rows[i]
    if(editable) actions.querySelector('.log-edit').onclick = ()=>onEdit(flavor,index,entry)
    actions.querySelector('.log-remove').onclick = ()=>onRemove(flavor,index,entry)
  })
  return root
}
