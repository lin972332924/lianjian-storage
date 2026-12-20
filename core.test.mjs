// node --test core.test.mjs
// 使用公开快照和内存副本。复核请求由测试替身响应，测试不会联网或写入本机目录。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  calendar, safeLink, check, compare, simulate, metric, change, refresh, mergeFeed, bridge,
  layers, levels, gates, pairs, day
} from './core.mjs'

const read = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'))
const files = ['china.json', 'world.json', 'edge.json', 'extra.json', 'signals.json']
const chunks = Object.fromEntries(files.map(name => [name, read(name)]))
const base = { companies: files.slice(0, 4).flatMap(name => chunks[name]), signals: chunks['signals.json'] }
const company = id => base.companies.find(c => c.id === id)
const signal = id => base.signals.find(s => s.id === id)
const equalTo = (x, expected) => assert.ok(Math.abs(x - expected) < 1e-9, x + ' ≠ ' + expected)
const feed = read('filings.json')
const tesla = feed.items.find(f => f.id === 'tesla')
const pack = items => ({ ...feed, items })

test('公司、环节、五档证据和三类传导情景在公开样本中均有覆盖', () => {
  assert.equal(check(base), base)
  assert.equal(base.companies.length, 13)
  assert.equal(new Set(base.companies.map(c => c.code)).size, 13)
  assert.equal(base.companies.flatMap(c => c.docs).length, 19)
  assert.equal(base.companies.flatMap(c => c.metrics).length, 37)
  assert.deepEqual(new Set(base.companies.map(c => c.stage)), new Set(Object.keys(layers)))
  assert.deepEqual(new Set(base.companies.map(c => c.grade)), new Set(['A','B','C','D','E']))
  assert.deepEqual(Object.keys(levels).sort(), Object.keys(gates).sort())
  assert.deepEqual(base.signals.map(s => s.id).sort(), ['cn','li','us'])
  for (const c of base.companies) {
    for (const m of c.metrics) {
      const d = c.docs[m.doc]
      assert.ok(d && safeLink(d.url) && calendar(d.date) && d.date <= day)
      assert.ok(m.scope.trim() && m.raw.trim() && m.locator.trim())
    }
    if (c.grade === 'A') {
      assert.ok(c.metrics.some(m => /收入/.test(m.name) && /元$/.test(m.unit) && m.value > 0))
    }
  }
})

test('披露日须为真实公历日期，链接仅接受不含账户信息的 HTTPS 地址', () => {
  assert.ok(calendar('2024-02-29'))
  for (const s of ['2025-02-29','2025-13-01','2025-06-31','2025-3-8','2025-05-25T15:00Z',null]) {
    assert.equal(calendar(s), false)
  }
  assert.ok(safeLink(company('catl').docs[0].url))
  for (const s of ['/index.html','http://example.org','https://name:pass@example.org',
    'file:///local.pdf','https://invalid','https://example.org/a b','',null]) {
    assert.equal(safeLink(s), false)
  }
})

test('校验拒绝不完整档案、证据降质、未来日期、指标越界和丢失的关系', () => {
  const failures = [
    d => d.companies.pop(), d => d.signals.pop(),
    d => { d.companies[0].id = d.signals[0].id },
    d => { d.companies[0].id = 'deleted' },
    d => { d.companies[1].grade = 'Z' },
    d => { d.companies[1].stage = 'unspecified' },
    d => { d.companies[1].metrics = [] },
    d => { d.companies[1].docs = [] },
    d => { d.companies[1].docs[0].locator = '  ' },
    d => { d.companies[1].docs[0].date = '2099-01-01' },
    d => { d.companies[1].metrics[0].value = Infinity },
    d => { d.companies[1].metrics[0].doc = 9 },
    d => { d.companies[1].metrics[0].doc = '0' },
    d => { d.companies[1].metrics[0].unit = '' },
    d => { d.signals[0].a = 0 },
    d => { d.signals[0].routes[0][0] = 'unlisted' },
    d => { d.signals[0].docs[0].url = 'http://example.org' }
  ]
  for (const edit of failures) {
    const copy = structuredClone(base)
    edit(copy)
    assert.throws(() => check(copy), String(edit))
  }
})

test('跨市场指定对照组双向一致，限制说明保留各自口径差异', () => {
  const expected = {
    lithium: ['gan','alb', /币种/], cell: ['catl','lg', /销量.*订单/],
    pcs: ['sineng','sma', /系统集成.*光伏/], system: ['sun','tesla', /发货.*部署/]
  }
  for (const [stage, [left, right, issue]] of Object.entries(expected)) {
    const a = company(left), b = company(right)
    assert.deepEqual(pairs[stage].slice(0,2), [left,right])
    assert.equal(a.stage, stage)
    assert.equal(b.stage, stage)
    const result = compare(a, b)
    assert.equal(result[0], '业务可比 · 指标受限')
    assert.match(result[2], issue)
    assert.ok(result.every(x => x.trim()))
    assert.deepEqual(result, compare(b, a))
  }
})

