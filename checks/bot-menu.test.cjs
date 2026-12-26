const {test,before}=require('node:test')
const assert=require('node:assert/strict')
let setup
before(async()=>{({setup}=await import('../scripts/bot-menu.mjs'))})

const url='https://kai-shoo.github.io/hookah-scanner/'
const target={type:'web_app',text:'Открыть Слой',web_app:{url}}
const id={username:'HookahScanTestBot',is_bot:true,has_main_web_app:true}
const marker='<meta name="telegram-main-app" content="HookahScanTestBot">'
const fake='123456:example-test-only'
function bot({me=id,menu={type:'commands'},page=marker,ignore=false}={}){
  const calls=[]
  async function request(location,options){
    assert.equal(options.redirect,'error')
    if(location===url){
      assert(!JSON.stringify(options).includes(fake))
      calls.push('page')
      return new Response(page)
    }
    const prefix='https://api.telegram.org/bot'+fake+'/'
    assert(location.startsWith(prefix))
    const method=location.slice(prefix.length)
    const body=JSON.parse(options.body)
    calls.push(method)
    assert.equal(options.method,'POST')
    assert(!Object.hasOwn(body,'chat_id'))
    if(method==='getMe')return Response.json({ok:true,result:me})
    if(method==='getChatMenuButton')return Response.json({ok:true,result:menu})
    if(method==='setChatMenuButton'){
      assert.deepEqual(body,{menu_button:target})
      if(!ignore)menu=body.menu_button
      return Response.json({ok:true,result:true})
    }
    throw Error('unexpected request')
  }
  return {calls,run:(apply=false)=>setup({token:fake,request,apply})}
}

test('default is read-only and does not touch messages, webhooks or personal chat overrides',async()=>{
  const b=bot()
  assert.deepEqual(await b.run(),{mainApp:true,menu:'commands',changed:false})
  assert.deepEqual(b.calls,['getMe','getChatMenuButton'])
})

test('an explicitly marked menu-only build can launch even without a main Mini App',async()=>{
  const b=bot({me:{...id,has_main_web_app:false},page:marker.replace('telegram-main-app','telegram-menu-bot')})
  assert.deepEqual(await b.run(true),{mainApp:false,menu:'ready',changed:true})
})

test('applies the verified default menu, reads it back and skips an identical setting',async()=>{
  const b=bot()
  assert.deepEqual(await b.run(true),{mainApp:true,menu:'ready',changed:true})
  assert.deepEqual(b.calls,['getMe','getChatMenuButton','page','setChatMenuButton','getChatMenuButton'])
  assert.deepEqual(await b.run(true),{mainApp:true,menu:'ready',changed:false})
  assert.equal(b.calls.filter(m=>m==='setChatMenuButton').length,1)
  await assert.rejects(bot({ignore:true}).run(true),/не подтвердил/)
})

test('refuses another bot, an unrelated launch URL, an incorrectly built page or invalid credentials',async()=>{
  for(const settings of [{me:{...id,username:'DifferentBot'}},{me:{...id,is_bot:false}},
    {menu:{...target,web_app:{url:'https://example.org/'}}},{page:'<html>no name</html>'}]){
    const b=bot(settings)
    await assert.rejects(b.run(true))
    assert(!b.calls.includes('setChatMenuButton'))
  }
  for(const token of ['',undefined,'test/redirect']){
    await assert.rejects(setup({token,request:()=>assert.fail()}),/токен/i)
  }
})

test('never exposes a request URL or a Telegram error description in a diagnostic',async()=>{
  for(const request of [async url=>{throw Error(url)},
    async url=>Response.json({ok:false,description:url},{status:401}),
    async url=>new Response(url,{status:200})]){
    await assert.rejects(setup({token:fake,request}),error=>{
      assert(!String(error.stack).includes(fake))
      return true
    })
  }
})
