// Node.js 22+。离线生成或复验证据索引，不读取浏览器、本机状态或网络。
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const inputs = ['china.json', 'edge.json', 'world.json', 'extra.json']
const output = 'SOURCES.md'
const path = name => new URL(name, import.meta.url)
const read = name => readFileSync(path(name), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
const digest = text => createHash('sha256').update(text).digest('hex')
const stages = { lithium: '锂资源与锂盐', cell: '电芯与电池', pcs: '储能变流器', system: '系统集成' }
const mandatory = {
  // 由各公司 2025 年年报「营业收入构成」中分产品的同比增减列独立摘录，单位为基点。
  catl: 899, eve: 2845, sun: 4939, sineng: 564
}
const yuan = { 元: 1n, 千元: 1000n, 万元: 10000n, 亿元: 100000000n }
const multiplier = {
  ...yuan, 千美元: 1000n, 百万美元: 1000000n, 百万欧元: 1000000n, 万亿韩元: 1000000000000n,
  GWh: 1000n, MWh: 1n, '%': 1n, '吨 LCE': 1n
}
const family = {
  ...Object.fromEntries(Object.keys(yuan).map(k => [k, 'CNY'])),
  千美元: 'USD', 百万美元: 'USD', 百万欧元: 'EUR', 万亿韩元: 'KRW', GWh: 'Wh', MWh: 'Wh'
}
function check(ok, message) { if (!ok) throw new Error(message) }
function fields(item, names, where) {
  for (const name of names) {
    check(typeof item?.[name] === 'string' && item[name].trim(), where + ' 缺少 ' + name)
  }
}
function day(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const t = Date.parse(s + 'T00:00:00Z')
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s
}
function source(d, where) {
  fields(d, ['title', 'publisher', 'date', 'url', 'quote', 'locator'], where)
  check(day(d.date), where + ' 披露日期无效')
  let u
  try { u = new URL(d.url) } catch {}
  check(u && /^https:\/\/[^/]/i.test(d.url) && u.protocol === 'https:' &&
    !u.username && !u.password && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname) &&
    !/[\s\\<>"|]/.test(d.url) && !/%(?![0-9a-f]{2})/i.test(d.url), where + ' 原文链接无效')
  const match = u.pathname.match(/\/(?:finalpage|disclosure\/\d{4})\/(\d{4}-\d{2}-\d{2})\//)
  if (match) check(match[1] === d.date, where + ' 披露日期与存档路径不符')
  const hk = u.pathname.match(/\/listconews\/sehk\/(\d{4})\/(\d{2})(\d{2})\//i)
  if (hk) check(hk.slice(1).join('-') === d.date, where + ' 披露日期与港交所路径不符')
}

// 十进制有理数比较，先核对原始文本与记录单位。避免先舍入亿元或跨币种相加。
function decimal(s, unit, where) {
  check(Object.hasOwn(multiplier, unit) && /^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(s),
    where + ' 金额、数量或单位格式无效')
  const [a,b = ''] = s.replaceAll(',', '').split('.')
  return { num: BigInt(a + b) * multiplier[unit], den: 10n ** BigInt(b.length) }
}
function original(m, where) {
  let raw = m.raw.trim()
  const foreign = [['$', 'thousand', '千美元'], ['$', 'million', '百万美元'],
    ['€', 'million', '百万欧元'], ['KRW', 'trillion', '万亿韩元']]
  for (const [symbol, suffix, unit] of foreign) {
    if (raw.startsWith(symbol) && raw.endsWith(suffix)) {
      raw = raw.slice(symbol.length, -suffix.length).trim() + ' ' + unit
      break
    }
  }
  const unit = Object.keys(multiplier).sort((a,b) => b.length - a.length).find(k => raw.endsWith(k))
  check(unit && (family[unit] ?? unit) === (family[m.unit] ?? m.unit), where + ' 原值与记录单位不匹配')
  const a = decimal(raw.slice(0, -unit.length).trim(), unit, where)
  const b = decimal(String(m.value), m.unit, where)
  check(a.num * b.den === b.num * a.den, where + ' 原值与数值换算不一致')
  return a
}
function validate(companies) {
  const ids = new Set(), codes = new Set()
  for (const c of companies) {
    fields(c, ['id','name','code','country','stage','product','role','limit','reason','grade'], '公司资料')
    const at = c.name + '（' + c.id + '）'
    check(/^[a-z][a-z0-9_-]*$/.test(c.id) && !ids.has(c.id) && !codes.has(c.code), at + ' 标识重复或异常')
    ids.add(c.id)
    codes.add(c.code)
    check(/^[A-E]$/.test(c.grade) && Object.hasOwn(stages, c.stage), at + ' 等级或环节无效')
    check(Array.isArray(c.docs) && c.docs.length && Array.isArray(c.metrics), at + ' 资料或指标缺失')
    const urls = new Set()
    c.docs.forEach((d, i) => {
      source(d, at + ' 资料 ' + (i + 1))
      check(!urls.has(d.url), at + ' 同一原文重复列入')
      urls.add(d.url)
    })
    c.metrics.forEach((m, i) => {
      const where = at + ' 指标 ' + (i + 1)
      fields(m, ['name','period','scope','unit','raw','locator'], where)
      check(Number.isInteger(m.doc) && m.doc >= 0 && m.doc < c.docs.length, where + ' 引用索引越界')
      check(Number.isFinite(m.value), where + ' 数值无效')
      check(/^(?:FY)?\d{4}$/.test(m.period) || day(m.period), where + ' 报告期无效')
      original(m, where)
    })
  }
}
function round(n, d) {
  check(d > 0n, '换算分母须大于零')
  return n < 0n ? -round(-n, d) : (2n * n + d) / (2n * d)
}
function two(n) {
  const digits = (n < 0n ? -n : n).toString().padStart(3, '0')
  return (n < 0n ? '−' : '') + digits.slice(0,-2) + '.' + digits.slice(-2)
}
function auditChina(companies) {
  const rows = []
  for (const c of companies.filter(c => c.country === '中国')) {
    const items = c.metrics.filter(m => /收入|营收|销售额/.test(m.name) && Object.hasOwn(yuan, m.unit))
    for (const name of new Set(items.map(m => m.name))) {
      const amount = year => {
        const found = items.filter(m => m.name === name && m.period === year)
        check(found.length === 1, c.name + ' ' + name + ' 缺少唯一的 ' + year + ' 年比较值')
        const m = found[0]
        const {num, den} = original(m, c.name + name)
        check(num * 100n % den === 0n, c.name + ' 收入精度超出分')
        return { cents: num * 100n / den, source: c.docs[m.doc] }
      }
      const a = amount('2024'), b = amount('2025')
      check(a.cents > 0n && b.cents >= 0n && a.source.url === b.source.url, c.name + ' 收入口径需要人工核对')
      const growth = round((b.cents - a.cents) * 10000n, a.cents)
      const stated = mandatory[c.id]
      if (stated != null) check(BigInt(stated) === growth, c.name + ' 同比与年报独立摘录不符')
      const yi = cents => two(round(cents, 100000000n))
      rows.push([c.name, name, yi(a.cents), yi(b.cents), yi(b.cents - a.cents),
        two(growth) + '%', stated == null ? '仅复算' : two(BigInt(stated)) + '% ✓', b.source.url])
    }
  }
  for (const id of Object.keys(mandatory)) {
    check(rows.some(r => r[0] === companies.find(c => c.id === id)?.name), id + ' 的复核资料缺失')
  }
  return rows
}

// 只在 Markdown 语法必要处转义，保留摘录和原始精度。
const esc = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('|', '&#124;').replaceAll('[', '&#91;').replaceAll(']', '&#93;')
  .replaceAll('*', '&#42;').replaceAll('`', '&#96;').replace(/[\r\n]+/g, ' ')
const link = (title, url) => '[' + esc(title) + '](<' + url + '>)'
const line = cols => '| ' + cols.join(' | ') + ' |'
const cardinal = n => String(n).padStart(2, '0')

function render(files) {
  const companies = files.flatMap(f => f.rows)
  validate(companies)
  const docs = companies.flatMap(c => c.docs)
  const metrics = companies.flatMap(c => c.metrics)
  const output = [
    '# 链鉴 · 电化学储能公开证据索引', '',
    '本索引收录 ' + companies.length + ' 家公司、' + docs.length + ' 份资料、' + metrics.length +
      ' 项指标。每项指标列在对应的原文下。点击资料标题可查看原文，按页码、表名或检索词复核。', '',
    '## 人民币收入复算', '',
    '下表选取同一份原文中同时列出 2024 年和 2025 年金额的产品。金额单位为人民币亿元。' +
      '点击公司名可查看原始报表。', '',
    '| 公司 | 年报口径 | 2024 年 | 2025 年 | 增减额 | 复算同比 | 原表同比 |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: |'
  ]
  for (const [company, name, a, b, difference, rate, reference, url] of auditChina(companies)) {
    output.push(line([link(company, url), esc(name), a, b, difference, rate, reference]))
  }
  output.push('',
    '宁德时代原表按千元列示，先乘 1,000 还原为元。其余表中以元披露的金额直接使用原值。' +
    '金额按分精确计算，除以 100,000,000 元得到亿元。增减额按两期原始金额相减，同比按增减额除以上期金额计算，最后才四舍五入到两位小数。', '',
    '“✓”表示复算结果与独立摘录的年报同比列相符。“仅复算”表示按两期金额计算，未独立录入原表同比。' +
    '上能电气合并列示储能变流器和系统集成，赣锋锂业的锂产品还用于其他领域。各行不可加总为行业规模。', '',
    '## 如何理解证据等级', '',
    '| 等级 | 本组资料能支持的判断 |',
    '| --- | --- |',
    '| A | 有单列的储能相关收入。适用范围以各公司披露的产品或业务为准。 |',
    '| B | 有出货、部署、订单或混合业务收入等证据，无法据此拆出目标环节的独立收入。 |',
    '| C | 可核实产品或项目。不能据此推算该产品已交付的数量或收入。 |',
    '| D | 材料描述了计划或意向，实际执行情况仍需后续披露。 |',
    '| E | 所引材料不足以确认目标业务。未披露的数字不按零处理。 |', '',
    '同为 GWh，年度发货、期末累计部署和在手订单应分别理解。FY 表示公司财年。币种保持原披露口径。' +
    '等级仅说明本组证据的覆盖范围，不评价公司质量。', '',
    '## 公司与原文', '')
  companies.forEach((c, i) => {
    output.push('### ' + cardinal(i + 1) + '　' + esc(c.name) + '（' + esc(c.code) + '）', '',
      [c.country, stages[c.stage], c.product, c.grade + ' 级'].map(esc).join(' · '), '',
      esc(c.role), '',
      '**评级依据**　' + esc(c.reason), '',
      '**口径限制**　' + esc(c.limit), '')
    c.docs.forEach((d, j) => {
      const matched = c.metrics.filter(m => m.doc === j)
      output.push('#### ' + cardinal(i + 1) + '.' + (j + 1) + '　' + link(d.title, d.url), '',
        esc(d.publisher) + ' · ' + d.date + ' 披露', '',
        '**原文位置**　' + esc(d.locator), '',
        '> ' + esc(d.quote), '')
      if (!matched.length) {
        output.push('该资料用于核对业务或披露背景，未从中提取数值指标。', '')
        return
      }
      output.push('| 所属期 | 指标 | 披露原值 | 记录值 | 单位 | 统计口径 | 指标位置 |',
        '| --- | --- | ---: | ---: | --- | --- | --- |')
      for (const m of matched) {
        output.push(line([m.period, m.name, m.raw, m.value, m.unit, m.scope, m.locator].map(esc)))
      }
      output.push('')
    })
  })
  output.push('## 离线复核', '',
    '在本目录执行 `node proof.mjs --check`，核对原文链接格式、披露日期、指标引用、原值与记录值换算、人民币收入比较以及本文内容。' +
    '执行 `node proof.mjs --write` 可从四个公司资料文件重新生成本文。', '',
    '复核程序不访问外站，无法确认链接当前是否可用或原文是否已更新。以下 SHA-256 用于识别本次输入版本，计算前移除 UTF-8 文件头标记并将换行统一为 LF。', '',
    '| 输入文件 | 公司数 | SHA-256 |', '| --- | ---: | --- |')
  for (const f of files) output.push(line(['`' + f.name + '`', f.rows.length, '`' + f.hash + '`']))
  return { text: output.join('\n') + '\n', stats: companies.length + ' 家公司，' + docs.length + ' 份资料，' + metrics.length + ' 项指标' }
}

function main(args) {
  const [mode] = args
  check(args.length === 1 && ['--write', '--check'].includes(mode),
    '用法为 node proof.mjs --write 或 node proof.mjs --check')
  const files = inputs.map(name => {
    const text = read(name)
    let rows
    try { rows = JSON.parse(text) } catch { throw new Error(name + ' 内容不是有效 JSON') }
    check(Array.isArray(rows) && rows.length > 0, name + ' 需包含非空公司数组')
    return { name, rows, hash: digest(text) }
  })
  const result = render(files)
  if (mode === '--write') writeFileSync(path(output), result.text, 'utf8')
  check(read(output) === result.text, 'SOURCES.md 与当前输入不同，请核对输入后执行 node proof.mjs --write')
  console.log((mode === '--write' ? '索引已生成并回读。' : '离线复核通过。') + result.stats)
}

try { main(process.argv.slice(2)) }
catch (error) { console.error(error.message); process.exitCode = 1 }
