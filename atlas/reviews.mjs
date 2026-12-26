const statusText = {pending:'На модерации', published:'Опубликован', rejected:'Отклонён'}
const plurals = new Intl.PluralRules('ru')
const noun = count => ({one:'отзыв', few:'отзыва'})[plurals.select(count)] || 'отзывов'
const scores = new Intl.NumberFormat('ru', {minimumFractionDigits:1, maximumFractionDigits:1})
const dates = new Intl.DateTimeFormat('ru', {dateStyle:'medium'})

function el(tag, name, ...children){
  const node = document.createElement(tag)
  if(name) node.className = 'community-'+name
  node.append(...children)
  return node
}

function button(label, click, variant=''){
  const node = el('button','button',label)
  node.type = 'button'
  if(variant) node.classList.add('community-'+variant)
  node.onclick = click
  return node
}

function text(value){
  const node = el('bdi','text',value)
  node.dir = 'auto'
  return node
}

function review({nickname,body,notes,rating,date}){
  const byline = el('div','row',el('strong','author',text(nickname)),el('span','score','★ '+rating+' из 5'))
  const article = el('article','review',byline)
  if(date && Number.isFinite(Date.parse(date))){
    const time = el('time','muted',dates.format(new Date(date)))
    time.dateTime = date
    byline.append(time)
  }
  if(body) article.append(el('p','body',text(body)))
  if(notes?.length) article.append(el('ul','notes',...notes.map(name=>el('li','tag',text(name)))))
  return article
}

function communityNotes({noteVotes, count}){
  const {voters, top} = noteVotes || {}
  if(!Number.isInteger(voters) || voters<1 || voters>count || !Array.isArray(top)) return
  const list = el('ul','votes')
  list.setAttribute('aria-label','Ноты в опубликованных отзывах')
  for(const item of top.slice(0,6)){
    if(typeof item?.name!=='string' || !Number.isInteger(item.count) || item.count<1 || item.count>voters) continue
    const row = el('li','vote',text(item.name),el('span','vote-count',item.count+' из '+voters))
    row.style.setProperty('--vote-share',100*item.count/voters+'%')
    list.append(row)
  }
  if(!list.childElementCount) return
  const unit = ({one:'участник',few:'участника'})[plurals.select(voters)] || 'участников'
  return el('div','report',el('div','row',el('h3','title','Что чувствуют другие'),
    el('span','muted',voters+' '+unit)),list)
}

function validPage(data){
  const validReview = item=>item && typeof item.nickname==='string' && typeof item.body==='string' &&
    Number.isInteger(item.rating) && item.rating>=1 && item.rating<=5 &&
    Array.isArray(item.notes) && item.notes.every(note=>typeof note==='string')
  return data && typeof data.csrf==='string' && data.csrf &&
    Number.isInteger(data.count) && data.count>=0 &&
    (data.count===0 ? data.average===null : Number.isFinite(data.average)) &&
    Array.isArray(data.reviews) && data.reviews.every(validReview) &&
    (data.mine===null || validReview(data.mine) && Object.hasOwn(statusText,data.mine.status) &&
      typeof data.mine.version==='string' && /^[A-Za-z0-9_-]{1,128}$/.test(data.mine.version))
}

