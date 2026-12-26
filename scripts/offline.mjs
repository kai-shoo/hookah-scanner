import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

function offline(destination){
  if(!destination || process.argv.length !== 3) throw Error('Usage: node scripts/offline.mjs <new-directory>')
  const out = path.resolve(destination)
  const template = fs.readFileSync(new URL('./serve-offline.py',import.meta.url),'utf8')
  execFileSync(process.execPath,[path.join(import.meta.dirname,'preview.mjs'),out],{stdio:'inherit'})

  const sdk = /<script\s+[^>]*?\bsrc\s*=\s*(['"])https:\/\/telegram\.org\/js\/telegram-web-app\.js(?:\?[^'"]*)?\1[^>]*>\s*<\/script\s*>/gi
  // Keep the scanner's script selector valid without loading the SDK.
  const disabled = '<script type="application/json" src="telegram-disabled"></script>'
  for(const name of ['index.html','scanner.html']){
    const index = path.join(out,name)
    const html = fs.readFileSync(index,'utf8').replace(sdk,disabled)
    if(!html.includes(disabled) || /telegram\.org/i.test(html)) throw Error('Unexpected Telegram script in '+name)
    fs.writeFileSync(index,html)
  }

  // Freeze preview's public files before adding the launcher itself.
  const assets = Object.create(null)
  for(const name of fs.readdirSync(out,{recursive:true}).sort()){
    const file = path.join(out,name)
    const stat = fs.lstatSync(file)
    if(stat.isDirectory()) continue
    if(!stat.isFile()) throw Error('Unexpected file: '+name)
    if(!/\.(js|mjs|json|css|html|wasm|webmanifest|woff2|png|svg|webp)$/.test(name)) continue
    assets[name.split(path.sep).join('/')] = createHash('sha256').update(fs.readFileSync(file)).digest('hex')
  }
  const launcher = template.replace('ASSETS = {}',()=> 'ASSETS = '+JSON.stringify(assets,null,4))
  fs.writeFileSync(path.join(out,'serve-offline.py'),launcher,{flag:'wx'})
  console.log('Offline build ready. Run: python3 -I serve-offline.py')
}

try {
  offline(process.argv[2])
} catch(error){
  console.error(error.message)
  process.exitCode = 1
}