test('拒绝同一公司，区分跨环节、同环节和规划或证据不足样本', () => {
  const sun = company('sun')
  assert.throws(() => compare(sun, sun))
  assert.throws(() => compare(null, sun))
  assert.equal(compare(sun, company('catl'))[0], '跨环节观察')
  assert.equal(compare(sun, company('fluence'))[0], '同环节观察')
  assert.equal(compare(sun, company('ford'))[0], '证据不足')
  assert.equal(compare(company('catl'), company('lijia'))[0], '证据不足')
  const byd = company('byd')
  assert.equal(byd.grade, 'C')
  assert.equal(compare(sun, byd)[2].includes(byd.limit), true)
})

test('三条传导路径连接到可核实标的，每条含条件和反例说明', () => {
  const routes = { cn:['sun','sineng','catl'], us:['fluence','tesla'], li:['alb','gan','eve'] }
  for (const s of base.signals) {
    assert.deepEqual(s.routes.map(r => r[0]).sort(), [...routes[s.id]].sort())
    assert.equal(s.steps.length, 4)
    assert.ok(s.steps.every(t => t.trim()))
    for (const [id, condition, caution] of s.routes) {
      assert.ok(company(id)?.docs.length)
      assert.ok(condition.trim() && caution.trim() && condition !== caution)
    }
  }
})

test('国内装机差额按功率计算，已超目标时不产生负需求', () => {
  const cn = signal('cn')
  assert.deepEqual(simulate(cn, 70).slice(0,4), [27, 'GW', 18.9, 'GW'])
  assert.equal(simulate(cn, 0)[2], 0)
  assert.equal(simulate(cn, 100)[2], 27)
  assert.deepEqual(simulate({ ...cn, b: 190 }, 100).slice(0,4), [0, 'GW', 0, 'GW'])
})

test('美国新增相对期初按百分比，电量按 GW 乘小时独立计算', () => {
  const us = signal('us')
  for (const h of [1,4,12]) {
    const [share, ratioUnit, amount, unit] = simulate(us, h)
    equalTo(share, 830 / 43.6)
    assert.equal(ratioUnit, '%')
    equalTo(amount, 8.3 * h)
    assert.equal(unit, 'GWh')
  }
})

test('锂价传导保留下降方向，零传导及反向变动不夸大幅度', () => {
  const li = signal('li')
  assert.deepEqual(simulate(li, 50).slice(0,4), [-2800, '美元/吨', -1400, '美元/吨'])
  equalTo(simulate(li, 0)[2], 0)
  assert.equal(simulate(li, 100)[2], -2800)
  assert.equal(simulate({ ...li, a:9000, b:11800 }, 25)[2], 700)
})

test('拒绝情景范围外的数值、缺失分母以及未知情景', () => {
  for (const s of base.signals) {
    for (const v of [NaN, Infinity, null, '5', ...(s.id === 'us' ? [0,13] : [-1,101])]) {
      assert.throws(() => simulate(s, v))
    }
    for (const a of [0,-1,NaN]) assert.throws(() => simulate({ ...s, a }, 4))
  }
  assert.throws(() => simulate({ ...signal('cn'), id:'missing' }, 50))
})

test('按年报原始金额复算四家人民币收入、亿元显示及同比，避免用舍入值计算', () => {
  const expected = {
    catl: ['624.4','572.9','8.99'], eve: ['244.41','190.27','28.45'],
    sun: ['372.87','249.59','49.39'], sineng: ['20.37','19.28','5.64']
  }
  const yuan = raw => {
    const [, n, unit] = raw.match(/^([\d,.]+)(千元|元)$/)
    return Number(n.replaceAll(',', '')) * (unit === '千元' ? 1000 : 1)
  }
  for (const [id, [now, prior, pct]] of Object.entries(expected)) {
    const c = company(id)
    const [a, b] = c.metrics
    assert.deepEqual(metric(a), [now,'亿元'])
    assert.deepEqual(metric(b), [prior,'亿元'])
    assert.equal(change(c).toFixed(2), pct)
    equalTo(change(c), 100 * (yuan(a.raw) - yuan(b.raw)) / yuan(b.raw))
  }
  assert.equal(company('sineng').grade, 'B')
  assert.match(company('sineng').metrics[0].name, /系统集成/)
})

