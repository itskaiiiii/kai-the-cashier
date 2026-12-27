import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { request } from 'node:https'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'

// Explicit opt-in. Build a separate stack with a local CA and no public listeners.
test('Compose serves HTTPS and preserves the ledger and shortcut token across container replacement', {
  skip: process.env.KAI_TEST_DOCKER !== '1',
}, async (t) => {
  const project = 'kai-test-' + randomUUID()
  const password = randomUUID()
  const env = {
    ...process.env, KAI_DOMAIN: 'localhost', KAI_PASSWORD: password,
    OPENAI_API_KEY: '', OPENAI_MODEL: '', TZ: 'UTC',
  }
  function compose(...args) {
    return execFileSync('docker', ['compose', '--env-file', '.env.cloud.example', '-p', project,
      '-f', 'compose.yaml', '-f', '-', ...args], {
      cwd: new URL('../', import.meta.url), env, encoding: 'utf8',
      input: 'services:\n  caddy:\n    ports: !override ["127.0.0.1::443"]\n',
      stdio: ['pipe', 'pipe', 'inherit'],
    }).trim()
  }
  const config = JSON.parse(compose('config', '--format', 'json'))
  assert.equal(config.name, project)
  assert.equal(config.services.kai.ports, undefined)
  assert.deepEqual(config.services.caddy.ports.map(p => p.host_ip), ['127.0.0.1'])
  for (const volume of Object.values(config.volumes)) assert.ok(volume.name.startsWith(project + '_'))

  t.after(() => compose('down', '--volumes', '--rmi', 'local'))
  compose('up', '--build', '-d')
  const port = Number(compose('port', 'caddy', '443').split(':').at(-1))
  // Read the throwaway Caddy CA directly, without installing it on the host.
  const ca = compose('exec', '-T', 'caddy', 'sh', '-ec',
    'p=/data/caddy/pki/authorities/local/root.crt; for i in $(seq 1 20); do if test -s "$p"; then cat "$p"; exit; fi; sleep 1; done; exit 1')
  function api(path, body, headers = {}) {
    return new Promise((resolve, reject) => {
      const req = request({
        hostname: '127.0.0.1', servername: 'localhost', ca, port, path: '/api/' + path,
        method: body ? 'POST' : 'GET',
        headers: { Host: 'localhost', 'Content-Type': 'application/json', ...headers },
      }, res => {
        let text = ''
        res.setEncoding('utf8').on('data', data => { text += data })
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }))
      })
      req.on('error', reject)
      req.setTimeout(5000, () => req.destroy(new Error('HTTPS request timed out')))
      req.end(JSON.stringify(body))
    })
  }
  async function login() {
    for (let i = 0; i < 30; i++) {
      if ((await api('ledger').catch(() => null))?.status === 401) break
      await delay(500)
    }
    const headers = { Origin: 'https://localhost', 'X-Kai': '1' }
    const result = await api('login', { password }, headers)
    assert.equal(result.status, 200)
    const cookie = result.headers['set-cookie'][0]
    assert.match(cookie, /; Secure/)
    return { ...headers, Cookie: cookie.split(';')[0] }
  }
  const session = await login()
  const { token } = JSON.parse((await api('token', {}, session)).text)
  const shortcut = { Authorization: 'Bearer ' + token }
  assert.equal((await api('capture', { text: 'Kai Coffee USD 12.34' }, shortcut)).status, 200)
  assert.equal((await api('ledger', undefined, shortcut)).status, 401)
  compose('up', '-d', '--force-recreate', '--no-deps', 'kai')
  const fresh = await login()
  const { items, recognition } = JSON.parse((await api('ledger', undefined, fresh)).text)
  assert.equal(recognition, 'text')
  assert.equal(items.length, 1)
  assert.equal(items[0].minor, 1234)
  assert.equal(JSON.parse((await api('token', {}, fresh)).text).token, token)
})
