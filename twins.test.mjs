import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, link, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { scan } from './twins.mjs'

function run(...args) {
  const script = fileURLToPath(new URL('twins.mjs', import.meta.url))
  return spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' })
}

async function fixture(t, files = {}) {
  const root = await mkdtemp(join(process.cwd(), '.sample-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, '子目录'))
  for (const [name, data] of Object.entries(files)) await writeFile(join(root, name), data)
  return root
}

test('nested copies, same-size mismatch, empty files and size filtering', async t => {
  const dir = await fixture(t, { a: 'ab', b: 'ba', '子目录/c': 'ab', d: 'ab', e: 'z', f: '', g: '' })
  const r = await scan(dir)
  assert.deepEqual([r.files, r.hashed, r.groups.length, r.duplicateBytes], [5, 4, 1, 4])
  assert.deepEqual(r.groups[0].paths, ['a', 'd', '子目录/c'].map(x => join(dir, x)).sort())
  assert.deepEqual(r.errors, [])
})

test('hard links do not inflate savings', async t => {
  const dir = await fixture(t, { a: 'same' })
  try {
    await link(join(dir, 'a'), join(dir, 'b'))
  } catch (error) {
    if (['EPERM', 'ENOTSUP'].includes(error.code)) return t.skip('Hard links unavailable')
    throw error
  }
  assert.equal((await scan(dir)).duplicateBytes, 0)
})

test('rejects a missing root', async t => {
  await assert.rejects(scan(join(await fixture(t), 'missing')), { code: 'ENOENT' })
})

test('ranks groups by redundant bytes, not individual file size', async t => {
  const dir = await fixture(t, { a: 'ab', b: 'ab', c: 'ab', d: 'xyz', e: 'xyz' })
  assert.deepEqual((await scan(dir)).groups.map(g => g.extra), [4, 3])
})

test('CLI filters inclusively at one KiB and produces clean JSON', async t => {
  const data = Buffer.alloc(1024)
  const dir = await fixture(t, { a: data, b: data, c: 'a', d: 'a' })
  const out = run('--min-size', '1KiB', dir, '--json')
  assert.equal(out.status, 0)
  assert.equal(out.stderr, '')
  assert.deepEqual(JSON.parse(out.stdout), await scan(dir, { minBytes: 1024 }))
  assert.match(run(dir).stdout, /1\.00 KiB redundant/)
})

test('CLI rejects unsafe sizes and unknown flags without scanning', () => {
  for (const arg of ['0', '-5', '1.3KiB', '9007199254740992']) {
    assert.equal(run('.', '--min-size', arg).status, 2)
  }
  assert.equal(run('.', '--unknown').status, 2)
  assert.equal(run('--help').status, 0)
})