test('外币按原币放缩，发货量、累计部署、在手订单和产品规格不换算成金额', () => {
  const rows = [
    ['fluence',0,'21.72','亿美元'], ['tesla',2,'127.71','亿美元'],
    ['sma',0,'12.69','亿欧元'], ['lg',1,'23.7','万亿韩元'], ['gan',0,'128.76','亿元'],
    ['sun',3,'43','GWh'], ['fluence',2,'17.8','GWh'], ['lg',0,'140','GWh'], ['byd',0,'14.5','MWh']
  ]
  for (const [id, i, value, unit] of rows) {
    assert.deepEqual(metric(company(id).metrics[i]), [value, unit], id)
  }
  assert.deepEqual(metric(null), ['未单列',''])
})

test('财年与自然年分别计算，拒绝跨指标、跨单位、错期与零基期', () => {
  assert.equal(change(company('fluence')).toFixed(2), '-17.96')
  assert.equal(change(company('tesla')).toFixed(2), '48.73')
  for (const id of ['byd','ford','lijia','lg']) assert.equal(change(company(id)), null)
  const c = company('sma')
  const [a,b] = c.metrics
  for (const edit of [{ doc:1 },{ unit:'千美元' },{ period:'2023' },{ name:'其他指标' },{ value:0 }]) {
    assert.equal(change({ ...c, metrics: [a, { ...b, ...edit }] }), null)
  }
})

test('A 级须有收入金额，收入占比与销量不能替代，传导对象不得为空', () => {
  const copy = structuredClone(base)
  const catl = copy.companies.find(c => c.id === 'catl')
  catl.metrics = catl.metrics.filter(m => ['%','GWh'].includes(m.unit))
  assert.ok(catl.metrics.some(m => /收入占比/.test(m.name)))
  assert.throws(() => check(copy), /缺少收入依据/)
  for (const routes of [[], null, ['sun'], [[]]]) {
    const bad = structuredClone(base)
    bad.signals[0].routes = routes
    assert.throws(() => check(bad), /传导参数异常/)
  }
})

test('SEC 样本按申报号去重，重复导入保持幂等且不改动输入', () => {
  const original = structuredClone(feed)
  const first = mergeFeed([], pack([...feed.items].reverse()))
  assert.deepEqual(first, feed.items)
  assert.deepEqual(mergeFeed(first, pack([...feed.items, ...feed.items])), first)
  assert.deepEqual(mergeFeed(first, pack([])), first)
  assert.equal(new Set(first.map(f => f.accession)).size, 3)
  assert.deepEqual(feed, original)
})

// 合成记录只用于以下格式、排序和上限测试，不代表真实申报。
function mockRow(i, form = '10-Q', name = 'sample.htm') {
  const accession = '0001234567-25-' + String(i).padStart(6, '0')
  const url = 'https://www.sec.gov/Archives/edgar/data/1318605/' + accession.replaceAll('-', '') + '/' + name
  return { ...tesla, accession, form, url, title:'临时样本 ' + i }
}

test('SEC 同日不同申报与修正分别保留，允许采集器输出的 htm、html 和 txt', () => {
  const rows = ['10-Q','10-Q/A','10-K','10-K/A','8-K','8-K/A'].map((form, i) =>
    mockRow(i, form, ['a.htm','b.html','c.txt'][i % 3]))
  const late = { ...mockRow(10), date:'2024-01-01' }
  const result = mergeFeed(feed.items, pack([late, ...rows, rows[1]]))
  assert.equal(result.length, feed.items.length + 7)
  assert.equal(result.at(-1).accession, late.accession)
  assert.ok(rows.every(r => result.some(x => x.url === r.url && x.form === r.form)))
  assert.deepEqual(mergeFeed(result, pack(rows)), result)
})

test('同一申报号的关键字段冲突时整批拒绝，原目录保持不变', () => {
  const initial = structuredClone(feed.items)
  for (const edit of [
    { form:'8-K' }, { date:'2025-10-22' }, { url:tesla.url.replace('.htm','-other.htm') },
    { id:'alb', url:tesla.url.replace('/1318605/', '/915913/') }
  ]) {
    const altered = { ...tesla, ...edit }
    assert.throws(() => mergeFeed(initial, pack([mockRow(8), altered])), /冲突/)
    assert.throws(() => mergeFeed([], pack([tesla, altered])), /冲突/)
    assert.deepEqual(initial, feed.items)
  }
})

test('SEC 拒绝无效生成时间、版本、申报类型、发行人、日期或标题', () => {
  for (const patch of [{version:2},{generatedAt:1},{generatedAt:'invalid'},
    {generatedAt:'2025-02-29T10:00:00Z'},{items:null}]) {
    assert.throws(() => mergeFeed([], {...feed, ...patch}))
  }
  for (const patch of [{ id:'unknown' }, { form:'4' }, { accession:'123' },
    { date:'2025-02-29' }, { date:'2999-12-31' }, { title:3 }, { title:'' },
    { title:'   ' }, { title:'x'.repeat(251) }]) {
    assert.throws(() => mergeFeed([], pack([{...tesla, ...patch}])))
  }
})

