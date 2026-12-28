import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import pkg from '../package.json' with { type: 'json' }

// git archive expands this from the exact commit used to build the deployed image.
const archived = '$Format:%H$'
const sha = /^[0-9a-f]{40}$/

function revision() {
  if (sha.test(archived)) return archived
  if (existsSync(new URL('../.git', import.meta.url))) {
    try {
      const head = execFileSync('git', ['rev-parse', '--verify', 'HEAD'], {
        cwd: new URL('../', import.meta.url),
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 2000,
      }).trim()
      if (sha.test(head)) return head
    } catch {
      // A source checkout can still run without a Git executable.
    }
  }
  return sha.test(process.env.KAI_COMMIT) ? process.env.KAI_COMMIT : null
}

export const version = pkg.version
export const commit = revision()
