import { cp, mkdir, rm } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const root = new URL('..', import.meta.url)
const rootPath = decodeURIComponent(root.pathname)

await cp(`${rootPath}/index.source.html`, `${rootPath}/index.html`)
await execFileAsync('tsc', ['-b'], { cwd: rootPath, stdio: 'inherit' })
await execFileAsync('vite', ['build'], {
  cwd: rootPath,
  stdio: 'inherit',
  env: { ...process.env, GITHUB_ACTIONS: 'true' },
})

// GitHub Pages مفعّل حاليًا من main/root؛ نضع نسخة dist في الجذر.
await rm(`${rootPath}/assets`, { recursive: true, force: true })
await cp(`${rootPath}/dist`, rootPath, { recursive: true, force: true })
await mkdir(`${rootPath}/assets`, { recursive: true })
