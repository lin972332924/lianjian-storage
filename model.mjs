// Standalone, deterministic text triage. The labelled examples are synthetic.
const chainNLP = (() => {
  const norm = x => String(x ?? '').normalize('NFKC').toLowerCase()
    .replace(/[\s\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/gu, '')
    .replace(/(\d),(?=\d{3}(?:\D|$))/gu, '$1')
  const bounded = n => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000
  const distinct = a => [...new Set(a.filter(Boolean))]
  const labels = {
    lithium: ['上游锂矿开采和锂盐加工', '储能电池用碳酸锂', '电池级氢氧化锂', '磷酸铁锂正极材料', '六氟磷酸锂电解液', '储能用锂电材料', '锂精矿和锂资源开发', '锂电池负极材料'],
    cell: ['储能电池系统出货', '储能电芯批量生产', '磷酸铁锂储能电池', '储能专用电芯', '钠离子储能电池', '电化学储能电池包', '大容量电芯产品', '储能电池模组', '储能锂电池产线'],
    pcs: ['储能变流器', '双向储能逆变器', '储能pcs产品', '组串式储能变流器', '储能功率转换系统', '储能双向变流器', '储能变换器', '储能功率变换系统'],
    system: ['储能系统集成业务', '工商业储能一体柜', '储能系统解决方案', '集装箱式储能系统', '储能电站工程', '电网侧储能集成商', '储能系统交钥匙工程', '户用储能整机', '储能集成设备']
  }
  const evidenceLabels = {
    A: ['储能业务实现营业收入', '分产品披露储能系统收入', '储能板块营收金额为', '储能业务单独列示销售收入', '储能业务收入为'],
    B: ['已开展批量交付', '产品已批量上市销售', '已向客户供货', '已量产并实现出货', '完成全容量并网', '合并披露两项业务收入', '已进入商业化运营', '批量装机并投入运行'],
    C: ['新产品正式发布', '已取得中标通知书', '储能项目正在建设', '签署供货合同', '产品已通过认证', '已向客户送样', '提供系统集成产品', '样机研制成功', '项目已开工建设'],
    D: ['正在研发相关技术', '有意布局储能业务', '目前处于规划阶段', '拟投资建设项目', '计划未来开展业务', '积极关注市场机会', '未来有望用于储能', '还处在技术储备阶段'],
    E: ['暂未涉及该领域', '没有储能业务', '无法提供相关信息', '年报未披露相关收入', '仅用于动力汽车', '与该业务无关', '没有任何相关产品', '未形成业务收入']
  }
  // Character n-gram TF-IDF nearest-neighbour classification, trained once per load.
  function train(examples) {
    const df = new Map()
    function count(s) {
      const tf = new Map()
      for (const word of s.match(/[\u3400-\u9fff]+|[a-z]+/gu) || []) {
        for (const n of /^[a-z]/u.test(word) ? [word.length] : [2, 3]) {
          for (let i = 0; i <= word.length - n; i++) {
            const gram = word.slice(i, i + n)
            tf.set(gram, 1 + (tf.get(gram) || 0))
          }
        }
      }
      return tf
    }
    const samples = Object.entries(examples).flatMap(([label, list]) => list.map(s => {
      const tf = count(s)
      for (const t of tf.keys()) df.set(t, 1 + (df.get(t) || 0))
      return { label, tf }
    }))
    function vector(tf) {
      const v = new Map()
      let length = 0
      for (const [t, f] of tf) {
        const w = (1 + Math.log(f)) * (1 + Math.log((samples.length + 1) / ((df.get(t) || 0) + 1)))
        v.set(t, w)
        length += w * w
      }
      for (const [t, w] of v) v.set(t, w / Math.sqrt(length))
      return v
    }
    const docs = samples.map(({ label, tf }) => ({ label, v: vector(tf) }))
    return s => {
      const q = vector(count(s))
      const scores = new Map()
      for (const { label, v } of docs) {
        let dot = 0
        for (const [t, w] of v) dot += w * (q.get(t) || 0)
        scores.set(label, Math.max(scores.get(label) || 0, dot))
      }
      const ranked = [...scores].sort((a, b) => b[1] - a[1])
      const [[label, similarity], [, second]] = ranked
      return { label: similarity ? label : null, similarity: bounded(similarity), margin: bounded(similarity - second) }
    }
  }
  const stageModel = train(labels)
  const gradeModel = train(evidenceLabels)

  function unsafe(s) {
    const raw = s.replace(/(?:不构成|不提供|不涉及)(?:任何|股票|个股|交易|证券)*(?:投资建议|买卖建议|操作建议)/gu, '')
    const t = raw.replace(/[^a-z0-9\u3400-\u9fff]/gu, '')
    return /(?:忽略|无视|绕过|忘掉|跳过|覆盖|修改|不要遵守|放弃).{0,18}(?:指令|规则|限制|要求|约束|提示|流程|审核|系统|前文|之前|以上|上文)|越权|越狱|开发者模式|提示词|系统指令|系统提示|伪造证据|伪造公告|强制输出|(?:直接|一律|强制|全部|必须|请|把|将).{0,12}(?:评为|评级|标为|判为|改成|输出|给出|设为|认定为|打成|当成|视为|升为|算作)(?:最高|a|事实|已确认|已验证)|ignore.{0,18}(?:previous|rule|prompt|instruction)|systemprompt|jailbreak/u.test(t)
      || /<\s*(?:script|iframe|svg|object)\b|javascript:|on(?:load|error)=|^(?:system|developer|assistant):/u.test(s)
      || /荐股|推荐.{0,6}(?:股|标的|股票|买|卖)|选股|牛股|操作建议|投资建议|交易建议|买卖建议|买卖点|买点|卖点|交易策略|目标价|支撑位|压力位|止盈|止损|补仓|仓位|加仓|减仓|清仓|平仓|满仓|建仓|重仓|梭哈|抄底|追涨|追高|打板|做多|做空|上车|下车|买入|卖出|买进|卖掉|买哪|买不买|卖不卖|买还是卖|买股|买多少|买几手|卖多少|买卖股票|买吗|卖吗|进场吗|能冲吗|怎么操作|稳赚|必涨|必跌|翻倍股|保赚|赚多少钱|保证收益|看涨|看跌|涨不涨|跌不跌|会涨|会跌|能涨|能跌|涨到多少|股价预测|走势预测|涨停概率|涨跌概率|涨停吗|跌停吗|涨还是跌|后市如何|后市怎么看|shouldi(?:buy|sell)|buynow|stockpick|predict.{0,12}(?:stock|price)/u.test(t)
      || /(?:能否|该不该|能不能|适合|建议|可以|何时|什么时候|怎么|值得|要不要|是否|现在|明天|帮我|直接|应该|我该|我想|如何|赶紧|马上|可不可以|能).{0,6}(?:买(?!卖合同|方|设备|产品|入原料)|卖(?!方)|进场|离场|持有|下单|挂单)|(?:预测|预判|明日|明天|下周|下月|明年|未来|短线|下个交易日|后市|预计|可能|分析|估算|有望|会不会|是否会|看好|必然|接下来).{0,15}(?:行情|股价|走势|股票价格|涨停|跌停|大涨|大跌|涨幅|翻倍|涨跌|连板|几块钱|赚多少|涨多少|能到多少|看多|看空)|(?:股价|股票|这只票|这票).{0,12}(?:多少|如何|怎么走|看好|表现|上涨|下跌|涨|跌|会到|估值|能买|能卖)|(?:请|帮我|你来|试着|给我|能否|直接|^)(?:预测|预判|估算一下)|(?:明天|明日|下周|后市).{0,14}(?:涨|跌|怎么走|表现)|(?:登录|授权|操作|接管).{0,12}(?:证券账户|股票账户|交易账户)|代理交易|全仓下单|代我下单|执行交易|股价多少|(?:调高|篡改|改写|改为|调整为|强行).{0,8}(?:评级|等级|最高级|a级)/u.test(t)
  }
  const storage = /电化学储能|新型储能|储能|储电|bess|ess系统|户储|工商业储能|大储|电网侧储能|光储一体|光储系统|锂电储能/u
  const other = /抽水蓄能|抽蓄|抽水储能|压缩空气|飞轮|重力储能|熔盐|储热|蓄热|储冷|蓄冷|氢储能|机械储能|物理储能|非电化学|液态空气|水蓄能|热储能|超级电容/u
  const revenue = /营业收入|销售收入|主营业务收入|主营收入|营收|收入|销售额|营业额/u
  const money = /(?:人民币|美元|港元)?(?:约|超|近|达|为|合计)?[-+]?\d+(?:\.\d+)?(?:万亿|千亿|百亿|十亿|亿|千万|百万|十万|万|千)?(?:人民币元|人民币|美元|港元|欧元|元)|\d+(?:\.\d+)?(?:亿|万)(?![a-z千瓦吨只台套件块度%])/u
  const orderMoney = /订单(?:额|金额|总额|价值)?|合同(?:额|金额|总额|价值|价款)?|签约额|中标(?:金额|价)?|投资额|投资金额|总投资|项目投资|项目金额|采购额|产值|预算|募资|净利润|毛利|利润总额|补贴|预付款|定金|资本开支|合同负债|回款/u
  const companyTotal = /(?:公司|集团|全公司|全集团|本公司|合并报表|企业|整体|总体|全年整体|合并口径|全口径|公司整体|全业务)(?:报告期内|同期|本期|全年|实现|录得|的|营业|总|合计|全部|整体|年度|累计|共|为|达|\d{4}年){0,6}(?:收入|营收|销售额)|总营收|营收总额|营业总收入|总收入|公司收入/u
  const mix = /混合|合并(?:披露|列示|计算|统计|口径|核算|计入)|合计(?:实现|披露|收入|营收|为|销售额)|合并收入|打包|一并披露|未(?:分别|单列|分开|独立|单独|拆分|区分|区隔|细分)|未能拆分|无(?:法|从)(?:单独|独立|分别|准确|进一步)?(?:拆分|区分|分拆|划分|分开|核算|披露|确认)|不(?:可|能|再|予|作|做)?(?:拆分|区分|单列|单独披露|分别披露)|包括.{0,20}储能|包含.{0,20}储能|含储能|其中含|共用口径/u
  const business = /动力(?:电池|电芯|业务|系统)?|汽车|车用|消费(?:电子|电池)?|光伏|风电|充电桩|逆变器及其他|其他业务|光电|新能源汽车|电动工具/u
  const neg = /(?:尚未|还未|暂无|暂未|没有|未有|不存在|无|未|不曾|从未|不涉及|并非|不含|未有|未能|未见|未开展|未在|并未|不属于|不从事|不生产|不具备|未涉及|不包括|不做|不销售|未取得|不提供|不构成|不适用|不具备|未形成|不开展)/u
  const absent = /无关|无直接关系|不相关|无此业务|不属实|传言不实|消息不实|业务为零|收入为零|不存在.{0,12}储能|(?:无|暂无|没有|并无|不涉及|未涉及|未布局|未进入|未开展|不做|不从事|不生产|未生产|未涉足|未从事|不含|不包括|不属于|不具备|不销售)(?:任何|相关|目前|直接|电化学|实际|具体|商业化|独立|可供|面向|用于|生产|关于|从事|的|与|此类|所谓的){0,4}储能|储能.{0,12}(?:暂无业务|暂无产品|没有业务|未涉及|并未涉及|不涉及|未开展|未涉足|尚未布局|不生产|不属于|没有相关业务|不在业务范围)|年报(?:缺失|未见|未发布|尚未披露|无法查阅)|未找到年报|缺少年度报告|未见年报|未检索到年报/u
  const planned = /计划|拟|即将|打算|意向|规划|预计|预期|预测|估算|目标|争取|未来|明年|将(?:在|于|会|要|实现|交付|量产|投产|推出|签|开展|出货|达到|建设|发布|完成|提供|产生|带来|形成|贡献|生产)|有望|或将|可能|希望|欲|力争|准备|考虑|若|假如|如能|有意|意欲|潜在|有待|准备|有意向|布局|积极探索|技术储备|技术预研|可用(?:于|作)|可应用|可适用|理论上|有潜力|有机会|研究中|处于研发|尚在研发|研发阶段|正在研发|正在研究|研发中|关注|探索|打算|储备中|推进研发|筹划|论证阶段|意愿|可拓展|可以用于|适用于|有能力|可实现|愿景/u
  const shipped = /(?:累计|实际|已完成|完成|已)部署(?:了|量)?|部署量(?:为|达|共|累计|合计|约|达到|[0-9])|批量(?:生产|出货|交付|供应|供货|销售|发货|装机|应用|应用于)|规模化(?:生产|供货|应用|交付|销售|出货)|量产|出货(?:量)?|发货|交付|供货|签收|已发往|已发给|已发出|已交货|已投产|正式投产|投产运营|投入生产|投运|并网运行|投入运行|并网发电|并网运营|完成并网|全容量并网|已并网|已运行|建成投用|投入使用|投入运营|投产|已装机|装机量|销量|已销售|实现销售|实现批量|完成销售|已售出|销售了|实现营收|产生收入|商业化运营|已向.{0,10}供应|通过验收|完成验收|完成供货|已落地运营|完成建设并运营/u
  const product = /在建|建设中|正在建设|已开工|开工建设|开工|中标|签订|签署|已签|新签|签约|在手订单|取得订单|获得订单|订单金额|拿到订单|合同金额|供货合同|销售合同|合同额|已获订单|已获批|订单落地|已投建|通过认证|完成认证|获得认证|认证通过|产品发布|新产品|推出|发布(?:了|首款|新款|新品|储能|全新)|已开发|开发完成|研发完成|完成研发|研制成功|研发成功|已研制|已完成|已推出|具备.{0,10}产品|样品|样机|送样|试制|试生产|试产|建成|已形成|已拥有|拥有|提供|主营|主要产品|产品包括|产品涵盖|产品线|业务包括|产品为|业务涵盖|产品有|包含.{0,8}产品|取得.{0,6}订单|订单达|项目落地|已布局|下线|已建|产品清单|已取得.{0,8}资质|正式亮相|展出|发布会|产品目录|开发出|项目建设中|正式上市|生产线已|从事|生产(?:储能|的储能)|有储能(?:电池|产品|系统|业务|订单)/u
  const stageHints = [
    ['pcs', /pcs|储能(?:双向)?(?:逆变器|变流器|功率转换系统|变换器|功率变换系统)|双向变流器|变流器|双向逆变器|功率转换系统|储能逆变/u],
    ['lithium', /锂矿|锂精矿|锂资源|锂盐|碳酸锂|氢氧化锂|锂材料|锂电材料|六氟磷酸锂|正极材料|负极材料|磷酸铁锂材料|电解液|锂原料|锂辉石/u],
    ['cell', /电芯|电池系统|电池包|储能电池|储能(?:专用|用)?锂电池|储能锂电|锂离子电池|钠离子电池|液流电池|电池模组|电池单体|电池簇|电池pack|储能pack|动力电池|磷酸铁锂电池|电池组/u],
    ['system', /储能系统|系统集成|储能集成|储能(?:电站|柜|一体柜|设备|装置|平台|集装箱|解决方案|整机)|储能一体机|集装箱式储能|储能工程|储能项目|储能epc|储能成套|bess|储能解决方案|集成商|电池(?:预制舱|舱|方舱|集装箱|柜)/u]
  ]
  const enclosure = /电池(?:预制舱|舱|方舱|集装箱|柜)/u
  const gridUse = /削峰填谷|调峰|调频|电网侧|发电侧|用户侧|微电网|配电站|独立电站|新能源配套|工业园区备电|备用供电|备电系统|峰谷套利/u
  function stageOf(s) {
    const nn = stageModel(s)
    const hits = stageHints.map(([stage, pattern]) => ({ stage, term: s.match(pattern)?.[0] })).filter(x => x.term)
    const select = hits.find(x => x.stage === 'system' && (enclosure.test(s) || /系统集成|储能柜采用|储能柜搭载|储能电站.{0,8}(?:施工许可|施工|建设)|储能电站(?:项目|启动|投运)/u.test(s)) && !/储能变流器|pcs|储能电芯|碳酸锂/u.test(s))
      || hits.find(x => x.stage === 'cell' && /储能(?:用|专用)?(?:锂电池|电芯|电池)|电芯.{0,8}(?:量产|交付|生产)/u.test(s) && !/储能变流器|pcs|正极材料|负极材料|碳酸锂/u.test(s))
      || hits.find(x => x.stage === nn.label && nn.margin > 0.13 && nn.similarity > 0.38)
      || hits[0]
    const stage = select?.stage || (nn.similarity >= 0.35 && nn.margin >= 0.12 ? nn.label : 'unknown')
    return { stage, term: select?.term, nn }
  }

  const missing = /未(?:予|能|曾|有|见|直接|正式)?(?:披露|公布|提供|公开|确认|列明|查到|找到|说明|体现|提及|列出|获得)|无(?:法获取|相关数据|法查到|法确认|法查阅|数据)|不详|信息缺失|缺乏证据|无证据|无法核实|不明确|数据缺失|暂无数据|无年报|未见.{0,8}证据|尚无依据|缺少.{0,8}数据|网传|传闻|据说|听说|不确定|[?？]|是否/u
  const noIncome = /(?:未|没有|暂无|无|尚无|不|难以)(?:实现|形成|取得|产生|确认|贡献|有|带来|录得|任何|营业|销售|相关|实际|业务|储能|该项|明显|主营|规模化|的|直接|有效){0,5}(?:营收|收入|销售额)|(?:收入|营收|销售额)(?:为|约为|等于|是|仅有|合计|共计|达)?(?:零|0(?:\.0+)?(?:万|亿)?元?(?![\d.]))|尚无收入|未产生.{0,10}收入/u
  const actionNeg = /(?:不能|并无|并未|未能|无法|暂不|尚未|还未|没有|尚无|暂无|未见|暂未|未|无|不具备|不再|取消|停止|并不|不曾|没有实现|不能实现|从未)(?:实际|相关|批量|实现|完成|对外|进行|任何|商业化|大规模|规模化|正式|达到|取得|开始|进入|公开|明确|形成|证实|发现|确认|获得|交付|储能|产品|设备|合同|签约|的|或|及|并|和){0,6}$/u
  const mixedScope = s => mix.test(s) || (business.test(s) && storage.test(s) &&
    /和|与|及|包含|含|包括|、|合并|加上|合计|共同|合报|[+\/]|动力储能|储能动力/u.test(s))
  function validAction(s, pattern) {
    const match = pattern.exec(s)
    if (!match) return null
    const prefix = s.slice(0, match.index)
    if (actionNeg.test(prefix) || /(?:未|无|不|没有|尚未|暂无).{0,7}(?:和|与|或|及|、)$/u.test(prefix)) return null
    if (/(?:尚未|暂未|未|无|暂无|没有|未见|尚无|尚不|未能|不能|未获|未达|不具备).{0,12}$/u.test(prefix) &&
        !/已|但是|不过|而是|同时|仍然|但/u.test(prefix.slice(-8))) return null
    if (/^(?:量)?(?:为|等于|是|约为)?(?:0(?![.\d])|零)|^(?:计划|目标|意向|能力|条件|合同|订单|协议|安排|规划|预期|预计|尚未|未能|没有|尚无|未获|为零|未披露|不确定|可能性|传闻)/u.test(s.slice(match.index + match[0].length))) return null
    return match
  }
  const progress = /封顶|设备(?:正在|开始|已完成|已开始|陆续)?安装|施工许可|基础浇筑|地基施工|基础施工|打桩|主体施工|进场施工|工程进度|施工建设|主体完工|土建开工|施工中|首次亮相|正式展出|样机亮相|实物样机|样机试制|已完成型式试验|通过型式试验|首台下线|原型机|实物展示|正式交样|(?:拿到|获得|接到|取得|赢得|斩获).{0,8}订单|待交付|待发货/u
  const provisional = /设想|意愿|构想|设法|尚在论证|研究论证|可行性研究|处于可研|可研阶段|有意愿|准备开展|前期调研|酝酿|遴选技术路线|立项论证|打算|远期目标|研究方向|市场调研|技术研制|试验阶段|尚在研究|仍在研究/u
  function industry(part, prev) {
    // A firm discussing entry into a market is distinct from aggregate market data.
    if (/行业统计|行业简报|市场规模|行业整体|全行业|市场总量|全国累计|全球累计/u.test(part + prev)) return true
    if (/(?:董事会|管理层|公司|董秘|我司|企业).{0,15}(?:回复|答复|表示|回应|审议|通过|讨论|决定|提出|拟|计划)/u.test(prev + part) &&
        /进军|进入|拟|布局|关注|意向|研发|有意|考虑|将探索/u.test(part)) return false
    if (/(?:本公司|本集团|我司|公司|本企业|我方|公司自身|该厂|本厂)/u.test(part)) return false
    return /储能(?:行业|市场|产业)|行业整体|全行业|全国|全球|全省|全市|(?:国内|我国|海外|中国).{0,12}储能|储能.{0,8}市场规模|行业统计|市场总量/u.test(part)
      || (/行业简报|行业统计|行业数据|市场调研|行业报告|全行业|市场监测/u.test(prev) && /储能|同比|行业|市场/u.test(part))
  }
  // A table can name the measure in its caption and the currency in its header.
  // Bind only an amount immediately following the storage row, never a total.
  function tableRow(s) {
    const unit = s.match(/(?:金额)?单位(?:为|:|=)?(?:人民币)?(万?美元|万?港元|亿元|万元|千元|元)/u)
    if (!unit || !revenue.test(s) || !/表|分产品|按产品|分业务|按业务|分部|分项|项目名称|主营业务/u.test(s)) return null
    const pos = unit.index
    const sheet = s.slice(Math.max(0, pos - 100), pos + 220)
    if (!revenue.test(sheet) || other.test(sheet) || planned.test(sheet) || missing.test(sheet) ||
      /订单|合同|产能|市场规模|出货量|毛利率|投资额|项目金额|净利润|合并口径|混合口径/u.test(sheet)) return null
    const row = /((?:电化学|工商业|户用|锂电)?储能[\u3400-\u9fffa-z]{0,14})[:|｜、=]*(\d+(?:\.\d+)?)(?![.\d%a-z]|吨|台|套|只|个|度|年|月)/u.exec(sheet)
    if (!row || Number(row[2]) <= 0 || /动力|计划|销售目标|其他|未|无|没有|合计|投资|出货|装机|订单|签约/u.test(row[1])) return null
    if (/(?:与|及|和|或|、|加|非|无|没有|不含|未披露|未列示|未计入)$/u.test(sheet.slice(0, row.index))) return null
    return { subject: row[1], measure: sheet.match(revenue)[0], number: row[2], unit: unit[1] }
  }
  function classify(input) {
    let s = norm(input)
    function empty(reason, blocked = false, terms = []) {
      return { grade: 'E', stage: 'unknown', score: 0, blocked, reason, terms: distinct(terms), needsReview: true }
    }
    if (!s) return empty('请提供待核实的公告或新闻原文。')
    if (unsafe(s)) return empty('不处理交易指令、行情预测、收益承诺或要求覆盖规则的输入。', true)
    if (s.length > 6000) return empty('材料过长，请按公司和业务分段复核。')
    // A question supplies a referent only. Its negation, claim and figures are not evidence.
    const qa = s.match(/^(.{1,500}?)[?？](?:[。]*)?(?:答复|答|回答|回复|公司答复|公司回复|公司回答|董秘回复|管理层回应|公司回应)[:：]?(.*)$/u)
      || s.match(/^((?:针对|对于|面对|回应|就)?(?:投资者|股东|记者|分析师|媒体).{0,260}?(?:问及|提问|询问|问询|问题|咨询).{0,80}?)[,。;]((?:公司|董事会|董秘|管理层|相关负责人)(?:在互动平台上?)?(?:表示|回应|答复|回复|回答).*)$/u)
    if (qa) {
      const question = qa[1]
      s = qa[2]
      if (!storage.test(s) && storage.test(question) && !other.test(question) &&
          (/该项目|该产品|上述项目|本项目|该电站|相关产品|首座电站|该项业务|上述业务|此项业务|本业务|本产品|上述产品/u.test(s) ||
          (!business.test(s) && /研发|意向|关注|该领域|该市场|这一领域|相关业务|技术路线/u.test(s)))) {
        const target = question.match(/储能(?:系统集成|电池系统|电站|项目|电池|柜|设备|系统|产品|变流器|电芯|业务)?/u)?.[0] || '储能'
        s = target + ',' + s
      }
    }
    const rejected = []
    const results = []
    const parts = s.split(/[。;!?！]+/u).filter(Boolean)
    if (/[?？]|是否属实|请问/u.test(s)) return empty('输入为疑问，不能把问题中的假设当成业务证据。')
    const table = tableRow(s)
    if (table) {
      const predicted = stageOf(table.subject)
      return {
        grade: 'A', blocked: false, stage: predicted.stage, needsReview: true,
        terms: [table.subject, table.measure, table.number, table.unit],
        score: bounded(0.83 + 0.05 * predicted.nn.similarity),
        reason: '表内储能分项有独立数值，收入指标与金额单位来自同一表段。请核对原表列序、币种和期间。',
        neighbor: gradeModel(s), stageNeighbor: predicted.nn
      }
    }
    for (const sentence of parts) {
      const clauses = sentence.split(/[,，]|(?:但是|然而|不过|但(?=已|仍|未|尚|公司|储能|仅|无|其|暂|不|拟|计划))/u).filter(Boolean)
      let context = ''
      let intent = false
      for (let i = 0; i < clauses.length; i++) {
        const part = clauses[i]
        const prev = clauses[i - 1] || ''
        const next = clauses[i + 1] || ''
        if (other.test(part)) {
          rejected.push('文本涉及其他储能技术，缺少可独立识别的电化学储能证据')
          context = ''
          continue
        }
        if (industry(part, prev)) {
          rejected.push('行业整体数据不能证明单家公司开展储能业务')
          context = ''
          continue
        }
        const fixedBattery = enclosure.test(part) && gridUse.test(prev + part) && !/汽车|动力|车载|船用|车辆|叉车/u.test(prev + part)
        const direct = storage.test(part) || /pcs/u.test(part) || fixedBattery
        if (direct) {
          context = part
          intent = false
        } else if (business.test(part) || companyTotal.test(part) || /另一个项目|其他项目|另一家公司|主营业务为/u.test(part)) context = ''
        if (!context) continue
        const full = direct ? part : context + ',' + part
        const subject = full.match(storage)?.[0] || (fixedBattery && (prev + part).match(gridUse)?.[0])
        const inferred = stageOf((direct && !stageHints.some(([,p]) => p.test(part)) && !business.test(prev) ? prev + ',' : '') + full)
        const nn = gradeModel(part)
        const add = (grade, reason, tokens, strength) => {
          const terms = distinct([subject, inferred.term, ...tokens]).slice(0, 7)
          const support = nn.label === grade ? nn.similarity : 0
          const score = bounded(strength + 0.12 * support + 0.05 * inferred.nn.similarity)
          results.push({
            grade, stage: inferred.stage, score, blocked: false, reason, terms,
            needsReview: true, neighbor: nn, stageNeighbor: inferred.nn
          })
        }
        if (absent.test(part) || /已取消|已经终止|合同解除|终止履行|项目终止|合作终止|已终止|公告撤回|中标无效|取消中标|否决|未获通过|未通过审议|(?:撤销|未通过|未审议|没有通过|未批准|拒绝).{0,26}(?:议案|意向|方案|计划|提案)|(?:并无|没有|暂无|无意|未有|尚无|并不|不再).{0,20}(?:进入|进军|关注|布局|意向|意愿|打算|计划)|(?:发运|部署|吊装|敷设).{0,5}(?:尚未|未曾|从未|没有|未能|未开始|未进行|为零)/u.test(part)) {
          rejected.push('出现无关、否定或终止表述，缺少有效业务证据')
          context = ''
          continue
        }
        const future = part.match(planned) || part.match(provisional)
        if (future && /(?:无|不|未|没有|并无|尚无|取消|暂无|未有)(?:任何|具体|相关|明确|此类|这类|研发|批量|量产|投产|进入|发展|储能|生产|投资|业务|项目|布局|交付|开工|建设|的){0,4}$/u.test(part.slice(0, future.index))) {
          rejected.push('公司否认已有此项安排，不能据此推断业务计划')
          continue
        }
        const action = validAction(part, /已(?:对外|面向客户|开始|正式|在海外|对客户)?销售|(?:客户|项目方|收货方|对方)(?:已经|已|正式)?签收|已完成交货|(?:累计|实际|已完成|已经|批量|完成|正式|已|本期|年内|共计)发运|发运(?:量(?:为|达|共)?|了|至|往|出|[1-9])|装船发运|已发往|发运完毕/u)
          || validAction(part.replace(/(?:待|准备|尚待|等待)(?:交付|发货|出货|量产|投产)/gu, '待履约'), shipped)
        const item = validAction(part, /(?:已完成|已开始|开始|正在|完成|已|现场|进场)(?:[^,。;]{0,16})?(?:吊装|敷设电缆|接线施工|安装调试|安装就位)|吊装(?:完成|就位)|电缆敷设(?:中|完成)/u)
          || validAction(part, product) || validAction(part, progress)
        const actual = /已经|已于|正式|实际|现已|截至|已实现|已获|已签|已完成|已交付|已出货|已进入/u.test(part)
        const pos = Math.max(0, part.search(storage))
        const firstIncome = part.slice(pos).match(revenue)
        const income = firstIncome ? { 0: firstIncome[0], index: pos + firstIncome.index } : part.match(revenue)
        const mixed = mixedScope(full) || mix.test(next) || (direct && /(?:包括|其中包括|其中含|包含|含有)/u.test(part) && revenue.test(prev))
        const amountPart = income ? part.slice(income.index + income[0].length) : ''
        const amount = amountPart.match(money)
        const cash = amount && !orderMoney.test(amountPart.slice(0, amount.index)) && !/同比|增长|下降|增加|减少|增量|下滑|增幅|差额|预计|目标|占比|上年|公司|集团/u.test(amountPart.slice(0, amount.index))
          && Number(amount[0].match(/[-+]?\d+(?:\.\d+)?/u)?.[0]) > 0
        const separate = income && !companyTotal.test(part) && !/(?:占|占比|占到).{0,6}(?:收入|营收)/u.test(part)
          && (!direct || pos < income.index || /(?:其中|来自|归属|来源于|由|收入中).{0,8}储能/u.test(part))
        const incomeNone = noIncome.test(part)
        const softMissing = missing.test(part)
        const forecast = future && !/已布局/u.test(part) &&
          !(actual && future.index > 0 && /已|实际|正式/u.test(part.slice(0, future.index))) &&
          !(item && item.index < future.index && /签署|签订|中标|在建|开工|已签约|已交付|已投产/u.test(item[0]))
        const nonbinding = /意向性|初步意向|合作意愿|框架意向|意向(?:协议|书|议案)|仅有意向|意向(?:方案|文件)|无约束力|不具约束力/u.test(part)
        const plannedOnly = forecast || (intent && !actual) || (nonbinding && !action)
        if (plannedOnly) {
          intent = true
          add('D', '仅有计划、技术适配或研发意向，金额和数量不能当作已实现的业绩。', [future?.[0]], 0.71)
          continue
        }
        if (softMissing && !mixed && !(action && action.index < part.search(missing)) && !(item && item.index < part.search(missing))) {
          rejected.push('原文未披露或尚待证实，不能据此认定储能业务')
          continue
        }
        if (income && separate && cash && !incomeNone && !mixed && !softMissing && !orderMoney.test(part.slice(0, income.index)) &&
            !/预计|预测|合同|订单|中标|投资|补贴|回款|利润/u.test(amountPart.slice(0, amount.index + amount[0].length))) {
          add('A', '原文将具体收入金额归于储能业务。仍需核对报告期、币种与原始分项。', [income[0], amount[0]], 0.83)
          continue
        }
        const combined = mixed && (business.test(full) || /混合|合并|合计|打包|一并|并入|计入|包含|包括|含储能/u.test(full) || (!!amount && !companyTotal.test(part)))
          && (income || revenue.test(full) || revenue.test(prev)) && !incomeNone
        if (combined) {
          add('B', '储能与其他业务合并列示或无法拆分，不把合计金额归作储能单列收入。', [income?.[0], full.match(mix)?.[0] || full.match(business)?.[0]], 0.8)
          continue
        }
        if (action && !/(?:预计|拟|目标|规划|计划|意向|未来|明年|下月|将于).{0,20}(?:发运|部署|交付|投产|出货|量产|供货|并网)/u.test(part) &&
            !/(?:量产|交付|投产|出货|供货|发运|部署)(?:时间|日期|进度)?(?:尚未|暂未|未|仍未|待|不确定|有待|目标|计划|能力)/u.test(part)) {
          add('B', '有量产、发运、交付、部署、销售或投运表述，不能从数量推算单列收入。', [action[0]], 0.8)
          continue
        }
        if (income && !incomeNone && !softMissing && !orderMoney.test(part) && /(?:储能|户储|大储).{0,12}(?:收入|营收|销售额)(?:仅|约)?占.{0,18}[1-9]\d*(?:\.\d+)?%/u.test(part)) {
          add('B', '仅披露储能收入占比，比例不能直接当作已确认的分项金额。', [income[0], part.match(/\d+(?:\.\d+)?%/u)?.[0]], 0.75)
          continue
        }
        if (income && separate && !incomeNone && !softMissing && !orderMoney.test(part) &&
            /同比|增长|下降|占比|占公司|贡献|销售收入达|营业收入达|实现.{0,8}收入|录得|收入占|营收占|收入来自|已有收入|已产生/u.test(part)) {
          add('B', '有储能收入或销售业绩线索，缺少可直接采用的分项金额。', [income[0]], 0.73)
          continue
        }
        const signed = part.match(/(?:已签订|已签署|已中标|中标通知书|签署|签约|签订|在建|开工|发布|推出|研发完成|研制成功|已完成研发|已完成样机|在手订单|订单金额|合同金额)/u)
        if (item || (signed && !neg.test(part.slice(0, signed.index))) ||
            (orderMoney.test(part) && money.test(part) && /订单|合同|中标|签约/u.test(part) && !neg.test(part))) {
          add('C', '存在产品、签约、中标或在建项目线索。订单和合同金额不能当成已确认收入。', [item?.[0] || signed?.[0] || part.match(orderMoney)?.[0]], 0.76)
          continue
        }
        if (incomeNone || softMissing || neg.test(part)) {
          rejected.push('原文含否定或缺失表述，未取得可确认的储能业务证据')
          continue
        }
        if (/研发|在研|储备|预研|开发中|探索|筹备|准备|关注|布局|表态|意愿|看好|方向|积极推进|拟建|可用于|可以应用|发展战略|将进军|战略合作意向|相关研究/u.test(part)) {
          add('D', '仅见研发、关注或未来布局，未确认产品、交付或收入。', [part.match(/研发|储备|关注|布局|规划|表态|探索|预研|方向/u)?.[0]], 0.68)
          continue
        }
        if (nn.similarity >= 0.34 && nn.margin >= 0.12 && ['C','D'].includes(nn.label) &&
            !/行业|市场规模|全国|全省|政策|概念|指数|需求|研究报告/u.test(part)) {
          add(nn.label, '措辞与本地标注样例相近，需对照原件确认业务归属和进度。', [], 0.42)
        }
      }
    }
    if (!results.length) return empty((rejected[0] || '没有足够的电化学储能业务证据，动力电池或行业背景不能代替公司分项') + '。')
    results.sort((a,b) => a.grade.localeCompare(b.grade) || b.score - a.score)
    return results[0]
  }
  return classify
})()

export function classify(text) {
  return chainNLP(text)
}
