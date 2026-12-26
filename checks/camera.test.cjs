const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const source=fs.readFileSync(require.resolve('../camera.js'),'utf8')

class Element extends EventTarget {
  classList={add(name){assert.equal(name,'scan-camera')}}
  children=[]
  attributes={}
  replaceChildren(...children){this.children=children}
  append(...children){this.children.push(...children)}
  prepend(el){this.children=[el,...this.children.filter(child=>child!==el)]}
  setAttribute(key,value){this.attributes[key]=String(value)}
  click(){if(!this.disabled) return this.onclick()}
}

function stream(settings={},caps={}){
  const track=Object.assign(new EventTarget(),{
    stopped:0,
    stop(){this.stopped++},
    getCapabilities:()=>caps,
    getSettings:()=>settings,
    async applyConstraints({advanced:[change]}){Object.assign(settings,change)}
  })
  return Object.assign(new EventTarget(),{
    track,getTracks:()=>[track],getVideoTracks:()=>[track]
  })
}

function setup(...sources){
  const video=Object.assign(new Element(),{hidden:true,async play(){this.played=true}})
  const container=new Element()
  const errors=[],requests=[]
  const mediaDevices={
    async getUserMedia(options){
      requests.push(JSON.parse(JSON.stringify(options)))
      return sources.shift()
    },
    async enumerateDevices(){return []}
  }
  const window={}
  vm.runInNewContext(source,{window,navigator:{mediaDevices},document:{createElement:()=>new Element()}})
  const camera=window.ScanCamera.create({video,container,onError:m=>errors.push(m)})
  const button=label=>container.children.find(el=>el.attributes['aria-label']===label)
  return {video,container,errors,requests,mediaDevices,camera,button}
}

test('plays rear camera with original constraints and cleans up once',async()=>{
  const s=stream()
  const {video,camera,container,requests}=setup(s)
  assert.equal(await camera.start(),true)
  assert.deepEqual(requests,[{video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}}}])
  assert.equal(video.srcObject,s)
  assert.ok(video.played && !video.hidden && container.hidden)
  camera.stop()
  camera.stop()
  assert.equal(s.track.stopped,1)
  assert.equal(video.srcObject,null)
  assert.ok(video.hidden)
})

test('cancel settles even with permission pending and disposes a late grant',async()=>{
  const pending=Promise.withResolvers(),old=stream(),current=stream()
  const {camera,video}=setup(pending.promise,current)
  const first=camera.start()
  camera.stop()
  assert.equal(await first,false)
  assert.equal(await camera.start(),true)
  pending.resolve(old)
  await new Promise(setImmediate)
  assert.equal(old.track.stopped,1)
  assert.equal(video.srcObject,current)
})

test('cancel while play is pending ignores a late play rejection',async()=>{
  const pending=Promise.withResolvers(),s=stream()
  const {camera,video,errors}=setup(s)
  video.play=()=>pending.promise
  const started=camera.start()
  await new Promise(setImmediate)
  assert.equal(video.srcObject,s)
  camera.stop()
  assert.equal(await started,false)
  pending.reject(Error())
  await new Promise(setImmediate)
  assert.deepEqual(errors,[])
  assert.equal(s.track.stopped,1)
})

test('permission and playback failures reject in Russian and release tracks',async()=>{
  const s=stream()
  const {camera,mediaDevices,video,errors}=setup(s)
  video.play=async()=>{throw Error('play failed')}
  await assert.rejects(camera.start(),/камер/)
  assert.equal(s.track.stopped,1)
  mediaDevices.getUserMedia=async()=>{throw Object.assign(Error(),{name:'NotAllowedError'})}
  await assert.rejects(camera.start(),/доступ/)
  mediaDevices.getUserMedia=undefined
  await assert.rejects(camera.start(),/камер/i)
  assert.deepEqual(errors,[])
})

for(const [target,event] of [['track','ended'],['stream','inactive'],['video','error']]){
  test('handles '+event+' exactly once',async()=>{
    const s=stream()
    const {camera,video,errors}=setup(s)
    await camera.start()
    ;({track:s.track,stream:s,video})[target].dispatchEvent(new Event(event))
    s.track.dispatchEvent(new Event('ended'))
    assert.equal(errors.length,1)
    assert.match(errors[0],/камер/i)
    assert.equal(s.track.stopped,1)
    assert.equal(video.srcObject,null)
  })
}

