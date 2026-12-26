const test = require('node:test')
const assert = require('node:assert/strict')
const {manual,details,gtin} = require('../codes.js')

test('manual entry preserves leading zeros and a zero check digit',()=>{
  for(const text of ['4006381333931','0036000291452','1234567890128','04006381333931','10012345000017','1234567890180']){
    assert.deepEqual(manual(text).record,{type:text.length===13?'EAN-13':'GTIN-14',text})
  }
})

test('no submission for malformed input or any single changed digit',()=>{
  for(const input of ['',null,4006381333931,'-4006381333931','400638133393','040063813339310','4OO6381333931','4006381333931\n','00000000000000']){
    assert.ok(manual(input).error)
    assert.equal(manual(input).record,undefined)
  }
  for(const text of ['4006381333931','10012345000017']){
    for(let i=0;i<text.length;i++){
      const changed = text.slice(0,i)+(Number(text[i])+1)%10+text.slice(i+1)
      assert.equal(manual(changed).record,undefined)
    }
  }
})

test('format and checksum must agree with the record',()=>{
  const ean = details({type:'EAN-13',text:'4006381333931'})
  assert.match(ean,/GTIN-13.*4006381333931/)
  assert.match(ean,/цифра 1 верна/)
  assert.match(details({type:'GTIN-14',text:'10012345000018'}),/ожидается 7/)
  assert.doesNotMatch(details({type:'GTIN-14',text:'4006381333931'}),/верна/)
})

test('AI 01 at the beginning of Data Matrix isolates exactly 14 digits',()=>{
  const gtin = '04006381333931'
  for(const text of ['01'+gtin,'01'+gtin+'21ABC\x1d91abcd',']d201'+gtin+'10ABC','(01)'+gtin+'(21)ABC','\x1d01'+gtin]){
    const summary = details({type:'Data Matrix',text})
    assert.match(summary,/GS1.*01/)
    assert.match(summary,/GTIN-14.*04006381333931/)
    assert.match(summary,/цифра 1 верна/)
    assert.doesNotMatch(summary,/ABC/)
  }
  assert.match(details({type:'Data Matrix',text:'(01)04006381333932'}),/ожидается 1/)
  for(const text of [gtin,'00'+gtin,'01'+gtin+'0','xx01'+gtin,'01'+gtin+'abc','01'+gtin.slice(1),'(01)'+gtin+'3']){
    assert.doesNotMatch(details({type:'Data Matrix',text}),/GTIN|GS1/)
  }
})

test('AI 240 follows AI 01 with or without a scanner prefix or separator',()=>{
  const key = '04006381333931'
  for(const prefix of ['',']d2','\x1d']){
    for(const separator of ['','\x1d']){
      const text = prefix+'01'+key+separator+'240ABC'
      const record = {type:'Data Matrix',text}
      assert.equal(gtin(record),key)
      assert.match(details(record),/GS1 Data Matrix/)
    }
  }
})

test('a separator after AI 01 cannot turn arbitrary text into a GS1 field',()=>{
  const view = resultView()
  for(const prefix of ['',']d2','\x1d']){
    for(const suffix of ['INVALID','','\x1d21ABC','21','21\x1d']){
      const text = prefix+'0104006381333931\x1d'+suffix
      assert.equal(gtin({type:'Data Matrix',text}),null)
      view.show(text)
      assert.equal(view.find('button'),undefined)
    }
  }
  assert.equal(gtin({type:'Data Matrix',text:'0104006381333931\x1d21ABC'}),'04006381333931')
})

for(const [ai,valid,invalid] of [
  ['20','01',['','0','0X','012']],
  ['17','271231',['','X','27123','27123X','2712310']],
  ['21','ABC',['','\x1d91ABC']]
]){
  test('AI '+ai+' has the same value requirement after raw, marked and readable AI 01',()=>{
    const key = '04006381333931'
    const view = resultView()
    for(const start of ['01'+key+ai,']d201'+key+'\x1d'+ai,'(01)'+key+'('+ai+')']){
      for(const value of [valid,...invalid]){
        const text = start+value
        const expected = value===valid ? key : null
        const record = {type:'Data Matrix',text}
        assert.equal(gtin(record),expected,text)
        assert.equal(view.gtin(record),expected,text)
        view.show(text)
        assert.equal(Boolean(view.find('button')),Boolean(expected),text)
        if(expected) assert.match(view.find('p').textContent,/Остальные поля кода не проверялись/)
      }
    }
    assert.equal(gtin({type:'Data Matrix',text:'(01)'+key+'('+ai+')(10)LOT'}),null)
  })
}

