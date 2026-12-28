import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  copyFileSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync,
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { Ledger } from '../lib/store.mjs'

// No public ports, real remote, sudo privileges, application secrets or existing volumes.
test('auto-deploy backs up the ledger, skips docs and restores a healthy image on failure', {
  skip: process.env.KAI_TEST_DOCKER !== '1',
}, (t) => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kai-deploy-')))
  const project = 'kai-test-' + randomUUID()
  const cwd = join(home, project)
  const env = {
    HOME: home, PATH: home + ':' + process.env.PATH, GIT_ALLOW_PROTOCOL: 'file',
    DOCKER_CONFIG: process.env.DOCKER_CONFIG || join(homedir(), '.docker'),
  }
  const options = { cwd, env, encoding: 'utf8' }
  const run = (name, ...args) => execFileSync(name, args, options).trim()
  const git = (...args) => run('git', ...args)
  const compose = (...args) => run('docker', 'compose', ...args)
  const container = () => compose('ps', '-q', 'kai')
  const image = () => run('docker', 'inspect', '-f', '{{.Image}}', container())
  const backups = () => {
    const dir = join(home, '.local/state/kai-deploy/backups')
    return readdirSync(dir).filter(name => name.endsWith('.tar')).map(name => join(dir, name))
  }
  const script = fileURLToPath(new URL('../scripts/auto-deploy.py', import.meta.url))
  function deploy(sha, { ci = {}, next = sha, badBackup = false, preflight = false } = {}) {
    const result = spawnSync('python3', ['-I', '-B', '-c', `
import importlib.util, io, json, os, sys
spec = importlib.util.spec_from_file_location('deploy', os.environ['SCRIPT'])
deploy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deploy)
heads = iter([os.environ['HEAD_SHA'], os.environ['NEXT_SHA']])
deploy.latest = lambda repo: next(heads)
def mock_api(req, timeout):
    assert '/repos/example/kai-test/actions/workflows/ci.yml/runs?' in req.full_url
    assert 'head_sha=' + os.environ['HEAD_SHA'] in req.full_url
    job = dict(event='push', head_branch='main', head_sha=os.environ['HEAD_SHA'],
               path='.github/workflows/ci.yml', head_repository={'full_name': 'example/kai-test'},
               status='completed', conclusion='success')
    job.update(json.loads(os.environ['CI_RESULT']))
    return io.StringIO(json.dumps({'workflow_runs': [job]}))
deploy.urlopen = mock_api
if os.environ['PREFLIGHT'] == 'true':
    sys.argv.append('--check')
raise SystemExit(deploy.main())
`], { ...options, env: { ...env, SCRIPT: script, HEAD_SHA: sha, NEXT_SHA: next,
      CI_RESULT: JSON.stringify(ci), PREFLIGHT: String(preflight), BAD_BACKUP: String(badBackup) } })
    if (result.error) throw result.error
    return { code: result.status, log: result.stdout + result.stderr }
  }

  mkdirSync(cwd)
  writeFileSync(join(home, 'sudo'), [
    '#!/bin/sh',
    '[ "$1" = -n ] && [ "$2" = docker ] || exit 1',
    'if [ "$3" = cp ] && [ "$BAD_BACKUP" = true ]; then exit 1; fi',
    'shift',
    'exec "$@"',
  ].join('\n'), { mode: 0o700 })
  const root = fileURLToPath(new URL('../', import.meta.url))
  const files = ['.gitignore', '.dockerignore', 'Dockerfile', 'compose.yaml', 'Caddyfile',
    'LICENSE', 'server.mjs', 'package.json', 'docs/iphone.md']
  for (const dir of ['lib', 'public']) {
    for (const file of readdirSync(join(root, dir))) {
      if (/\.(m?js|html|css|svg|webmanifest)$/.test(file)) files.push(dir + '/' + file)
    }
  }
  for (const file of files) {
    mkdirSync(dirname(join(cwd, file)), { recursive: true })
    copyFileSync(join(root, file), join(cwd, file))
  }
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.com')
  git('remote', 'add', 'origin', 'https://github.com/example/kai-test.git')
  git('add', '--', ...files)
  git('commit', '-qm', 'Initial deployment')
  git('switch', '-qc', 'incoming')
  function commit(file, text) {
    writeFileSync(join(cwd, file), text)
    git('add', '--', file)
    git('commit', '-qm', file)
    return git('rev-parse', 'HEAD')
  }
  // The updater archives the incoming commit before the old checkout has export-subst.
  copyFileSync(join(root, '.gitattributes'), join(cwd, '.gitattributes'))
  git('add', '--', '.gitattributes')
  const release = commit('public/style.css', '/* tested release */')
  const docs = commit('README.md', 'Documentation only')
  const backupAttempt = commit('public/style.css', '/* needs a backup */')
  const broken = commit('server.mjs', 'throw Error("simulated startup failure")')
  git('commit', '--allow-empty', '-qm', '[manual-deploy] operator review required')
  const afterManual = commit('README.md', 'Follow-up after a manual migration')
  git('switch', '-q', 'main')
  writeFileSync(join(cwd, '.env'), 'KAI_DOMAIN=localhost\nKAI_PASSWORD=' + randomUUID() + '\n', { mode: 0o600 })
  const config = JSON.parse(compose('config', '--format', 'json'))
  assert.equal(config.name, project)
  assert.equal(config.services.kai.ports, undefined)
  assert.equal(config.volumes.kai_data.name, project + '_kai_data')
  t.after(() => {
    try {
      compose('down', '--volumes')
      for (const tag of ['candidate', 'rollback', 'latest']) {
        spawnSync('docker', ['image', 'rm', project + '-kai:' + tag], options)
      }
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
  compose('up', '--build', '-d', 'kai')
  function ledger(seed = false) {
    return JSON.parse(compose('exec', '-T', 'kai', 'node', '--input-type=module', '-e', `
      import { Ledger } from './lib/store.mjs'
      const db = new Ledger('/data/kai.sqlite')
      if (${seed}) db.insert({merchant:'Test', amount:'1.23', currency:'USD', date:'2026-01-01',
        type:'expense', category:'other', status:'posted'})
      console.log(JSON.stringify([db.token, db.list()]))
      db.close()
    `))
  }
  function runningRelease() {
    return JSON.parse(compose('exec', '-T', 'kai', 'node', '--input-type=module', '-e', `
      const api = 'http://127.0.0.1:4317/api/'
      const login = await fetch(api + 'login', {
        method: 'POST', headers: { 'X-Kai': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: process.env.KAI_PASSWORD })
      })
      const cookie = login.headers.get('set-cookie').split(';')[0]
      const response = await fetch(api + 'ledger', { headers: { cookie } })
      console.log(JSON.stringify((await response.json()).release))
    `))
  }
  const original = ledger(true)
  const initial = container()
  const preflight = deploy(release, { preflight: true })
  assert.equal(preflight.code, 0, preflight.log)
  for (const ci of [
    { status: 'in_progress' }, { conclusion: 'failure' }, { head_sha: broken },
    { event: 'pull_request' }, { head_branch: 'other' }, { path: '.github/workflows/other.yml' },
    { head_repository: { full_name: 'someone/fork' } },
  ]) {
    const pending = deploy(release, { ci })
    assert.equal(pending.code, 0, pending.log)
    assert.match(pending.log, /尚未通过/)
  }
  const superseded = deploy(release, { next: docs })
  assert.equal(superseded.code, 0, superseded.log)
  assert.equal(container(), initial)
  assert.equal(backups().length, 0)
  const updated = deploy(release)
  assert.equal(updated.code, 0, updated.log)
  assert.equal(git('rev-parse', 'HEAD'), release)
  const healthy = container()
  assert.notEqual(healthy, initial)
  const healthyImage = image()
  assert.equal(compose('exec', '-T', 'kai', 'cat', 'public/style.css'), '/* tested release */')
  const active = runningRelease()
  assert.equal(active.commit, release)
  assert.equal(active.version, JSON.parse(git('show', release + ':package.json')).version)
  assert.equal(active.updatedAt, new Date(active.updatedAt).toISOString())
  const created = run('docker', 'inspect', '-f', '{{.Created}}', healthy)
  assert.ok(Date.parse(active.updatedAt) >= Date.parse(created))
  assert.deepEqual(ledger(), original)
  assert.equal(backups().length, 1)
  const [archive] = backups()
  const name = run('tar', '-tf', archive).split('\n').find(path => /(^|\/)kai\.sqlite$/.test(path))
  assert.ok(name)
  const copy = join(home, 'backup.sqlite')
  writeFileSync(copy, execFileSync('tar', ['-xOf', archive, name]))
  const snapshot = new Ledger(copy)
  assert.deepEqual([snapshot.token, snapshot.list()], original)
  snapshot.close()

  const skipped = deploy(docs)
  assert.equal(skipped.code, 0, skipped.log)
  assert.equal(git('rev-parse', 'HEAD'), docs)
  assert.equal(container(), healthy)
  assert.deepEqual(runningRelease(), active)
  assert.equal(backups().length, 1)
  const backupFailure = deploy(backupAttempt, { badBackup: true })
  assert.ok(backupFailure.code > 0, backupFailure.log)
  assert.match(backupFailure.log, /已恢复并验证/)
  assert.equal(container(), healthy)
  assert.equal(git('rev-parse', 'HEAD'), docs)
  assert.deepEqual(runningRelease(), active)
  assert.deepEqual(ledger(), original)
  assert.equal(backups().length, 1)
  // Only rotate our own archives, after a verified backup.
  const dir = dirname(archive)
  for (let i = 1; i <= 6; i++) {
    writeFileSync(join(dir, 'kai-100000000000000000' + i + '-0123456789ab.tar'), 'fake')
  }
  writeFileSync(join(dir, 'manual.txt'), 'keep')
  const failure = deploy(broken)
  assert.ok(failure.code > 0, failure.log)
  assert.equal(backups().length, 7, failure.log)
  assert.ok(readdirSync(dir).includes('manual.txt'))
  assert.ok(!readdirSync(dir).includes('kai-1000000000000000001-0123456789ab.tar'))
  assert.notEqual(git('rev-parse', 'HEAD'), broken)
  assert.equal(image(), healthyImage)
  assert.deepEqual(runningRelease(), active)
  assert.deepEqual(ledger(), original)
  const restored = container()
  deploy(broken)
  const blocked = deploy(afterManual)
  assert.ok(blocked.code > 0, blocked.log)
  assert.match(blocked.log, /人工发布标记/)
  assert.equal(git('rev-parse', 'HEAD'), docs)
  assert.equal(container(), restored)
  assert.equal(backups().length, 7)
})
