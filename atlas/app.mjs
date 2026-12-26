import {createShelf,selectFlavors,similar,tasteProfile} from './taste.mjs'
import {preferenceStore,eligible,personalPicks,configured} from './preferences.mjs'
import {catalogStore} from './catalog-store.mjs'
import {launchRoute,startPlatform,pyramidHash} from './platform.mjs'
import {mountReviews} from './reviews.mjs'
import {comparison} from './compare.mjs'
import {createMixes} from './mixes.mjs'
import {cameraSession} from './camera-session.mjs'
import {notesLink,directory,directoryHref,validStage,noteContext} from './notes.mjs'
import {recent} from './recent.mjs'
import {logbook} from './logbook.mjs'
import {cleanPyramid,picker} from './picker.mjs'
import {brandDirectory,brandContext} from './brands.mjs'
import {intensityPanel,intensityBadge} from './intensity.mjs'
import {mountAvailability} from './availability.mjs'
import {removeImpression} from './journal.mjs'
import {filters,filterTags,dictionary,tasting,confirmRemoval,share,sharePyramid,about,observePanel,transfer,clearDraft,recoverDraft,recoveredDraft,editPreferences} from './panels.mjs'
import {esc,icon,art,sprite,palette,header,tabs,hero,card,tags,strength,favorite,quickAccords,bars,pyramid,empty,number,countLabel,rubrics,star} from './ui.mjs'

const $ = selector=>document.querySelector(selector)
const main=$('#content'), dialog=$('#sheet')
const source=$('meta[name="atlas-source"]')?.content
const local=source==='local', edition=source==='edition'
const launch=local?'':launchRoute()
let shelf,prefs,mixes
const platform=startPlatform({onBack:back,onChange:syncInstall,onDeactivate:()=>lens.suspend()})
let demo=!local && !edition, ready=false, slide=0, limit=24, flavors=[], ratings={}, dict
let featured=[], selectedFlavor, page='', toastTimer, queryTimer
let diaryOpen=false, diaryQuery=''
let mixHub=false, mixQuery=''
const allKeys=['include','exclude','notes','brands','strengths']
const fresh=()=>({q:'',sort:'default',include:[],exclude:[],intensity:0,notes:[],stage:'',brands:[],line:'',strengths:[]})
let state=fresh()
const byId=id=>flavors.find(f=>f.id===id)
const homeAction='<a class="btn primary" href="#catalog">Перейти в каталог</a>'

$('#top').innerHTML=header()
const lens=cameraSession($('#camera-session'))
$('#tabs').innerHTML=tabs()
const search=$('.search input')
const searchButton=$('[data-action="clear-search"]')

function syncInstall(){
  const install=$('[data-action="install"]')
  if(install){
    install.hidden=!platform.canInstall()
    install.querySelector('span').textContent=platform.telegram()?'На главный экран':'Установить'
  }
}
function inform(message) {
  const toast=$('#toast')
  clearTimeout(toastTimer)
  toast.textContent=message
  toast.classList.add('visible')
  toastTimer=setTimeout(()=>toast.classList.remove('visible'),2600)
}
function notice(){
  if(!shelf) return
  const messages=[]
  if(!shelf.persistent()) messages.push('Хранилище недоступно. Изменения полки могут исчезнуть при закрытии вкладки.')
  if(!navigator.onLine && !local) messages.push('Нет подключения к интернету.')
  $('#notice').hidden=!messages.length
  $('#notice').textContent=messages.join(' ')
}
function syncSearch() {
  const q=mixHub?mixQuery:diaryOpen?diaryQuery:['catalog','notes','brands'].includes(page)?state.q:''
  const label=mixHub?'Поиск по миксам':diaryOpen?'Поиск по дневнику':page==='notes'?'Найти ноту':page==='brands'?'Поиск по брендам и линейкам':'Поиск по каталогу'
  search.placeholder=page==='brands'?'Бренд или линейка':label==='Поиск по каталогу'?'Вкус, бренд или нота':label
  search.setAttribute('aria-label',label)
  if(search.value!==q) search.value=q
  searchButton.hidden=!q
  $('.search kbd').hidden=!!q
}
function catalogHref(s) {
  const p=new URLSearchParams()
  if(s.q) p.set('q',s.q)
  for(const key of allKeys) for (const v of s[key]||[]) p.append(key,v)
  if(s.line && s.brands?.length===1) p.set('line',s.line)
  if(s.notes?.length && validStage(s.stage)) p.set('stage',s.stage)
  if(s.include?.length===1 && s.intensity) p.set('intensity',s.intensity)
  if(s.sort && s.sort!=='default' && (s.sort!=='intensity'||s.include?.length===1)) p.set('sort',s.sort)
  return '#catalog'+(p.size?'?'+p:'')
}
function parseFilters(params){
  const valid={include:dict.accords.map(a=>a.name),notes:dict.notes,brands:dict.brands,strengths:[1,2,3,4,5]}
  valid.exclude=valid.include
  const result=fresh()
  for (const key of allKeys) {
    const requested=new Set(params.getAll(key))
    result[key]=valid[key].filter(value=>requested.has(String(value)))
  }
  result.include=result.include.filter(name=>!result.exclude.includes(name))
  const line=params.get('line')
  if(line && result.brands.length===1 && flavors.some(f=>f.brand===result.brands[0] && f.line===line)) result.line=line
  if(result.notes.length) result.stage=validStage(params.get('stage'))
  result.q=(params.get('q')||'').slice(0,128)
  const sort=params.get('sort')
  if(['name','strength','rating'].includes(sort)) result.sort=sort
  if(result.include.length===1){
    if(['50','75'].includes(params.get('intensity'))) result.intensity=Number(params.get('intensity'))
    if(sort==='intensity') result.sort=sort
  }
  return result
}
function remember() {
  const focusFlavor=document.activeElement?.closest('[data-result]')?.dataset.result
  const focusNote=document.activeElement?.closest('[data-ingredient]')?.dataset.ingredient
  const focusBrand=page==='brands' ? document.activeElement?.closest('a')?.hash : ''
  history.replaceState({...history.state,atlas:true,y:window.scrollY,limit,slide,focusFlavor,focusNote,focusBrand},'')
}
function go(hash,{replace=false,focus=true}={}){
  if(!ready) return
  clearTimeout(queryTimer)
  if(dialog.open) dialog.close()
  if(hash!==location.hash){
    remember()
    const old=history.state
    const fromMix=hash==='#mixes/edit' && location.hash.startsWith('#mixes/saved/') && !replace ? location.hash : null
    history[replace?'replaceState':'pushState']({atlas:true,depth:(old?.depth||0)+(replace?0:1),slide,fromMix},'',hash)
  }
  render({focus})
}
function back() {
  if(dialog.open) return dialog.close()
  if(history.state?.depth>0) return history.back()
  go('#home',{replace:true})
}
history.scrollRestoration='manual'
history.replaceState({...history.state,atlas:true,depth:history.state?.depth||0},'')
window.addEventListener('popstate',()=>{
  clearTimeout(queryTimer)
  if(dialog.open) dialog.close()
  if(ready) render({restore:true})
})
let refreshDeferred=false
observePanel(open=>{
  platform.setBack(open||page!=='home')
  if(!open && selectedFlavor && !recoveredDraft(selectedFlavor.id) && !recoveredDraft(selectedFlavor.id,true)) main.querySelector('.recovered')?.remove()
  if(!open && refreshDeferred) render({retain:true})
})

