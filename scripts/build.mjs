import { execFileSync } from 'node:child_process'
import { copyFileSync, lstatSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trimEnd()
const sha = git('rev-parse', 'HEAD')
const vendor = git('ls-files', '-z', '--', 'vendor/').split('\0').filter(Boolean)
rmSync('dist', { recursive: true, force: true })
for (const file of ['index.html', 'style.css', 'app.js', ...vendor]) {
  if (!lstatSync(file).isFile()) throw new Error('Expected regular file: ' + file)
  const target = 'dist/' + file
  mkdirSync(dirname(target), { recursive: true })
  copyFileSync(file, target)
}
writeFileSync('dist/revision.txt', sha + '\n')
