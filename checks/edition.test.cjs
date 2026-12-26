const test=require('node:test')
const assert=require('node:assert/strict')
const {execFileSync,spawnSync}=require('node:child_process')
const path=require('node:path')
const os=require('node:os')
const fs=require('node:fs')
const {samples}=require('../atlas/samples.mjs')
const {publicEdition}=require('../scripts/edition.mjs')

function example(){
  const flavors=samples.slice(0,3).map(({art,...fields})=>({...fields,id:'local-'+(art+1)}))
  flavors[1].featuredSlot=1
  return {format:'sloy-atlas',version:1,flavors}
}
test('only allowlisted visible public fields from the dedicated export cross the build boundary',()=>{
  const data=example()
  assert.deepEqual(publicEdition(data),data)
  assert.throws(()=>publicEdition({flavors:data.flavors}))
  assert.throws(()=>publicEdition({...data,version:0}))
  assert.throws(()=>publicEdition({...data,flavors:[]}))
  assert.throws(()=>publicEdition({...data,ratings:{}}))
  for(const patch of [{art:0},{strength:0},{featuredSlot:1},{id:'local-2'},{id:'bad id'},{photo:'covers/local-1'},
    {brand:''},{source:'private'},{description:'https://example.invalid'},{reviews:[]},{packages:[{gtin:'02000000000016',grams:25}]},
    {packages:data.flavors[1].packages},{notes:{...data.flavors[0].notes,editor:'private'}},
    {accords:[{name:'Ягодный',intensity:101,color:'#000000'}]},
    {accords:[{name:'Ягодный',intensity:96,color:'white'}]}]){
    const invalid=example()
    Object.assign(invalid.flavors[0],patch)
    assert.throws(()=>publicEdition(invalid))
  }
})

test('building a separate edition replaces sample data and art and rotates the service worker cache',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sloy-edition-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const input=path.join(dir,'source.json'),out=path.join(dir,'site')
  const args=['scripts/edition.mjs',input,out]
  fs.writeFileSync(input,JSON.stringify(example()))
  execFileSync(process.execPath,args,{stdio:'pipe'})
  const read=name=>fs.readFileSync(path.join(out,name),'utf8')
  assert.match(read('index.html'),/name="atlas-source" content="edition"/)
  const files=JSON.parse(read('atlas/files.json'))
  assert.ok(files.shell.includes('atlas/edition.json'))
  assert.deepEqual(JSON.parse(read('atlas/edition.json')),example())
  assert.notEqual(read('sw.js'),fs.readFileSync('sw.js','utf8'))
  for(const file of ['atlas/samples.mjs','atlas/tins.webp','atlas/tins2.webp','atlas/cherry.webp','catalog']){
    assert.ok(!fs.existsSync(path.join(out,file)))
    assert.ok(!files.shell.includes(file))
  }
  for(const file of Object.values(files).flat()) assert.ok(fs.statSync(path.join(out,file)).isFile())
  assert.notEqual(spawnSync(process.execPath,args).status,0)
  assert.deepEqual(JSON.parse(read('atlas/edition.json')),example())
  fs.writeFileSync(input,'{}')
  const invalid=path.join(dir,'invalid')
  assert.notEqual(spawnSync(process.execPath,[args[0],input,invalid]).status,0)
  assert.ok(!fs.existsSync(invalid))
  fs.writeFileSync(input,JSON.stringify(example()))
  const unsafe=path.resolve('dist/sloy-refuse-'+process.pid)
  assert.notEqual(spawnSync(process.execPath,[args[0],input,unsafe]).status,0)
  assert.ok(!fs.existsSync(unsafe))
})

test('editorial comparisons and multiline descriptions stay text, markup stays out',()=>{
  const data=example()
  data.flavors[0].description='Кислота > сладости, холодок < 10%\r\nСладость <5%'
  assert.deepEqual(publicEdition(data),data)
  for(const tag of ['<b>Мята</b>','Пример <br>','<IMG src="a">','<!-- ред. -->']){
    data.flavors[0].description=tag
    assert.throws(()=>publicEdition(data))
  }
})

test('editorial mixes only reference distinct visible cards and contain no personal fields',()=>{
  const base=example()
  const parts=[{id:'local-1',percent:65},{id:'local-2',percent:35}]
  const valid={id:'mix-21',title:'Пример',parts}
  const edition=mixes=>publicEdition({...base,mixes})
  assert.deepEqual(edition([valid]).mixes,[valid])
  assert.deepEqual(edition([]).mixes,[])
  for(const candidate of [null,{},'mix', [null],[valid,valid],
    ...[{id:'bad'},{id:'mix-0'},{title:'   '},{title:'а'.repeat(65)},{title:'<a href="#">…</a>'},
    {title:'https://test.invalid'},{note:'private'},{rating:4},{parts:null},{parts:[]},
    ...['t.me/example','домен.рф','//example','javascript:void(0)','tel:555','data:text','mailto:x','<3'].map(title=>({title})),
    {parts:[parts[0],{...parts[1],id:'local-3',weight:35}]},
    {parts:[parts[0],{...parts[1],id:'local-1'}]},
    {parts:[parts[0],{...parts[1],id:'local-7'}]},
    {parts:[parts[0],{...parts[1],percent:34}]},
    {parts:[parts[0],{...parts[1],percent:'35'}]}].map(patch=>[{...valid,...patch}])
  ]) assert.throws(()=>edition(candidate))
})