function section(title,contents,action='',cls=''){
  return `<section class="section ${cls}"><div class="section-head"><h2>${esc(title)}</h2>${action}</div>${contents}</section>`
}
const item=(f,reason)=>card(f,{entry:shelf.get(f.id),rating:ratings[f.id],reason})
function matches(title,list){
  if(!list.length) return ''
  return section(title,`<div class="cards">${list.map(({flavor,shared})=>
    item(flavor,shared.slice(0,2).join(' · '))).join('')}</div>`)
}
function filterButton(){
  const n=filterTags(state).length
  return `<button data-action="filters" class="btn filter-button" aria-label="Фильтры">${icon('filter',18)}Фильтры${n?`<span class="count">${n}</span>`:''}</button>`
}
function home(){
  if(!flavors.length) return noFlavors()
  const f=featured[slide]
  const suggestions=personalPicks(flavors,shelf.all(),prefs.get(),5)
  const picked=suggestions.length===1 ? suggestions : suggestions.filter(x=>x.flavor.id!==f.id).slice(0,4)
  const initial=flavors.filter(x=>x.id!==f.id).slice(0,8)
  const more=`<a href="#catalog" class="all-link">Все вкусы ${icon('arrow',18)}</a>`
  return hero(f,shelf.get(f.id),slide,featured.length)
    +mixes.banner()
    +section('Подбор по аккорду',`<div class="quick">${quickAccords(dict.accords)}</div>`,filterButton(),'pick-accord')
    +notesLink(dict.notes)
    +matches('По вашему вкусу',picked)
    +(local?'<div id="recent"></div>':'')
    +(initial.length?section('Вкусы в каталоге',`<div class="cards">${initial.map(f=>item(f)).join('')}</div>`,more):'')
}
function noFlavors(){
  return empty('В атласе пока нет вкусов','Выберите проверенную карточку и разрешите её показ в редакторе профиля.',
    local?'<a class="btn primary" href="/" target="_blank" rel="noopener">Открыть админку</a>':'')
}
function activeFilters() {
  return filterTags(state).map(({key,value})=>{
    const title=(key==='exclude'?'Без · ':key==='strengths'?'Крепость · ':key==='line'?'Линейка · ':'')+value
    return `<button class="chip removable ${key==='exclude'?'negative':''}" data-remove="${key}" data-value="${esc(value)}"
      aria-label="Убрать фильтр ${esc(title)}">${esc(title)}${icon('close',16)}</button>`
  }).join('')
}
function catalog(){
  const list=selectFlavors(flavors,{...state,ratings})
  const active=activeFilters()
  const sorts={default:'По умолчанию',name:'По названию',strength:'По крепости'}
  const accord=state.include.length===1?state.include[0]:null
  if(accord) sorts.intensity='По интенсивности'
  if(local) sorts.rating='По рейтингу'
  const result=f=>accord?card(f,{entry:shelf.get(f.id),rating:ratings[f.id],badge:intensityBadge(f,accord)}):item(f)
  return `<div class="page-head"><h1>Каталог</h1><span class="sub-count" role="status">${countLabel(list.length)}</span>
    <a class="link brand-directory-link" href="#brands">Бренды ${icon('arrow',16)}</a>
    <div class="catalog-tools">${filterButton()}
      <label class="sort">${icon('sort',18)}<select aria-label="Сортировка" id="sort">
        ${Object.entries(sorts).map(([key,title])=>`<option value="${key}" ${state.sort===key?'selected':''}>${title}</option>`).join('')}
      </select>${icon('down',15)}</label></div></div>
    ${active?`<div class="row-tags active-tags">${active}<button class="link" data-action="reset">Сбросить всё</button></div>`:''}
    ${brandContext(flavors,state,catalogHref)}
    ${intensityPanel(flavors,state,catalogHref)}
    ${noteContext(flavors,list,state,catalogHref)}
    ${!flavors.length?noFlavors():!list.length?empty('Совпадений нет','Попробуйте убрать одно из условий или изменить запрос.',
      '<button data-action="reset" class="btn primary">Сбросить поиск</button>'):
      `<div class="cards">${list.slice(0,limit).map(result).join('')}</div>
      ${list.length>limit?`<button class="btn more" data-action="more">Показать ещё ${Math.min(24,list.length-limit)}${icon('down',16)}</button>`:''}`}`
}
const diaryLink=`<a class="link diary-link" href="#shelf/diary">${icon('diary',18)} Дневник</a>`
function shelfPage(sub){
  const entries=shelf.all()
  const mine=flavors.filter(f=>entries[f.id]).sort((a,b)=>entries[b.id].updatedAt-entries[a.id].updatedAt)
  const groups={all:'Все',want:'Хочу',tried:'Пробовал',favorite:'Избранное'}
  const pick=Object.hasOwn(groups,sub)?sub:'all'
  const group=k=>mine.filter(f=>k==='all'||entries[f.id][k])
  const list=group(pick)
  return `<div class="page-head shelf-head"><h1>Моя полка</h1><span class="sub-count">${countLabel(mine.length)}</span>
    ${diaryLink}
    <button class="round shelf-transfer" aria-label="Перенос полки" title="Перенос полки" data-action="transfer">${icon('download',18)}</button></div>
    <div class="shelf-tabs">${Object.entries(groups).map(([id,title])=>`<a href="#shelf/${id}" class="chip" ${id===pick?'aria-current="page"':''}>${title} <small>${group(id).length}</small></a>`).join('')}${mixes.link()}</div>
    ${list.length?`<div class="cards">${list.map(f=>item(f)).join('')}</div>`:empty('Здесь пока пусто',
      'Откройте карточку, поставьте оценку или добавьте вкус в избранное.',homeAction)}
    <p class="footnote">Полка хранится в этом браузере. ${Object.keys(entries).length>mine.length?'Часть карточек сейчас недоступна в каталоге.':''}</p>`
}
function preferenceSummary(choice,tried){
  if(!flavors.length) return ''
  const custom=configured(choice)
  const values=[
    ['Интересуют',choice.like],['Исключить',choice.avoid],['Крепость',choice.strengths]
  ].filter(([,v])=>v.length)
  const text=custom?`<dl>${values.map(([k,v])=>`<div><dt>${k}</dt><dd>${v.map(esc).join(', ')}</dd></div>`).join('')}</dl>`
    :'<p>Отметьте любимые аккорды, выберите крепость и исключите то, что не нравится.</p>'
  return `<section class="block preference-summary${tried||custom?'':' first-choice'}">
    <div><h2>${custom||tried?'Мои предпочтения':'Какой у вас вкус?'}</h2>${text}
      ${prefs.temporary()?'<p class="hint">Настройки действуют только до закрытия вкладки.</p>':
        custom?'<p class="hint">Сохранено только в этом браузере.</p>':''}</div>
    ${!tried&&!custom?`<div class="taste-art" aria-hidden="true">${sprite(1)}${sprite(7)}</div>`:''}
    <button class="btn primary" data-action="preferences">${icon('filter',18)}Настроить подбор</button>
  </section>`
}
function profile(){
  const entries=shelf.all()
  const profile=tasteProfile(flavors,entries)
  const choice=prefs.get()
  const picks=personalPicks(flavors,entries,choice,4)
  const stats=[[profile.tried,'Пробовал'],[profile.rated,'Оценок'],[profile.average?number(profile.average):'—','Средний балл']]
  const notes=profile.notes.map(n=>{
    const label=`${esc(n.name)}<small>${n.count}</small>`
    return dict.notes.includes(n.name)
      ? `<button class="chip" data-note="${esc(n.name)}">${label}</button>`
      : `<span class="chip">${label}</span>`
  }).join('')
  return `<div class="page-head"><h1>Профиль</h1>
    <button class="btn" data-action="install" ${platform.canInstall()?'':'hidden'}>${icon('download',18)} <span>${platform.telegram()?'На главный экран':'Установить'}</span></button></div>
    ${profile.tried?`<div class="stats">${stats.map(([n,title])=>`<div><strong>${n}</strong>${title}</div>`).join('')}</div>
    <div class="profile-grid">
      <section class="block"><h2>Ваши аккорды</h2>${profile.accords.length?
        bars(profile.accords.slice(0,6))+'<p class="hint">Ведущий аккорд принят за 100. Высокие оценки усиливают его вес.</p>':
        '<p>Оценки 1 и 2 остаются на полке. Для подбора аккордов отметьте вкус, который вам понравился.</p>'}</section>
      <section class="block"><h2>Замеченные ноты</h2>${notes?`<div class="row-tags">${notes}</div>`:'<p>Отметьте в своём впечатлении ноты, которые вы почувствовали.</p>'}
        <a class="all-link" href="#shelf">Моя полка ${icon('arrow',18)}</a></section></div>`:''}
    ${preferenceSummary(choice,profile.tried)}
    ${configured(choice)&&!picks.length?
      empty('Подходящих вкусов пока нет','Среди непробованных вкусов нет совпадений. Попробуйте снять часть ограничений.',homeAction):
      matches('Рекомендации',picks)}
    ${local?'':'<div id="availability"></div>'}
    <div class="profile-links">${diaryLink}${mixes.link()}<button class="link" data-action="transfer">${icon('download',17)} Перенос полки</button>
    <button class="link" data-action="about">${icon('info',17)} О данных и приложении</button>
    <a class="link" href="scanner.html">История сканера ${icon('out',16)}</a></div>`
}
const formatDate=new Intl.DateTimeFormat('ru',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})
function detail(f) {
  const e=shelf.get(f.id), rating=ratings[f.id]
  const hasOpinion=e.tried
  const date=e.tastedOn?`<time datetime="${e.tastedOn}">${formatDate.format(new Date(e.tastedOn))}</time> · `:''
  const personal=`<section class="block personal"><div class="section-head"><h2>Моё впечатление</h2>
      ${e.rating?star(e.rating,true):''}</div>
    ${e.notes.length?`<div class="row-tags">${e.notes.map(n=>`<span class="chip">${esc(n)}</span>`).join('')}</div>`:''}
    ${e.body?`<p class="private-text">${esc(e.body)}</p>`:''}
    ${recoveredDraft(f.id)||recoveredDraft(f.id,true)?`<p class="recovered" role="status">${e.tried?
      `В другой вкладке сохранена новая версия. Здесь остался ваш черновик. Откройте ${recoveredDraft(f.id,true)?'«Новое впечатление»':'редактирование'}, чтобы выбрать версию.`:
      'Запись удалена в другой вкладке. Ваш черновик остался здесь. Нажмите «Оценить», чтобы открыть его.'}</p>`:''}
    <p class="hint">${hasOpinion?date+'Только в этом браузере':'Добавьте оценку, свои ноты и личную заметку.'}</p>
    ${e.tried?`<div class="repeat-row"><button class="btn" data-action="repeat">${icon('plus',17)} Новое впечатление</button>${diaryLink}</div>`:''}
    <div class="actions"><button class="link" data-action="rate">${icon('edit',16)} ${hasOpinion?'Изменить':'Записать впечатление'}</button>
    ${e.tried?'<button data-action="remove" class="link subtle">Удалить впечатление</button>':''}</div></section>`
  const pack=f.packages.map(p=>`<div class="pack"><b>${p.grams} г</b><span>GTIN ${esc(p.gtin)}</span></div>`).join('')
  return `<div class="detail-tools"><button class="link" data-action="back">${icon('back',19)} Назад</button>
    ${flavors.length>1?`<a class="link compare-link" href="#compare/${esc(f.id)}" aria-label="Сравнить вкусы">${icon('sort',18)} Сравнить</a>`:''}
    <button data-action="share" aria-label="Поделиться" class="round">${icon('share',19)}</button></div>
    <section class="detail-cover">
      <div class="big-art" style="--wash:${palette(f)}">${art(f)}</div>
      <div class="bio">
        <div class="bio-line"><button class="link maker" data-brand="${esc(f.brand)}">${esc(f.brand)}</button>
          ${f.line?`<span>· ${esc(f.line)}</span>`:''}</div>
        <h1>${esc(f.name)}</h1>
        <div class="meta">Крепость ${strength(f.strength)}
          <span id="rating">${rating?.count?star(rating.average)+' · '+rating.count:''}</span>
        </div>
        <p>${esc(f.description)}</p>
        <div class="row-tags">${tags(f,4)}</div>
        <div class="actions">
          <button class="btn primary" data-action="rate">${icon('star',18,!!e.rating)}${e.rating?'Моя оценка · '+e.rating:'Оценить'}</button>
          ${!e.tried?`<button class="btn" data-action="want" aria-pressed="${e.want}">${icon(e.want?'check':'bookmark',17)}${e.want?'В планах':'Хочу'}</button>`:
          `<span class="tried">${icon('check',16)}Пробовал</span>`}
          ${favorite(f,e)}${mixes.cardAction(f)}
        </div>
      </div>
    </section>
    <div class="profile-grid sensory">
      <section class="block"><h2>Основные аккорды</h2>${bars(f.accords)}<p class="hint">Интенсивность по шкале от 1 до 100</p></section>
      ${pyramid(f)}
    </div>
    ${personal}
    ${mixes.forFlavor(f)}
    ${local?'<section class="block" id="reviews" tabindex="-1"></section>':''}
    ${pack?`<details class="block"><summary>Фасовки и штрихкоды</summary>${pack}
      ${demo?'<p class="hint">Тестовые коды, не связаны с реальными упаковками.</p>':''}</details>`:''}
    ${matches('Похожие вкусы',similar(flavors,f,4))}`
}

