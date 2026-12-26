import {empty,esc,icon,star} from './ui.mjs'
import {fold} from './taste.mjs'
import {createMixBook} from './mix-book.mjs'
import {equalMix,validMix,addPart} from './mix-model.mjs'
import {decodeMix,encodeMix} from './mix-links.mjs'
import {mixBanner,mixArt,mixBar,mixCard,mixRows,describeMix,flavorMatches} from './mix-view.mjs'
import {savePanel,confirmMix,transferMixes} from './mix-panels.mjs'
import {mixEditor} from './mix-editor.mjs'
import {connectShelf} from './mix-adapt.mjs'
import {shareMix} from './panels.mjs'

const mine='#mixes/mine'
const compose='#mixes/edit'
const back=`<button class="link" data-action="back">${icon('back',19)} Назад</button>`
const returnLink='<a class="btn" href="#mixes">Перейти к миксам</a>'

export function createMixes({flavors,ideas,source,shelf,platform,go,inform,onExternal}){
  const book=createMixBook(flavors,source)
  book.subscribe(onExternal)
  const byId=new Map(flavors.map(f=>[f.id,f]))
  const lookup=id=>byId.get(id)
  const visible=(Array.isArray(ideas)?ideas:[]).filter(m=>/^mix-[1-9]\d*$/.test(m?.id) &&
    typeof m.title==='string' && m.title.trim() && validMix(m.parts,flavors))
  let draft=null
  const shelfFilters=['any','any']
  function notice(){
    if(book.recovered())return '<p class="mix-warning" role="status">Микс изменился в другой вкладке. Ваша версия осталась временной копией в разделе <a href="#mixes/mine">«Мои миксы»</a>. Сохраните её до закрытия вкладки.</p>'
    return book.persistent()?'':'<p class="mix-warning" role="status">Изменения могут исчезнуть при закрытии вкладки. Хранилище недоступно.</p>'
  }
  function start(next){
    const replace=()=>{
      if(!next.original && next.parts.length>=2) next.original=next.parts
      draft=next
      go(compose)
    }
    if(!draft?.parts.length) return replace()
    confirmMix({title:'Есть черновик',explain:'Если начать заново, текущий состав будет потерян.',
      action:'Начать заново',cancel:'Продолжить',onAccept:replace,onCancel:()=>go(compose)})
  }
  function newMix(ids=[]){
    start({parts:equalMix(ids),title:'',note:'',rating:0})
  }
  function fromCard(f){
    if(draft?.parts.some(p=>p.id===f.id))return go(compose)
    if(draft?.parts.length && draft.parts.length<5){
      draft.parts=addPart(draft.parts,f.id)
      return go(compose)
    }
    newMix([f.id])
  }
  function cardAction(f){
    if(flavors.length<2)return ''
    const label=draft?.parts.some(p=>p.id===f.id)?'В черновик':draft?.parts.length===5?'Новый микс':'В микс'
    return `<button class="btn mix-join" data-action="mix">${icon('layers',17)} ${label}</button>`
  }
  function forFlavor(f){
    const related=visible.filter(m=>m.parts.some(p=>p.id===f.id)).slice(0,3)
    if(!related.length)return ''
    return `<section class="section"><div class="section-head"><h2>Миксы с этим вкусом</h2>
      <a class="link" href="#mixes">Все миксы ${icon('arrow',17)}</a></div>
      <div class="mix-grid">${related.map(m=>mixCard(m,lookup)).join('')}</div></section>`
  }
  function share(parts){
    const previous=location.href
    encodeMix(parts,flavors,source).then(token=>{
      if(previous!==location.href) return
      if(token) return shareMix(token,platform)
      inform('Для ссылки нужен доступ к полному составу и защищённое соединение.')
    }).catch(()=>inform('Не удалось создать ссылку. Попробуйте ещё раз.'))
  }
  function save(current,fromEditor=false){
    const names=current.parts.map(p=>lookup(p.id).name).join(' + ')
    const fallback=names.length<=64?names:'Мой микс'
    savePanel(current,{fallback,persistent:book.persistent(),onSave(patch,copy){
      const res=book.save(patch,copy?null:current.base)
      if(res.ok){
        if(fromEditor)draft=null
        platform.haptic()
        const path='#mixes/saved/'+res.entry.id
        if(fromEditor && history.state?.fromMix===path)history.back()
        else go(path,{replace:fromEditor||res.entry.id===current.base?.id})
        inform(book.temporary(res.entry.id)?'Сохранено только до закрытия вкладки':'Сохранено в «Моих миксах»')
      }
      return res
    }})
  }

  function hub(root,personal,query){
    const saved=book.all()
    const rows=personal?saved:visible
    const marked=shelf.all()
    const canFilter=rows.length && flavors.some(f=>Object.hasOwn(marked,f.id))
    const hits=m=>m.parts.filter(p=>Object.hasOwn(marked,p.id)).length
    const group=Number(personal)
    if(!canFilter)shelfFilters[group]='any'
    const match=shelfFilters[group]
    const eligible=match==='any'?rows:rows.filter(m=>match==='all'?hits(m)===m.parts.length:hits(m)>0)
    const terms=fold(query).split(/\s+/).filter(Boolean)
    const shown=terms.length?eligible.filter(m=>{
      const text=fold([m.title,m.note,...m.parts.map(p=>flavorMatches(lookup(p.id)))].join(' '))
      return terms.every(t=>text.includes(t))
    }):eligible
    const noMatches=empty('Микс не найден','Измените запрос или попробуйте другой раздел.',
      '<button class="btn" data-action="clear-search">Очистить поиск</button>')
    const noRows=personal?empty('Здесь будут ваши миксы','Сохраните идею из подборки или соберите собственный состав.',
      '<a class="btn" href="#mixes">Посмотреть идеи</a>'):
      empty('Идей пока нет','После публикации редактором здесь появятся миксы из этого каталога.')
    const noShelf=empty('Пока нет совпадений','На полке учитываются ваши избранные вкусы и отметки «Хочу» и «Пробовал».',
      '<button class="btn" data-no-filter>Показать все составы</button>')
    root.innerHTML=`<div class="detail-tools">${back}${draft?.parts.length?`<a class="link mix-resume" href="${compose}">Продолжить черновик ${icon('next',16)}</a>`:''}</div>
      <div class="mix-heading"><h1>Миксы</h1>
        ${flavors.length>=2?`<button class="btn primary" data-new>${icon('plus',18)} Собрать микс</button>`:''}
      </div>
      <div class="mix-switch">
        <a class="chip" href="#mixes" ${personal?'':'aria-current="page"'}>Идеи <small>${visible.length}</small></a>
        <a class="chip" href="${mine}" ${personal?'aria-current="page"':''}>Мои миксы <small>${saved.length}</small></a>
        ${personal?'<button class="round mix-transfer" aria-label="Перенос миксов" title="Перенос миксов" data-transfer>'+icon('download',18)+'</button>':''}
      </div>
      ${canFilter?`<label class="mix-filter">${icon('bookmark',16)}
        <select aria-label="Вкусы с полки">
          <option value="any">Любые вкусы</option>
          <option value="some">Хотя бы один с полки</option>
          <option value="all">Все вкусы с полки</option>
        </select></label>`:''}
      ${notice()}
      ${flavors.length<2?empty('Недостаточно вкусов','Для микса нужны хотя бы два видимых вкуса.',returnLink):
        !shown.length?match!=='any'&&!eligible.length?noShelf:terms.length?noMatches:noRows:
        `<p class="mix-context hint" role="status">${terms.length||match!=='any'?'Найдено · '+shown.length:
          personal?'Сохранены в этом браузере.':'demo'===source?'Примеры на вымышленных вкусах. Можно сохранить свою версию.':'Подборка редакции'}</p>
          <div class="mix-grid"></div>${shown.length>18?'<button class="btn more" data-next>Ещё миксы</button>':''}`}`
    const grid=root.querySelector('.mix-grid')
    let cursor=0
    function more(){
      const batch=shown.slice(cursor,cursor+18)
      grid.insertAdjacentHTML('beforeend',batch.map(m=>mixCard(m,lookup,{
        mine:personal,temporary:personal&&book.temporary(m.id),onShelf:hits(m)
      })).join(''))
      if(cursor)grid.children[cursor].focus({preventScroll:true})
      cursor+=batch.length
      if(cursor===shown.length)root.querySelector('[data-next]')?.remove()
    }
    if(grid)more()
    const filter=root.querySelector('select')
    function choose(value){
      shelfFilters[group]=value
      hub(root,personal,query)
      root.querySelector('select')?.focus({preventScroll:true})
    }
    if(filter){
      filter.value=match
      filter.onchange=()=>choose(filter.value)
    }
    root.onclick=e=>{
      if(e.target.closest('[data-new]'))newMix()
      if(e.target.closest('[data-next]'))more()
      if(e.target.closest('[data-no-filter]'))choose('any')
      if(e.target.closest('[data-transfer]'))transferMixes(flavors,book,(count,temporary)=>{
        shelfFilters[group]='any'
        go(mine,{replace:true})
        inform('Добавлено миксов · '+count+(temporary?' (временно · '+temporary+')':''))
      })
    }
  }

  function missing(root){
    root.innerHTML=empty('Микс недоступен','Возможно, ссылка неполная или в этом каталоге нет одного из вкусов.',returnLink)
  }
  function show(root,mix,kind){
    if(!mix||!validMix(mix.parts,flavors))return missing(root)
    const personal=kind==='saved',idea=kind==='idea'
    const {parts,title}=mix
    const label=personal?'Мой микс':idea?(source==='demo'?'Демо · идея':'Подборка редакции'):'Состав по ссылке'
    root.innerHTML=`<div class="detail-tools">${back}
      <a class="link" href="${personal?mine:'#mixes'}">${personal?'Мои миксы':'Все миксы'} ${icon('arrow',17)}</a>
      <button class="round" data-share aria-label="Поделиться составом">${icon('share',18)}</button>
    </div>${notice()}
    <section class="mix-cover">${mixArt(parts,lookup)}
      <div class="mix-story">
        <span class="mix-eyebrow">${label}</span>
        <h1>${esc(title)}</h1>
        <div class="mix-composition">${mixBar(parts)}
          ${mixRows(parts,lookup)}
        </div>
        <div class="mix-shelf" hidden></div>
        <div class="actions">
          <button class="btn primary" data-primary>${icon(personal?'edit':'bookmark',17)} ${personal?'Редактировать':'Сохранить себе'}</button>
          <button class="btn" data-variation>${personal?'Создать копию':'Изменить состав'}</button>
        </div>
      </div>
    </section>
    ${personal?`<section class="block mix-private"><h2>Моё впечатление ${mix.rating?star(mix.rating,true):''}</h2>
      <p>${esc(mix.note||'Вы можете записать личную заметку об этом составе.')}</p>
      <div class="actions"><button class="link" data-note-mix>${icon('edit',16)} Оценка и заметка</button>
      <button class="link" data-delete>Удалить микс</button></div></section>`:''}
    <div class="profile-grid mix-summary-grid">${describeMix(parts,flavors)}</div>`
    const version=()=>({title:idea?title:'',parts,note:'',rating:0})
    const update=()=>({...mix,base:mix})
    const formDraft=personal?update():version()
    // Adapting a personal recipe from its detail page always starts a copy.
    connectShelf(root,{flavors,lookup,shelf,parts:()=>parts,
      onApply:next=>start({...version(),original:parts,parts:next})})()
    root.querySelector('[data-primary]').onclick=()=>personal?start(update()):save(formDraft)
    root.querySelector('[data-variation]').onclick=()=>start(version())
    root.querySelector('[data-share]').onclick=()=>share(parts)
    if(personal){
      root.querySelector('[data-note-mix]').onclick=()=>save(formDraft)
      root.querySelector('[data-delete]').onclick=()=>confirmMix({
        title:'Удалить микс?',explain:'«'+title+'» исчезнет из вашей книги вместе с личной заметкой.',action:'Удалить',
        onAccept(){
          const res=book.remove(mix)
          if(res.error==='storage'){
            if(!root.querySelector('.mix-private [role=alert]')){
              root.querySelector('.mix-private').insertAdjacentHTML('beforeend','<p class="mix-warning" role="alert">Не удалось удалить микс. Проверьте доступ к хранилищу и повторите попытку.</p>')
            }
            return
          }
          if(draft?.base?.id===mix.id && res.ok) draft=null
          go(mine,{replace:true})
          inform(res.ok?'Микс удалён':'Запись уже изменена в другой вкладке. Проверьте её ещё раз.')
        }
      })
    }
  }
  function screen(route,query){
    const [mode,id,...tail]=route
    const root=document.createElement('div')
    root.className='mix-page'
    if(tail.length || (id && !['idea','saved','share'].includes(mode))) missing(root)
    else if(mode==='edit' && !draft){
      root.innerHTML=empty('Черновика нет','Соберите новый микс или откройте свой рецепт.',returnLink+'<a class="btn" href="#mixes/mine">Мои миксы</a>')
    }
    else if(!mode || mode==='mine')hub(root,mode==='mine',query)
    else if(mode==='idea')show(root,visible.find(m=>m.id===id),mode)
    else if(mode==='saved')show(root,book.get(id),mode)
    else if(mode==='edit' && draft)return mixEditor(draft,{
      flavors,lookup,shelf,share,save:value=>save(value,true),
      discard:()=>confirmMix({title:'Сбросить черновик?',explain:'Сохранённые рецепты останутся в книге.',
        action:'Сбросить',onAccept:()=>{draft=null;go('#mixes',{replace:true})}})
    })
    else if(mode==='share'){
      root.innerHTML='<p role="status">Проверяем состав…</p>'
      decodeMix(id,flavors,source).then(parts=>{
        if(!root.isConnected)return
        if(!parts)return missing(root)
        show(root,{parts,title:'Микс из '+parts.length+' вкусов'},'shared')
      })
    }else missing(root)
    return root
  }

  return {screen,cardAction,fromCard,newMix,forFlavor,
    banner:()=>flavors.length>1?mixBanner():'',
    link:()=>flavors.length>1?`<a href="${mine}" class="link mix-book-link">${icon('layers',18)} Мои миксы</a>`:''}
}