test('QR displays only HTTP(S) protocol and normalized host',()=>{
  const qr = text => details({type:'QR',text})
  assert.match(qr('https://fake.test:secret@REAL.test:8443/path?q=hidden#fragment'),/HTTPS.*real.test:8443/)
  assert.doesNotMatch(qr('https://fake.test:secret@REAL.test:8443/path?q=hidden#fragment'),/fake|secret|path|hidden|fragment/)
  assert.match(qr('http://example.org'),/HTTP.*example.org/)
  for(const text of ['javascript:alert(1)','data:text/html,test','https://','https://bad host','<img src=x>','0104006381333931']){
    assert.doesNotMatch(qr(text),/HTTP|<|GTIN|GS1/)
  }
})

test('GS1 Data Matrix with weight after GTIN (GS1 2D in Retail, figure 4-9)',()=>{
  const encoded = '010951234567890131030010151727123139221655\x1d10ABC123'
  const readable = '(01)09512345678901(3103)001015(17)271231(3922)1655(10)ABC123'
  for(const text of [']d2'+encoded,'\x1d'+encoded,encoded,readable,']d20109512345678901240ABC']){
    const summary = details({type:'Data Matrix',text})
    assert.match(summary,/GTIN-14 · 09512345678901\nКонтрольная цифра 1 верна/)
    assert.doesNotMatch(summary,/3103|ABC/)
  }
})

test('QR labels keep private fields and control characters out of summaries',()=>{
  for(const [text,label] of [
    ['WIFI:T:WPA;S:Cafe\\;secret;P:secret\\;pass;;',/Wi-Fi.*истори/i],
    ['wifi:S:secret;T:nopass;;',/Wi-Fi/],
    ['MAILTO:secret@example.org?subject=secret',/Электронная почта/],
    ['tel:+79991234567',/Телефон/],
    ['sms:+79991234567?body=secret\u202e',/SMS/],
    ['SMSTO:12345:secret',/SMS/],
    ['BEGIN:VCARD\r\nVERSION:3.0\r\nFN:secret\r\nEND:VCARD',/Контакт.*vCard/]
  ]){
    const summary = details(Object.freeze({type:'QR',text}))
    assert.match(summary,label)
    assert.doesNotMatch(summary,/secret|12345|[\p{Cc}\p{Cf}]/u)
  }
  for(const text of ['tel:','mailto:','SMS:','BEGIN:VCARD','wifi:']){
    assert.match(details({type:'QR',text}),/Текстовые данные/)
  }
})

test('QR names the actual URL host without untrusted decorations or silent truncation',()=>{
  for(const [text,host] of [
    ['https://secret.test:pass@REAL.test:8443/path','real.test:8443'],
    ['https://real.test\\@secret.test','real.test'],
    ['https://0x7f000001/secret','127.0.0.1'],
    [' https://re\tal.test/\u202esecret ','real.test'],
    ['https://real.test/'+ 'x'.repeat(10000),'real.test']
  ]){
    const summary = details({type:'QR',text})
    assert.match(summary,/Фактический хост/)
    assert.ok(summary.endsWith(host))
    assert.doesNotMatch(summary,/secret|pass|[\p{Cc}\p{Cf}]/u)
  }
  const long = details({type:'QR',text:'https://'+'a'.repeat(2000)+'.example'})
  assert.ok(long.length<350)
  assert.doesNotMatch(long,/aaaa/)
})

function resultView(clipboard){
  const element = tag => ({
    tag,children:[],
    setAttribute(name,value){ this[name] = value },
    appendChild(node){ this.children.push(node) },
    append(...nodes){ this.children.push(...nodes) },
    replaceChildren(...nodes){ this.children = nodes },
    focus(){ this.focused = true },
    select(){ this.selected = true }
  })
  const window = {}, container = element('div')
  require('node:vm').runInNewContext(require('node:fs').readFileSync(require.resolve('../codes.js'),'utf8'),
    {window,document:{createElement:element},navigator:{clipboard},URL})
  return {
    gtin:window.ScanCodes.gtin,
    show(text,type='Data Matrix'){ window.ScanCodes.describe(container,Object.freeze({text,type})) },
    find(tag){ return container.children.find(node=>node.tag===tag) }
  }
}