function editor(flavor, getEntry, draft, copy, preview, close){
  const form = el('form','editor')
  form.autocomplete = 'off'
  const title = el('h3','title','Ваш отзыв')
  const available=e=>e?.rating || e?.body || e?.notes?.length
  if(available(getEntry())){
    const fill = button('Перенести с полки',()=>{
      const entry=getEntry()
      if(!available(entry)){
        warning.textContent='Впечатления на полке уже нет. Черновик отзыва не изменён.'
        fill.disabled=true
        return
      }
      const fields = new FormData(form)
      copy({nickname:nickname.value, rating:entry.rating || Number(fields.get('rating')),
        body:entry.body || body.value, notes:entry.notes?.length ? entry.notes : fields.getAll('notes')})
    })
    form.append(el('div','row',title,fill),el('p','muted','С полки можно перенести оценку, заметку и ноты. Перед отправкой всё можно изменить.'))
  } else form.append(title)

  const stars = el('fieldset','options',el('legend','label','Оценка'))
  stars.classList.add('community-stars')
  for(let n=1;n<=5;n++){
    const radio = el('input')
    Object.assign(radio,{type:'radio',name:'rating',value:n,required:true,checked:n===draft.rating})
    radio.setAttribute('aria-label',n+' из 5')
    stars.append(el('label','option',radio,el('span','pill','★ '+n)))
  }
  form.append(stars)

  const current = new Set(draft.notes || [])
  const names = new Set([...Object.values(flavor.notes || {}).flat(),...current])
  if(names.size){
    const notes = el('fieldset','options',el('legend','label','Какие ноты вы заметили?'))
    for(const name of names){
      const check = el('input')
      Object.assign(check,{type:'checkbox',name:'notes',value:name,checked:current.has(name)})
      notes.append(el('label','option',check,el('span','pill',text(name))))
    }
    form.append(notes)
  }

  const nickname = el('input','input')
  Object.assign(nickname,{name:'nickname',maxLength:32,placeholder:'Гость',value:draft.nickname || ''})
  const body = el('textarea','input')
  Object.assign(body,{name:'body',rows:4,maxLength:1000,placeholder:'Чем запомнился вкус?',value:draft.body || ''})
  const warning = el('p','warning')
  warning.role = 'alert'
  const next = button('Предпросмотр',null,'primary')
  next.type = 'submit'
  form.append(el('label','label','Псевдоним',nickname),el('label','label','Впечатление',body),
    el('p','muted','Не указывайте контакты или личные данные.'),warning,
    el('div','row',next,button('Отмена',close)))
  form.onsubmit = event=>{
    event.preventDefault()
    const fields = new FormData(form)
    const notes = fields.getAll('notes')
    if(notes.length>12){
      warning.textContent = 'Выберите до 12 нот.'
    } else if(body.value.trim().length>1000){
      warning.textContent = 'Сократите текст до 1000 символов.'
      body.focus()
    } else {
      preview({rating:Number(fields.get('rating')), nickname:nickname.value.trim().replace(/\s+/g,' ') || 'Гость',
        body:body.value.trim(), notes})
    }
  }
  return form
}

