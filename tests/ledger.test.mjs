import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync,mkdtempSync,copyFileSync,readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import vm from 'node:vm'
import { openStore,serverFor,day } from '../server.mjs'

const work=fileURLToPath(new URL('../work/',import.meta.url))
mkdirSync(work,{recursive:true})
const base={sku:'Tea',name:'Green tea',category:'Drinks',price:355,cost:121,minimum:2,stock:5}
function setup(t){
  const dir=mkdtempSync(resolve(work,'test-'))
  const s=openStore(dir)
  t.after(()=>s.close())
  s.write('product',base)
  return {...s,dir}
}
const line=(id=1,qty=2)=>({id,qty,version:1})
const order={key:'first',items:[line()]}
test('invalid prices, stock, SKU and fractional counts are rejected',t=>{
  const s=setup(t)
  for(const patch of [{price:0},{cost:-1},{stock:1.2},{name:' '},{sku:'   '},{minimum:null},{price:3.55}]){
    assert.throws(()=>s.write('product',{...base,sku:'B',...patch}))
  }
  assert.throws(()=>s.write('product',{...base,sku:'tea'}),/exists/)
  for(const delta of [0,-6,0.5,1000000])assert.throws(()=>s.write('adjust',{id:1,delta,reason:'Count'}))
  assert.equal(s.state().moves.length,1)
})
test('second line oversell, repeated lines, stale versions and malformed quantities roll back',t=>{
  const s=setup(t)
  s.write('product',{...base,sku:'B'})
  for(const second of [line(2,6),line(),line(2,0),line(2,1.2),{...line(2),version:0},line(9)]){
    assert.throws(()=>s.write('sale',{key:'a',items:[line(),second]}))
    assert.equal(s.state().sales.length,0)
    assert.equal(s.state().moves.length,2)
    assert.equal(s.state().products[0].stock,5)
  }
})
test('multi-line totals, duplicate checkout, adjustments and single reversal',t=>{
  const s=setup(t)
  s.write('product',{...base,sku:'B',price:400})
  s.write('sale',{...order,items:[line(),line(2,3)]})
  assert.throws(()=>s.write('sale',order),/already/)
  assert.equal(s.state().sales[0].total,1910)
  s.write('adjust',{id:2,delta:1,reason:'Received'})
  s.write('void',{id:1,reason:'Cancelled'})
  assert.throws(()=>s.write('void',{id:1,reason:'Again'}))
  const result=s.state()
  assert.deepEqual(result.products.map(p=>p.stock).sort(),[5,6])
  assert.equal(result.moves.length,7)
  assert.ok(result.sales[0].voided)
})
test('snapshots survive edits and reopening a backup copy',async t=>{
  const s=setup(t)
  s.write('sale',order)
  const edit={...base,id:1,version:1,cost:250,name:'New',price:600}
  s.write('product',edit)
  assert.throws(()=>s.write('product',edit),/changed/)
  const {name}=await s.snapshot()
  const out=mkdtempSync(resolve(work,'restore-'))
  copyFileSync(resolve(s.dir,'backups',name),resolve(out,'ledger.sqlite'))
  const copy=openStore(out)
  t.after(()=>copy.close())
  const state=copy.state()
  assert.equal(state.sales[0].profit,468)
  assert.equal(state.sales[0].items[0].name,base.name)
  assert.equal(state.products[0].name,'New')
  assert.equal(state.products[0].stock,3)
})
test('HTTP assets, request guards and JSON endpoints',async t=>{
  const s=setup(t),server=serverFor(s)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port
  const headers={'X-Ledger':'1','Content-Type':'application/json'}
  for(const path of ['/','/app.js','/style.css'])assert.equal((await fetch(url+path)).status,200)
  for(const path of ['/api/state','/data/ledger.sqlite','/.git/config'])assert.equal((await fetch(url+path)).status,400)
  assert.equal((await fetch(url+'/api/state',{headers})).status,401)
  const created=await fetch(url+'/api/setup',{method:'POST',headers,body:JSON.stringify({username:'manager',password:crypto.randomUUID()})})
  headers['X-Session']=(await created.json()).key
  const post={method:'POST',headers,body:JSON.stringify(order)}
  assert.equal((await fetch(url+'/api/sale',{...post,headers:{...headers,Origin:'http://example.com'}})).status,400)
  assert.equal((await fetch(url+'/api/sale',{...post,body:'{'})).status,400)
  assert.equal((await fetch(url+'/api/sale',post)).status,200)
  const state=await (await fetch(url+'/api/state',{headers})).json()
  assert.equal(state.sales[0].total,710)
})
test('client templates, escaping and inclusive paid-only report filters',async t=>{
  const s=setup(t)
  s.write('product',{...base,sku:'B',name:'<img onerror=oops>'})
  s.write('sale',order)
  s.write('sale',{...order,key:'second'})
  s.write('void',{id:1,reason:'Cancelled'})
  const nodes={}
  const document={querySelector:k=>nodes[k]??={value:'',innerHTML:''},addEventListener(){}}
  const ctx=vm.createContext({document,crypto,fetch:async()=>({ok:true,json:async()=>({...s.state(),staff:[],backups:[]})})})
  const run=code=>vm.runInContext(code,ctx)
  run(readFileSync(new URL('../public/workspace.js',import.meta.url),'utf8'))
  run(readFileSync(new URL('../public/app.js',import.meta.url),'utf8'))
  await run("actor={role:'manager',username:'tester'};refresh()")
  for(let i=0;i<8;i++){
    run('page='+i+';render()')
    assert.ok(nodes['#view'].innerHTML.length>50)
  }
  assert.match(nodes['#list'].innerHTML,/&#60;img/)
  assert.doesNotMatch(nodes['#list'].innerHTML,/<img/)
  assert.equal(run('start=end=db.today;reportData().length'),1)
  assert.match(nodes['#summary'].innerHTML,/\$4\.68/)
  assert.equal(run("start='2999-01-01';reportData().length"),0)
  assert.equal(day(new Date(2025,0,2)),'2025-01-02')
})
test('CSV protects formula-like text and excludes voids and filtered products',t=>{
  const s=setup(t)
  s.write('product',{...base,sku:'B',name:'=1+"2"',stock:1})
  const csv=filters=>readFileSync(resolve(s.dir,'exports',s.exportCsv(filters).name),'utf8')
  const inv=csv({kind:'inventory',low:true})
  assert.ok(inv.includes("'=1+\x22\x222\x22\x22"))
  assert.doesNotMatch(inv,/Green tea/)
  s.write('sale',order)
  const period={kind:'sales',start:day(),end:day()}
  assert.match(csv(period),/Green tea/)
  s.write('void',{id:1,reason:'Cancel'})
  assert.doesNotMatch(csv(period),/Green tea/)
  assert.throws(()=>s.exportCsv({kind:'../bad'}))
})
