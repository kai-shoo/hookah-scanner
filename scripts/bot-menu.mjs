// Operator-only. This script, its tests and dotenv files are never site assets.
import {connect,username,app,openButton} from './telegram-api.mjs'
const target={type:'web_app',...openButton}
const transport=()=>({redirect:'error',signal:AbortSignal.timeout(12000)})

function state(button){
  if(['default','commands'].includes(button?.type))return button.type
  if(button?.type!=='web_app'||button.web_app?.url!==app)return 'other'
  return button.text===target.text?'ready':'label'
}

export async function setup({token,request=fetch,apply=false}){
  const {api,mainApp}=await connect(token,request)
  const menu=state(await api('getChatMenuButton'))
  if(!apply||menu==='ready')return {mainApp,menu,changed:false}
  if(menu==='other')throw Error('У бота другое меню. Оставлено без изменений.')

  const response=await request(app,transport())
  const html=response.ok?await response.text():''
  if(!['telegram-menu-bot','telegram-main-app'].some(name=>html.includes(`<meta name="${name}" content="${username}">`))){
    throw Error('На странице нет подтверждения привязки к @'+username+'. Настройки не изменены.')
  }
  if(await api('setChatMenuButton',{menu_button:target})!==true||
    state(await api('getChatMenuButton'))!=='ready'){
    throw Error('Telegram не подтвердил новую кнопку. Проверьте меню повторно.')
  }
  return {mainApp,menu:'ready',changed:true}
}

if(import.meta.main){
  try{
    const args=process.argv.slice(2)
    if(args.length>1||args.length&&!['--check','--apply'].includes(args[0])){
      throw Error('node scripts/bot-menu.mjs [--check | --apply]')
    }
    const status=await setup({token:process.env.HOOKAH_SCAN_BOT_TOKEN,apply:args[0]==='--apply'})
    console.log(JSON.stringify({username,...status}))
  }catch(error){
    console.error(error.message)
    process.exitCode=1
  }
}
