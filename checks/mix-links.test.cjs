const test=require('node:test')
const assert=require('node:assert/strict')
const {samples,sampleMixes}=require('../atlas/samples.mjs')
const {encodeMix,decodeMix}=require('../atlas/mix-links.mjs')

test('sample ideas are reversible across clients, without including the title or any personal data',async()=>{
  assert.ok(sampleMixes.length>=4)
  for(const idea of sampleMixes){
    const token=await encodeMix(idea.parts,samples,'demo')
    assert.match(token,/^[a-zA-Z0-9_-]{1,508}$/)
    assert.deepEqual(await decodeMix(token,[...samples].reverse(),'demo'),idea.parts)
    assert.equal(await decodeMix(token,samples.slice(0,1),'demo'),null)
    assert.equal(await decodeMix(token,samples,'edition'),null)
    assert.equal(await encodeMix(idea.parts.map(part=>({...part,note:'secret'})),samples,'demo'),'')
  }
})

test('links detect reused editorial ids but survive intensity edits',async()=>{
  const items=samples.slice(0,2).map((f,i)=>({...f,id:'local-'+(i+1)}))
  const parts=items.map(f=>({id:f.id,percent:50}))
  const code=await encodeMix(parts,items,'edition')
  assert.ok(code)
  assert.equal(await decodeMix(code,items,'local'),null)
  assert.deepEqual(await decodeMix(code,items.map(f=>({...f,accords:[]})),'edition'),parts)
  assert.equal(await decodeMix(code,[{...items[0],line:'Другая'},items[1]],'edition'),null)
})

test('untrusted links reject malformed compositions',async()=>{
  for(const code of [null,'','_','?%20','a'.repeat(509), 'bm90LWpzb24',
    ...[[1,'demo',[]],[1,'demo',[['lime-ice',50],['lime-ice',50]]],[1,'demo',[['lime-ice',55],['ruby',50]]],
      [1,'demo',[['lime-ice',50],['ruby',50]],'extra']].map(obj=>Buffer.from(JSON.stringify(obj)).toString('base64url'))
  ]) assert.equal(await decodeMix(code,samples,'demo'),null)
})
