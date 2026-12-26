import {esc,icon} from './ui.mjs'
import {addPart,equalMix,removePart,setPercent,pairSuggestions} from './mix-model.mjs'
import {describeMix,mixBar,mixCount,mixPartsLabel,mixRows,pickRow} from './mix-view.mjs'
import {choosePart} from './mix-panels.mjs'
import {connectShelf,compareOriginal,changedParts} from './mix-adapt.mjs'

export function mixEditor(draft,{flavors,lookup,shelf,save,share,discard}){
  const root=document.createElement('div')
  root.className='mix-page mix-editor'
  root.innerHTML=`<div class="detail-tools">
    <button class="link" data-action="back">${icon('back',19)} Назад</button>
    <button class="link mix-clear">Сбросить</button>
  </div>
  <div class="mix-heading"><h1>${draft.base?'Правка микса':'Новый микс'}</h1>
    <span class="sub-count"></span></div>
  <div class="mix-layout">
    <section class="block mix-builder" aria-label="Состав">
      <div class="mix-split">
        <h2>Состав <span>100%</span></h2>
        <button class="link" data-equal>${icon('sort',16)} Поровну</button>
      </div>
      <div class="mix-total"></div>
      <div class="mix-parts"></div>
      <div class="mix-shelf" hidden></div>
      <div class="mix-builder-foot">
        <button class="btn mix-add">${icon('plus',18)} Добавить вкус</button>
        <p class="hint" data-help></p>
      </div>
      <div class="mix-editor-actions">
        <button class="btn primary" data-save>${icon('bookmark',17)} ${draft.base?'Далее':'Сохранить микс'}</button>
        <button class="round" data-share aria-label="Поделиться составом">${icon('share',18)}</button>
      </div>
      <button class="link mix-review" data-review-original hidden>${icon('layers',17)} Сравнить с исходным</button>
      <div class="mix-quick" hidden></div>
      <span class="mix-sr" role="status" aria-atomic="true"></span>
    </section>
    <div class="mix-result"></div>
  </div>`

  const $=selector=>root.querySelector(selector)
  const add=$('.mix-add'),equal=$('[data-equal]'),result=$('.mix-result')
  const review=$('[data-review-original]')
  const refreshShelf=connectShelf(root,{flavors,lookup,shelf,parts:()=>draft.parts,
    onApply(next,index){
      draft.original??=draft.parts
      draft.parts=next
      rebuild(`[data-swap="${index}"]`)
    }})
  review.onclick=()=>compareOriginal(draft.original,draft.parts,flavors,lookup,()=>{
    draft.parts=draft.original
    rebuild('input[type=number]')
  })
  function paint(){
    // Number inputs commit on blur. Reveal the comparison below all actions
    // so the button being pressed never moves between pointerdown and click.
    review.hidden=!changedParts(draft.original,draft.parts)
    $('.mix-total').innerHTML=mixBar(draft.parts)
    result.innerHTML=draft.parts.length>=2?describeMix(draft.parts,flavors):''
    result.hidden=!result.innerHTML
  }
  function announce(){
    $('.mix-sr').textContent=mixPartsLabel(draft.parts,lookup)
  }
  function rebuild(focus){
    active=null
    const n=draft.parts.length
    $('.sub-count').textContent=mixCount(draft.parts)
    $('.mix-parts').innerHTML=mixRows(draft.parts,lookup,true)
    refreshShelf()
    if(n===flavors.length){
      for(const b of root.querySelectorAll('[data-swap]')){
        b.disabled=true
        b.setAttribute('aria-label',lookup(draft.parts[Number(b.dataset.swap)].id).name)
        b.querySelector(':scope > .icon')?.remove()
      }
    }
    const quick=$('.mix-quick')
    const picks=n===1?pairSuggestions(draft.parts,flavors,'common').slice(0,3):[]
    quick.hidden=!picks.length
    quick.innerHTML=picks.length?'<h3>Что у них общего</h3>'+picks.map(({flavor,reason})=>pickRow(flavor,reason)).join(''):''
    $('.mix-builder').classList.toggle('not-ready',n<2)
    $('.mix-layout').classList.toggle('mix-start',n<2)
    $('.mix-split span').hidden=!n
    equal.hidden=n<2
    add.hidden=n>=5||n>=flavors.length
    $('.mix-clear').hidden=!n
    $('.mix-editor-actions').hidden=n<2
    $('[data-help]').textContent=n===0?'Начните с любого вкуса. Дальше можно подобрать похожий или добавить новый аккорд.':
      n===1?'Добавьте второй вкус из каталога или с полки.':
        'Меняйте долю ползунком или введите число. Остальные доли подстроятся.'
    paint()
    if(focus){
      announce()
      const target=$(focus)
      ;(target&&!target.hidden?target:$('[data-save]')).focus()
    }
  }

  function pick(replace){
    if(replace!=null && flavors.length===draft.parts.length) return
    choosePart({flavors,parts:draft.parts,shelf,replace,onPick(id){
      if(replace!=null){
        draft.parts=draft.parts.map((p,i)=>i===replace?{...p,id}:p)
      }else draft.parts=addPart(draft.parts,id)
      rebuild(replace!=null?`[data-swap="${replace}"]`:'.mix-add')
    }})
  }

  // Keep the active slider mounted during a drag. Always redistribute from
  // its starting proportions, not from already rounded intermediate frames.
  let start,active
  function begin(input){
    start=draft.parts
    active=input
  }
  function set(input,raw){
    const index=Number(input.closest('.mix-row').dataset.index)
    const source=active===input?start:draft.parts
    draft.parts=setPercent(source,source[index].id,raw)
    for(const [i,p] of draft.parts.entries()){
      const row=$('.mix-parts').children[i]
      row.querySelector('input[type=number]').value=p.percent
      const range=row.querySelector('input[type=range]')
      range.value=p.percent
      range.setAttribute('aria-valuetext',p.percent+'%')
    }
    paint()
  }
  root.addEventListener('pointerdown',e=>{
    if(e.target.matches('input[type=range]')) begin(e.target)
  })
  root.oninput=e=>{
    if(e.target.matches('input[type=range]')){
      if(active!==e.target) begin(e.target)
      set(e.target,e.target.valueAsNumber)
    }
  }
  root.onchange=e=>{
    if(e.target.matches('input[type=number]')) set(e.target,e.target.valueAsNumber)
    if(e.target.matches('input')){active=null;announce()}
  }
  root.onkeydown=e=>{
    if(e.target.matches('input[type=number]') && e.key==='Enter'){e.preventDefault();e.target.blur()}
  }
  root.onclick=e=>{
    const button=e.target.closest('button')
    if(!button) return
    if(button.hasAttribute('data-pick')){
      draft.parts=addPart(draft.parts,button.dataset.pick)
      rebuild('.mix-add')
    }else if(button.hasAttribute('data-cut')){
      const index=Number(button.dataset.cut)
      draft.parts=removePart(draft.parts,draft.parts[index].id)
      rebuild('.mix-add')
    }else if(button.hasAttribute('data-swap')) pick(Number(button.dataset.swap))
    else if(button===equal){
      draft.parts=equalMix(draft.parts.map(p=>p.id))
      rebuild('[data-equal]')
    }else if(button===add) pick()
    else if(button.hasAttribute('data-save')) save(draft)
    else if(button.hasAttribute('data-share')) share(draft.parts)
    else if(button.matches('.mix-clear')) discard()
  }
  rebuild()
  return root
}
