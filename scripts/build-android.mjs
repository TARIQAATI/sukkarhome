import { cp } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const cwd = new URL('..', import.meta.url)
const rootPath = decodeURIComponent(cwd.pathname)
const env = { ...process.env }
delete env.GITHUB_ACTIONS

await cp(`${rootPath}/index.source.html`, `${rootPath}/index.html`)
await execFileAsync('tsc', ['-b'], { cwd: rootPath, env, stdio: 'inherit' })
await execFileAsync('vite', ['build'], { cwd: rootPath, env, stdio: 'inherit' })
console.log('Android web assets are ready in dist/.')
