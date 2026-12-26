// Produce only the static demo for the existing test bot. No credentials, Git
// writes, Pages API calls, live Rails data or working-tree assets are needed.
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const git=(...args)=>execFileSync('git',args,{maxBuffer:32*1024*1024})
const fail=message=>{throw Error(message)}
const publicAsset=/^(?:atlas\/)?[\w-]+\.(?:js|mjs|css|html|webmanifest|woff2|svg|png|webp)$/
const notice=/^vendor\/(?:tapirscan\/)?(?:LICENSE|LICENSE-ZXing-Cpp\.txt|THIRD_PARTY_NOTICES\.md|NOTICE)$/

function prepare(destination){
  const webLinks=process.argv[3]==='--web-links'
  if(!destination || destination.startsWith('--') || process.argv.length!==(webLinks?4:3)){
    fail('Usage: node scripts/telegram.mjs <new directory outside checkout> [--web-links]')
  }
  if(git('rev-parse','--show-prefix').toString().trim())fail('Run from the root of the repository.')
  const root=fs.realpathSync('.')
  const target=path.resolve(destination)
  const parent=fs.realpathSync(path.dirname(target))
  if(parent===root || parent.startsWith(root+path.sep) || path.dirname(target)!==parent || fs.existsSync(target)){
    fail('Choose a new directory outside the checkout with an existing, non-symlink parent.')
  }
  const revision=git('rev-parse','HEAD').toString().trim()
  const entries=new Set(git('ls-tree','-rz',revision).toString().split('\0')
    .filter(row=>/^100(?:644|755) blob /.test(row)).map(row=>row.slice(row.indexOf('\t')+1)))
  const read=file=>{
    if(!entries.has(file))fail('Missing regular public file: '+file)
    return git('show',revision+':'+file)
  }
  const manifest=JSON.parse(read('atlas/files.json'))
  const assets=[...manifest.shell,...manifest.scanner,...manifest.other]
  for(const name of assets){
    if(typeof name!=='string' || !(publicAsset.test(name)||name==='atlas/files.json'||name==='atlas/Onest-OFL.txt')){
      fail('Unexpected public path: '+name)
    }
  }
  for(const file of manifest.vendor){
    if(typeof file!=='string'||!/^vendor\/(?:[\w-]+\/)*[\w-]+\.(?:js|wasm)$/.test(file))fail('Unexpected scanner resource.')
  }
  const files=[...assets,...manifest.vendor,...[...entries].filter(name=>notice.test(name))]
  if(!['index.html','scanner.html','atlas/files.json','sw.js'].every(f=>assets.includes(f)) ||
    !manifest.vendor.length || new Set(files).size!==files.length)fail('Check the asset list for missing or duplicate files.')
  const output=new Map(files.map(file=>[file,read(file)]))
  const marker='<meta name="telegram-main-app" content="">'
  const html=output.get('index.html').toString()
  if(html.split(marker).length!==2 || /name="atlas-source"/.test(html))fail('Expected the demo HTML with one unconfigured bot.')
  // A chat button can launch the Web App without a Main Mini App. In this
  // case startapp links lead to an empty chat, so keep share links on HTTPS.
  const settings=webLinks ? marker+'\n  <meta name="telegram-menu-bot" content="HookahScanTestBot">' :
    '<meta name="telegram-main-app" content="HookahScanTestBot">'
  output.set('index.html',html.replace(marker,settings))
  output.set('.nojekyll','')
  output.set('revision.txt',revision+'\n')

  fs.mkdirSync(target)
  try{
    for(const [name,bytes] of output){
      const out=path.join(target,name)
      fs.mkdirSync(path.dirname(out),{recursive:true})
      fs.writeFileSync(out,bytes,{flag:'wx'})
    }
  }catch(error){
    fs.rmSync(target,{force:true,recursive:true})
    throw error
  }
  console.log(`Telegram demo ${revision} · ${output.size} files · ${target}`)
}

try{prepare(process.argv[2])}
catch(error){console.error(error.message);process.exitCode=1}
