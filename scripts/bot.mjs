import {setTimeout as delay} from 'node:timers/promises'
import {connect,openButton,username} from './telegram-api.mjs'

export function reply(message,started){
  if(!Number.isSafeInteger(started)||!Number.isSafeInteger(message?.date)||message.date<started||
    message.chat?.type!=='private'||!Number.isSafeInteger(message.chat.id)||message.chat.id<=0||
    message.from?.is_bot!==false||message.from.id!==message.chat.id||
    message.forward_origin||message.business_connection_id||message.via_bot)return null
  if(typeof message.text!=='string')return null
  const text=message.text.trim().toLowerCase()
  if(!['/start','/app'].some(cmd=>text===cmd||text===cmd+'@'+username.toLowerCase()))return null
  return {chat_id:message.chat.id,text:'Слой · Атлас вкусов и миксов\n\nОткройте каталог, личную полку и конструктор миксов.\n\n18+ · Курение вредит здоровью.',
    reply_markup:{inline_keyboard:[[openButton]]}}
}

export async function listen({api,started,signal,log=console.log}){
  const hook=await api('getWebhookInfo')
  if(hook?.url!=='')throw Error('Включён webhook. Опрос не запущен.')
  let offset=0,pause=1000,ready=false
  const wait=ms=>delay(ms,undefined,{signal}).catch(()=>{})
  log('Ожидание новых личных команд /start и /app.')
  while(!signal.aborted){
    const time=Date.now()
    let batch
    try{
      batch=await api('getUpdates',{offset,timeout:30,allowed_updates:['message']},signal)
      if(!Array.isArray(batch))throw Error()
      if(!ready){log('Telegram подтвердил приём обновлений.');ready=true}
      pause=1000
    }catch(error){
      if(signal.aborted)return
      if([400,401,403,404,409].includes(error.status))throw error
      log('Опрос прервался. Повтор после паузы.')
      await wait(Math.max(pause,(Number(error.retry)||0)*1000))
      pause=Math.min(30000,pause*2)
      continue
    }
    for(const update of batch){
      if(signal.aborted)return
      if(!Number.isSafeInteger(update.update_id)||update.update_id<offset)continue
      offset=update.update_id+1
      const body=reply(update.message,started)
      if(!body)continue
      // Do not retry an uncertain send. A fresh command can request a new button.
      try{
        const sent=await api('sendMessage',body,signal)
        const button=sent?.reply_markup?.inline_keyboard?.[0]?.[0]
        if(sent?.chat?.id===body.chat_id&&button?.text===openButton.text&&button.web_app?.url===openButton.web_app.url){
          log('Telegram подтвердил доставку кнопки.')
        }else log('Ответ принят, кнопка не подтверждена.')
      }catch(error){
        log('Доставка ответа не подтверждена.')
        if(error.retry)await wait(error.retry*1000)
      }
    }
    if(!batch.length && Date.now()-time<1000)await wait(1000)
  }
}

if(import.meta.main){
  const started=Math.ceil(Date.now()/1000)
  const stop=new AbortController()
  for(const name of ['SIGINT','SIGTERM'])process.once(name,()=>stop.abort())
  try{
    if(process.argv.length!==2)throw Error('Параметры командной строки не нужны.')
    const {api}=await connect(process.env.HOOKAH_SCAN_BOT_TOKEN)
    await listen({api,started,signal:stop.signal})
  }catch(error){
    console.error(error.message)
    process.exitCode=1
  }
}
