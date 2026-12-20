# 链鉴 · 电化学储能｜SEC 申报更新

这个命令每次检查三家公司的近期申报，输出一份可导入链鉴的**待复核线索**。它只获取申报元数据，不读取正文，不修改网页、产业链事实或评级。用户每次主动执行后才会访问 SEC，没有常驻任务。

## 先用样本体验

在页面的线索导入入口选择 `filings.json`。它是按下表人工核对的三份历史样本，不代表实时最新三份申报。三份文件的报告期均截至 2025 年 9 月 30 日。

| 公司及 CIK | SEC 申报日 | 申报索引及编号 | 主文件 |
| --- | --- | --- | --- |
| Fluence Energy · 0001868941 | 2025-11-25 | [0001868941-25-000081](https://www.sec.gov/Archives/edgar/data/1868941/0001868941-25-000081-index.html) | [10-K 年报](https://www.sec.gov/Archives/edgar/data/1868941/000186894125000081/flnc-20250930.htm) |
| Albemarle · 0000915913 | 2025-11-05 | [0000915913-25-000162](https://www.sec.gov/Archives/edgar/data/915913/000091591325000162/0000915913-25-000162-index.htm) | [10-Q 季报](https://www.sec.gov/Archives/edgar/data/915913/000091591325000162/alb-20250930.htm) |
| Tesla · 0001318605 | 2025-10-23 | [0001628280-25-045968](https://www.sec.gov/Archives/edgar/data/1318605/000162828025045968/0001628280-25-045968-index.htm) | [10-Q 季报](https://www.sec.gov/Archives/edgar/data/1318605/000162828025045968/tsla-20250930.htm) |

以 Tesla 为例，索引显示接收时间是 10 月 22 日 21 时 08 分，申报日期为 10 月 23 日。导入采用 **Filing Date**。遇到新增文件，先核实业务板块、指标定义、统计期间和修订范围，再决定是否更新研究结论。

## 手动检查新申报

使用 Node.js 22 或更高版本，在本目录运行。无需安装第三方包。首次使用时按 SEC 访问规范填写真实机构或项目名称和有效联系邮箱，优先用组织的公开联系邮箱。命令只读取环境变量，联系信息仅放入发往 SEC 的请求头，不进入线索文件或运行日志。

**Windows PowerShell**

```powershell
$env:SEC_USER_AGENT = Read-Host "Enter organization name and contact email separated by a space"
node .\watch.mjs --out .\leads.json
Remove-Item Env:SEC_USER_AGENT
```

**macOS 或 Linux 终端**

```sh
printf 'Organization name and contact email separated by a space > '
read -r SEC_USER_AGENT
export SEC_USER_AGENT
node ./watch.mjs --out ./leads.json
unset SEC_USER_AGENT
```

建议只选择自己专用的输出文件，父目录需已存在。下一次用相同的 `--out` 路径检查更新，再将 `leads.json` 导入页面。单独运行 `node watch.mjs` 只显示帮助。运行 `node --test watch.test.mjs` 可离线验证样本、修订版、断点合并、限速和异常保护。

## 接口和更新范围

- 按 [SEC 官方 API 说明](https://www.sec.gov/search-filings/edgar-application-programming-interfaces)，使用公开的 [Tesla](https://data.sec.gov/submissions/CIK0001318605.json)、[Albemarle](https://data.sec.gov/submissions/CIK0000915913.json)、[Fluence](https://data.sec.gov/submissions/CIK0001868941.json) submissions 接口。无需 API 密钥。SEC 不支持该接口的跨域浏览器访问，因而在本机通过命令行读取。
- [SEC 公平访问说明](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data)要求声明 User-Agent，公开上限为每秒 10 次请求。这个工具每轮按顺序请求三次，前一次完成后至少等待 1.05 秒。单请求超时为 20 秒，不跟随重定向，不自动重试。请避免并发启动多份任务。
- 每次检查 `filings.recent` 的完整近期列表，筛出 10-K、10-Q、8-K 及各自的 /A 修订版。SEC 对近期列表的说明为至少一年或最近 1,000 份申报，取覆盖更多记录的范围。工具不补拉更早的分卷，长时间停用后可能漏掉已经移出窗口的申报。
- 增量发生在本地合并阶段。以公司 ID 和申报编号为联合键，同日多份、延迟出现的旧申报、不同编号的修订版分别保留。同一编号在接口中更正时更新元数据。旧记录移出窗口后仍予保留，不能据此判断 SEC 是否已撤回文件。正文变化和撤回情况需要另行核查。
- 每轮仅在三家都成功后，才把新内容写入同目录临时文件，刷新到磁盘后重命名。没有变动时保留原文件及生成时间。任何一家请求失败都不会提交半份结果，下次从最近一次成功文件继续。

## 导入字段

文件顶层为 `version: 1`、`generatedAt`（UTC 的 ISO 8601 文件生成时间）与 `items` 数组。数组按申报日期从新到旧排列。

| 字段 | 说明 |
| --- | --- |
| `id` | 公司标识，取 `tesla`、`alb`、`fluence` 之一 |
| `date` | SEC 的 `filingDate`，格式为 YYYY-MM-DD |
| `form` | 申报表单类型，保留修订版后缀 |
| `accession` | 带连字符的申报编号，应按文本保存。其前缀可能与公司 CIK 不同 |
| `url` | SEC 主文件直链，按公司 CIK、无连字符申报编号和 `primaryDocument` 构造 |
| `title` | 根据公司名、表单类型和申报日生成的展示标题，不作原文引语 |

## 运行结果与恢复

| 状态或错误码 | 如何处理 |
| --- | --- |
| `updated` 或 `unchanged` | 退出码 0。查看 `total` 累计数和 `added` 各公司本轮新增数。已有记录的更正不计入新增 |
| `USAGE`、`USER_AGENT` | 退出码 2。检查 `--out` 路径和联系信息。工具接受以邮箱结尾的可打印 ASCII 文本 |
| `HTTP_403`、`HTTP_429`、其他 `HTTP_*` | 退出码 1。停止请求，核对声明信息及访问规范，待服务允许后再检查 |
| `NETWORK`、`TIMEOUT`、`BAD_DATA` | 退出码 1。按 `id` 查找发生异常的公司，检查网络或接口格式 |
| `BAD_STATE`、`LOCKED`、`FILE_IO` | 退出码 1。检查现有文件、写入权限和其他运行中的进程。若强制中断后遗留了同名 `.lock` 或 `.part` 文件，确认没有写入任务后再移走残留文件。保留原 JSON 供恢复 |
