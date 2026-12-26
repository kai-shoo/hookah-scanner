const shapes = {
  home:'M3 10.5 12 3l9 7.5v9a1.5 1.5 0 0 1-1.5 1.5H15v-7H9v7H4.5A1.5 1.5 0 0 1 3 19.5Z',
  grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  shelf:'M4 5v15 M9 3v17 M14 7l4 13 M17 6l4 13',
  diary:'M5 5a2 2 0 0 1 2-2h12v18H7a2 2 0 0 1-2-2ZM5 19a2 2 0 0 1 2-2h12M9 7h6m-6 4h4',
  heart:'M20 5.7a5.4 5.4 0 0 0-7.7.2l-.3.4-.3-.4A5.4 5.4 0 0 0 4 5.7c-2.8 2.8-2.1 6.4.3 8.8L12 21l7.7-6.5c2.4-2.4 3.1-6 .3-8.8Z',
  person:'M16.2 7.5a4.2 4.2 0 1 1-8.4 0 4.2 4.2 0 0 1 8.4 0ZM4 21a8 7 0 1 1 16 0',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5',
  scan:'M3 8V5q0-2 2-2h3m8 0h3q2 0 2 2v3M3 16v3q0 2 2 2h3m8 0h3q2 0 2-2v-3M7 8v8m3-8v8m4-8v8m3-8v8',
  next:'m9 5 7 7-7 7',prev:'m15 5-7 7 7 7',down:'m6 9 6 6 6-6',
  arrow:'M4 12h16M13 5l7 7-7 7',back:'M20 12H4M11 5l-7 7 7 7',out:'M6 18 18 6M6 6h12v12',
  close:'m6 6 12 12M6 18 18 6',plus:'M12 4v16M4 12h16',minus:'M4 12h16',check:'m4 12 5 5L20 6',
  filter:'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
  star:'m12 2.7 2.9 6 6.6.9-4.8 4.7 1.1 6.6L12 17.7l-5.8 3.2 1.1-6.6-4.8-4.7 6.6-.9z',
  sparkle:'M10 3c1.1 6.6 2.4 8.4 8 9.5-5.6 1.1-6.9 3-8 9.5-1.1-6.5-2.4-8.4-8-9.5C7.6 11.4 8.9 9.6 10 3ZM19 2v6m-3-3h6',
  bookmark:'M6 3h12a1 1 0 0 1 1 1v17l-7-4.6L5 21V4a1 1 0 0 1 1-1Z',
  edit:'M16 4 4 16l-1 5 5-1L20.5 7.5a3 3 0 0 0-4.3-4.3ZM14 6l4 4',
  share:'M12 15V3m-5 5 5-5 5 5M5 11H3v9h18v-9h-2',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  sort:'M8 3v18m-4-4 4 4 4-4m4 4V3m-4 4 4-4 4 4',
  info:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v5m0-9v.4',
  layers:'M2 7.5 12 3l10 4.5L12 12ZM2 12l10 4.5L22 12M2 16.5 12 21l10-4.5',
  pin:'M17 11l-4-6-4 6m4-6v15M5 20h14'
}
export function icon(name, size = 20, solid = false) {
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${solid?'currentColor':'none'}" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${shapes[name]}"/></svg>`
}
export const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
export const tone = color => /^#[0-9a-f]{6}$/i.test(color) ? color : '#dfbfa5'
export const stages = {top:'Начальные ноты', heart:'Сердце', finish:'Послевкусие'}
export const notesOf = flavor => [...new Set(Object.keys(stages).flatMap(stage=>flavor.notes[stage]))]
export const number = score => Number(score).toFixed(1).replace('.',',')
export const rubrics = {home:'Открытия',catalog:'Каталог',scan:'Сканер',shelf:'Моя полка',profile:'Профиль'}
export const plurals = (n,one,two,many) => n%100>=11 && n%100<=14 ? many : n%10===1 ? one : n%10>=2 && n%10<=4 ? two : many
export const countLabel = n => `${n} ${plurals(n,'вкус','вкуса','вкусов')}`
export const star = (value, mine = false) => `<span class="star${mine?' mine':''}">${icon('star',15,true)} ${number(value)}</span>`

const accordArt = {
  Цитрусовый:1,Ягодный:7,Фруктовый:5,Тропический:3,Холодок:4,Десертный:9,Цветочный:13,
  Сладкий:6,Кислый:8,Терпкий:14,Сливочный:15,Пряный:12,Ореховый:9,Травяной:10,Кофейный:17,Древесный:12
}
// These numbers refer to the transparent, nine-cell ingredient sheets.
// Unknown editorial notes keep their original label and don't acquire a guessed image.
const botanicals = new Map([
  ['грейпфрут',1],['помело',1],['чёрная смородина',2],['мята',4],['ментол',4],['персик',5],['нектарин',5],
  ['пломбир',6],['лайм',8],['шоколад',9],['тёмный шоколад',9],['какао',9],['лимон',10],['юдзу',10],
  ['зелёное яблоко',11],['яблоко',11],['груша',12],['личи',13],['виноград',14],
  ['арбуз',16],['кофе',17],['гранат',18],['вишня',19],['черешня',19],
  ['апельсин',20],['красный апельсин',20],['мандарин',20],['мёд',21],['дыня',22],
  ['белый виноград',23],['чай',24],['белый чай',24],['чёрный чай',24],['зелёный чай',24],
  ['сливки',25],['роза',26],['розовая вода',26],['кардамон',27],['бадьян',27],
  ['базилик',28],['гвоздика',29],['корица',30],['цедра',31],['лист смородины',32],['папайя',33],
  ['эвкалипт',34],['мелисса',35],['цветы персика',36],
  ['тоник',37],['вишнёвая косточка',38],['морская соль',39],['яблочная кожура',40],['виноградная кожица',41],
  ['дуб',42],['клюква',43],['ваниль',44],['фундук',45],
  ['малина',46],['клубника',47],['ежевика',48],['черника',49],['манго',50],['маракуйя',51],
  ['карамель',52],['ананас',53],['кокос',54]
].map(([key,value])=>[key.replaceAll('ё','е'),value]))
export const ingredient = note => botanicals.get(note.trim().toLowerCase().replaceAll('ё','е'))
const sheets=['',' rare',' aromas',' herbs',' nuance',' berries']
const pigments = ['#ffd4d6','#ffe0c4','#e5dcf4','#ffedb2','#ccede8','#ffe0ce','#f7e3c9','#fbd5e1','#e2f0be','#ecd9c9',
  '#f7ecbc','#e4edc4','#fae5be','#f5ddee','#e6ddfa','#ffeec2','#ffd8cf','#e6d3c7','#f9d1da']
export function artIndex(f) {
  return Number.isInteger(f.art) && f.art>=0 && f.art<pigments.length ? f.art : null
}
export function palette(f){
  const n = artIndex(f)
  return n===null ? `color-mix(in srgb,${tone(f.accords[0]?.color)} 24%, #fff)` : pigments[n]
}
export function sprite(n){
  if (n===0) return '<img class="cherry" src="atlas/cherry.webp" alt="" draggable="false">'
  const pos=(n-1)%9
  return `<span aria-hidden="true" class="cutout${sheets[Math.floor((n-1)/9)]}" style="background-position:${pos%3*50}% ${Math.floor(pos/3)*50}%"></span>`
}
export function art(f) {
  if(f.photo && f.photo==='covers/'+f.id && /^local-\d+$/.test(f.id))
    return `<img class="cover" src="${esc(f.photo)}" alt="" loading="lazy">`
  const idx=artIndex(f)
  if(idx===0) return sprite(0)
  if(idx!==null){
    const position=(idx-1)%9
    // Both transparent sheets have nine packs. The blank gutters aren't equal.
    const x=(idx<=9?[2.45,49.9,97.6]:[1.65,49.8,98.1])[position%3]
    const y=(idx<=9?[3.28,50.35,98.4]:[4,49.9,97.1])[Math.floor(position/3)]
    return `<span aria-hidden="true" class="composition">
      <span class="tin${idx>9?' second':''}" style="background-position:${x}% ${y}%"></span>${sprite(idx)}</span>`
  }
  const illustration=notesOf(f).map(ingredient).find(Boolean)
  const layers=f.accords.slice(0,4).map((a,i)=>`<i style="--dye:${tone(a.color)};--i:${i}"></i>`).join('')
  return `<span class="abstract${illustration?' illustrated':''}" aria-hidden="true">${layers}${illustration?sprite(illustration):''}</span>`
}
export function quickAccords(all) {
  const preferred = Object.keys(accordArt)
  const sorted = [...all].sort((a,b)=>(preferred.indexOf(a.name)+1||99)-(preferred.indexOf(b.name)+1||99))
  return sorted.slice(0,8).map(a=>{
    const n=Object.hasOwn(accordArt,a.name)?accordArt[a.name]:null
    return `<button class="accord-tile" data-accord="${esc(a.name)}" style="--wash:${n?pigments[n]:tone(a.color)+'33'}">
      <span class="tile-visual">${n?sprite(n):icon('layers',34)}</span><span>${esc(a.name)}</span></button>`
  }).join('')
}

export function header(){
  return `<div class="wrap top-line">
    <a class="brand" data-route="home" href="#home" aria-label="Слой, на главную"><img src="atlas/mark.svg" width="38" height="38" alt="">слой</a>
    <nav class="major" aria-label="Навигация">${['home','catalog','mixes','shelf'].map(key=>`<a data-route="${key}" href="#${key}">${rubrics[key]||'Миксы'}</a>`).join('')}</nav>
    <form class="search" role="search" autocomplete="off">${icon('search',20)}<input name="search" type="search" aria-label="Поиск по каталогу" placeholder="Вкус, бренд или нота" maxlength="128" enterkeyhint="search"><kbd>/</kbd><button type="button" aria-label="Очистить поиск" data-action="clear-search" hidden>${icon('close',18)}</button></form>
    <a class="scan-link" href="#scan" aria-label="Сканировать упаковку">${icon('scan',21)}<span>Сканировать</span></a>
    <a class="profile-link" data-route="profile" href="#profile" aria-label="Профиль">${icon('person',21)}</a>
  </div>
  <div id="camera-session" hidden>
    <div class="wrap">
      <span role="status">Камера на паузе <small>до 1 минуты</small></span>
      <button data-action="resume-camera">${icon('scan',18)} Сканировать ещё</button>
      <button data-action="end-camera" aria-label="Выключить камеру">Выключить</button>
    </div>
  </div>`
}
export function tabs(){
  return Object.entries(rubrics).map(([key,title])=>`<a href="#${key}" data-route="${key}"><span>${icon(({catalog:'grid',profile:'person'})[key]||key, key==='scan'?26:22)}</span>${title}</a>`).join('')
}

export function strength(value) {
  return `<span class="strength" title="Крепость ${value} из 5" aria-label="Крепость ${value} из 5"><i>${[1,2,3,4,5].map(i=>`<b class="${i<=value?'on':''}"></b>`).join('')}</i><span>${value}/5</span></span>`
}
export function favorite(f,entry){
  return `<button class="round favorite" data-like="${esc(f.id)}" aria-label="${entry?.favorite?'Убрать из избранного':'В избранное'} · ${esc(f.name)}" aria-pressed="${!!entry?.favorite}">${icon('heart',21,entry?.favorite)}</button>`
}
function maker(f){
  return `<span class="maker">${esc(f.brand)}${f.line?`<span> · ${esc(f.line)}</span>`:''}</span>`
}
export function tags(f,limit=3){
  return f.accords.slice(0,limit).map(a=>`<button class="tag" data-accord="${esc(a.name)}"><i style="--dye:${tone(a.color)}"></i>${esc(a.name)}</button>`).join('')
}
export function hero(f, entry, step, total) {
  return `<section class="hero" aria-label="В фокусе" style="--wash:${palette(f)}" data-art="${artIndex(f)}">
    <a aria-hidden="true" class="hero-art" tabindex="-1" href="#flavor/${esc(f.id)}">${art(f)}</a>
    <div class="hero-copy">
      <div class="hero-top"><span class="feature">${icon('sparkle',16,true)}В фокусе</span>${maker(f)}</div>
      <h1>${esc(f.name)}</h1>
      <p>${esc(f.description)}</p>
      <div class="hero-tags">${tags(f)}</div>
      <div class="actions"><a href="#flavor/${esc(f.id)}" class="btn primary">О вкусе ${icon('arrow',19)}</a>${favorite(f,entry)}</div>
    </div>
    ${total>1?`<div class="switcher"><button class="round" data-slide="-1" aria-label="Предыдущий вкус">${icon('prev',19)}</button>
     <span>${step+1}<i> / ${total}</i></span>
     <button class="round" data-slide="1" aria-label="Следующий вкус">${icon('next',19)}</button></div>`:''}
  </section>`
}
export function card(f,{entry, rating, reason, badge, compact = false}={}){
  const url = '#flavor/'+esc(f.id)
  return `<article class="flavor${compact?' compact':''}" data-result="${esc(f.id)}">
    <a href="${url}" class="card-main" aria-label="${esc(f.brand)} · ${esc(f.name)}">
      <div class="card-art" style="--wash:${palette(f)}">${art(f)}
        ${entry?.tried||entry?.want?`<span class="mark">${entry.tried?icon('check',14)+' Пробовал':icon('bookmark',13)+' Хочу'}</span>`:''}
      </div>
      <div class="card-head">${maker(f)}${strength(f.strength)}</div>
      <div class="card-title"><h3>${esc(f.name)}</h3>${rating?.count?star(rating.average):entry?.rating?star(entry.rating,true):''}</div>
    </a>
    ${favorite(f,entry)}
    ${reason?`<p class="reason">${icon('sparkle',14)} ${esc(reason)}</p>`:badge||`<div class="card-tags">${tags(f,2)}</div>`}
  </article>`
}

export function bars(accords){
  return `<div class="bars">${accords.map(a=>`<button data-accord="${esc(a.name)}" aria-label="${esc(a.name)}, ${a.intensity??a.score} из 100">
      <span class="bar" style="--dye:${tone(a.color)};--value:${a.intensity??a.score}%"></span>
      <span class="bar-name">${esc(a.name)}</span><strong>${a.intensity??a.score}</strong></button>`).join('')}</div>`
}
export function pyramid(f){
  const list=Object.entries(stages).filter(([stage])=>f.notes[stage]?.length)
  if(!list.length) return ''
  function noteChip(note){
    const image=ingredient(note)
    return `<button data-note="${esc(note)}" class="chip">${image?sprite(image):''}${esc(note)}</button>`
  }
  return `<section class="pyramid"><h2>Пирамида вкуса</h2>
   ${list.map(([stage,label])=>`<div class="stage">
     <span class="level" aria-hidden="true">${[1,2,3].map(n=>`<i class="${n===Object.keys(stages).indexOf(stage)+1?'on':''}"></i>`).join('')}</span>
     <div><h3>${label}</h3><div class="row-tags">${f.notes[stage].map(noteChip).join('')}</div></div></div>`).join('')}
    <a class="link find-pyramid" href="#pyramid">${icon('layers',17)} Поиск по пирамиде ${icon('arrow',16)}</a>
  </section>`
}
export function empty(title,message,action=''){
  return `<section class="empty">${icon('layers',34)}<h2>${esc(title)}</h2><p>${esc(message)}</p>${action}</section>`
}