test('switches by unique camera id, releases old stream and refreshes controls',async()=>{
  const a=stream({deviceId:'a'},{torch:true}),b=stream({deviceId:'b'})
  const {camera,button,video,requests,mediaDevices,errors}=setup(a,b)
  mediaDevices.enumerateDevices=async()=>['a','a','b'].map(deviceId=>({deviceId,kind:'videoinput'}))
  await camera.start()
  assert.ok(button('Фонарик'))
  await button('Сменить камеру').click()
  assert.equal(a.track.stopped,1)
  assert.equal(requests[1].video.deviceId.exact,'b')
  assert.equal(video.srcObject,b)
  assert.equal(button('Фонарик'),undefined)
  a.track.dispatchEvent(new Event('ended'))
  assert.deepEqual(errors,[])
  await button('Сменить камеру').click()
  assert.equal(errors.length,1)
  assert.equal(b.track.stopped,1)
})

test('torch and zoom respect capabilities, bounds and actual settings',async()=>{
  const settings={torch:false,zoom:1}
  const s=stream(settings,{torch:true,zoom:{min:1,max:1.5,step:0.25}})
  const {camera,button,container}=setup(s)
  await camera.start()
  const torch=button('Фонарик'),plus=button('Приблизить'),minus=button('Отдалить')
  assert.equal(torch.type,'button')
  await torch.click()
  assert.equal(settings.torch,true)
  assert.equal(torch.attributes['aria-pressed'],'true')
  assert.ok(minus.disabled)
  await plus.click()
  assert.equal(settings.zoom,1.25)
  await plus.click()
  assert.ok(plus.disabled)
  await minus.click()
  assert.equal(settings.zoom,1.25)
  s.track.applyConstraints=async()=>{}
  await torch.click()
  assert.equal(torch.attributes['aria-pressed'],'true')
  assert.ok(container.children.some(el=>el.attributes.role==='status' && el.textContent))
  camera.stop()
  assert.ok(container.hidden)
})

test('no controls for fixed zoom, no torch, one camera and microphone',async()=>{
  const {camera,mediaDevices,container}=setup(stream({deviceId:'a'},{torch:false,zoom:{min:1,max:1,step:1}}))
  mediaDevices.enumerateDevices=async()=>[{kind:'videoinput',deviceId:'a'},{kind:'audioinput',deviceId:'b'}]
  await camera.start()
  assert.ok(container.hidden)
})

test('late device discovery cannot restore controls after stop',async()=>{
  const listing=Promise.withResolvers()
  const {camera,mediaDevices,container}=setup(stream({deviceId:'a'},{torch:true}))
  mediaDevices.enumerateDevices=()=>listing.promise
  assert.equal(await camera.start(),true)
  camera.stop()
  listing.resolve(['a','b'].map(deviceId=>({deviceId,kind:'videoinput'})))
  await new Promise(setImmediate)
  assert.ok(container.hidden)
  assert.equal(container.children.length,0)
})

test('blocked capability discovery keeps playback usable',async()=>{
  const s=stream()
  const {camera,mediaDevices,container,video}=setup(s)
  mediaDevices.enumerateDevices=async()=>{throw Error()}
  s.track.getCapabilities=()=>{throw Error()}
  assert.equal(await camera.start(),true)
  assert.ok(container.hidden && video.played)
})

test('a rejected adjustment leaves the original state and allows a retry',async()=>{
  const s=stream({torch:false},{torch:true})
  const {camera,button}=setup(s)
  await camera.start()
  const torch=button('Фонарик')
  const apply=s.track.applyConstraints
  s.track.applyConstraints=async()=>{throw Error()}
  await torch.click()
  assert.equal(torch.attributes['aria-pressed'],'false')
  assert.equal(torch.disabled,false)
  s.track.applyConstraints=apply
  await torch.click()
  assert.equal(torch.attributes['aria-pressed'],'true')
})

test('torch and zoom work before discovery and retain state when switching becomes available',async()=>{
  const listing=Promise.withResolvers()
  const settings={deviceId:'a',torch:false,zoom:1}
  const {camera,mediaDevices,button,container}=setup(stream(settings,{torch:true,zoom:{min:1,max:3,step:0.25}}))
  mediaDevices.enumerateDevices=()=>listing.promise
  assert.equal(await camera.start(),true)
  assert.equal(container.hidden,false)
  assert.equal(button('Сменить камеру'),undefined)
  const torch=button('Фонарик'),plus=button('Приблизить')
  await torch.click()
  await plus.click()
  assert.equal(settings.torch,true)
  assert.equal(settings.zoom,1.25)
  listing.resolve(['a','b'].map(deviceId=>({deviceId,kind:'videoinput'})))
  await new Promise(setImmediate)
  assert.ok(button('Сменить камеру'))
  assert.equal(button('Фонарик'),torch)
  assert.equal(button('Приблизить'),plus)
  assert.equal(torch.attributes['aria-pressed'],'true')
  assert.equal(container.children.filter(el=>el.type==='button').length,4)
})