function scan(){
  return `<div class="detail-tools"><button data-action="back" class="link">${icon('back',19)} Назад</button>
    <a class="link" href="scanner.html">Все режимы ${icon('out',17)}</a></div>
    <div class="scan-screen"><div><h1>Сканер</h1>
      <p>Наведите камеру на код упаковки, выберите фото или введите номер вручную.</p>
      ${demo?`<button class="demo-hint" data-action="fill-demo" disabled>Подставить пример <b>2000000000015</b> ${icon('down',15)}</button>`:''}</div>
      <div class="scan-window">
        <div class="scan-placeholder" role="status"><span>Открываем сканер…</span>
          <button class="btn" data-action="retry-reader" hidden>Повторить запуск</button></div>
        <iframe allow="camera" id="reader" src="scanner.html?atlas" title="Сканер упаковки" inert></iframe>
      </div></div>`
}

// Do not accept a photo before the deferred reader bundle has installed its
// change handler. The optional Telegram SDK may still be loading at this point.
let readerTimer,resumeFrame
function resumeCamera(frame){
  if(!lens.available() || !frame?.isConnected) return
  if(frame.hasAttribute('inert')){
    resumeFrame=frame
    return
  }
  const button=frame.contentDocument?.querySelector('#start')
  if(button){
    button.click()
    button.focus({preventScroll:true})
    frame.scrollIntoView({block:'nearest'})
  }
}
function readerStatus(frame){
  if(!frame.isConnected || !frame.hasAttribute('inert')) return
  clearTimeout(readerTimer)
  const placeholder=$('.scan-placeholder')
  if(frame.contentDocument?.documentElement?.dataset.readerReady==='true'){
    lens.attach(frame)
    frame.removeAttribute('inert')
    placeholder.hidden=true
    const example=$('[data-action="fill-demo"]')
    if(example) example.disabled=false
    if(frame===resumeFrame) resumeCamera(frame)
  }else{
    placeholder.querySelector('span').textContent='Не удалось открыть сканер. Проверьте подключение и попробуйте ещё раз.'
    placeholder.querySelector('button').hidden=false
  }
}

