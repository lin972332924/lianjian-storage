// Node >= 22. One explicit run = one serial check of each issuer's recent submissions.
import { lstat, open, readFile, rename, unlink } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

export const issuers = [
  { id: 'tesla', cik: '0001318605', name: 'Tesla, Inc.' },
  { id: 'alb', cik: '0000915913', name: 'Albemarle Corporation' },
  { id: 'fluence', cik: '0001868941', name: 'Fluence Energy, Inc.' }
]
const forms = new Set(['10-K', '10-Q', '8-K', '10-K/A', '10-Q/A', '8-K/A'])
const columns = ['filingDate', 'form', 'accessionNumber', 'primaryDocument']
const key = row => row.id + ':' + row.accession
const sortRows = (a, b) => b.date.localeCompare(a.date) || key(a).localeCompare(key(b))

// Only these controlled codes are reported. Never echo a request, response or user agent.
class WatchError extends Error {
  constructor(code, id) {
    super(code)
    this.code = code
    this.id = id
  }
}
function check(condition, code, id) {
  if (!condition) throw new WatchError(code, id)
}
function validDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return false
  const d = new Date(value + 'T00:00:00Z')
  return Number.isFinite(+d) && d.toISOString().slice(0, 10) === value
}
function record(issuer, date, form, accession, filename, code) {
  check(issuer && validDay(date) && forms.has(form) &&
    typeof accession === 'string' && /^\d{10}-\d{2}-\d{6}$/.test(accession) &&
    typeof filename === 'string' && /^[a-z0-9_-][a-z0-9_.-]*\.(?:html?|txt)$/i.test(filename),
    code, code === 'BAD_DATA' ? issuer?.id : undefined)
  const url = 'https://www.sec.gov/Archives/edgar/data/' + Number(issuer.cik) +
    '/' + accession.replaceAll('-', '') + '/' + filename
  return { id: issuer.id, date, form, accession, url, title: [issuer.name, form, date].join(' · ') }
}

export function decodeRecent(issuer, payload) {
  const recent = payload?.filings?.recent
  const size = recent?.form?.length
  check(String(payload?.cik).padStart(10, '0') === issuer.cik && size > 0 &&
    columns.every(k => Array.isArray(recent[k]) && recent[k].length === size),
    'BAD_DATA', issuer.id)
  const result = []
  for (let i = 0; i < size; i++) {
    const form = recent.form[i]
    check(typeof form === 'string' && form.length, 'BAD_DATA', issuer.id)
    if (forms.has(form)) {
      result.push(record(issuer, recent.filingDate[i], form, recent.accessionNumber[i],
        recent.primaryDocument[i], 'BAD_DATA'))
    }
  }
  return result
}

async function previous(out) {
  let stat
  try { stat = await lstat(out) }
  catch (err) { if (err.code === 'ENOENT') return null; throw err }
  check(stat.isFile(), 'BAD_STATE')
  const raw = await readFile(out, 'utf8')
  let old
  try { old = JSON.parse(raw.replace(/^\uFEFF/, '')) }
  catch { throw new WatchError('BAD_STATE') }
  check(old?.version === 1 && Array.isArray(old.items) &&
    typeof old.generatedAt === 'string' && Number.isFinite(Date.parse(old.generatedAt)) &&
    Object.keys(old).length === 3, 'BAD_STATE')
  for (const row of old.items) {
    const issuer = issuers.find(x => x.id === row?.id)
    check(issuer && typeof row.url === 'string' && typeof row.title === 'string' &&
      row.title.length > 0 && Object.keys(row).length === 6, 'BAD_STATE')
    const canonical = record(issuer, row.date, row.form, row.accession,
      row.url.split('/').at(-1), 'BAD_STATE')
    check(row.url === canonical.url, 'BAD_STATE')
  }
  return old
}

async function getRecent(issuer, userAgent, fetchImpl) {
  const endpoint = 'https://data.sec.gov/submissions/CIK' + issuer.cik + '.json'
  const signal = AbortSignal.timeout(20_000)
  let response
  try {
    response = await fetchImpl(endpoint, { signal, redirect: 'error',
      headers: { 'User-Agent': userAgent, Accept: 'application/json' } })
  } catch {
    throw new WatchError(signal.aborted ? 'TIMEOUT' : 'NETWORK', issuer.id)
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    throw new WatchError('HTTP_' + response.status, issuer.id)
  }
  let payload
  try { payload = await response.json() }
  catch { throw new WatchError(signal.aborted ? 'TIMEOUT' : 'BAD_DATA', issuer.id) }
  return decodeRecent(issuer, payload)
}

// Hold a single-writer lock across the entire read/merge/commit cycle.
// A failed request or a malformed checkpoint never reaches the rename.
export async function update({ out, userAgent = process.env.SEC_USER_AGENT,
  fetchImpl = globalThis.fetch, delay = sleep } = {}) {
  check(typeof out === 'string' && /\.json$/i.test(out), 'USAGE')
  check(typeof userAgent === 'string' && /^[\x20-\x7e]{5,250}$/.test(userAgent) &&
    /\S+\s+[^@\s]+@[^@\s]+\.[^@\s]+$/.test(userAgent), 'USER_AGENT')
  out = resolve(out)
  const lock = out + '.lock'
  const temp = out + '.part'
  let guard
  try { guard = await open(lock, 'wx', 0o600) }
  catch (err) { throw new WatchError(err.code === 'EEXIST' ? 'LOCKED' : 'FILE_IO') }
  try {
    const old = await previous(out)
    const merged = new Map((old?.items ?? []).map(row => [key(row), row]))
    const counts = {}
    for (const [i, issuer] of issuers.entries()) {
      if (i) await delay(1050)
      const rows = await getRecent(issuer, userAgent, fetchImpl)
      counts[issuer.id] = 0
      for (const row of rows) {
        if (!merged.has(key(row))) counts[issuer.id]++
        merged.set(key(row), row)
      }
    }
    const items = [...merged.values()].sort(sortRows)
    const result = { total: items.length, added: counts }
    if (old && JSON.stringify(old.items) === JSON.stringify(items)) {
      return { status: 'unchanged', ...result }
    }
    const next = { version: 1, generatedAt: new Date().toISOString(), items }
    const handle = await open(temp, 'wx', 0o600)
    try {
      try {
        await handle.writeFile(JSON.stringify(next, null, 2) + '\n', 'utf8')
        await handle.sync()
      } finally { await handle.close() }
      await rename(temp, out)
    } catch (err) {
      await unlink(temp).catch(() => {})
      throw err
    }
    return { status: 'updated', ...result }
  } finally {
    await guard.close()
    await unlink(lock)
  }
}

async function cli(args) {
  if (!args.length || args[0] === '--help') {
    console.log('node watch.mjs --out leads.json   (Node >= 22, SEC_USER_AGENT required)')
    return
  }
  try {
    check(args.length === 2 && args[0] === '--out', 'USAGE')
    console.log(JSON.stringify(await update({ out: args[1] })))
  } catch (err) {
    const { code, id } = err instanceof WatchError ? err : { code: 'FILE_IO' }
    console.error(JSON.stringify({ status: 'error', code, id }))
    process.exitCode = ['USAGE', 'USER_AGENT'].includes(code) ? 2 : 1
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await cli(process.argv.slice(2))
}
