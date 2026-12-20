import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {gateway} from './lib/accounts.mjs'
import {openStore} from './lib/store.mjs'
import {check} from './lib/validation.mjs'
export {openStore}
export {day} from './lib/validation.mjs'
const root=fileURLToPath(new URL('.',import.meta.url))

const assets = new Map([['/','text/html'],['/workspace.js','text/javascript'],['/app.js','text/javascript'],['/style.css','text/css']])
export function serverFor(store) {
  const dispatch=gateway(store)
  return createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    res.setHeader('Content-Type','application/json; charset=utf-8')
    try {
      const host = '127.0.0.1:'+req.socket.localPort
      check(req.headers.host===host && (!req.headers.origin || req.headers.origin==='http://'+host),'Local access only')
      if(req.method==='GET' && assets.has(req.url)){
        res.setHeader('Content-Type',assets.get(req.url)+'; charset=utf-8')
        return res.end(readFileSync(resolve(root,'public',req.url==='/'?'index.html':req.url.slice(1))))
      }
      check(req.headers['x-ledger']==='1')
      const token=req.headers['x-session']
      if(req.method==='GET' && ['/api/state','/api/session'].includes(req.url))
        return res.end(JSON.stringify(await dispatch(req.url.slice(5),{},token)))
      check(req.method==='POST' && req.headers['content-type']==='application/json' && /^\/api\/(product|adjust|sale|void|backup|export|login|logout|setup|restore|preview|import|contact|purchase|receive|cancel|refund|staff|toggle|stocktake|password)$/.test(req.url))
      let raw=''
      req.setEncoding('utf8')
      for await (const part of req) { raw+=part; check(raw.length<=420000,'Request too large') }
      let body
      try { body=JSON.parse(raw) } catch { check(false,'Invalid JSON') }
      const action=req.url.slice(5)
      res.end(JSON.stringify(await dispatch(action,body,token)))
    } catch(e) {
      res.statusCode=e.status||500
      if(!e.status) console.error(e)
      res.end(JSON.stringify({error:e.status?e.message:'Storage error. Check terminal and refresh before retrying.'}))
    }
  })
}
if(resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const store=openStore()
  serverFor(store).listen(4173,'127.0.0.1',()=>console.log('StockLedger   http://127.0.0.1:4173   •   Ctrl+C to stop'))
}