function lookup(code){
  const found=flavors.filter(f=>f.packages.some(p=>p.gtin===code))
  if(found.length===1) return found[0]
}
function unavailable(key){
  return empty(key==='package'?'Код не найден':'Вкус недоступен',
    key==='package'?'В каталоге нет однозначной привязки этой упаковки. Поищите вкус по названию или бренду.':'Возможно, редактор скрыл карточку или адрес был изменён.',
    `<div class="actions">${homeAction}<a href="#scan" class="btn">Сканировать</a></div>`)
}

function render({restore=false,focus=false,retain=false}={}){
  if(!ready) return
  lens.leave()
  resumeFrame=null
  refreshDeferred=false
  const previous=selectedFlavor
  const reviewDraft=retain && $('#reviews [data-review-draft]') ? $('#reviews') : null
  const hash=location.hash.startsWith('#tgWebApp') ? launch : location.hash.slice(1)
  const [addr,params='']=hash.split('?')
  const [key,sub,other]=addr.split('/')
  const saved=history.state?.atlas ? history.state : {}
  const oldY=window.scrollY
  const insideCatalog=['flavor','package','compare','notes','pyramid','brands'].includes(key)
  page=Object.hasOwn(rubrics,key)||insideCatalog||key==='mixes'?key:'home'
  mixHub=page==='mixes'&&(!sub||sub==='mine')
  if(mixHub&&!restore&&!retain) mixQuery=''
  diaryOpen=page==='shelf' && sub==='diary'
  if(diaryOpen && !restore && !retain) diaryQuery=''
  selectedFlavor=undefined
  if(!retain){
    state=page==='catalog'?parseFilters(new URLSearchParams(params)):fresh()
    if(page==='notes'||page==='brands'){
      const options=new URLSearchParams(params)
      state.q=(options.get('q')||'').slice(0,128)
      if(page==='notes') state.stage=validStage(options.get('stage'))
    }
    limit=restore?saved.limit||24:24
    slide=Math.min((restore?saved.slide:slide)||0,Math.max(0,featured.length-1))
  }
  if(page==='package' && /^\d{14}$/.test(sub)){
    const match=lookup(sub)
    if(match) {
      history.replaceState(saved,'','#flavor/'+match.id)
      page='flavor'
      selectedFlavor=match
    }
  } else if (page==='flavor') selectedFlavor=byId(sub)
  const active=insideCatalog?'catalog':page
  document.querySelectorAll('[data-route]').forEach(link=>{
    if(link.dataset.route===active) link.setAttribute('aria-current','page')
    else link.removeAttribute('aria-current')
  })
  const titles={...rubrics,mixes:'Миксы',compare:'Сравнение вкусов',notes:'Атлас нот',pyramid:'Поиск по пирамиде',brands:'Бренды'}
  document.title=(diaryOpen?'Дневник':selectedFlavor?.name || titles[page] || 'Атлас')+' · Слой'
  document.body.dataset.page=page
  platform.setBack(page!=='home'||dialog.open)
  syncSearch()
  const views={home,catalog,shelf:()=>shelfPage(sub),profile,scan,notes:()=>directory(flavors,state,catalogHref),
    brands:()=>brandDirectory(flavors,{q:state.q,limit},catalogHref)}
  if(page==='mixes'){
    main.replaceChildren(mixes.screen(addr.split('/').slice(1),mixQuery))
  } else if(diaryOpen){
    main.replaceChildren(logbook(flavors,shelf.all(),{
      query:diaryQuery,onBack:()=>saved.depth?back():go('#shelf',{replace:true}),
      onQuery:value=>{search.value=value;performSearch();search.focus()},onRemove:removeRecord,onEdit:editRecord
    }))
  } else if(page==='pyramid'){
    const raw=Object.fromEntries(new URLSearchParams(params))
    const selection=cleanPyramid(flavors,raw)
    if(['top','heart','finish'].some(k=>raw[k] && !selection[k])){
      main.innerHTML=empty('Часть нот недоступна','В этой версии каталога нет одной из нот на выбранном этапе.',
        `<a class="btn primary" href="${esc(pyramidHash(selection))}">${Object.keys(selection).length?'Оставить доступные ноты':'Выбрать ноты'}</a>`)
    }else{
      main.replaceChildren(picker(flavors,selection,{
        onBack:back,card:item,limit,onMore:next=>{limit=next},
        onChange:next=>{
          limit=24
          history.replaceState({...history.state,limit},'',pyramidHash(next))
        },
        onShare:next=>sharePyramid(cleanPyramid(flavors,next),platform)
      }))
    }
  } else if(page==='compare' && byId(sub)){
    const left=byId(sub),right=byId(other)
    const swap=(a,b)=>go('#compare/'+a.id+'/'+b.id,{replace:true})
    main.replaceChildren(comparison(left,right,flavors,{
      onClose:back,onChoose:chosen=>swap(left,chosen),onSwap:()=>swap(right,left),
      onShare:()=>share([left,right],platform),onMix:()=>mixes.newMix([left.id,right.id])
    }))
  } else main.innerHTML=views[page]?.() || (selectedFlavor?detail(selectedFlavor):unavailable(page))
  clearTimeout(readerTimer)
  if(page==='scan'){
    const frame=$('#reader')
    frame.addEventListener('load',()=>readerStatus(frame),{once:true})
    readerTimer=setTimeout(()=>readerStatus(frame),12000)
  }
  if(page==='home' && local) loadRecent()
  if(page==='profile' && !local) mountAvailability($('#availability'))
  if(reviewDraft && previous && selectedFlavor===previous){
    $('#reviews').replaceWith(reviewDraft)
  } else if(selectedFlavor && local) {
    const f=selectedFlavor
    mountReviews($('#reviews'),{flavor:f,getEntry:()=>shelf.latest(f.id),onRatings:r=>{
      ratings[f.id]=r
      if(selectedFlavor===f && $('#rating')) $('#rating').innerHTML=r.count?star(r.average)+' · '+Number(r.count):''
    }})
  }
  if(focus) main.focus({preventScroll:true})
  if(restore && saved.focusFlavor){
    const card=[...main.querySelectorAll('[data-result]')].find(el=>el.dataset.result===saved.focusFlavor)
    card?.querySelector('.card-main')?.focus({preventScroll:true})
  }
  if(restore && saved.focusNote) {
    const tile=[...main.querySelectorAll('[data-ingredient]')].find(el=>el.dataset.ingredient===saved.focusNote)
    tile?.focus({preventScroll:true})
  }
  if(restore && page==='brands' && saved.focusBrand){
    const link=[...main.querySelectorAll('a')].find(el=>el.hash===saved.focusBrand)
    link?.focus({preventScroll:true})
  }
  const y=retain?oldY:restore?saved.y||0:0
  window.scrollTo({top:y,behavior:'instant'})
  if(local && selectedFlavor && !retain && (!restore || saved.y===undefined)
    && new URLSearchParams(params).get('reviews')==='1'){
    $('#reviews').scrollIntoView({block:'start',behavior:'instant'})
    $('#reviews').focus({preventScroll:true})
  }
}
let feedRequest=0
async function loadRecent(){
  const host=$('#recent')
  if(!host) return
  const request=++feedRequest
  try {
    const response=await fetch('recent',{cache:'no-store',signal:AbortSignal.timeout(5000)})
    const content=response.ok ? recent((await response.json()).reviews,flavors) : ''
    if(request===feedRequest && host.isConnected) host.innerHTML=content
  } catch {
    if(request===feedRequest) host.replaceChildren()
  }
}
window.addEventListener('focus',()=>{if(local && page==='home') loadRecent()})
function changeFilters(next) {
  go(catalogHref(next))
}
function saveLike(button) {
  const id=button.dataset.like
  if(!byId(id)) return
  const entry=shelf.set(id,{favorite:!shelf.get(id).favorite})
  inform(entry.favorite?'Добавлено в избранное':'Удалено из избранного')
  platform.haptic()
  if(page==='shelf') return render({retain:true})
  for(const control of main.querySelectorAll('[data-like]')){
    if(control.dataset.like!==id) continue
    control.innerHTML=icon('heart',21,entry.favorite)
    control.setAttribute('aria-pressed',entry.favorite)
    control.setAttribute('aria-label',(entry.favorite?'Убрать из избранного':'В избранное')+' · '+byId(id).name)
  }
}
function refreshSlide(step){
  slide=(slide+step+featured.length)%featured.length
  const focus=!!document.activeElement?.dataset.slide
  remember()
  render({retain:true})
  if(focus) main.querySelector(`[data-slide="${step}"]`)?.focus({preventScroll:true})
}

