const {test,before}=require('node:test')
const assert=require('node:assert/strict')
let listen,reply
before(async()=>{({listen,reply}=await import('../scripts/bot.mjs'))})

const command=(text='/start')=>({date:1001,message_id:7,chat:{type:'private',id:14},from:{id:14,is_bot:false},text})
const button={text:'Открыть Слой',web_app:{url:'https://kai-shoo.github.io/hookah-scanner/'}}
test('only new private commands addressed to the test bot get the verified Web App button',()=>{
  for(const text of ['/start','/app','/start@HookahScanTestBot','/app@hookahscantestbot']){
    const result=reply(command(text),1000)
    assert.equal(result.chat_id,14)
    assert.deepEqual(result.reply_markup,{inline_keyboard:[[button]]})
    assert(!result.text.includes(text))
  }
  for(const other of [null,{date:999},{date:undefined},{chat:{type:'group',id:14}},
    {chat:{type:'supergroup',id:14}},{from:{id:20,is_bot:false}},{from:{id:14,is_bot:true}},
    {forward_origin:{}},{business_connection_id:'no'},{text:'Привет'},{text:'/app @a'},
    {text:'/start@OtherBot'},{text:'/start 8'},{text:'/start\n/app'},{text:'/help'}]){
    assert.equal(reply(other===null?null:{...command(),...other},1000),null)
  }
})
function session({hook='',failedSend=false,conflict=false}={}){
  const events=[]
  const controller=new AbortController()
  const api=async(method,body)=>{
    events.push({method,body})
    if(method==='getWebhookInfo')return {url:hook}
    if(method==='getUpdates'){
      if(conflict)throw Object.assign(Error('conflict'),{status:409})
      if(body.offset===14){controller.abort();return []}
      return [{update_id:9,message:{...command(),date:999}},
        {update_id:10,message:command('/app')},{update_id:10,message:command('/app')},
        {update_id:11,edited_message:command()},{update_id:12,message:command('hi')},
        {update_id:13,message:command('/start')}]
    }
    assert.equal(method,'sendMessage')
    if(failedSend)throw Error('private data')
    return {chat:{id:14},message_id:4,reply_markup:{inline_keyboard:[[button]]}}
  }
  const logs=[]
  return {events,logs,run:()=>listen({api,started:1000,signal:controller.signal,log:line=>logs.push(line)})}
}
test('ignores history, edits and duplicate updates, advances the cursor without recording personal data',async()=>{
  for(const failedSend of [true,false]){
    const s=session({failedSend})
    await s.run()
    assert.deepEqual(s.events.map(x=>x.method),['getWebhookInfo','getUpdates','sendMessage','sendMessage','getUpdates'])
    assert.equal(s.events.at(-1).body.offset,14)
    assert(!JSON.stringify(s.logs).includes('private data'))
    assert(!JSON.stringify(s.logs).includes('14'))
  }
})
test('never disconnects an existing webhook or retries a competing poller',async()=>{
  for(const options of [{hook:'https://example.test/secret'},{conflict:true}]){
    const s=session(options)
    await assert.rejects(s.run())
    assert.deepEqual(s.events.map(x=>x.method),options.hook?['getWebhookInfo']:['getWebhookInfo','getUpdates'])
  }
})
