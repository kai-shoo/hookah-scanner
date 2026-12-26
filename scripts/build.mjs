import { execFileSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'

const sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
rmSync('dist', { recursive: true, force: true })
// Keep the CI artifact and the local scanner on the same public asset list.
execFileSync(process.execPath, ['scripts/preview.mjs', 'dist'], { stdio: 'inherit' })
writeFileSync('dist/revision.txt', sha + '\n')
