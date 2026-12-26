const test=require('node:test')
const assert=require('node:assert/strict')
const {pyramidHash,pyramidStart,fromPyramidStart}=require('../atlas/platform.mjs')

test('a shared progression carries only note labels in known positions',()=>{
  const selected={finish:'Мята',top:'Вишня',heart:'Цедра & чай',private:'Личное',query:'q',notes:['Не публиковать']}
  const hash=pyramidHash(selected)
  assert.deepEqual([...new URLSearchParams(hash.split('?')[1])],[['top','Вишня'],['heart','Цедра & чай'],['finish','Мята']])
  const payload=pyramidStart(selected)
  assert.match(payload,/^notes_[A-Za-z0-9_-]+$/)
  assert.ok(payload.length<=512)
  assert.equal(fromPyramidStart(payload),hash.slice(1))
  assert.equal(fromPyramidStart(pyramidStart({heart:'Ёжевика + #🍒?'})),pyramidHash({heart:'Ёжевика + #🍒?'}).slice(1))
  assert.equal(pyramidHash({q:'Температура'}),'#pyramid')
})

test('malformed launches and oversized Telegram selections never become a route',()=>{
  const start=value=>'notes_'+Buffer.from(JSON.stringify(value)).toString('base64url')
  for(const payload of ['','notes_','notes_#private','notes_!!!!','notes_'+('a'.repeat(520)),start([1,2,3]),
    start({top:'личное'}),start(['','','']),start(['Мята','Клюква','А','Лишняя']),start(['x'.repeat(61),'','']),start(['','\u0000',''])]){
    assert.equal(fromPyramidStart(payload),'')
  }
  assert.equal(pyramidStart({}),'')
  const long='茶'.repeat(60)
  assert.equal(pyramidStart({top:long,heart:long,finish:long}),'')
  assert.equal(new URLSearchParams(pyramidHash({top:long}).split('?')[1]).get('top'),long)
})
