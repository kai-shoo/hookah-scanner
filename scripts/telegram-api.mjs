// Operator-side code only. Neither this module nor the token is a site asset.
export const username='HookahScanTestBot'
export const app='https://kai-shoo.github.io/hookah-scanner/'
export const openButton={text:'Открыть Слой',web_app:{url:app}}

export async function connect(token,request=fetch){
  if(typeof token!=='string'||!/^\d+:[a-zA-Z0-9_-]+$/.test(token)){
    throw Error('Нужен токен HOOKAH_SCAN_BOT_TOKEN из BotFather.')
  }
  async function api(method,body={},signal){
    // Transport errors may contain the credential in the URL or private data
    // in the request. Report only fixed method names and HTTP status codes.
    const timeout=AbortSignal.timeout(method==='getUpdates'?45000:12000)
    let response,result
    try{
      response=await request(`https://api.telegram.org/bot${token}/${method}`,{
        method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},
        signal:signal?AbortSignal.any([signal,timeout]):timeout,body:JSON.stringify(body)
      })
      result=await response.json()
    }catch{throw Error('Нет корректного ответа Telegram на '+method+'.')}
    if(!response.ok||result?.ok!==true){
      throw Object.assign(Error(`Telegram не выполнил ${method} (HTTP ${response.status}).`),
        {status:response.status,retry:result?.parameters?.retry_after})
    }
    return result.result
  }
  const bot=await api('getMe')
  if(!bot?.is_bot||bot.username?.toLowerCase()!==username.toLowerCase()){
    throw Error('Токен не принадлежит @'+username+'. Настройки не изменены.')
  }
  return {api,mainApp:bot.has_main_web_app===true}
}