function editRecord(flavor,index,entry,adding=false){
  return tasting(flavor,entry,(patch,target)=>{
    shelf.set(flavor.id,patch)
    inform(shelf.persistent()?'Впечатление сохранено на полке':'Сохранено только до закрытия вкладки')
    platform.haptic()
    render({retain:true})
    if(diaryOpen){
      const row=[...main.querySelectorAll('.log-row')].find(row=>
        row.dataset.flavor===flavor.id && Number(row.dataset.index)===target)
      const edit=row?.querySelector('.log-edit')
      if(edit) edit.focus()
      else search.focus({preventScroll:true})
    }
  },()=>shelf.latest(flavor.id),adding,index)
}

function removeRecord(flavor,index,entry){
  return confirmRemoval(entry,()=>shelf.latest(flavor.id),saved=>{
    if(index===-1) clearDraft(flavor.id)
    shelf.set(flavor.id,removeImpression(saved,index))
    render({retain:true})
    inform('Впечатление удалено')
  },index)
}

function action(key){
  const f=selectedFlavor
  const entry=f && shelf.latest(f.id)
  switch(key){
    case 'back': return back()
    case 'retry-reader': return render({focus:true})
    case 'resume-camera':
      if(!lens.available()) return
      if(page!=='scan') go('#scan')
      return resumeCamera($('#reader'))
    case 'end-camera':
      lens.finish()
      return inform('Камера выключена')
    case 'about': return about({local,demo,installed:local||platform.telegram()||matchMedia('(display-mode:standalone)').matches})
    case 'install': return platform.install()
    case 'preferences': {
      const initial=prefs.get()
      let conflict
      return editPreferences(dict.accords,initial,{
        count:next=>eligible(flavors,shelf.all(),next).length,
        onSave(next,overwrite){
          const result=prefs.save(next,overwrite?conflict:initial)
          if(!result){conflict=prefs.get();return false}
          refreshDeferred=true
          inform(result==='memory'?'Только до закрытия вкладки':configured(next)?'Предпочтения сохранены':'Ограничения сняты')
        }
      })
    }
    case 'transfer': return transfer(flavors,shelf,count=>{
      go('#shelf')
      inform(count?'Добавлено на полку · '+count:'Все позиции уже на полке')
    })
    case 'fill-demo': {
      const field=$('#reader').contentDocument?.querySelector('#manual input')
      if(!field) return
      field.value='2000000000015'
      field.dispatchEvent(new Event('input',{bubbles:true}))
      field.focus()
      return
    }
    case 'filters': return filters(flavors,dict,state,changeFilters)
    case 'clear-search':
      search.value=''
      performSearch()
      return search.focus()
    case 'reset': return go('#catalog')
    case 'more': {
      const was=limit
      limit+=24
      remember()
      render({retain:true})
      main.querySelectorAll(page==='brands'?'[data-maker]':'.card-main')[was]?.focus({preventScroll:true})
      return
    }
    case 'share': return share([f],platform)
    case 'mix': if(f) mixes.fromCard(f);return
    case 'want':
      shelf.set(f.id,{want:!entry.want})
      inform(entry.want?'Удалено из планов':'На полке в разделе «Хочу»')
      platform.haptic()
      render({retain:true})
      return main.querySelector('[data-action="want"]')?.focus({preventScroll:true})
    case 'repeat':
    case 'rate':
      return editRecord(f,-1,entry,key==='repeat')
    case 'remove':
      return removeRecord(f,-1,entry)
  }
}
document.addEventListener('click',event=>{
  if(!ready || dialog.contains(event.target) || event.target.closest('#reviews')) return
  const link=event.target.closest('a[href^="#"]')
  if(link){
    if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey) return
    event.preventDefault()
    if(link.hash==='#content') return main.focus()
    return go(link.hash)
  }
  const button=event.target.closest('button')
  if(!button) return
  const d=button.dataset
  if(d.action) return action(d.action)
  if(d.like) return saveLike(button)
  if(d.slide) return refreshSlide(Number(d.slide))
  if(d.accord) return changeFilters({...fresh(),include:[d.accord]})
  if(d.note) return changeFilters({...fresh(),notes:[d.note]})
  if(d.brand) return changeFilters({...fresh(),brands:[d.brand]})
  if(d.remove==='line') return changeFilters({...state,line:''})
  if(d.remove) return changeFilters({...state,[d.remove]:state[d.remove].filter(v=>String(v)!==d.value)})
})
main.addEventListener('change',e=>{
  if(e.target.id==='sort') changeFilters({...state,sort:e.target.value})
})
function performSearch(){
  clearTimeout(queryTimer)
  // Diary searches can contain private text. Keep them out of URLs and history.
  if(diaryOpen || mixHub){
    if(mixHub)mixQuery=search.value
    else diaryQuery=search.value
    render({retain:true})
    window.scrollTo({top:0,behavior:'instant'})
    return
  }
  if(page==='notes') return go(directoryHref(search.value,state.stage),{replace:true,focus:false})
  if(page==='brands') return go('#brands'+(search.value?'?'+new URLSearchParams({q:search.value}):''),{replace:true,focus:false})
  go(catalogHref({...state,q:search.value}),{replace:page==='catalog',focus:false})
}
search.addEventListener('input',e=>{
  searchButton.hidden=!search.value
  $('.search kbd').hidden=!!search.value
  if(e.isComposing) return
  clearTimeout(queryTimer)
  queryTimer=setTimeout(performSearch,130)
})
$('.search').onsubmit=e=>{e.preventDefault();performSearch();search.blur()}
document.addEventListener('keydown',e=>{
  if(e.key==='/'&&!e.metaKey&&!e.altKey&&!e.ctrlKey&&!dialog.open&&!e.target.matches('input,textarea,select,[contenteditable]')){
    e.preventDefault()
    const target=main.querySelector('.compare-search input,.pyramid-picker input[type=search]')||search
    target.focus()
    target.select()
  } else if(e.key==='Escape' && page==='scan' && !dialog.open) back()
})
window.addEventListener('message',e=>{
  const frame=$('#reader')
  if(!frame || e.origin!==location.origin || e.source!==frame.contentWindow) return
  if(e.data?.kind==='atlas-ready') return readerStatus(frame)
  if(e.data?.kind!=='atlas-scan' || frame.hasAttribute('inert')) return
  const code=e.data.gtin
  if(typeof code!=='string'||!/^\d{14}$/.test(code)||/^0+$/.test(code)) return
  if([...code].reduce((sum,c,i)=>sum+Number(c)*(i%2?1:3),0)%10) return
  platform.haptic()
  go('#package/'+code,{replace:true})
})
window.addEventListener('online',notice)
window.addEventListener('offline',notice)
// Refresh external changes without destroying a draft or an active camera.
function onShelfChange(external){
  notice()
  if(!external) return
  if(page==='scan'||page==='compare') return
  if(page==='mixes'&&!mixHub){
    // Keep an active range input, draft or modal mounted across shelf changes.
    main.querySelector('.mix-page')?.dispatchEvent(new Event('shelfchange'))
    return
  }
  if(dialog.open){refreshDeferred=true;return}
  render({retain:true})
}
let startX, startY
main.addEventListener('touchstart',e=>{
  if(!e.target.closest('.hero')||e.touches.length!==1) return
  startX=e.touches[0].clientX
  startY=e.touches[0].clientY
},{passive:true})
main.addEventListener('touchend',e=>{
  if(startX===undefined) return
  const dx=e.changedTouches[0].clientX-startX,dy=e.changedTouches[0].clientY-startY
  startX=undefined
  if(Math.abs(dx)>60 && Math.abs(dx)>Math.abs(dy)*1.5 && featured.length>1) refreshSlide(dx<0?1:-1)
},{passive:true})

