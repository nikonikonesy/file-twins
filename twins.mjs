import { opendir, lstat, realpath } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'

function append(map, key, value) {
  if (!map.has(key)) map.set(key, [])
  map.get(key).push(value)
}

export async function scan(root, { minBytes = 1 } = {}) {
  if (!Number.isSafeInteger(minBytes) || minBytes < 1) {
    throw Error('Expected a positive integer number of bytes')
  }
  const sizes = new Map(), seen = new Set(), errors = [], groups = []
  const pending = [await realpath(root)]
  if (!(await lstat(pending[0])).isDirectory()) throw Error('Expected a directory')
  let files = 0, hashed = 0, duplicateBytes = 0
  function report(path, error) {
    errors.push({ path, reason: error.code || error.message })
  }
  while (pending.length) {
    const dir = pending.pop()
    try {
      for await (const entry of await opendir(dir)) {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) pending.push(path)
        if (!entry.isFile()) continue
        try {
          const stat = await lstat(path, { bigint: true })
          if (!stat.isFile() || stat.size < minBytes) continue
          const id = stat.dev + ':' + stat.ino
          if (stat.ino && seen.has(id)) continue
          seen.add(id)
          append(sizes, Number(stat.size), { path, stat })
          files++
        } catch (error) { report(path, error) }
      }
    } catch (error) { report(dir, error) }
  }
  for (const [bytes, items] of sizes) {
    if (items.length < 2) continue
    const hashes = new Map()
    for (const { path, stat } of items) {
      try {
        const hash = createHash('sha256')
        for await (const chunk of createReadStream(path)) hash.update(chunk)
        const after = await lstat(path, { bigint: true })
        if (['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs'].some(k => after[k] !== stat[k])) {
          throw Error('File changed during scan')
        }
        hashed++
        append(hashes, hash.digest('hex'), path)
      } catch (error) { report(path, error) }
    }
    for (const [sha256, paths] of hashes) {
      if (paths.length < 2) continue
      const extra = bytes * (paths.length - 1)
      duplicateBytes += extra
      groups.push({ bytes, extra, sha256, paths: paths.sort() })
    }
  }
  groups.sort((a, b) => b.extra - a.extra || a.sha256.localeCompare(b.sha256))
  return { files, hashed, duplicateBytes, groups, errors }
}

const usage = `File Twins · read-only duplicate finder
Usage: node twins.mjs <directory> [--json] [--min-size <size>]

  --min-size  Minimum file size, e.g. 4096, 64KiB, 10MiB or 1GiB
  --json      Write a structured report to stdout
  --help      Show this message`

const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']

function parseSize(value) {
  const match = /^(\d+)(B|KiB|MiB|GiB|TiB)?$/i.exec(value)
  if (match) {
    const power = units.findIndex(u => u.toLowerCase() === (match[2] || 'B').toLowerCase())
    const bytes = Number(match[1]) * 1024 ** power
    if (Number.isSafeInteger(bytes) && bytes > 0) return bytes
  }
  throw Error('Invalid --min-size. Try 512, 1KiB or 20MiB.')
}

function formatSize(bytes) {
  let power = 0
  while (bytes >= 1024 && power < units.length - 1) {
    bytes /= 1024
    power++
  }
  return (power ? bytes.toFixed(2) : bytes) + ' ' + units[power]
}

function printReport(result) {
  console.log('File Twins · ' + result.groups.length + (result.groups.length === 1 ? ' group · ' : ' groups · ') +
    formatSize(result.duplicateBytes) + ' redundant')
  for (const g of result.groups) {
    console.log('\n' + formatSize(g.extra) + ' redundant · ' + g.paths.length +
      ' × ' + formatSize(g.bytes) + ' · SHA-256 ' + g.sha256.slice(0, 12))
    for (const path of g.paths) console.log('  ' + JSON.stringify(path))
  }
  console.log('\n' + result.files + ' files · ' + result.hashed + ' hashed · ' +
    result.errors.length + ' errors')
  for (const error of result.errors) console.error(JSON.stringify(error))
}

async function main(args) {
  let json = false, minBytes = 1, root
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--help' || arg === '-h') return console.log(usage)
    if (arg === '--json') json = true
    else if (arg === '--min-size') minBytes = parseSize(args[++i])
    else if (arg.startsWith('--') || root !== undefined) throw Error(usage)
    else root = arg
  }
  if (!root) throw Error(usage)
  const result = await scan(root, { minBytes })
  if (json) console.log(JSON.stringify(result, null, 2))
  else printReport(result)
  if (result.errors.length) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message)
    process.exitCode = 2
  })
}