// This section is mounted only on a local Rails card. Reading a private shelf
// entry never sends it to the server. Only a separate, previewed draft can leave.
export function mountReviews(container,{flavor,entry,getEntry=()=>entry,onRatings}){
  const host = el('div','section')
  container.replaceChildren(host)
  const active = ()=>host.isConnected && host.parentNode===container
  let data, draft, mode='view', busy=false

  function go(next, value){
    mode = next
    draft = value
    render('',true)
  }

  async function request(method='GET', page=1){
    if(!active() || busy) return
    busy = true
    host.setAttribute('aria-busy','true')
    for(const control of host.querySelectorAll('button')) control.disabled = true
    const initial = !data
    const controller = new AbortController()
    const timer = setTimeout(()=>controller.abort(),15000)
    let message = '', refresh = false
    try {
      const url = new URL('/atlas/reviews',location.origin)
      const options = {method,cache:'no-store',mode:'same-origin',signal:controller.signal,headers:{Accept:'application/json'}}
      if(method!=='GET'){
        options.headers['X-CSRF-Token'] = data.csrf
        if(data.mine) options.headers['X-Review-Version'] = data.mine.version
      }
      if(method==='PUT'){
        options.headers['Content-Type'] = 'application/json'
        options.body = JSON.stringify({flavor:flavor.id,...draft})
      } else {
        url.searchParams.set('flavor',flavor.id)
        if(page>1) url.searchParams.set('page',page)
      }
      const response = await fetch(url,options)
      const result = await response.json()
      if(!active()) return
      if(response.status===409 && method!=='GET'){
        // Only refresh the page of reviews. A new write needs a new decision.
        mode = 'conflict'
        refresh = true
      } else if(!response.ok){
        message = typeof result.error==='string' ? result.error : 'Не удалось выполнить запрос.'
      } else if(!validPage(result)){
        message = 'Не удалось прочитать отзывы.'
      } else {
        if(method!=='GET'){
          mode = 'view'
          draft = null
        } else if(mode!=='view' && data.mine?.version!==result.mine?.version){
          // A manual refresh after a network error can also reveal a new edit.
          mode = 'conflict'
        }
        data = result
      }
    } catch {
      message = method==='GET' ? 'Пока не удалось загрузить отзывы.' : 'Сервер не подтвердил изменение. Проверьте статус отзыва.'
    } finally {
      clearTimeout(timer)
      busy = false
      host.removeAttribute('aria-busy')
    }
    if(!active()) return
    if(refresh) return request()
    render(message,!initial)
    if(!message) onRatings?.({count:data.count,average:data.average})
  }

  function render(error='', focus=false){
    host.toggleAttribute('data-review-draft',mode!=='view')
    const title = el('h2','heading','Отзывы')
    title.tabIndex = -1
    const top = el('div','row',title)
    host.replaceChildren(top)
    if(data?.count){
      top.append(el('span','score','★ '+scores.format(data.average)),
        el('span','muted',data.count+' '+noun(data.count)))
    }
    if(error){
      const warning = el('p','warning',error)
      warning.role = 'alert'
      host.append(el('div','row',warning,button(data?'Обновить отзывы':'Повторить',()=>request())))
    } else if(!data){
      const loading = el('p','muted','Загружаем отзывы…')
      loading.role = 'status'
      host.append(loading)
    }
    if(!data) return

    const mine = data.mine
    const close = ()=>go('view')
    const panel = el('div','panel')
    const actions = (...buttons)=>el('div','row',...buttons)
    const edit = value=>go('edit',value)
    if(mode==='conflict'){
      panel.append(el('h3','title',draft ? 'Сверьте отзыв с черновиком' : 'Удаление отменено'))
      if(error){
        panel.append(el('p','muted','Обновите отзывы, чтобы увидеть последнюю версию.'))
      } else if(mine){
        panel.append(el('p','muted','Отзыв изменился после открытия формы.'),
          el('div','version',actions(el('strong','label','Текущий отзыв'),el('span','status',statusText[mine.status])),review(mine)))
      } else {
        panel.append(el('p','muted','Отзыв уже удалён.'))
      }
      if(draft) panel.append(el('div','version',el('strong','label','Ваш черновик'),review(draft)))
      if(draft && !error){
        panel.append(actions(button('Вернуться к черновику',()=>edit(draft),'primary'),
          button(mine?'Оставить текущий отзыв':'Оставить удалённым',close)))
      } else {
        panel.append(actions(button(draft?'Отменить правки':'К отзывам',close)))
      }
    } else if(mode==='edit'){
      panel.append(editor(flavor,getEntry,draft,edit,value=>go('preview',value),close))
    } else if(mode==='preview'){
      panel.append(el('h3','title','Предпросмотр отзыва'),review(draft),
        el('p','muted',mine?.status==='published' ? 'До повторной проверки прежний отзыв и оценка исчезнут из атласа.' :
          'После проверки другие читатели атласа увидят этот отзыв и оценку.'),
        actions(button('Отправить на модерацию',()=>request('PUT'),'primary'),
          button('Изменить',()=>edit(draft)),button('Отмена',close)))
    } else if(mode==='delete'){
      panel.append(el('h3','title','Удалить отзыв?'),
        el('p','muted','Личная оценка и заметка на полке сохранятся.'),
        actions(button('Подтвердить удаление',()=>request('DELETE'),'danger'),button('Отмена',close)))
    } else {
      if(!error){
        const refresh = button('',()=>request('GET',data.page),'refresh')
        refresh.title = 'Обновить отзывы'
        refresh.setAttribute('aria-label',refresh.title)
        refresh.innerHTML = '<svg width="20" height="20" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 5v5h-5M20 10a8 8 0 1 0 0 5"/></svg>'
        top.append(refresh)
      }
      if(mine){
        const status = el('span','status',statusText[mine.status])
        status.role = 'status'
        panel.append(actions(el('h3','title','Ваш отзыв'),status))
        if(mine.status!=='published') panel.append(review(mine))
        panel.append(actions(button('Редактировать',()=>edit(mine)),button('Удалить отзыв',()=>go('delete'),'danger')))
      } else {
        panel.append(button('Написать отзыв',()=>edit({}),'primary'))
      }
    }
    host.append(panel)

    const report = communityNotes(data)
    if(report) host.append(report)
    if(!data.count) host.append(el('p','muted','Опубликованных отзывов пока нет.'))
    else {
      const feed = el('div','feed',...data.reviews.map(review))
      host.append(feed)
      if(mode==='view' && (data.page>1 || data.nextPage)){
        const pages = actions()
        if(data.page>1) pages.append(button('Назад',()=>request('GET',data.page-1)))
        pages.append(el('span','muted','Страница '+data.page))
        if(data.nextPage) pages.append(button('Далее',()=>request('GET',data.nextPage)))
        host.append(pages)
      }
    }
    if(focus){
      const target = host.querySelector('.community-warning:not(:empty),.community-panel h3') || title
      target.tabIndex = -1
      target.focus()
    }
  }

  render()
  return request()
}
