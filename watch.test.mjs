// All requests are in-memory. The only writes are unique temporary test files.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { decodeRecent, issuers, update } from './watch.mjs'

const sample = JSON.parse(await readFile(new URL('filings.json', import.meta.url), 'utf8'))
const agent = 'Test Service contact@example.invalid'
const payload = (issuer, rows = sample.items.filter(r => r.id === issuer.id)) => ({
  cik: Number(issuer.cik),
  filings: { recent: {
    filingDate: rows.map(r => r.date),
    accessionNumber: rows.map(r => r.accession),
    form: rows.map(r => r.form),
    primaryDocument: rows.map(r => r.url.split('/').at(-1))
  } }
})
const mock = fn => async (url, options) => {
  const issuer = issuers.find(x => url === 'https://data.sec.gov/submissions/CIK' + x.cik + '.json')
  assert.ok(issuer)
  return fn ? fn(issuer, options) : Response.json(payload(issuer))
}
async function runArgs(t) {
  const dir = await mkdtemp(join(tmpdir(), 'chain-watch-'))
  t.after(async () => { await rm(dir, { recursive: true, force: true }) })
  return { out: join(dir, 'leads.json'), delay: async () => {}, userAgent: agent, fetchImpl: mock() }
}

test('official samples round-trip through the submissions column format', () => {
  assert.equal(sample.version, 1)
  assert.equal(sample.items.length, 3)
  for (const issuer of issuers) {
    const rows = decodeRecent(issuer, payload(issuer))
    assert.equal(rows.length, 1)
    assert.deepEqual(rows[0], sample.items.find(r => r.id === issuer.id))
  }
})
test('only supported forms and amendments, keeping the filer CIK separate from accession', () => {
  const issuer = issuers[0]
  const forms = ['10-K', '10-K/A', '10-Q', '10-Q/A', '8-K', '8-K/A', '4', 'S-8', 'DEF 14A']
  const rows = forms.map((form,i) => ({ ...sample.items[2], form, accession: '0001628280-25-00000'+i }))
  const kept = decodeRecent(issuer, payload(issuer, rows))
  assert.deepEqual(kept.map(x => x.form), forms.slice(0,6))
  assert.match(kept[0].url, /\/1318605\/000162828025000000\//)
})
test('serial checks, no header leakage, unchanged checkpoints stay byte-identical', async t => {
  const args = await runArgs(t)
  const trace = []
  const result = await update({ ...args, delay: async ms => trace.push(ms),
    fetchImpl: mock((issuer, opts) => {
      assert.equal(opts.headers['User-Agent'], agent)
      assert.equal(opts.redirect, 'error')
      trace.push(issuer.id)
      return Response.json(payload(issuer))
    }) })
  assert.deepEqual(trace, ['tesla',1050,'alb',1050,'fluence'])
  assert.deepEqual(result, { status:'updated', total:3, added:{ tesla:1, alb:1, fluence:1 } })
  const raw = await readFile(args.out, 'utf8')
  assert.deepEqual(JSON.parse(raw).items, sample.items)
  assert.ok(!raw.includes(agent))
  assert.equal((await update(args)).status, 'unchanged')
  assert.equal(await readFile(args.out, 'utf8'), raw)
})
test('same-day amendment, late arrival and duplicates survive restart correctly', async t => {
  const args = await runArgs(t)
  await update(args)
  const original = sample.items.find(r => r.id === 'tesla')
  const correction = { ...original, accession:'0001234567-25-000001', form:'10-Q/A' }
  const late = { ...original, accession:'0001234567-24-000002', date:'2024-10-23' }
  const result = await update({ ...args, fetchImpl:mock(issuer => Response.json(
    payload(issuer, issuer.id === 'tesla' ? [correction, correction, late] : undefined))) })
  assert.equal(result.added.tesla, 2)
  const next = JSON.parse(await readFile(args.out,'utf8'))
  assert.equal(next.items.length, 5)
  assert.ok(next.items.some(r => r.accession === original.accession))
  assert.equal(next.items.at(-1).date, late.date)
  assert.equal((await update(args)).status, 'unchanged')
})
test('same accession may correct metadata, without being counted as a new filing', async t => {
  const args = await runArgs(t)
  await update(args)
  const fetchImpl = mock(issuer => {
    const response = payload(issuer)
    if (issuer.id === 'alb') response.filings.recent.primaryDocument[0] = 'corrected.htm'
    return Response.json(response)
  })
  const result = await update({ ...args, fetchImpl })
  assert.equal(result.status, 'updated')
  assert.equal(result.total, 3)
  assert.equal(result.added.alb, 0)
  const data = JSON.parse(await readFile(args.out, 'utf8'))
  assert.ok(data.items.find(r => r.id === 'alb').url.endsWith('/corrected.htm'))
})
test('partial or unparseable responses and a failed commit leave the previous file intact', async t => {
  const args = await runArgs(t)
  await update(args)
  const before = await readFile(args.out, 'utf8')
  await assert.rejects(update({ ...args, fetchImpl:async () => new Response('<html>') }),
    {code:'BAD_DATA', id:'tesla'})
  await assert.rejects(update({ ...args, fetchImpl:async () => { throw Error('offline') } }),
    {code:'NETWORK', id:'tesla'})
  assert.equal(await readFile(args.out, 'utf8'), before)
  await writeFile(args.out + '.part', 'stale')
  const changed = mock(issuer => {
    const response = payload(issuer)
    response.filings.recent.primaryDocument[0] = 'changed.html'
    return Response.json(response)
  })
  await assert.rejects(update({ ...args, fetchImpl:changed }), {code:'EEXIST'})
  assert.equal(await readFile(args.out, 'utf8'), before)
  assert.equal(await readFile(args.out + '.part', 'utf8'), 'stale')
})
test('429 partway through retains old checkpoint and stops contacting other issuers', async t => {
  const args = await runArgs(t)
  const old = JSON.stringify(sample)
  await writeFile(args.out, old)
  const calls = []
  await assert.rejects(update({ ...args, fetchImpl:mock(issuer => {
    calls.push(issuer.id)
    if (issuer.id === 'alb') return new Response('busy', {status:429})
    return Response.json(payload(issuer))
  }) }), {code:'HTTP_429', id:'alb'})
  assert.deepEqual(calls, ['tesla','alb'])
  assert.equal(await readFile(args.out,'utf8'), old)
  assert.deepEqual(await readdir(join(args.out,'..')), ['leads.json'])
})
test('reject wrong CIK, truncated arrays, impossible dates and untrusted paths', () => {
  const issuer = issuers[0]
  for (const patch of [{ form:[] }, { filingDate:['2025-02-29'] }, { primaryDocument:['../x.htm'] },
    {primaryDocument:['https://example.invalid/p.htm']}, {accessionNumber:['bad']}]) {
    const data = payload(issuer)
    Object.assign(data.filings.recent, patch)
    assert.throws(() => decodeRecent(issuer, data), {code:'BAD_DATA'})
  }
  assert.throws(() => decodeRecent(issuer, payload(issuers[2])), {code:'BAD_DATA'})
})
test('malformed files, invalid user agents and competing writer fail before requests', async t => {
  const args = await runArgs(t)
  let calls = 0
  args.fetchImpl = async () => { calls++; throw Error() }
  await writeFile(args.out, 'not valid json')
  await assert.rejects(update(args), {code:'BAD_STATE'})
  await assert.rejects(update({...args,userAgent:agent+'\r\nX: a'}), {code:'USER_AGENT'})
  await writeFile(args.out+'.lock','')
  await assert.rejects(update(args), {code:'LOCKED'})
  assert.equal(calls,0)
  assert.equal(await readFile(args.out,'utf8'),'not valid json')
})
test('CLI help and missing identity do not access the network', () => {
  const script = fileURLToPath(new URL('watch.mjs',import.meta.url))
  const cli = args => spawnSync(process.execPath, [script,...args], {
    encoding:'utf8', env:{...process.env, SEC_USER_AGENT:''} })
  assert.match(cli([]).stdout,/--out/)
  const failed = cli(['--out', 'unwritten.json'])
  assert.equal(failed.status, 2)
  assert.deepEqual(JSON.parse(failed.stderr), {status:'error', code:'USER_AGENT'})
})
