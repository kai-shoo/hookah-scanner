// The standalone scanner and the local Rails lookup keep their own flows.
;(() => {
  if (document.getElementById('lookup')) return
  const embedded = window.parent !== window && location.search === '?atlas'
  const header = document.querySelector('header')
  const dialog = document.querySelector('dialog')
  const jump = document.createElement('a')
  jump.className = 'to-atlas'
  jump.textContent = 'Найти вкус по коду →'
  jump.hidden = true
  if (embedded) {
    document.documentElement.classList.add('in-atlas')
  } else {
    const home = document.createElement('a')
    home.className = 'atlas-home'
    home.href = './'
    home.textContent = 'К вкусам ↗'
    header.querySelector('small').replaceWith(home)
    dialog.querySelector('.result-actions').before(jump)
  }
  new MutationObserver(() => {
    if (!dialog.open) return
    const code = window.ScanCodes.gtin({
      type: dialog.querySelector('h2').textContent,
      text: dialog.querySelector('pre').textContent
    })
    if (embedded) {
      // Only a confirmed GTIN is exchanged. A QR string is never a route.
      if (code) window.parent.postMessage({kind: 'atlas-scan', gtin: code}, location.origin)
      return
    }
    jump.hidden = !code
    if (code) jump.href = './#package/' + code
    else jump.removeAttribute('href')
  }).observe(dialog, {attributes:true, attributeFilter:['open']})
  if(embedded && document.querySelector('#manual input') && document.querySelector('input[type=file]')?.onchange){
    document.documentElement.dataset.readerReady = 'true'
    window.parent.postMessage({kind:'atlas-ready'},location.origin)
  }
})()
