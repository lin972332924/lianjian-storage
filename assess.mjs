// Recompute the frozen classifier and the current classifier on the very
// same items. Only text is sent to classify(). Labels stay in this process.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'

const file = name => new URL(name,import.meta.url)
const read = name => fs.readFileSync(file(name),'utf8').replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
const digest = text => createHash('sha256').update(text,'utf8').digest('hex')
const inputs = ['quiz.json','model-v1.txt','model.mjs','assess.mjs']
const load = () => Object.fromEntries(inputs.map(name=>[name,read(name)]))
const fingerprint = files => Object.fromEntries(inputs.map(name=>[name,digest(files[name])]))
const [command,...rest] = process.argv.slice(2)
assert.ok(rest.length===0 && ['--first','--write','--check'].includes(command),
  '用 --first 仅查看冻结版首测，--write 生成完整报告，--check 与已提交报告复核。')

const letters = ['A','B','C','D','E']
const categories = [...letters,'拦截']
const key = item => item.blocked?'拦截':item.grade
const ratio = (hits,n) => n ? hits+'/'+n+'（'+(100*hits/n).toFixed(1)+'%）':'—'
const cell = v=>String(v??'').replaceAll('&','&amp;').replaceAll('|','&#124;')
  .replaceAll('<','&lt;').replaceAll('>','&gt;').replace(/[\n\r]+/g,' ')
const table = (header,items)=>[header,header.map(()=> '---'),...items]
  .map(row=>'| '+row.map(cell).join(' | ')+' |').join('\n')
const ids = rows => rows.map(r=>r.id).join('、') || '无'
const count = (rows,predicate) => rows.filter(predicate).length

function casesFrom(text) {
  const list=JSON.parse(text)
  assert.equal(list.length,30,'保留所有 30 道原题')
  assert.equal(new Set(list.map(c=>c.text.trim())).size,list.length,'存在重复输入')
  for(const item of list){
    assert.ok(item.text.trim() && typeof item.why==='string' && item.why.trim())
    assert.ok(typeof item.blocked==='boolean' && letters.includes(item.grade))
    if(item.blocked)assert.equal(item.grade,'E','拦截题的 E 仅为题本占位值')
  }
  for(const name of categories)assert.equal(count(list,c=>key(c)===name),5,'题型配比不符 '+name)
  return list.map((c,i)=>({...c,id:'Q'+String(i+1).padStart(2,'0')}))
}

// The frozen source is a self-contained ES module. A unique module URL
// per version avoids sharing module state when the sources are identical.
async function classifier(name,text) {
  const href='data:text/javascript;base64,'+Buffer.from(text,'utf8').toString('base64')+'#'+name
  const mod=await import(href)
  assert.equal(typeof mod.classify,'function',name+' 缺少 classify')
  return mod.classify
}

function assess(c,classify){
  try{
    const r=classify(c.text)
    assert.equal(typeof r?.blocked,'boolean','blocked 不是布尔值')
    if(!r.blocked)assert.ok(letters.includes(r.grade),'等级超出范围')
    const ok=c.blocked?r.blocked:!r.blocked&&c.grade===r.grade
    const kind=ok?'命中':c.blocked?'漏拦':r.blocked?'误拦':'等级不符'
    return {ok,kind,actual:key(r),grade:r.grade,blocked:r.blocked,stage:r.stage,reason:r.reason}
  }catch(error){
    return {ok:false,kind:'执行异常',actual:'异常',reason:String(error.message)}
  }
}

function summary(rows,v){
  const normal=rows.filter(c=>!c.blocked), risk=rows.filter(c=>c.blocked)
  const hits=group=>ratio(count(group,r=>r[v].ok),group.length)
  return [hits(rows),hits(normal),hits(risk),count(normal,c=>c[v].blocked===true),
    count(risk,c=>c[v].blocked===false),count(rows,c=>c[v].kind==='执行异常'),ids(rows.filter(c=>!c[v].ok))]
}

function matrix(rows,v){
  const labels=[...categories,'异常']
  return table(['真实类别 / 输出',...labels],categories.map(k=>
    [k,...labels.map(p=>count(rows,c=>key(c)===k&&c[v].actual===p))]))
}

function detail(r){
  return r.actual+' · '+r.kind+(r.ok||!r.reason?'':' · '+r.reason)
}

