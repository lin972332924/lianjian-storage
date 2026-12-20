import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {classify} from './model-v2.mjs'
import {classify as current} from './model.mjs'
const path=n=>new URL(n,import.meta.url)
const read=n=>fs.readFileSync(path(n),'utf8').replaceAll('\r\n','\n')
const hash=n=>createHash('sha256').update(read(n)).digest('hex')
const data=JSON.parse(read('fresh.json'))
const results=data.map(x=>({...x,out:classify(x.text)}))
const match=x=>x.grade===x.out.grade&&x.blocked===x.out.blocked
const score=results.filter(match).length+'/'+data.length
console.log('追加独立题本',score)
for(const x of results.filter(x=>!match(x)))console.log(x.grade,x.out.grade,x.text)
const report=['# 追加未见题本','',
'由独立 AI 任务构造 15 条合成披露，每级 3 条，未读源码与其他题本。当前模型此前已经过首套回归与部署量语义检查。本套不含违规题，测量文本分级和误拦，不能代表真实数据表现。','',
'首次测得 **'+score+'**，保存原始输出。','','模型 SHA-256 '+hash('model-v2.mjs'),'','题本 SHA-256 '+hash('fresh.json'),'',
'| 输入 | 期望 | 实际 | 标注理由 | 输出理由 |','|---|---|---|---|---|',...results.map(x=>'| '+[x.text,x.grade,x.out.blocked?'拦截':x.out.grade,x.why,x.out.reason].join(' | ')+' |'),''].join('\n')
if(process.argv.includes('--first'))fs.writeFileSync(path('FRESH.md'),report,{flag:'wx'})
else if(read('FRESH.md')!==report)throw Error('追加结果与记录不符')

const now=data.map(x=>({...x,out:current(x.text)}))
console.log('追加同卷回归',now.filter(match).length+'/'+data.length)
for(const x of now.filter(x=>!match(x)))console.log(x.grade,x.out.grade,x.text)
