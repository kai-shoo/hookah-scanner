const test=require('node:test')
const assert=require('node:assert/strict')
const {execFileSync,spawnSync}=require('node:child_process')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')

function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sloy-telegram-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const root=path.join(dir,'source')
  fs.mkdirSync(root)
  const write=(file,body)=>{
    fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true})
    fs.writeFileSync(path.join(root,file),body)
  }
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim()
  const commit=()=>{
    git('add','-f','.')
    git('update-index','--chmod=+x','vendor/test.wasm')
    git('-c','user.name=Test','-c','user.email=test@example.org','-c','commit.gpgSign=false','commit','-qm','demo')
    return git('rev-parse','HEAD')
  }
  const run=out=>spawnSync(process.execPath,[path.join(__dirname,'../scripts/telegram.mjs'),out],{cwd:root,encoding:'utf8'})
  git('init','-q')
  const files={shell:['index.html','atlas/files.json','atlas/mixes.mjs'],scanner:['scanner.html','app.js'],other:['sw.js'],vendor:['vendor/test.wasm']}
  for(const name of Object.values(files).flat()) write(name,name)
  write('atlas/files.json',JSON.stringify(files))
  write('index.html','<meta name="telegram-main-app" content="">')
  write('vendor/NOTICE','license')
  write('catalog/private.json','never')
  write('docs/guide.md','never')
  write('atlas/edition.json','never')
  return {dir,root,write,run,commit,files}
}

test('the bot release reads the committed demo and leaves local scanner edits and editorial data behind',t=>{
  const {dir,write,run,commit,files}=fixture(t)
  const head=commit()
  write('app.js','private')
  write('vendor/local.js','private')
  write('atlas/files.json','{}')
  const out=path.join(dir,'telegram')
  const result=run(out)
  assert.equal(result.status,0,result.stderr)
  const read=name=>fs.readFileSync(path.join(out,name),'utf8')
  assert.equal(read('index.html'),'<meta name="telegram-main-app" content="HookahScanTestBot">')
  assert.equal(read('revision.txt').trim(),head)
  assert.equal(read('app.js'),'app.js')
  assert.deepEqual(fs.readdirSync(out,{recursive:true}).sort(),[...Object.values(files).flat(),'atlas','vendor','vendor/NOTICE','revision.txt','.nojekyll'].sort())
  assert.notEqual(run(out).status,0)
  assert.equal(read('app.js'),'app.js')
})

test('incomplete or private releases fail before writing and cannot reuse a path in the checkout',t=>{
  const {dir,root,write,run,commit,files}=fixture(t)
  const out=path.join(dir,'target')
  commit()
  assert.notEqual(run(path.join(root,'dist')).status,0)
  for(const name of ['atlas/edition.json','catalog/app.js','atlas/../app.js','atlas/unavailable.mjs']){
    write('atlas/files.json',JSON.stringify({...files,shell:[...files.shell,name]}))
    commit()
    assert.notEqual(run(out).status,0)
    assert.ok(!fs.existsSync(out))
  }
  write('atlas/files.json',JSON.stringify(files))
  write('index.html','<p>Wrong installation</p>')
  commit()
  assert.notEqual(run(out).status,0)
  assert.ok(!fs.existsSync(out))
})
