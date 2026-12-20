import http from 'node:http'
import fs from 'node:fs'
const allowed=['index.html','china.json','world.json','edge.json','extra.json','signals.json','filings.json']
const port=Number(process.env.PORT||4175)
http.createServer((req,res)=>{
 const name=req.url.split('?')[0].slice(1)||'index.html'
 if(!allowed.includes(name)){res.writeHead(404);return res.end()}
 fs.readFile(new URL(name,import.meta.url),(err,data)=>{
  if(err){res.writeHead(503);return res.end('unavailable')}
  res.writeHead(200,{'Content-Type':(name.endsWith('json')?'application/json':'text/html')+'; charset=utf-8','Cache-Control':'no-store'})
  res.end(data)
 })
}).listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port))