test('SEC 原文地址严格绑定发行人、申报编号和主文件名', () => {
  const original = tesla.url
  for (const url of [null, original.replace('https:', 'http:'), original.replace('www.sec.gov','example.org'),
    original.replace('/1318605/','/915913/'), original.replace(tesla.accession.replaceAll('-', ''), '000000'),
    original + '?x=1', original + '#other', original.replace(/[^/]+$/, 'subdir/report.htm'),
    original.replace(/[^/]+$/, '.hidden.htm'), original.replace('.htm','.zip')]) {
    assert.throws(() => mergeFeed([], pack([{...tesla, url}])))
  }
})

test('批量导入上限为 3000 条，本机目录上限为去重后的 10000 条', () => {
  const rows = Array.from({ length:10001 }, (_, i) => mockRow(i))
  const batch = rows.slice(0,3000)
  assert.equal(mergeFeed([], pack(batch)).length, 3000)
  assert.throws(() => mergeFeed([], pack([...batch, batch[0]])), /增量文件/)
  const full = mergeFeed(rows.slice(3000,10000), pack(batch))
  assert.equal(full.length, 10000)
  assert.equal(mergeFeed(full, pack([batch[0]])).length, 10000)
  assert.throws(() => mergeFeed(full, pack([rows[10000]])), /目录已满/)
  assert.equal(full.length, 10000)
})

const respond = body => ({ ok:true, status:200, json:async () => structuredClone(body) })

test('五份公开档案完整刷新，顺序和本地快照一致', async () => {
  const calls = []
  const next = await refresh(async path => {
    calls.push(path)
    return respond(chunks[path])
  }, base)
  assert.deepEqual(calls.sort(), [...files].sort())
  assert.notEqual(next, base)
  assert.deepEqual(next, base)
})

test('断网、超时、限流、HTTP 错误或 JSON 损坏一律停止刷新', async () => {
  const copy = structuredClone(base)
  const failures = [
    [async () => { throw new Error('offline') }, /offline/],
    [async () => { throw new Error('timeout') }, /timeout/],
    [async () => ({ ok:false,status:429 }), /HTTP 429/],
    [async () => ({ ok:false,status:503 }), /HTTP 503/],
    [async () => ({ ok:true,json:async () => JSON.parse('{') }), SyntaxError]
  ]
  for (const [fail, why] of failures) {
    await assert.rejects(refresh(async path =>
      path === 'edge.json' ? fail() : respond(chunks[path]), base), why)
    assert.deepEqual(base, copy)
  }
})

test('档案缺失、来源无效及结构合法但与固定快照不同均不能覆盖基础数据', async () => {
  const before = structuredClone(base)
  for (const [file, edit, why] of [
    ['extra.json', d => d.pop(), /档案不完整/],
    ['world.json', d => { d[0].docs[0].url = '' }, /原文/],
    ['china.json', d => { d[0].metrics[0].value += 1 }, /不一致/],
    ['signals.json', d => { d[0].a += 1 }, /不一致/]
  ]) {
    const copy = structuredClone(chunks)
    edit(copy[file])
    await assert.rejects(refresh(async p => respond(copy[p]), base), why)
    assert.deepEqual(base, before)
  }
})
test('量价变动需计交叉项，千元与元换算一致',()=>{
 const cat=bridge(company('catl'),10,-10)
 equalTo(cat.base,624.3982)
 equalTo(cat.result,cat.base*.99)
 equalTo(cat.result-cat.base,cat.priceEffect+cat.volumeEffect)
 equalTo(bridge(company('sun'),0,0).base,372.8657854648)
})
test('收入持平所需销量变动可带回原式',()=>{
 for(const price of [-30,-5,0,25,50]){
  const x=bridge(company('eve'),0,price)
  equalTo(bridge(company('eve'),x.flatVolume,price).result,x.base)
 }
})
test('拒绝分部混合、订单、错误单位或超范围价格',()=>{
 for(const id of ['tesla','sineng','lg','alb','byd'])assert.throws(()=>bridge(company(id),0,0))
 for(const p of [NaN,-100,Infinity,'0',null])assert.throws(()=>bridge(company('sun'),10,p))
 const c=structuredClone(company('catl'));c.metrics[0].unit='万元'
 assert.throws(()=>bridge(c,0,0))
})
test('真实季度增量可重复导入，不改历史年度指标',()=>{
 const q=read('quarter.json'),initial=read('filings.json').items
 const list=mergeFeed(initial,q)
 assert.equal(list.length,initial.length+1)
 assert.deepEqual(mergeFeed(list,q),list)
 assert.equal(company('tesla').metrics[0].value,46.7)
})
