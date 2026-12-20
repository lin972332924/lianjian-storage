import fs from 'node:fs'
import {check,mergeFeed} from './core.mjs'
const here=n=>new URL(n,import.meta.url)
const read=n=>fs.readFileSync(here(n),'utf8').replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
const get=n=>JSON.parse(read(n+'.json'))
const data=check({companies:['china','world','edge','extra'].flatMap(get),signals:get('signals')})
const seed=mergeFeed([],get('filings'))
const quarter=get('quarter');mergeFeed(seed,quarter)
const scripts=['icons','core','model','art','ui'].map(key=>{
 const s=read(key+'.mjs')
 const names=[...s.matchAll(/^export\s+(?:async\s+)?(?:function|class|const|let)\s+(\w+)/gm)].map(m=>m[1])
 return 'mods.'+key+'=(()=>{\n'+s.replace(/^export /gm,'').replace(/^import\s*\{([\w,\s]+)\}\s*from\s*['"]\.\/(\w+)\.mjs['"];?/gm,'const {$1}=mods.$2;')+'\nreturn {'+names.join(',')+'}\n})();'
}).join('\n')
const source="'use strict';const mods={};const [archive,initial,increment]="+JSON.stringify([data,seed,quarter]).replaceAll('<','\\u003c')+';\n'+scripts
new Function(source)
const html=read('shell.html').replace('/*CSS*/',()=>read('styles.css')).replace('/*JS*/',()=>source.replace(/<\/script/gi,'<\\/script')).replace('</body>',()=>'\n<!-- '+read('LICENSE-icons.txt').replaceAll('--','–')+' -->\n</body>')
if(process.argv.includes('--check')){
 if(html!==read('index.html'))throw Error('请执行 node build.mjs 重新构建')
}else fs.writeFileSync(here('index.html'),html)
console.log('链鉴 ·',Buffer.byteLength(html),'bytes ·',data.companies.length,'家')

