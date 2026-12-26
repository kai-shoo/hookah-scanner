import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

// The static build, app cache and local reader share one explicit public allowlist.
import publicFiles from '../atlas/files.json' with {type:'json'}
const assets = [...publicFiles.shell,...publicFiles.scanner,...publicFiles.other]
if(assets.some(name => !/^(?:atlas\/)?[\w.-]+\.(?:js|mjs|css|html|json|webmanifest|woff2|txt|svg|png|webp)$/.test(name))){
  throw Error('Invalid public asset path')
}

function git(...args){
  return execFileSync('git',args,{encoding:'utf8'})
}

function checkDirectory(dir){
  if(dir === path.dirname(dir)) return
  checkDirectory(path.dirname(dir))
  const stat = fs.lstatSync(dir)
  if(stat.isSymbolicLink()) throw Error('Refusing symlink: ' + dir)
  if(!stat.isDirectory()) throw Error('Expected directory: ' + dir)
}

function preview(destination){
  if(!destination || process.argv.length !== 3) throw Error('Usage: node scripts/preview.mjs <new-directory>')
  if(git('rev-parse','--show-prefix').trim()) throw Error('Run preview from the repository root')
  const out = path.resolve(destination)
  if(out.split(path.sep).includes('.git')) throw Error('Refusing output inside .git')
  checkDirectory(path.dirname(out))

  const vendor = git('ls-files','-z','--','vendor/').split('\0').filter(Boolean)
  if(!vendor.length) throw Error('No tracked files in vendor/')
  const files = [...assets,...vendor]
  const directories = new Set()
  for(const file of files){
    const dir = path.dirname(file)
    if(dir !== '.'){
      checkDirectory(dir)
      directories.add(dir)
    }
    const stat = fs.lstatSync(file)
    if(stat.isSymbolicLink()) throw Error('Refusing symlink: ' + file)
    if(!stat.isFile()) throw Error('Expected regular file: ' + file)
  }

  // Read status before an in-tree output directory can make a clean checkout dirty.
  const sha = git('rev-parse','HEAD').trim()
  const state = git('status','--porcelain','--untracked-files=normal') ? 'dirty' : 'clean'
  fs.mkdirSync(out)
  for(const dir of directories) fs.mkdirSync(path.join(out,dir),{recursive:true})
  for(const file of files) fs.copyFileSync(file,path.join(out,file),fs.constants.COPYFILE_EXCL)
  console.log(`Preview ${sha} (${state}) — ${files.length} files in ${out}`)
}

try {
  preview(process.argv[2])
} catch(error){
  console.error(error.message)
  process.exitCode = 1
}