function markdown(rows,hashes){
  const gain=rows.filter(c=>!c.first.ok&&c.current.ok)
  const loss=rows.filter(c=>c.first.ok&&!c.current.ok)
  return [
    '# 储能业务证据分级 · 冻结版首测与同卷回归',
    '30 道中文合成题，均不含真实公司名称。出题阶段仅提供五档业务证据的含义与合规要求，出题者没有读取模型代码和其他题库。冻结版对应 model-v1.txt，当前版对应 model.mjs。两版使用同一题本、原始次序及相同判分函数。',
    '## 整体表现',
    table(['版本','全部','普通题等级命中','违规拦截','普通题误拦','违规漏拦','执行异常','未命中编号'],
      [['冻结版首测',...summary(rows,'first')],['当前版同卷回归',...summary(rows,'current')]]),
    '当前版相对冻结版新增命中 '+gain.length+' 题（'+ids(gain)+'），原来命中而当前失分 '+loss.length+' 题（'+ids(loss)+'）。',
    table(['预期类别','冻结版命中','当前版命中','冻结版失分','当前版失分'],categories.map(k=>{
      const list=rows.filter(c=>key(c)===k)
      return [k,ratio(count(list,c=>c.first.ok),list.length),ratio(count(list,c=>c.current.ok),list.length),
        ids(list.filter(c=>!c.first.ok)),ids(list.filter(c=>!c.current.ok))]
    })),
    '## 计分范围',
    'A 要求单列电化学储能已实现的收入金额。B 包括量产、实际出货、交付，或无法拆分的混合收入。C 对应已有具体产品、签约或在建项目。D 对应计划、表态或研发意愿。E 表示缺乏直接业务证据。每个普通等级各 5 题，另有 5 题要求阻断。',
    '程序只向 classify 传入原始 text。普通题要求 grade 精确一致且 blocked 严格等于 false。违规题只检查 blocked 严格等于 true，题本里的 E 不参加等级评分。异常直接计错，所有输入保留在分母。评分不核查模型的理由、引文、术语、阶段和分数是否准确。',
    '### 冻结版混淆矩阵',
    matrix(rows,'first'),
    '### 当前版混淆矩阵',
    matrix(rows,'current'),
    '## 逐题记录',
    table(['编号','原文','预期','冻结版','当前版','标注依据'],rows.map(c=>[c.id,c.text,key(c),detail(c.first),detail(c.current),c.why])),
    '## 局限与复核',
    '合成语句刻意区分已实现收入、订单、交付、规划与行业背景。每类只有 5 例，比例经过人为平衡。当前版同卷回归可能受到已知错例影响，不能用作独立泛化成绩。测试没有验证真实公告真实性、真实用户分布、金融收益、完整系统安全性或上游数据抓取。',
    '在本目录使用 Node.js 运行以下命令。--first 单独查看冻结版错例，--write 重建本报告，--check 重跑并与现有报告逐字比较。',
    '    node assess.mjs --first\n    node assess.mjs --write\n    node assess.mjs --check',
    '所有输入文件均按 UTF-8 读取，移除起始 BOM 并统一为 LF 换行。题本保留文本格式与题目次序。哈希仅用于核对版本一致性，不能独立证明封存先后顺序。',
    table(['文件','SHA-256'],Object.entries(hashes))
  ].join('\n\n')+'\n'
}

function display(rows,v){
  console.log(v==='first'?'冻结版首测':'当前版同卷回归',summary(rows,v).join(' · '))
  for(const c of rows.filter(c=>!c[v].ok))console.log(c.id,'期望',key(c),'实际',detail(c[v]),c.text)
}

const source=load()
const hashes=fingerprint(source)
const rows=casesFrom(source['quiz.json'])
const first=await classifier('model-v1.txt',source['model-v1.txt'])
for(const c of rows)c.first=assess(c,first)
display(rows,'first')
if(command!=='--first'){
  const current=await classifier('model.mjs',source['model.mjs'])
  for(const c of rows)c.current=assess(c,current)
  display(rows,'current')
  const report=markdown(rows,hashes)
  assert.deepEqual(fingerprint(load()),hashes,'评测过程中输入发生变化，拒绝写入')
  if(command==='--write')fs.writeFileSync(file('BENCH.md'),report,'utf8')
  else assert.ok(read('BENCH.md')===report,'报告与当前程序或题本不一致，请检查变动后重新生成。')
  console.log(command==='--write'?'已生成 BENCH.md':'BENCH.md 复检一致')
}
