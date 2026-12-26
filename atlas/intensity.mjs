import {accordFor,selectFlavors} from './taste.mjs'
import {countLabel,esc,tone} from './ui.mjs'

const thresholds=[0,50,75]

export function intensityPanel(flavors,state,href){
  if(state.include?.length!==1) return ''
  const [name]=state.include
  const current=thresholds.includes(state.intensity)?state.intensity:0
  // Count each option against the other filters, even when the current threshold has no matches.
  const matches=selectFlavors(flavors,{...state,intensity:0,sort:'default'})
  const sample=matches[0] ?? flavors.find(f=>accordFor(f,name))
  const accord=sample && accordFor(sample,name)
  const scores=matches.map(f=>accordFor(f,name).intensity)
  const links=thresholds.map(intensity=>{
    const label=intensity?'От '+intensity:'Любая'
    const count=intensity?scores.filter(score=>score>=intensity).length:scores.length
    return `<a class="chip" data-intensity="${intensity}" href="${esc(href({...state,intensity}))}"${current===intensity?' aria-current="true"':''}
      aria-label="${label} · ${countLabel(count)}">${label}<small>${count}</small></a>`
  }).join('')
  return `<section class="intensity-panel" aria-labelledby="intensity-title" style="--dye:${tone(accord?.color)}">
    <div><h2 id="intensity-title">Интенсивность · <bdi>${esc(accord?.name ?? name)}</bdi></h2>
      <p>Чем ближе к 100, тем ярче аккорд. Крепость оценивают от 1 до 5.</p></div>
    <div class="intensity-options">${links}</div>
  </section>`
}

export function intensityBadge(flavor,accordName){
  const accord=accordFor(flavor,accordName)
  const value=accord?.intensity
  if(!Number.isInteger(value) || value<0 || value>100) return ''
  return `<div class="intensity-badge" style="--dye:${tone(accord.color)};--value:${value}%"
    role="meter" aria-label="Интенсивность · ${esc(accord.name)}" aria-valuemin="0" aria-valuemax="100"
    aria-valuenow="${value}" aria-valuetext="${value} из 100">
    <bdi>${esc(accord.name)}</bdi><span><strong>${value}</strong> из 100</span>
  </div>`
}