async function start(){
  let ideas=[]
  if(local){
    const res=await fetch('data.json',{cache:'no-store'})
    if(!res.ok) throw Error('Каталог недоступен')
    const data=await res.json()
    flavors=data.flavors
    ideas=data.mixes
    demo=data.demo===true
    try {
      const ratingRes=await fetch('ratings',{cache:'no-store',signal:AbortSignal.timeout(3500)})
      if(ratingRes.ok) ratings=(await ratingRes.json()).ratings
    } catch { /* The catalog is usable while the community API is offline. */ }
  } else if(edition){
    const res=await fetch('atlas/edition.json',{credentials:'omit'})
    if(!res.ok) throw Error('Выпуск не найден')
    const data=await res.json()
    if(data.format!=='sloy-atlas'||data.version!==1||!Array.isArray(data.flavors)) throw Error('Неверный формат выпуска')
    flavors=data.flavors
    ideas=data.mixes
  } else {
    const sample=await import('./samples.mjs')
    flavors=sample.samples
    ideas=sample.sampleMixes
  }
  shelf=createShelf(local||edition?catalogStore(flavors,source):undefined,recoverDraft)
  shelf.subscribe(onShelfChange)
  mixes=createMixes({flavors,ideas,source:source||'demo',shelf,platform,go,inform,
    onExternal(){if(mixHub || page==='mixes' && location.hash.startsWith('#mixes/saved/')){
      if(dialog.open)refreshDeferred=true
      else render({retain:true})
    }}})
  dict=dictionary(flavors)
  prefs=preferenceStore(dict.accords,source||'demo')
  window.addEventListener('storage',e=>{
    if(e.key!==null && prefs.changed(e) && ['home','profile'].includes(page)) onShelfChange(true)
  })
  featured=local || edition
    ? flavors.filter(f=>Number.isInteger(f.featuredSlot) && f.featuredSlot>=1 && f.featuredSlot<=4)
      .sort((a,b)=>a.featuredSlot-b.featuredSlot).slice(0,4)
    : [0,3,7,10].map(i=>flavors.find(f=>f.art===i)).filter(Boolean)
  if(!featured.length) featured=flavors.slice(0,4)
  $('#bottom').innerHTML=`<span class="age">18+</span><span>Курение вредит здоровью</span>
    <button class="link" data-action="about">${demo?'Демонстрационные данные':'Об атласе'} ${icon('info',15)}</button>
    ${local?'<a class="link" href="/" target="_blank" rel="noopener">Управление '+icon('out',15)+'</a>':''}`
  ready=true
  notice()
  render({restore:true})
}
start().catch(error=>{
  console.error(error)
  main.innerHTML=empty('Не удалось открыть атлас','Проверьте соединение и попробуйте ещё раз.',
    '<button class="btn primary" id="retry">Повторить</button>')
  $('#retry').onclick=()=>location.reload()
})
