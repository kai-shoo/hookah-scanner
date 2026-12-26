import {esc,icon,tone} from './ui.mjs'

const dates = new Intl.DateTimeFormat('ru',{dateStyle:'medium'})
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/
const text = value=>typeof value==='string' && value.trim().length>0

function valid(review){
  return typeof review?.flavor==='string' && /^local-[1-9]\d{0,18}$/.test(review.flavor) &&
    (review.status===undefined || review.status==='published') &&
    text(review.nickname) && typeof review.body==='string' &&
    Number.isInteger(review.rating) && review.rating>=1 && review.rating<=5 &&
    Array.isArray(review.notes) && review.notes.every(text) &&
    text(review.date) && timestamp.test(review.date) && Number.isFinite(Date.parse(review.date))
}

function preview({nickname,rating,body,notes,date},flavor,index){
  const color = flavor.accords?.[0]?.color
  const description = body || notes.length ? `aria-describedby="recent-text-${index}"` : ''
  return `<li><a class="recent-card" href="#flavor/${esc(flavor.id)}?reviews=1"
      aria-label="Отзывы о вкусе ${esc(flavor.brand)} · ${esc(flavor.name)}. ${esc(nickname)}, ${rating} из 5" ${description}>
    <div class="recent-heading">
      <div><bdi class="maker">${esc(flavor.brand)}</bdi><h3 dir="auto">${esc(flavor.name)}</h3></div>
      <span class="star">${icon('star',16,true)}${rating}<small>/5</small></span>
    </div>
    ${description?`<div class="recent-text" id="recent-text-${index}">
      ${body?`<p dir="auto">${esc(body)}</p>`:''}
      ${notes.length?`<p class="recent-notes">Ноты · ${notes.map(n=>`<bdi>${esc(n)}</bdi>`).join(' · ')}</p>`:''}
    </div>`:''}
    <div class="recent-author">
      <span style="--dye:${tone(typeof color==='string'?color:'')}">${icon('person',15)}</span>
      <bdi>${esc(nickname)}</bdi><time datetime="${esc(date)}">${dates.format(new Date(date))}</time>
    </div>
  </a></li>`
}

export function recent(reviews,flavors){
  if(!Array.isArray(reviews) || !Array.isArray(flavors)) return ''
  const cards = []
  for(const review of reviews){
    if(!valid(review)) continue
    const flavor = flavors.find(f=>f?.id===review.flavor)
    if(!text(flavor?.name) || !text(flavor.brand)) continue
    cards.push(preview(review,flavor,cards.length))
    if(cards.length===6) break
  }
  if(!cards.length) return ''
  return `<section class="section recent" aria-labelledby="recent-title">
    <div class="section-head"><h2 id="recent-title">Недавние отзывы</h2></div>
    <ul class="recent-feed" role="list">${cards.join('')}</ul>
  </section>`
}
