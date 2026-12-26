// The atlas outlives the same-origin reader frame. Only a muted stream may
// outlive that frame. No permission flag or media is saved in browser storage.
const pauseMs=60_000
const stop=stream=>stream?.getTracks().forEach(track=>track.stop())

export function cameraSession(panel){
  let active,paused,timer

  function clearPause(){
    clearTimeout(timer)
    if(paused){
      paused.track.removeEventListener('ended',clearPause)
      paused.stream.removeEventListener('inactive',clearPause)
    }
    panel.hidden=true
    const stream=paused?.stream
    paused=null
    return stream
  }
  function finish(){
    stop(clearPause())
  }
  function available(){
    if(paused && (Date.now()>=paused.until || paused.track.readyState!=='live' ||
        !paused.stream.active || document.hidden)) finish()
    return !!paused
  }
  function leave(){
    const job=active
    active=null
    stop(job?.stream)
  }
  function suspend(){
    const interrupt=active?.interrupt
    finish()
    leave()
    interrupt?.('Камера выключена. Включите её снова, когда будете готовы.')
  }
  window.addEventListener('pagehide',suspend)
  document.addEventListener('visibilitychange',()=>{ if(document.hidden) suspend() })

  function attach(frame){
    // This property is accessible to the same-origin scanner only. No stream
    // or permission request is handed out through a window message.
    frame.cameraSession={
      async acquire(options,interrupt){
        if(!frame.isConnected || document.hidden) throw new DOMException('Inactive','AbortError')
        leave()
        const job=active={frame,interrupt}
        let stream
        try {
          if(available() && !options.video.deviceId){
            stream=clearPause()
            stream.getVideoTracks()[0].enabled=true
          }else{
            finish()
            stream=await navigator.mediaDevices.getUserMedia(options)
          }
          if(active!==job || !frame.isConnected || document.hidden) throw new DOMException('Inactive','AbortError')
          job.stream=stream
          return stream
        }catch(error){
          if(active===job) active=null
          stop(stream)
          throw error
        }
      },
      release(stream,pause){
        if(active?.frame!==frame || active.stream!==stream) return false
        active=null
        if(!pause || !frame.isConnected || document.hidden || !stream?.active) return false
        const [track]=stream.getVideoTracks()
        if(track?.readyState!=='live' || stream.getTracks().length!==1) return false
        try {
          if(track.getSettings?.().torch) return false
          track.enabled=false
          if(track.enabled!==false) return false
        }catch{ return false }
        paused={stream,track,until:Date.now()+pauseMs}
        track.addEventListener('ended',clearPause)
        stream.addEventListener('inactive',clearPause)
        timer=setTimeout(finish,pauseMs)
        panel.hidden=false
        return true
      }
    }
  }
  return {attach,available,finish,suspend,leave}
}
