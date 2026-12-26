;(function(){
  'use strict'

  function message(error){
    switch(error?.name){
      case 'NotAllowedError':
      case 'SecurityError': return 'Разрешите доступ к камере или выберите фото.'
      case 'NotFoundError':
      case 'OverconstrainedError': return 'Камера не найдена. Подключите камеру или выберите фото.'
      case 'NotReadableError': return 'Камера недоступна. Закройте другие приложения с камерой и повторите попытку.'
      default: return 'Не удалось запустить камеру. Попробуйте ещё раз или выберите фото.'
    }
  }

  function release(stream){
    stream.getTracks().forEach(track=>track.stop())
  }

  function create({video,container,onError}){
    let current
    container.classList.add('scan-camera')
    container.setAttribute('role','group')
    container.setAttribute('aria-label','Управление камерой')
    container.hidden=true

    function stop(pause=false){
      const session=current
      if(!session) return false
      current=null
      session.cancel(false)
      session.detach?.()
      video.hidden=true
      video.srcObject=null
      const paused=session.host?.release(session.stream,pause && !session.torch)
      if(session.stream && !paused) release(session.stream)
      container.hidden=true
      container.replaceChildren()
      return !!paused
    }

    async function controls(session,track,media){
      let settings={},caps
      try {
        settings=track.getSettings?.() || {}
        if(track.applyConstraints) caps=track.getCapabilities?.()
      } catch {
        // Some WebViews expose these methods but block capability discovery.
      }
      const buttons=[]
      const status=document.createElement('span')
      status.setAttribute('role','status')
      let busy=false
      let torch,plus,minus,level

      function button(label,text,action){
        const el=document.createElement('button')
        el.type='button'
        el.setAttribute('aria-label',label)
        el.textContent=text
        el.onclick=()=>{
          if(session===current && !busy && !el.disabled) return action()
        }
        buttons.push(el)
        container.append(el)
        return el
      }

      const {min,max,step}=caps?.zoom || {}
      let zoom=settings.zoom ?? min
      let lit=settings.torch===true
      session.torch=lit
      function update(){
        buttons.forEach(el=>el.disabled=busy)
        if(torch) torch.setAttribute('aria-pressed',lit)
        if(plus){
          minus.disabled=busy || zoom<=min
          plus.disabled=busy || zoom>=max
          level.textContent=Number(zoom.toFixed(2)).toLocaleString('ru')+'×'
        }
      }

      async function change(key,value){
        busy=true
        if(key==='torch') session.torch=true
        status.textContent=''
        update()
        try {
          await track.applyConstraints({advanced:[{[key]:value}]})
          if(current!==session) return
          // Browsers may silently skip an advanced constraint.
          const actual=track.getSettings?.()[key] ?? value
          if(key==='torch') session.torch=lit=actual
          else zoom=actual
          if(actual!==value) status.textContent='Настройка недоступна'
        } catch {
          status.textContent='Не удалось изменить настройку'
        } finally {
          busy=false
          update()
        }
      }

      if(caps?.torch===true) torch=button('Фонарик','Свет',()=>change('torch',!lit))
      if(Number.isFinite(zoom) && Number.isFinite(min) && Number.isFinite(max) && max>min && min>0 && zoom>=min && zoom<=max){
        const increment=Number.isFinite(step) && step>0
          ? step*Math.max(1,Math.round(0.25/step)) : 0.25
        function adjust(direction){
          const next=Number((zoom+direction*increment).toFixed(6))
          return change('zoom',Math.max(min,Math.min(max,next)))
        }
        minus=button('Отдалить','−',()=>adjust(-1))
        level=document.createElement('span')
        level.setAttribute('aria-live','polite')
        container.append(level)
        plus=button('Приблизить','+',()=>adjust(1))
      }
      if(buttons.length){
        container.append(status)
        update()
        container.hidden=false
      }

      // Only camera switching depends on device discovery, which can stall.
      if(!settings.deviceId || !media.enumerateDevices) return
      let devices
      try { devices=await media.enumerateDevices() } catch { return }
      if(current!==session || !Array.isArray(devices)) return
      const ids=[...new Set(devices.filter(d=>d.kind==='videoinput' && d.deviceId).map(d=>d.deviceId))]
      const index=ids.indexOf(settings.deviceId)
      if(ids.length>1 && index>=0){
        const swap=button('Сменить камеру','Сменить',async()=>{
          try { await connect(ids[(index+1)%ids.length]) }
          catch(error){ onError(error.message) }
        })
        container.prepend(swap)
        update()
        container.hidden=false
      }
    }

    async function open(session,deviceId){
      const media=navigator.mediaDevices
      if(!media?.getUserMedia) throw new Error('Камера недоступна. Откройте страницу по HTTPS или выберите фото.')
      const source=deviceId ? {deviceId:{exact:deviceId}} : {facingMode:{ideal:'environment'}}
      try {
        const options={video:{...source,width:{ideal:1920},height:{ideal:1080}}}
        session.host=window.frameElement?.cameraSession
        const stream=await (session.host ? session.host.acquire(options,onError) : media.getUserMedia(options))
        if(current!==session){
          release(stream)
          return false
        }
        session.stream=stream
        const [track]=stream.getVideoTracks()
        if(!track || track.readyState==='ended' || stream.active===false) throw Error()
        function interrupted(){
          if(current!==session) return
          stop()
          onError('Связь с камерой прервана. Включите камеру снова или выберите фото.')
        }
        const events=[[track,'ended'],[stream,'inactive'],[video,'error']]
        session.detach=()=>events.forEach(([target,type])=>target.removeEventListener(type,interrupted))
        events.forEach(([target,type])=>target.addEventListener(type,interrupted))
        video.srcObject=stream
        video.hidden=false
        await video.play()
        if(current!==session) return false
        controls(session,track,media)
        return true
      } catch(error){
        if(current!==session) return false
        throw new Error(message(error))
      }
    }

    function connect(deviceId){
      stop()
      const session=current={}
      // Permission prompts cannot be dismissed by the page. Release late grants in open().
      const cancelled=new Promise(resolve=>session.cancel=resolve)
      return Promise.race([open(session,deviceId),cancelled]).catch(error=>{
        if(current!==session) return false
        stop()
        throw error
      })
    }

    return {start:()=>connect(),stop}
  }

  window.ScanCamera={create}
})()
