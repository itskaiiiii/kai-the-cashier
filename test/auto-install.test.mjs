import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

test('Linux installer checks the existing stack, pins the updater and guards unrelated units', {
  skip: !existsSync('/usr/bin/python3'),
}, (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kai-installer-')))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const units = join(dir, 'units')
  const lib = join(dir, 'lib')
  mkdirSync(units)
  // Redirect both install destinations before executing. Never call sudo or systemd.
  const source = readFileSync(new URL('../scripts/install-auto-deploy.sh', import.meta.url), 'utf8')
    .replace('/etc/systemd/system', units)
    .replace('/usr/local/lib/kai', lib)
  function checkout(name) {
    const path = join(dir, name)
    mkdirSync(join(path, 'scripts'), { recursive: true })
    writeFileSync(join(path, 'scripts/install-auto-deploy.sh'), source)
    writeFileSync(join(path, 'scripts/auto-deploy.py'), [
      'import sys, os',
      'assert sys.argv[1:] == ["--check"]',
      'sys.exit(int(os.getenv("CHECK_STATUS", "0")))',
    ].join('\n'))
    return path
  }
  const cwd = checkout('kai')
  const stub = (name, body) => writeFileSync(join(dir, name), '#!/bin/sh\n' + body, { mode: 0o700 })
  stub('uname', 'echo Linux')
  stub('id', 'case "$1" in -un) echo ubuntu ;; -u) echo 1000 ;; esac')
  stub('systemctl', 'echo "$*" >> "$MOCK/log"; test "$1" != cat')
  stub('sudo', 'case "$1" in systemctl|install) exec "$@" ;; *) exit 1 ;; esac')
  function run(path = cwd, status = 0) {
    return spawnSync('/bin/bash', ['scripts/install-auto-deploy.sh'], {
      cwd: path, encoding: 'utf8',
      env: { PATH: dir + ':/usr/bin:/bin', MOCK: dir, CHECK_STATUS: String(status) },
    })
  }

  const service = join(units, 'kai-deploy.service')
  const timer = join(units, 'kai-deploy.timer')
  assert.notEqual(run(cwd, 1).status, 0)
  assert.equal(existsSync(service), false)
  assert.notEqual(run(checkout('unsafe%h')).status, 0)
  assert.equal(existsSync(lib), false)
  for (let i = 0; i < 2; i++) {
    const result = run()
    assert.equal(result.status, 0, result.stderr)
  }
  const installed = readFileSync(service, 'utf8')
  assert.ok(installed.includes('User=ubuntu\nWorkingDirectory=' + cwd + '\n'))
  assert.ok(installed.includes('ExecStart=/usr/bin/python3 -I -B -u ' + lib + '/auto-deploy.py'))
  assert.match(readFileSync(timer, 'utf8'), /OnUnitInactiveSec=2min/)
  assert.match(readFileSync(join(dir, 'log'), 'utf8'), /daemon-reload\nenable --now kai-deploy.timer/)
  assert.notEqual(run(checkout('second')).status, 0)
  assert.equal(readFileSync(service, 'utf8'), installed)
  writeFileSync(timer, 'unrelated')
  assert.notEqual(run().status, 0)
  assert.equal(readFileSync(timer, 'utf8'), 'unrelated')
})
