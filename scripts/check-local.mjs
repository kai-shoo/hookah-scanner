import {spawn} from 'node:child_process'
import fs from 'node:fs'
import {createRequire} from 'node:module'
import os from 'node:os'
import path from 'node:path'
import {parseArgs} from 'node:util'

async function dependencies(){
  const require = createRequire(import.meta.url)
  let cli,chromium,version
  try {
    require.resolve('qrcode')
    cli = require.resolve('@playwright/test/cli')
    chromium = require('@playwright/test').chromium
    version = require('@playwright/test/package.json').version
  } catch(error){
    throw Error(error.message + '\nProvide @playwright/test and qrcode in node_modules or NODE_PATH. See docs/local-testing.md')
  }
  // Node tests launch Chromium too. Diagnose a missing or incompatible shell once.
  try {
    const browser = await chromium.launch()
    console.log(`Playwright ${version}, Chromium ${browser.version()}`)
    await browser.close()
  } catch(error){
    throw Error(`Playwright ${version} could not run Chromium. Check the matching headless shell (docs/local-testing.md).\n${error.message}`)
  }
  return cli
}

async function run(args,env = process.env){
  const child = spawn(process.execPath,args,{stdio:'inherit',env})
  const interrupt = ()=>child.kill('SIGINT')
  const terminate = ()=>child.kill('SIGTERM')
  process.once('SIGINT',interrupt)
  process.once('SIGTERM',terminate)
  try {
    const status = await new Promise((resolve,reject)=>{
      child.once('error',reject)
      child.once('exit',(code,signal)=>resolve(code ?? 128 + os.constants.signals[signal]))
    })
    if(status !== 0){
      process.exitCode = status
      throw Error(`Failed: node ${args.join(' ')} (exit ${status})`)
    }
  } finally {
    process.off('SIGINT',interrupt)
    process.off('SIGTERM',terminate)
  }
}

async function check(){
  if(process.versions.node.split('.')[0] !== '26') throw Error('Expected Node.js 26, found ' + process.version)
  const {values} = parseArgs({options:{smoke:{type:'boolean'},trace:{type:'boolean'}}})
  const port = process.env.SCAN_PORT ?? '14173'
  if(!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw Error('Invalid SCAN_PORT: expected 1..65535')
  const workers = process.env.SCAN_WORKERS ?? '2'
  if(!/^[1-4]$/.test(workers)) throw Error('Invalid SCAN_WORKERS: expected 1..4')
  const cli = await dependencies()

  const temp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'hookah-check-'))
  try {
    const dist = path.join(temp,'dist')
    await run(['scripts/preview.mjs',dist])
    const env = {...process.env,SCAN_DIST:dist,SCAN_PORT:port,SCAN_WORKERS:workers}
    await run(['--test','--test-concurrency='+workers,'checks/*.test.cjs'],env)
    const args = [cli,'test','--config','checks/playwright.config.cjs']
    if(values.smoke) args.push('scanner.spec.cjs')
    if(values.trace){
      const output = fs.mkdtempSync(path.join(os.tmpdir(),'hookah-traces-'))
      console.log('Playwright traces:',output)
      args.push('--trace','on','--output',output)
    }
    await run(args,env)
  } finally {
    fs.rmSync(temp,{recursive:true,force:true})
  }
}

try {
  await check()
} catch(error){
  console.error(error.message)
  process.exitCode ??= 1
}
