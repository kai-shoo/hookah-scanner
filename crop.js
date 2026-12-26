;(function(){
  'use strict'

  function element(tag,text){
    const node = document.createElement(tag)
    if(text) node.textContent = text
    if(tag === 'button') node.type = 'button'
    return node
  }

  const clamp = (value,min,max)=>Math.min(max,Math.max(min,value))

  // All edges are integer coordinates in the oriented image, never CSS pixels.
  function adjust(start,corner,dx,dy,width,height){
    let {x,y,w,h} = start
    if(!corner){
      x = clamp(x+dx,0,width-w)
      y = clamp(y+dy,0,height-h)
    } else {
      const minW = Math.min(24,width), minH = Math.min(24,height)
      if(corner.includes('w')){
        const left = clamp(x+dx,0,x+w-minW)
        w += x-left
        x = left
      } else w = clamp(w+dx,minW,width-x)
      if(corner.includes('n')){
        const top = clamp(y+dy,0,y+h-minH)
        h += y-top
        y = top
      } else h = clamp(h+dy,minH,height-y)
    }
    return {x,y,w,h}
  }

  function create({container,onResult,onCancel}){
    const panel = element('section')
    panel.className = 'scan-crop'
    panel.setAttribute('aria-label','Выделение кода')
    const heading = element('h2','Область кода')
    const status = element('p')
    status.setAttribute('role','status')
    const warning = element('p')
    warning.setAttribute('role','alert')
    const editor = element('div')
    const hint = element('p','Перетащите рамку или её угол. Стрелки двигают рамку, Shift со стрелками меняет размер.')
    const stage = element('div')
    stage.className = 'crop-stage'
    const preview = element('canvas')
    preview.setAttribute('role','img')
    preview.setAttribute('aria-label','Выбранное фото')
    const frame = element('button')
    frame.className = 'crop-frame'
    frame.setAttribute('aria-label','Переместить рамку стрелками, изменить размер с Shift')
    stage.append(preview,frame)
    for(const [corner,label] of Object.entries({nw:'Верхний левый',ne:'Верхний правый',sw:'Нижний левый',se:'Нижний правый'})){
      const handle = element('button')
      handle.className = 'crop-handle'
      handle.dataset.corner = corner
      handle.setAttribute('aria-label',label+' угол, переместить стрелками')
      stage.append(handle)
    }
    const actions = element('div')
    actions.className = 'crop-actions'
    const rotate = element('button','Повернуть 90°')
    const reset = element('button','Сбросить')
    const submit = element('button','Распознать область')
    submit.className = 'crop-submit'
    const cancel = element('button','Отменить')
    cancel.className = 'crop-cancel'
    actions.append(rotate,reset)
    editor.append(stage,hint,actions,submit)
    panel.append(heading,status,warning,editor,cancel)
    container.replaceChildren(panel)

    let active,previous,drag,box,width,height,turns

    function stopDrag(){
      if(drag && stage.hasPointerCapture(drag.id)) stage.releasePointerCapture(drag.id)
      drag = null
    }

    function discardImage(current){
      current.image.onload = current.image.onerror = null
      current.image.removeAttribute('src')
      if(current.url) URL.revokeObjectURL(current.url)
      current.url = null
      current.finish()
    }

    function release(){
      stopDrag()
      const current = active
      active = null
      if(current) discardImage(current)
      preview.width = preview.height = 0
      editor.hidden = true
    }

    function clear(){
      const restore = panel.contains(document.activeElement)
      release()
      container.hidden = true
      status.textContent = warning.textContent = ''
      const target = previous
      previous = null
      if(restore) target?.focus()
    }

    function render(){
      const {x,y,w,h} = box
      stage.style.setProperty('--left',100*x/width+'%')
      stage.style.setProperty('--right',100*(x+w)/width+'%')
      stage.style.setProperty('--top',100*y/height+'%')
      stage.style.setProperty('--bottom',100*(y+h)/height+'%')
      status.textContent = w+' × '+h+' пикс. · X '+x+' · Y '+y
    }

    // HTMLImageElement supplies EXIF-oriented dimensions and pixels. Apply only
    // the user's extra quarter turns, with the same transform for both canvases.
    function draw(canvas,area,limit){
      const scale = Math.min(1,limit/Math.max(area.w,area.h))
      canvas.width = Math.max(1,Math.round(area.w*scale))
      canvas.height = Math.max(1,Math.round(area.h*scale))
      const ctx = canvas.getContext('2d')
      ctx.scale(canvas.width/area.w,canvas.height/area.h)
      ctx.translate(-area.x,-area.y)
      ctx.translate(turns===1 || turns===2 ? width : 0,turns>=2 ? height : 0)
      ctx.rotate(turns*Math.PI/2)
      ctx.drawImage(active.image,0,0)
    }

    function redraw(){
      stopDrag()
      draw(preview,{x:0,y:0,w:width,h:height},1280)
      stage.style.aspectRatio = width+' / '+height
      stage.style.maxWidth = 48*width/height+'vh'
      render()
    }

    function resetBox(){
      turns = 0
      width = active.image.naturalWidth
      height = active.image.naturalHeight
      const inset = size=>Math.max(0,Math.min(Math.round(size/10),Math.floor((size-24)/2)))
      const x = inset(width), y = inset(height)
      box = {x,y,w:width-2*x,h:height-2*y}
      redraw()
    }

    function ready(){
      return active && !editor.hidden && !active.saving
    }

    rotate.onclick = ()=>{
      if(!ready()) return
      const {x,y,w,h} = box
      box = {x:height-y-h,y:x,w:h,h:w}
      const oldWidth = width
      width = height
      height = oldWidth
      turns = (turns+1)%4
      redraw()
    }
    reset.onclick = ()=>{ if(ready()) resetBox() }

    // Layout can change mid-gesture. Compare both positions in photo pixels.
    function photoPoint(event){
      const rect = stage.getBoundingClientRect()
      if(!rect.width || !rect.height) return
      return {
        x:(event.clientX-rect.left)*width/rect.width,
        y:(event.clientY-rect.top)*height/rect.height
      }
    }

    stage.onpointerdown = event=>{
      if(!ready() || drag || event.button!==0 || !event.target.matches('button')) return
      const start = photoPoint(event)
      if(!start) return
      event.preventDefault()
      event.target.focus({preventScroll:true})
      stage.setPointerCapture(event.pointerId)
      drag = {id:event.pointerId,start,corner:event.target.dataset.corner,box}
    }
    stage.onpointermove = event=>{
      if(!drag || drag.id!==event.pointerId) return
      const point = photoPoint(event)
      if(!point) return
      const dx = Math.round(point.x-drag.start.x)
      const dy = Math.round(point.y-drag.start.y)
      box = adjust(drag.box,drag.corner,dx,dy,width,height)
      render()
    }
    stage.onpointerup = stage.onpointercancel = stage.onlostpointercapture = event=>{
      if(drag?.id===event.pointerId) stopDrag()
    }
    stage.onkeydown = event=>{
      const delta = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key]
      if(!ready() || !delta || drag) return
      event.preventDefault()
      const corner = event.target.dataset.corner || (event.shiftKey ? 'se' : '')
      const step = event.shiftKey ? 10 : 1
      box = adjust(box,corner,delta[0]*step,delta[1]*step,width,height)
      render()
    }

    cancel.onclick = ()=>{
      if(!active) return
      clear()
      onCancel()
    }
    panel.onkeydown = event=>{
      if(event.key==='Escape'){
        event.preventDefault()
        cancel.click()
      }
    }

    submit.onclick = ()=>{
      if(!ready()) return
      stopDrag()
      const current = active
      current.saving = true
      submit.setAttribute('aria-disabled','true')
      status.textContent = 'Готовим область…'
      warning.textContent = ''
      const output = element('canvas')
      function finish(blob){
        if(active!==current) return
        if(!blob?.size || blob.size>20*1024*1024){
          current.saving = false
          submit.removeAttribute('aria-disabled')
          render()
          warning.textContent = 'Не удалось сохранить область. Попробуйте уменьшить рамку.'
          return
        }
        const file = new File([blob],'crop.png',{type:'image/png'})
        clear()
        onResult(file)
      }
      try {
        draw(output,box,2048)
        output.toBlob(finish,'image/png')
      } catch { finish(null) }
      finally { output.width = output.height = 0 }
    }

    async function open(file){
      if(!panel.contains(document.activeElement)) previous = document.activeElement
      release()
      container.hidden = false
      submit.removeAttribute('aria-disabled')
      warning.textContent = ''
      status.textContent = 'Открываем фото…'
      const image = new Image()
      let finish
      const loaded = new Promise(resolve=>{ finish = resolve })
      const current = {image,finish}
      active = current
      cancel.focus()
      if(active!==current) return
      function fail(message){
        if(active!==current) return
        status.textContent = ''
        warning.textContent = message
        discardImage(current)
      }
      if(!file?.size || file.size>20*1024*1024){
        fail(file?.size ? 'Размер больше 20 МБ' : 'Пустой или недоступный файл')
        return
      }
      try {
        current.url = URL.createObjectURL(file)
        image.onload = image.onerror = finish
        image.src = current.url
        await loaded
        if(active!==current) return
        URL.revokeObjectURL(current.url)
        current.url = null
        const {naturalWidth:w,naturalHeight:h} = image
        if(!w || !h) throw Error()
        if(w*h>24000000 || Math.max(w,h)>8192){
          fail('Слишком большое фото. Выберите до 24 Мп и 8192 пикселей по стороне.')
          return
        }
        resetBox()
        editor.hidden = false
        if(document.activeElement===cancel) frame.focus()
      } catch { fail('Не удалось открыть фото. Выберите другое изображение.') }
    }

    clear()
    return {open,clear}
  }

  window.ScanCrop = {create}
})()