test('browser and module match the same product without changing the source record',()=>{
  const key = '04006381333931'
  for(const lookup of [gtin,resultView().gtin]){
    for(const [type,text] of [
      ['EAN-13',key.slice(1)],['GTIN-14',key],['Data Matrix','01'+key+'21ABC'],
      ['Data Matrix',']d201'+key],['Data Matrix','(01)'+key+'(21)ABC'],
      ['Data Matrix',key+'ABCDEFGHIJKLMNO']
    ]) assert.equal(lookup(Object.freeze({type,text})),key)
    assert.equal(lookup({type:'GTIN-14',text:'10012345000017'}),'10012345000017')
    for(const record of [null,{}, {type:'EAN-13',text:4006381333931},
      {type:'GTIN-14',text:key.slice(1)},{type:'EAN-13',text:key},
      {type:'EAN-13',text:'4006381333932'},{type:'GTIN-14',text:'00000000000000'},
      {type:'QR',text:key},{type:'QR',text:'01'+key},{type:'QR',text:key+'ABCDEFGHIJKLMNO'},
      {type:'unknown',text:key},{type:'Data Matrix',text:key}
    ]) assert.equal(lookup(record),null)
  }
})

test('29-character sample is tentative and only the extracted digits are copied',async()=>{
  const copied = []
  const view = resultView({writeText:value=>copied.push(value)})
  const key = '04006381333931'
  view.show(key+'ABCDEFG!1234567')
  const summary = view.find('p').textContent
  assert.match(summary,/предположительно.*GTIN-14.*04006381333931/i)
  assert.doesNotMatch(summary,/GS1|ABCDEFG/)
  assert.match(view.find('button').textContent,/предполагаемый GTIN/i)
  await view.find('button').onclick()
  assert.deepEqual(copied,[key])
})

test('invalid samples and conflicting GS1 and sample interpretations offer no match or copy',()=>{
  const view = resultView()
  const key = '04006381333931'
  const tail = 'ABCDEFGHIJKLMNO'
  for(const text of [key+tail.slice(1),key+tail+'!',key.slice(1)+tail+'!',
    '00000000000000'+tail,'04006381333932'+tail,'0104006381333932',
    '011234567890110121ABCDEFGHIJK','011234567890110221ABCDEFGHIJK',
    ...['\x00','\n','\x1d','\x7f','\x85','\u202e'].map(c=>key+c+tail.slice(1))]){
    assert.equal(gtin({type:'Data Matrix',text}),null,text)
    view.show(text)
    assert.equal(view.find('button'),undefined,text)
  }
  const gs1 = '01'+key+'21ABCDEFGHIJK'
  assert.equal(gtin({type:'Data Matrix',text:gs1}),key)
  assert.match(details({type:'Data Matrix',text:gs1}),/GS1/)
})

test('verified AI 01 copies exactly 14 digits',async()=>{
  const copied = []
  const view = resultView({writeText:value=>copied.push(value)})
  view.show(']d2010400638133393121ABC')
  assert.equal(view.find('button')?.textContent,'Копировать GTIN')
  await view.find('button').onclick()
  assert.deepEqual(copied,['04006381333931'])
  assert.match(view.find('button').textContent,/скопирован/i)
  for(const text of ['0104006381333932','0100000000000000','0104006381333931abc','04006381333931']){
    view.show(text)
    assert.equal(view.find('button'),undefined)
  }
  view.show('0104006381333931','QR')
  assert.equal(view.find('button'),undefined)
})

test('clipboard unavailable or denied selects a labelled read-only GTIN',async()=>{
  for(const clipboard of [undefined,{writeText:async()=>{ throw Error('denied') }}]){
    const view = resultView(clipboard)
    view.show('(01)04006381333931(21)ABC')
    await view.find('button').onclick()
    const field = view.find('input')
    assert.equal(field.value,'04006381333931')
    assert.ok(field.readOnly && field.focused && field.selected && !field.hidden)
    assert.match(field['aria-label'],/GTIN/)
    assert.match(view.find('button').textContent,/вручную/)
    view.show('WIFI:S:home;P:secret;;','QR')
    assert.equal(view.find('input'),undefined)
    assert.equal(view.find('button'),undefined)
  }
})
