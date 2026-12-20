export const day='2026-12-21'
export const layers={
 lithium:['锂资源与材料','上游','以锂盐等材料向电池端供货。须辨别终端用途，不能把全部锂业务计作储能。'],
 cell:['电芯与电池系统','核心部件','储存及释放能量的电芯、模组、电池柜。单体和含电池管理系统的整包需区分。'],
 pcs:['储能变流器','核心部件','在电池与电网之间进行双向功率变换。PCS 与电池并列进入系统，不能用光伏逆变器收入替代。'],
 system:['储能系统集成','下游','组合电池、变流、温控和能量管理，交付系统或电站方案。验收和财务确认可能跨期。']
}
export const levels={A:'单列收入',B:'交付或混合披露',C:'产品或项目',D:'规划与表态',E:'未见直接证据'}
export const gates={A:'已实现并单列对应业务的收入与金额。',B:'有量产、交付，或披露口径混合，无法直接拆出目标收入。',C:'有具体产品、合同或在建项目，不能当作已交付。',D:'仅见意向、规划或研发方向，商业化待确认。',E:'所引材料未支持目标关系，不能据此断言公司没有业务。'}
export const pairs={
 system:['sun','tesla','两者均面向储能系统交付，可对照项目节奏和系统规模。','阳光电源披露发货，Tesla 披露部署。两者的交付节点可能不同。Tesla 发电及储能收入还含太阳能等业务。','按相同地域、项目类型和验收节点重取年度数据，才能比较单位经济性。'],
 cell:['catl','lg','双方均生产面向储能的电池，适合比较制造基地、产品与订单转量产进展。','宁德时代披露年度销量，LG 报告订单余额。流量与时点存量不能混排，且宁德收入还含电池系统。','需取得同一年度的已交付电芯容量、客户验收及纯电芯收入。'],
 pcs:['sineng','sma','都向大型储能场景提供双向变流或电力转换设备，可对照并网功能。','上能将变流器与系统集成合并，SMA 大型项目还含光伏等用途。两者均没有这里需要的独立 PCS 金额。','优先索取储能专用变流器的交流侧发货 MW、区域和质保口径。'],
 lithium:['gan','alb','锂化合物均可进入电池制造链。可研究基准价格、销量与合同调价之间的关系。','赣锋披露锂系列产品，雅保的 Energy Storage 分部还含车用和工业等终端，业务边界、币种均不同。','需统一锂盐种类、碳酸锂当量、实现售价和终端流向。']
}
export function compare(a,b){
 if(!a||!b||a.id===b.id)throw Error('请选择两家不同的公司')
 const base=pairs[a.stage]
 if(a.stage!==b.stage)return ['跨环节观察','两者在产业链中承担不同功能。可以跟踪需求是否从下游传递到上游。','所选产品处于不同环节，无法直接比较收入、毛利率或份额。不能据此认定双方存在供货关系。','先验证客户、采购品类与交付期间，再检验价格是否传递。']
 if([a,b].some(x=>'DE'.includes(x.grade)))return ['证据不足','仅在研究方向上相关。','至少一方仅见规划或缺少直接证据，暂停经营比较。','先补充同一产品的已交付记录、产品清单或分部收入。']
 if([a.id,b.id].every(x=>base.slice(0,2).includes(x)))return ['业务可比 · 指标受限',...base.slice(2)]
 return ['同环节观察',a.product+'与'+b.product+'均归入'+layers[a.stage][0]+'，可对照产品用途和交付环节。',a.limit+' '+b.limit,'统一产品范围、报告期、币种及收入确认节点后再比较。']
}
export function ensure(ok,why){if(!ok)throw Error(why)}
export function calendar(t){return typeof t==='string'&&/^\d{4}-\d\d-\d\d$/.test(t)&&Number.isFinite(Date.parse(t))&&new Date(t).toISOString().slice(0,10)===t}
export function safeLink(u){
 try{const x=new URL(u);return x.protocol==='https:'&&!x.username&&!x.password&&x.hostname.includes('.')&&!/[<>"\s]/.test(u)}catch{return false}
}
export function check(data){
 const text=s=>typeof s==='string'&&s.trim()
 const ids=new Set()
 ensure(data?.companies?.length===13&&data?.signals?.length===3,'档案不完整')
 for(const c of [...data.companies,...data.signals]){
  ensure(!ids.has(c.id)&&/^[a-z]+$/.test(c.id),'编号重复或缺失');ids.add(c.id)
  ensure(c.docs?.length,'缺少来源')
  for(const d of c.docs){
   ensure(safeLink(d.url)&&[d.title,d.quote,d.locator,d.publisher].every(text),'缺少原文或定位')
   ensure(calendar(d.date)&&d.date<=day,'披露日期异常')
  }
 }
 for(const c of data.companies){
  ensure([c.name,c.code,c.role,c.limit,c.product,c.reason,c.country].every(text)&&Object.hasOwn(levels,c.grade)&&Object.hasOwn(layers,c.stage),'归属或证据不全')
  ensure(Array.isArray(c.metrics)&&(c.grade!=='A'||c.metrics.some(m=>/收入/.test(m.name)&&/^(?:千|万|百万|亿|万亿)?(?:元|美元|欧元|韩元)$/.test(m.unit)&&m.value>0)),'缺少收入依据')
  for(const m of c.metrics)ensure([m.name,m.unit,m.scope,m.raw,m.locator,String(m.period??'')].every(text)&&Number.isFinite(m.value)&&Number.isInteger(m.doc)&&c.docs[m.doc],'缺少数值、单位或出处')
 }
 for(const s of data.signals){
  ensure(['cn','us','li'].includes(s.id)&&[s.a,s.b].every(x=>Number.isFinite(x)&&x>0)&&Array.isArray(s.routes)&&s.routes.length&&s.routes.every(r=>Array.isArray(r)&&data.companies.some(c=>c.id===r[0])),'传导参数异常')
 }
 for(const p of Object.values(pairs))ensure(p.slice(0,2).every(id=>ids.has(id)),'比较对象缺失')
 return data
}
export async function refresh(loader,base){
 const get=async file=>{const res=await loader(file+'.json');ensure(res.ok,file+' · HTTP '+res.status);return await res.json()}
 const arrays=await Promise.all(['china','world','edge','extra','signals'].map(get))
 const v=check({companies:arrays.slice(0,4).flat(),signals:arrays[4]})
 ensure(JSON.stringify(v)===JSON.stringify(base),'站点文件与本次构建不一致，请刷新或联系维护人')
 return v
}
export function num(x,n=2){return Number(x).toLocaleString('zh-CN',{maximumFractionDigits:n})}
export function metric(m){
 if(!m)return ['未单列','']
 const denom={'元':1e8,'千元':1e5,'亿元':1,'千美元':1e5,'百万美元':100,'百万欧元':100}[m.unit]
 return denom?[num(m.value/denom),m.unit.includes('美元')?'亿美元':m.unit.includes('欧元')?'亿欧元':'亿元']:[num(m.value),m.unit]
}
export function change(c){
 const m=c.metrics[0],n=c.metrics[1]
 if(!m||!n||m.name!==n.name||m.unit!==n.unit||n.value<=0||m.period.replace?.('FY','')!=='2025'||n.period.replace?.('FY','')!=='2024'||m.doc!==n.doc&&c.id==='sma')return null
 return (m.value/n.value-1)*100
}
export function simulate(s,v){
 const {a,b,id}=s
 ensure([a,b,v].every(Number.isFinite)&&a>0&&b>0,'情景参数缺失')
 ensure(id==='us'?v>=1&&v<=12:v>=0&&v<=100,'参数超出范围')
 if(id==='cn')return [Math.max(0,a-b),'GW',Math.max(0,a-b)*v/100,'GW','max(0, '+a+' − '+b+') × '+v+'%']
 if(id==='us')return [b/a*100,'%',b*v,'GWh',b+' GW × '+v+' h']
 ensure(id==='li','未知情景')
 return [b-a,s.unit,(b-a)*v/100,s.unit,'('+num(b)+' − '+num(a)+') × '+v+'%']
}
export function mergeFeed(base,feed){
 const cik={tesla:'1318605',alb:'915913',fluence:'1868941'}
 ensure(feed?.version===1&&typeof feed.generatedAt==='string'&&calendar(feed.generatedAt.slice(0,10))&&Number.isFinite(Date.parse(feed.generatedAt))&&Array.isArray(feed.items)&&feed.items.length<=3000,'需要有效的 SEC 增量文件')
 let map=new Map(base.map(x=>[x.accession,x]))
 for(const f of feed.items){
  ensure(Object.hasOwn(cik,f.id)&&/^(?:10-[KQ]|8-K)(?:\/A)?$/.test(f.form)&&/^\d{10}-\d\d-\d{6}$/.test(f.accession),'不支持的申报编号或类型')
  const pref='https://www.sec.gov/Archives/edgar/data/'+cik[f.id]+'/'+f.accession.replaceAll('-','')+'/'
  ensure(typeof f.url==='string'&&f.url.startsWith(pref)&&/^[a-z0-9_-][a-z0-9_.-]*\.(?:html?|txt)$/i.test(f.url.slice(pref.length))&&calendar(f.date)&&f.date<=new Date(Date.now()+28800000).toISOString().slice(0,10)&&typeof f.title==='string'&&f.title.trim()&&f.title.length<=250,'文件地址、日期或标题无效')
  const ex=map.get(f.accession)
  ensure(!ex||['id','date','form','url'].every(k=>ex[k]===f[k]),'同一申报编号出现冲突，导入已停止')
  map.set(f.accession,{id:f.id,date:f.date,form:f.form,url:f.url,title:f.title,accession:f.accession})
 }
 ensure(map.size<=10000,'本机目录已满')
 return [...map.values()].sort((a,b)=>b.date.localeCompare(a.date))
}

export function bridge(c,quantity,price){
 ensure(c?.grade==='A'&&['catl','eve','sun'].includes(c.id),'只支持选定的单列业务口径')
 const m=c.metrics[0]
 ensure(['元','千元'].includes(m.unit)&&m.period==='2025'&&m.value>0&&Number.isFinite(m.value)&&/收入$/.test(m.name),'基数口径异常')
 ensure([quantity,price].every(x=>Number.isFinite(x)&&Math.abs(x)<=50),'超出敏感性区间')
 const base=m.value/(m.unit==='元'?1e8:1e5)
 const volumeEffect=base*quantity/100,priceEffect=(base+volumeEffect)*price/100
 return {base,volumeEffect,priceEffect,change:volumeEffect+priceEffect,result:base+volumeEffect+priceEffect,flatVolume:-price/(100+price)*100}
}
