import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { parseEnv } from 'node:util'

test('Mac setup preserves user config and limits Tailscale Serve to a private loopback proxy', {
  skip: process.platform === 'win32',
}, async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'kai mac '))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  mkdirSync(join(cwd, 'scripts'))
  for (const file of ['.env.example', 'scripts/install-mac.sh']) {
    copyFileSync(new URL('../' + file, import.meta.url), join(cwd, file))
  }
  // The installer never sees the actual Tailscale client or the user's app.
  const stub = (name, script) => writeFileSync(join(cwd, name), '#!/bin/sh\n' + script, { mode: 0o700 })
  stub('uname', 'echo Darwin')
  stub('xcode-select', 'exit 0')
  stub('npm', 'echo "npm $*"')
  stub('tailscale', `
    case "$*" in
      "status --json") echo '{"BackendState":"Running"}' ;;
      "serve status --json") echo "$MOCK_CONFIG" ;;
      "serve status") echo "existing route" ;;
      "serve --bg $PORT") echo "enabled route" ;;
      *) exit 1 ;;
    esac
  `)
  const listener = createServer().listen(0, '127.0.0.1')
  t.after(() => listener.close())
  await once(listener, 'listening')
  const port = listener.address().port
  function run(mode, config = {}) {
    const result = spawnSync('/bin/bash', ['scripts/install-mac.sh', mode], {
      cwd,
      encoding: 'utf8',
      env: {
        PATH: [cwd, dirname(process.execPath), '/usr/bin', '/bin'].join(':'),
        PORT: String(port),
        MOCK_CONFIG: JSON.stringify(config),
      },
    })
    return { status: result.status, log: result.stdout + result.stderr }
  }

  const busy = run('--tailscale')
  assert.notEqual(busy.status, 0)
  assert.doesNotMatch(busy.log, /enabled route|npm start/)
  listener.close()
  await once(listener, 'close')

  const env = join(cwd, '.env')
  const original = readFileSync(env, 'utf8')
  const { KAI_PASSWORD } = parseEnv(original)
  assert.ok(KAI_PASSWORD.length >= 12)
  assert.equal(statSync(env).mode & 0o777, 0o600)
  const local = run('--local')
  assert.equal(local.status, 0, local.log)
  assert.equal((busy.log + local.log).includes(KAI_PASSWORD), false)
  assert.match(local.log, /npm start/)
  assert.doesNotMatch(local.log, /enabled route/)
  assert.match(run('--tailscale').log, /enabled route/)

  const host = 'test.machine.ts.net:443'
  const route = {
    TCP: { 443: { HTTPS: true } },
    Web: { [host]: { Handlers: { '/': { Proxy: 'http://127.0.0.1:' + port } } } },
  }
  assert.match(run('--tailscale', route).log, /existing route/)
  for (const unsafe of [{ ...route, AllowFunnel: { [host]: true } }, { TCP: { 443: { HTTPS: true } } }]) {
    const result = run('--tailscale', unsafe)
    assert.notEqual(result.status, 0)
    assert.doesNotMatch(result.log, /enabled route|npm start/)
  }
  assert.equal(readFileSync(env, 'utf8'), original)
  writeFileSync(env, 'KAI_PASSWORD=\n')
  assert.notEqual(run('--tailscale').status, 0)
  assert.equal(readFileSync(env, 'utf8'), 'KAI_PASSWORD=\n')
})
