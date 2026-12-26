const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const {execFileSync,spawnSync} = require('node:child_process')

const files = [
  'index.html','scanner.html','sw.js','manifest.webmanifest','style.css','app.js','history.js','history.css',
  'products.js','product-panel.js','product-panel.css','pair.js','pair.css',
  'camera.js','camera.css','codes.js','codes.css','series.js','series.css','photos.js','photos.css','crop.js','crop.css',
  'atlas/files.json','atlas/mark.svg','atlas/icon-192.png','atlas/icon-512.png',
  'atlas/onest-latin.woff2','atlas/onest-cyrillic.woff2','atlas/Onest-OFL.txt',
  'atlas/cherry.webp','atlas/notes.webp','atlas/rare.webp','atlas/tins.webp','atlas/tins2.webp','atlas/aromas.webp',
  'atlas/herbs.webp','atlas/nuance.webp','atlas/berries.webp',
  'atlas/main.css','atlas/reviews.css','atlas/transfer.mjs',
  'atlas/compare.css','atlas/compare.mjs',
  'atlas/mixes.css','atlas/mixes.mjs','atlas/mix-view.mjs','atlas/mix-model.mjs','atlas/mix-adapt.mjs',
  'atlas/mix-book.mjs','atlas/mix-editor.mjs','atlas/mix-panels.mjs','atlas/mix-links.mjs','atlas/mix-transfer.mjs',
  'atlas/recent.css','atlas/recent.mjs',
  'atlas/journal.mjs','atlas/logbook.mjs','atlas/logbook.css',
  'atlas/picker.mjs','atlas/picker.css',
  'atlas/brands.mjs','atlas/brands.css',
  'atlas/preferences.mjs','atlas/choices.mjs','atlas/choices.css',
  'atlas/intensity.mjs','atlas/intensity.css',
  'atlas/availability.mjs','atlas/availability.css',
  'atlas/notes.css','atlas/notes.mjs','atlas/catalog-store.mjs',
  'atlas/app.mjs','atlas/panels.mjs','atlas/ui.mjs','atlas/reviews.mjs','atlas/samples.mjs','atlas/taste.mjs','atlas/platform.mjs','atlas/reader.js','atlas/camera-session.mjs',
  'vendor/lib dir/module.wasm'
]

function fixture(t){
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'hookah-preview-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const src = name=>path.join(root,name)
  const git = (...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim()
  git('init','-q')
  for(const name of [...files,'catalog/private.json','extra.js']){
    fs.mkdirSync(path.dirname(src(name)),{recursive:true})
    fs.writeFileSync(src(name),name)
  }
  git('add','-f','.')
  git('-c','user.name=Test','-c','user.email=test@example.org','-c','commit.gpgSign=false','commit','-qm','fixture')
  const run = (...args)=>spawnSync(process.execPath,[path.join(__dirname,'../scripts/preview.mjs'),...args],
    {cwd:root,encoding:'utf8'})
  function reject(name,pattern){
    const result = run(name)
    assert.equal(result.status,1)
    assert.match(result.stderr,pattern)
    assert.equal(fs.existsSync(src(name)),false)
  }
  return {src,git,run,reject}
}

test('preview contains only explicit assets and tracked vendor files, with working tree provenance',t=>{
  const {src,git,run} = fixture(t)
  const sha = git('rev-parse','HEAD')
  function build(name,state){
    const result = run(name)
    assert.equal(result.status,0,result.stderr)
    assert.ok(result.stdout.includes(sha))
    assert.ok(result.stdout.includes('(' + state + ')'))
    const out = src(name)
    const entries = fs.readdirSync(out,{recursive:true})
    assert.deepEqual(entries.sort(),[...files,'atlas','vendor','vendor/lib dir'].sort())
    for(const file of files) assert.deepEqual(fs.readFileSync(path.join(out,file)),fs.readFileSync(src(file)))
  }
  fs.writeFileSync(src('.git/info/exclude'),'\n/first build/\n')
  build('first build','clean')
  assert.equal(git('status','--porcelain'),'')
  fs.writeFileSync(src('app.js'),'edited')
  fs.writeFileSync(src('vendor/local.js'),'private')
  build('second','dirty')
})

test('incomplete input fails before creating the destination',t=>{
  const {src,git,reject} = fixture(t)
  for(const name of ['scanner.html','atlas/app.mjs','atlas/main.css','atlas/reviews.css','sw.js','atlas/icon-192.png','pair.js','pair.css','products.js','product-panel.js','product-panel.css','codes.css','series.js','series.css','photos.js','photos.css','crop.js','crop.css',...files.filter(n=>n.startsWith('atlas/mix'))]){
    fs.unlinkSync(src(name))
    reject('out',new RegExp(name.replace('.', '\\.')))
    git('restore',name)
  }
  fs.unlinkSync(src(files.at(-1)))
  reject('out',/module\.wasm/)
  git('rm','-qr','vendor')
  reject('out',/vendor/)
})

test('refuses symlink files, vendor directories and output parents',t=>{
  const {src,reject} = fixture(t)
  fs.symlinkSync('catalog',src('link'))
  reject('link/out',/link/i)
  for(const name of ['app.js',files.at(-1),'vendor/lib dir']){
    fs.renameSync(src(name),src('original'))
    fs.symlinkSync(src('original'),src(name))
    reject('out',/link/i)
    fs.unlinkSync(src(name))
    fs.renameSync(src('original'),src(name))
  }
})

test('never reuses an existing destination',t=>{
  const {src,run} = fixture(t)
  fs.mkdirSync(src('out'))
  fs.writeFileSync(src('out/index.html'),'mine')
  const result = run('out')
  assert.equal(result.status,1)
  assert.match(result.stderr,/EEXIST/)
  assert.deepEqual(fs.readdirSync(src('out')),['index.html'])
  assert.equal(fs.readFileSync(src('out/index.html'),'utf8'),'mine')
})
